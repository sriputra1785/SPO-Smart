/**
 * ============================================================================
 * server.ts — Express API Server & Vite Middleware Entry Point (พอร์ต 3000)
 * ============================================================================
 * ไฟล์นี้ทำหน้าที่เป็นจุดเริ่มต้นของเซิร์ฟเวอร์สำหรับใช้งานบน GitHub / Docker / Cloud Run
 * แทนที่ระบบ doGet() และ google.script.run ของ Google Apps Script ด้วย RESTful API
 * ที่ปลอดภัยภายใต้เส้นทาง /api/* และเชื่อมโยงกับฐานข้อมูล Supabase (เมื่อตั้งค่า env)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  type AuthenticatedRequest,
  createRequireAuth,
  requireAdminOrCentral,
  requireCentral,
  signSessionToken,
  toPublicUser,
  validatePending2FA,
} from './server/auth.ts';
import {
  addMemberToGroup,
  bootstrapInitialAdmin,
  clearScopedData,
  deletePopProfile,
  ensureEnvAdminUser,
  findUserByUsername,
  getBackupDataset,
  getDashboardData,
  getFinanceDataForReport,
  getFinanceRecords,
  getFinanceTypes,
  getFinanceYears,
  getGroupMembers,
  getKaderReportData,
  getPopGroups,
  getPopProfiles,
  getRolePermissions,
  getSettingsData,
  getStaffChecklist,
  getSystemNotificationConfig,
  isInitialSetupRequired,
  managePopGroup,
  removeMemberFromGroup,
  saveArea,
  saveBudgetType,
  saveBudgetYear,
  saveFinanceRecordsBatch,
  savePopProfile,
  saveRolePermissions,
  saveStaffChecklistType,
  saveSystemNotificationConfig,
  saveTugasItem,
  setStaffChecklistStatus,
  saveUser,
  updateMyProfile,
  verifyUserPassword,
  writeLog,
  fetchMeetingMeta,
  saveMeetingType,
  fetchMeetings,
  saveMeeting,
  deleteMeeting,
} from './server/db.ts';
import { testTelegramMessage } from './server/notifications.ts';
import { isSupabaseEnabled } from './server/supabase.ts';
import type { AreaLevel, MenuPermissions } from './server/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const app = express();

app.use(express.json({ limit: '2mb' }));

const requireAuth = createRequireAuth(findUserByUsername);

/** Wrapper จัดการ Error ของ Async Route Handlers สำหรับ Express 4 */
function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void,
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * ตรวจสอบความตรงกันของรหัสผ่าน env แบบป้องกัน Timing Attack
 */
function safeCompareStrings(input: string, expected: string): boolean {
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// ============================================================================
// 1. AUTHENTICATION ROUTES (ระบบยืนยันตัวตนและตั้งค่า Admin ครั้งแรก)
// ============================================================================

/**
 * GET /api/auth/status
 * ตรวจสอบว่าต้องแสดงหน้าตั้งค่า Admin ครั้งแรก (First-Run Setup) หรือไม่
 */
app.get(
  '/api/auth/status',
  asyncHandler(async (_req: Request, res: Response) => {
    const setupRequired = await isInitialSetupRequired();
    res.json({ setupRequired });
  }),
);

/**
 * POST /api/auth/setup
 * สร้างบัญชี Pentadbir (Admin) คนแรกของระบบแบบ One-Time Bootstrap
 */
app.post(
  '/api/auth/setup',
  asyncHandler(async (req: Request, res: Response) => {
    const { username, name, email, password } = req.body as {
      username?: string;
      name?: string;
      email?: string;
      password?: string;
    };
    const result = await bootstrapInitialAdmin({
      username: username || 'admin',
      name: name || 'Pentadbir Pusat',
      email: email || '',
      password: password || '',
    });
    if (!result.success || !result.user) {
      res.status(400).json({ success: false, message: result.message });
      return;
    }
    const publicUser = toPublicUser(result.user);
    const token = signSessionToken(publicUser);
    res.json({ success: true, user: publicUser, token });
  }),
);

/**
 * POST /api/auth/login
 * ตรวจสอบชื่อผู้ใช้และรหัสผ่าน (รองรับทั้ง Supabase และ Local JSON)
 */
app.post(
  '/api/auth/login',
  asyncHandler(async (req: Request, res: Response) => {
    const { username, password } = req.body as { username?: string; password?: string };
    const cleanUser = (username || '').trim();
    const rawPass = password || '';

    if (!cleanUser || !rawPass) {
      res.status(400).json({ success: false, message: 'Sila masukkan nama pengguna dan kata laluan.' });
      return;
    }

    let dbUser = await findUserByUsername(cleanUser);
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    let authenticated = false;
    if (cleanUser.toLowerCase() === 'admin' && envPasscode) {
      if (safeCompareStrings(rawPass, envPasscode)) {
        authenticated = true;
        if (!dbUser) {
          dbUser = await ensureEnvAdminUser(envPasscode);
        }
      }
    } else if (dbUser && (await verifyUserPassword(dbUser, rawPass))) {
      authenticated = true;
    }

    if (!authenticated || !dbUser) {
      await writeLog(cleanUser || 'unknown', 'LOGIN_FAILED', 'System', 'Nama pengguna atau kata laluan salah');
      res.status(401).json({ success: false, message: 'Nama pengguna atau kata laluan salah' });
      return;
    }

    const publicUser = toPublicUser(dbUser);
    await writeLog(publicUser.username, 'LOGIN_SUCCESS', publicUser.level, 'Berjaya log masuk ke sistem');
    const token = signSessionToken(publicUser);
    res.json({ success: true, require2FA: false, user: publicUser, token });
  }),
);

/**
 * POST /api/auth/verify-2fa
 * ตรวจสอบรหัส OTP 6 หลัก (คงเส้นทางสำรองไว้เพื่อความเข้ากันได้)
 */
app.post(
  '/api/auth/verify-2fa',
  asyncHandler(async (req: Request, res: Response) => {
    const { username, code } = req.body as { username?: string; code?: string };
    if (!username || !code) {
      res.status(400).json({ success: false, message: 'Nama pengguna dan kod 2FA diperlukan.' });
      return;
    }
    const result = validatePending2FA(username.trim(), code.trim());
    if (!result.success || !result.user) {
      await writeLog(username.trim(), '2FA_FAILED', '2FA', 'Kod 2FA tidak sah');
      res.status(401).json({ success: false, message: result.message });
      return;
    }
    await writeLog(result.user.username, 'LOGIN_SUCCESS', result.user.level, 'Pengesahan 2FA berjaya dan log masuk');
    const token = signSessionToken(result.user);
    res.json({ success: true, user: result.user, token });
  }),
);

// ============================================================================
// 2. DASHBOARD ROUTE
// ============================================================================

app.get(
  '/api/dashboard',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const simLevel = req.query.simLevel as AreaLevel | undefined;
    const simAreaId = req.query.simAreaId as string | undefined;
    const financeMonth = (req.query.month as string) || '';

    let filterOverride: { level?: AreaLevel; areaId?: string } | undefined;
    if (simLevel && (user.level === 'Central' || (user.level === 'Province' && simLevel === 'District'))) {
      filterOverride = { level: simLevel, areaId: simAreaId || '' };
    }

    const data = await getDashboardData(user, filterOverride, financeMonth);
    res.json(data);
  }),
);

// ============================================================================
// 3. POPULATION REGISTRATION & ID CARD ROUTES
// ============================================================================

app.get(
  '/api/population',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const qLevel = (req.query.level as AreaLevel) || user.level;
    const qAreaId = req.query.areaId !== undefined ? String(req.query.areaId) : user.areaId;

    const effectiveLevel = user.level === 'Central' ? qLevel : user.level;
    const effectiveAreaId = user.level === 'Central' ? qAreaId : qAreaId || user.areaId;

    res.json(await getPopProfiles(effectiveLevel, effectiveAreaId));
  }),
);

app.post(
  '/api/population',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const message = await savePopProfile(req.body, user.username, user.level);
    res.json({ success: true, message });
  }),
);

app.delete(
  '/api/population/:uuid',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    try {
      const message = await deletePopProfile(String(req.params.uuid), user.username, user.level);
      res.json({ success: true, message });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memadam data';
      res.status(404).json({ success: false, message: msg });
    }
  }),
);

// ============================================================================
// 4. POPULATION GROUPING ROUTES
// ============================================================================

app.get(
  '/api/groups',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const qLevel = (req.query.level as AreaLevel) || user.level;
    const qAreaId = req.query.areaId !== undefined ? String(req.query.areaId) : user.areaId;
    const effectiveLevel = user.level === 'Central' ? qLevel : user.level;
    const effectiveAreaId = user.level === 'Central' ? qAreaId : qAreaId || user.areaId;
    res.json(await getPopGroups(effectiveLevel, effectiveAreaId));
  }),
);

app.post(
  '/api/groups',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const { action, ...data } = req.body as {
      action: 'add' | 'edit' | 'delete';
      id?: string;
      name?: string;
      description?: string;
      province?: string;
      district?: string;
      subdistrict?: string;
      village?: string;
    };
    try {
      const message = await managePopGroup(action, data, user.username, user.level);
      res.json({ success: true, message });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengurus kelompok';
      res.status(400).json({ success: false, message: msg });
    }
  }),
);

app.get(
  '/api/groups/:groupId/members',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    res.json(await getGroupMembers(String(req.params.groupId)));
  }),
);

app.post(
  '/api/groups/:groupId/members',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const { uuid } = req.body as { uuid?: string };
    if (!uuid) {
      res.status(400).json({ success: false, message: 'UUID ahli diperlukan' });
      return;
    }
    try {
      const message = await addMemberToGroup(String(req.params.groupId), uuid, user.username, user.level);
      res.json({ success: true, message });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menambah ahli';
      res.status(400).json({ success: false, message: msg });
    }
  }),
);

app.delete(
  '/api/groups/:groupId/members/:uuid',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    try {
      const message = await removeMemberFromGroup(
        String(req.params.groupId),
        String(req.params.uuid),
        user.username,
        user.level,
      );
      res.json({ success: true, message });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengeluarkan ahli';
      res.status(404).json({ success: false, message: msg });
    }
  }),
);

// ============================================================================
// 5. FINANCE ROUTES
// ============================================================================

app.get(
  '/api/finance/years',
  requireAuth,
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    res.json(await getFinanceYears());
  }),
);

app.post(
  '/api/finance/years',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { action, year, isActive, oldYear } = req.body as {
      action: 'add' | 'edit' | 'delete';
      year: number;
      isActive?: boolean;
      oldYear?: number;
    };
    const result = await saveBudgetYear(action, year, isActive ?? true, oldYear);
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.get(
  '/api/finance/types',
  requireAuth,
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    res.json(await getFinanceTypes());
  }),
);

app.post(
  '/api/finance/types',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { action, id, name, colsCount } = req.body as {
      action: 'add' | 'edit' | 'delete';
      id?: string;
      name?: string;
      colsCount?: number;
    };
    const result = await saveBudgetType(action, { id, name, colsCount });
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.get(
  '/api/finance/records',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const year = String(req.query.year || '');
    const month = String(req.query.month || '');
    const type = String(req.query.type || '');
    const districtId = String(req.query.districtId || '');
    res.json(await getFinanceRecords(year, month, type, user.level, user.areaId, districtId));
  }),
);

app.post(
  '/api/finance/records',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const { items, districtId } = req.body as {
      items: Array<{ year: string; month: string; type: string; subdistrict: string; val1: number; val2: number }>;
      districtId?: string;
    };
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ success: false, message: 'Tiada data untuk disimpan' });
      return;
    }
    const message = await saveFinanceRecordsBatch(items, user.username, user.level, user.areaId, districtId);
    res.json({ success: true, message });
  }),
);

// ============================================================================
// 6. REPORT ROUTES
// ============================================================================

app.get(
  '/api/reports/finance',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const qLevel = (req.query.level as AreaLevel) || user.level;
    const qAreaId = req.query.areaId !== undefined ? String(req.query.areaId) : user.areaId;
    const effectiveLevel = user.level === 'Central' ? qLevel : user.level;
    const effectiveAreaId = user.level === 'Central' ? qAreaId : qAreaId || user.areaId;
    res.json(await getFinanceDataForReport(effectiveLevel, effectiveAreaId));
  }),
);

app.get(
  '/api/reports/kader',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const qLevel = (req.query.level as AreaLevel) || user.level;
    const qAreaId = req.query.areaId !== undefined ? String(req.query.areaId) : user.areaId;
    const periodType = (req.query.periodType as 'yearly' | 'monthly') || 'yearly';
    const periodValue = String(req.query.periodValue || new Date().getFullYear());
    const effectiveLevel = user.level === 'Central' ? qLevel : user.level;
    const effectiveAreaId = user.level === 'Central' ? qAreaId : qAreaId || user.areaId;
    res.json(await getKaderReportData(effectiveLevel, effectiveAreaId, periodType, periodValue));
  }),
);

// ============================================================================
// 7. SETTINGS, PERMISSIONS, USERS, AREAS, TUGAS & NOTIFICATIONS ROUTES
// ============================================================================

app.get(
  '/api/settings',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    res.json(await getSettingsData(user.level, user.areaId));
  }),
);

app.put(
  '/api/profile',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const { name, email, oldPwd, newPwd } = req.body as {
      name?: string;
      email?: string;
      oldPwd?: string;
      newPwd?: string;
    };
    const result = await updateMyProfile(actor.username, { name, email, oldPwd, newPwd });
    if (!result.success || !result.user) {
      res.status(400).json({ success: false, message: result.message });
      return;
    }
    res.json({ success: true, message: result.message, user: toPublicUser(result.user) });
  }),
);

app.post(
  '/api/settings/users',
  requireAuth,
  requireAdminOrCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const result = await saveUser(req.body, req.authUser!);
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.post(
  '/api/settings/areas',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { areaType, ...data } = req.body as {
      areaType: 'Province' | 'District' | 'SubDistrict' | 'Village';
      action?: 'add' | 'edit' | 'delete';
      id: string;
      oldId?: string;
      name?: string;
      parentId?: string;
      no?: string;
    };
    const result = await saveArea(areaType, data, req.authUser!);
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.get(
  '/api/settings/permissions',
  requireAuth,
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    res.json(await getRolePermissions());
  }),
);

app.post(
  '/api/settings/permissions',
  requireAuth,
  requireAdminOrCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const permissions = req.body as Record<string, MenuPermissions>;
    await saveRolePermissions(permissions, req.authUser!);
    res.json({ success: true, message: 'Tetapan hak akses menu berjaya disimpan' });
  }),
);

app.post(
  '/api/settings/tugas',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { action, id, name, number } = req.body as {
      action: 'add' | 'edit' | 'delete';
      id?: string;
      name?: string;
      number?: string;
    };
    const result = await saveTugasItem(action, { id, name, number });
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.get(
  '/api/staff-checklist',
  requireAuth,
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    res.json(await getStaffChecklist());
  }),
);

app.post(
  '/api/staff-checklist/types',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { action, id, name } = req.body as {
      action: 'add' | 'edit' | 'delete';
      id?: string;
      name?: string;
    };
    const result = await saveStaffChecklistType(action, { id, name });
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.post(
  '/api/staff-checklist/status',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { areaLevel, areaId, typeId, isComplete } = req.body as {
      areaLevel: 'Province' | 'District' | 'SubDistrict';
      areaId: string;
      typeId: string;
      isComplete: boolean;
    };
    const result = await setStaffChecklistStatus(req.authUser!, { areaLevel, areaId, typeId, isComplete });
    res.status(result.success ? 200 : 400).json(result);
  }),
);

// ---- E-MS Mesyuarat ----
app.get(
  '/api/meetings/meta',
  requireAuth,
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    res.json(await fetchMeetingMeta());
  }),
);

app.post(
  '/api/meetings/types',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const result = await saveMeetingType(req.authUser!, req.body);
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.get(
  '/api/meetings',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const areaLevel = req.query.areaLevel ? String(req.query.areaLevel) : undefined;
    const areaId = req.query.areaId ? String(req.query.areaId) : undefined;
    const year = req.query.year ? Number(req.query.year) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    res.json(
      await fetchMeetings(req.authUser!, {
        areaLevel: areaLevel as 'Province' | 'District' | 'SubDistrict' | undefined,
        areaId,
        year,
        month,
      }),
    );
  }),
);

app.post(
  '/api/meetings',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const result = await saveMeeting(req.authUser!, req.body);
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.delete(
  '/api/meetings/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const result = await deleteMeeting(req.authUser!, String(req.params.id));
    res.status(result.success ? 200 : 400).json(result);
  }),
);

app.get(
  '/api/settings/notifications',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const level = String(req.query.level || 'Central');
    res.json(await getSystemNotificationConfig(level));
  }),
);

app.post(
  '/api/settings/notifications',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { config, level } = req.body as {
      config: {
        emailEnabled: boolean;
        emailRecipient: string;
        telegramEnabled: boolean;
        telegramToken: string;
        telegramChatId: string;
      };
      level?: string;
    };
    res.json(await saveSystemNotificationConfig(config, level || 'Central'));
  }),
);

app.post(
  '/api/settings/notifications/test-telegram',
  requireAuth,
  requireCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { token, chatId } = req.body as { token?: string; chatId?: string };
    const result = await testTelegramMessage(token || '', chatId || '');
    res.json(result);
  }),
);

app.get(
  '/api/data/backup',
  requireAuth,
  requireAdminOrCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const provinceId = String(req.query.provinceId || 'ALL');
    const districtId = String(req.query.districtId || 'ALL');
    const targetEmail = req.query.targetEmail !== undefined ? String(req.query.targetEmail) : undefined;
    const bundle = await getBackupDataset(req.authUser!, provinceId, districtId, targetEmail);
    res.json(bundle);
  }),
);

app.post(
  '/api/data/clear',
  requireAuth,
  requireAdminOrCentral,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const result = await clearScopedData(req.authUser!, req.body);
    res.status(result.success ? 200 : 400).json(result);
  }),
);

// API Error Handler สำหรับจับ Error จากฐานข้อมูล/Async Routes อย่างปลอดภัย
app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Ralat pelayan dalaman';
  console.error('API Error:', message);
  res.status(500).json({ success: false, message });
});

// ============================================================================
// 8. STATIC / VITE SERVING
// ============================================================================

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const storageMode = isSupabaseEnabled()
      ? 'Supabase PostgreSQL'
      : 'Local JSON (data/sm-smart-db.json)';
    console.log(`SPO-Smart server running on http://0.0.0.0:${PORT} [${storageMode}]`);
  });
}

void startServer();
