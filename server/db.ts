/**
 * ============================================================================
 * server/db.ts — ชั้นจัดการฐานข้อมูลและ Business Logic (รองรับทั้ง Supabase และ JSON)
 * ============================================================================
 * เชื่อมต่อฐานข้อมูลแบบ Dual-Mode อัตโนมัติ:
 * 1. หากตั้งค่า SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ใน .env / Secrets
 *    ระบบจะอ่านและบันทึกข้อมูลทั้งหมดไปยังฐานข้อมูล Supabase PostgreSQL โดยตรง
 * 2. หากยังไม่ได้ตั้งค่า Supabase ระบบจะใช้ไฟล์ JSON (data/sm-smart-db.json)
 *    แบบ Atomic Write เป็นฐานข้อมูลสำรองให้ใช้งานได้ทันที
 */

import { ownLevelFinanceRecords } from '../src/utils/financeMembers.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { LEVEL_HIERARCHY, hashPassword, verifyPassword } from './auth.ts';
import { dispatchSecurityNotification } from './notifications.ts';
import {
  escapeSqlLikePattern,
  getSupabaseAdmin,
  mapActivityLogRow,
  mapDistrictRow,
  mapFinanceRecordRow,
  mapFinanceTypeRow,
  mapFinanceYearRow,
  mapNotificationConfigRow,
  mapPopGroupMemberRow,
  mapPopGroupRow,
  mapPopulationRow,
  mapProvinceRow,
  mapSubDistrictRow,
  mapTugasRow,
  mapUserRow,
  mapVillageRow,
} from './supabase.ts';
import type {
  ActivityLog,
  AreaLevel,
  ClearDataPayload,
  ClearDataResult,
  DataBackupBundle,
  DatabaseSchema,
  DistrictItem,
  FinanceRecord,
  FinanceType,
  FinanceYear,
  MeetingAttendee,
  MeetingRecord,
  MeetingType,
  MeetingTypeRole,
  MenuPermissions,
  NotificationConfig,
  PopGroup,
  PopGroupMember,
  PopulationRecord,
  ProvinceItem,
  PublicUser,
  StaffChecklistLevel,
  StaffChecklistStatus,
  StaffChecklistType,
  SubDistrictItem,
  TugasItem,
  UserRecord,
  VillageItem,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE_PATH = path.join(DATA_DIR, 'sm-smart-db.json');

/** สิทธิ์เมนูเริ่มต้นของแต่ละบทบาท (Default Menu Permissions by Role) */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, MenuPermissions> = {
  Admin: { population: true, idcard: true, grouping: true, finance: true, ems: true, ebudget: true, report: true },
  Officer: { population: true, idcard: true, grouping: true, finance: true, ems: true, ebudget: true, report: true },
  Viewer: { population: false, idcard: false, grouping: false, finance: false, ems: false, ebudget: false, report: true },
};

// ============================================================================
// 1. LOCAL JSON FALLBACK STORAGE (ใช้เมื่อยังไม่ได้ตั้งค่า Supabase)
// ============================================================================

function createInitialDatabase(): DatabaseSchema {
  const curYearTh = new Date().getFullYear() + 543;
  const nowIso = new Date().toISOString();

  return {
    users: [],
    provinces: [
      { id: 'Y-01', name: 'Wilayah Yala (Pusat)', lastUpdate: nowIso },
      { id: 'Y-02', name: 'Wilayah Pattani', lastUpdate: nowIso },
    ],
    districts: [
      { id: 'Z-01', provId: 'Y-01', name: 'Daerah Betong', lastUpdate: nowIso },
      { id: 'Z-02', provId: 'Y-01', name: 'Daerah Bannang Sata', lastUpdate: nowIso },
      { id: 'Z-03', provId: 'Y-02', name: 'Daerah Saiburi', lastUpdate: nowIso },
    ],
    subDistricts: [
      { id: 'R-01', distId: 'Z-01', name: 'Mukim Yarom', lastUpdate: nowIso },
      { id: 'R-02', distId: 'Z-01', name: 'Mukim Tano Maero', lastUpdate: nowIso },
      { id: 'R-03', distId: 'Z-02', name: 'Mukim Bacho', lastUpdate: nowIso },
      { id: 'R-04', distId: 'Z-03', name: 'Mukim Taluban', lastUpdate: nowIso },
    ],
    villages: [
      { id: 'KP-01', subDistId: 'R-01', no: '1', name: 'Kampung Yarom', lastUpdate: nowIso },
      { id: 'KP-02', subDistId: 'R-01', no: '2', name: 'Kampung Chantharat', lastUpdate: nowIso },
      { id: 'KP-03', subDistId: 'R-02', no: '1', name: 'Kampung Tano Maero', lastUpdate: nowIso },
      { id: 'KP-04', subDistId: 'R-03', no: '3', name: 'Kampung Bacho', lastUpdate: nowIso },
    ],
    tugasList: [
      { id: 'T1', name: 'AJK', number: '1' },
      { id: 'T2', name: 'Ahli Biasa', number: '2' },
      { id: 'T3', name: 'Ketua', number: '3' },
      { id: 'T4', name: 'Setiausaha', number: '4' },
      { id: 'T5', name: 'Bendahari', number: '5' },
    ],
    staffChecklistTypes: [
      { id: 'SC1', name: 'Pengerusi', sortOrder: 1, levels: ['Province', 'District', 'SubDistrict'] },
      { id: 'SC2', name: 'Setiausaha', sortOrder: 2, levels: ['Province', 'District', 'SubDistrict'] },
      { id: 'SC3', name: 'Bendahari', sortOrder: 3, levels: ['Province', 'District', 'SubDistrict'] },
    ],
    staffChecklistStatus: [],
    meetingTypes: [],
    meetingTypeRoles: [],
    meetings: [],
    meetingAttendees: [],
    population: [
      {
        uuid: crypto.randomUUID(),
        idCard: '1950100123451',
        fullName: 'Ahmad bin Hassan',
        dob: '1998-04-14',
        subdistrict: 'Mukim Yarom',
        gender: 'Lelaki',
        nationality: 'BA.',
        marital: 'Kahwin',
        address: '42 Kampung Yarom, Betong',
        job: 'Guru',
        children: 2,
        status: 'Ketua',
        createdAt: nowIso,
        updatedAt: nowIso,
        recorder: 'system',
        level: 'Central',
      },
      {
        uuid: crypto.randomUUID(),
        idCard: '1950200456782',
        fullName: 'Nurul Huda binti Ismail',
        dob: '2001-08-22',
        subdistrict: 'Mukim Tano Maero',
        gender: 'Perempuan',
        nationality: 'BA.',
        marital: 'Belum',
        address: '18 Kampung Tano Maero, Betong',
        job: 'Setiausaha Sekolah',
        children: 0,
        status: 'Setiausaha',
        createdAt: nowIso,
        updatedAt: nowIso,
        recorder: 'system',
        level: 'Central',
      },
      {
        uuid: crypto.randomUUID(),
        idCard: '1940300789123',
        fullName: 'Hakim bin Yusof',
        dob: '1995-11-03',
        subdistrict: 'Mukim Taluban',
        gender: 'Lelaki',
        nationality: 'sk.Menengah',
        marital: 'Kahwin',
        address: '99 Mukim Taluban, Saiburi',
        job: 'Peniaga',
        children: 1,
        status: 'Bendahari',
        createdAt: nowIso,
        updatedAt: nowIso,
        recorder: 'system',
        level: 'Central',
      },
    ],
    popGroups: [
      {
        id: 'G1001',
        name: 'Jawatankuasa Pendidikan Mukim',
        description: 'Kumpulan penyelaras pendidikan peringkat R dan KP',
        createdBy: 'system',
        createdAt: nowIso,
        province: 'Y-01',
        district: 'Z-01',
        subdistrict: 'R-01',
        village: 'KP-01',
      },
      {
        id: 'G1002',
        name: 'Kumpulan Kader Muda',
        description: 'Pelajar dan sukarelawan aktif peringkat daerah',
        createdBy: 'system',
        createdAt: nowIso,
        province: 'Y-01',
        district: 'Z-01',
        subdistrict: '',
        village: '',
      },
    ],
    popGroupMembers: [],
    financeTypes: [
      { id: 'FT1', name: 'Belanjawanpada', colsCount: 1 },
      { id: 'FT2', name: 'Rahmat/Dana', colsCount: 2 },
    ],
    financeYears: [
      { year: curYearTh - 1, isActive: true },
      { year: curYearTh, isActive: true },
      { year: curYearTh + 1, isActive: true },
    ],
    financeRecords: [
      {
        recordId: 'FR1001',
        year: String(curYearTh),
        month: String(new Date().getMonth() + 1).padStart(2, '0'),
        type: 'Belanjawanpada',
        subdistrict: 'Mukim Yarom',
        val1: 25000,
        val2: 0,
        updatedBy: 'system',
        updatedAt: nowIso,
      },
      {
        recordId: 'FR1002',
        year: String(curYearTh),
        month: String(new Date().getMonth() + 1).padStart(2, '0'),
        type: 'Rahmat/Dana',
        subdistrict: 'Mukim Tano Maero',
        val1: 12000,
        val2: 6000,
        updatedBy: 'system',
        updatedAt: nowIso,
      },
    ],
    logs: [],
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS },
    notificationConfigs: {},
  };
}

let dbCache: DatabaseSchema | null = null;

export function readDatabase(): DatabaseSchema {
  if (dbCache) return dbCache;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(DB_FILE_PATH)) {
    const initial = createInitialDatabase();
    if (initial.population[0] && initial.popGroups[0]) {
      initial.popGroupMembers.push({
        groupId: initial.popGroups[0].id,
        memberUuid: initial.population[0].uuid,
        addedAt: new Date().toISOString(),
      });
    }
    writeDatabase(initial);
    dbCache = initial;
    return initial;
  }

  try {
    const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const defaults = createInitialDatabase();
    dbCache = {
      ...defaults,
      ...parsed,
      rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS, ...(parsed.rolePermissions || {}) },
    };
    return dbCache;
  } catch (err) {
    console.error('Failed to read DB file, recreating defaults:', err);
    const fresh = createInitialDatabase();
    writeDatabase(fresh);
    dbCache = fresh;
    return fresh;
  }
}

export function writeDatabase(db: DatabaseSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_FILE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_FILE_PATH);
  dbCache = db;
}

/**
 * โหลดข้อมูลอ้างอิงพื้นที่ (Provinces, Districts, SubDistricts, Villages) จากแหล่งข้อมูลที่ใช้งานอยู่
 */
async function loadAllAreas(): Promise<{
  provinces: ProvinceItem[];
  districts: DistrictItem[];
  subDistricts: SubDistrictItem[];
  villages: VillageItem[];
}> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return {
      provinces: db.provinces,
      districts: db.districts,
      subDistricts: db.subDistricts,
      villages: db.villages,
    };
  }

  const [pRes, dRes, sRes, vRes] = await Promise.all([
    sb.from('provinces').select('*').order('id'),
    sb.from('districts').select('*').order('id'),
    sb.from('sub_districts').select('*').order('id'),
    sb.from('villages').select('*').order('id'),
  ]);

  if (pRes.error) throw new Error(pRes.error.message);
  if (dRes.error) throw new Error(dRes.error.message);
  if (sRes.error) throw new Error(sRes.error.message);
  if (vRes.error) throw new Error(vRes.error.message);

  return {
    provinces: (pRes.data || []).map(mapProvinceRow),
    districts: (dRes.data || []).map(mapDistrictRow),
    subDistricts: (sRes.data || []).map(mapSubDistrictRow),
    villages: (vRes.data || []).map(mapVillageRow),
  };
}

// ============================================================================
// 2. HELPERS & AUTHENTICATION DATA LAYER
// ============================================================================

export function normalizeMonth(m: string | number | undefined | null): string {
  if (m === undefined || m === null) return '';
  const raw = m.toString().trim().toLowerCase();
  if (!raw) return '';
  if (/^\d{1,2}$/.test(raw)) {
    return raw.padStart(2, '0');
  }
  const map: Record<string, string> = {
    jan: '01', january: '01', januari: '01',
    feb: '02', february: '02', februari: '02',
    mac: '03', mar: '03', march: '03', maret: '03',
    apr: '04', april: '04',
    mei: '05', may: '05',
    jun: '06', june: '06', juni: '06',
    jul: '07', july: '07', juli: '07',
    ogo: '08', aug: '08', august: '08', agustus: '08', ogos: '08',
    sep: '09', sept: '09', september: '09',
    okt: '10', oct: '10', october: '10', oktober: '10',
    nov: '11', november: '11',
    dis: '12', dec: '12', december: '12', desember: '12',
  };
  return map[raw] || raw.padStart(2, '0');
}

/**
 * ค้นหาข้อมูลผู้ใช้จาก Username (รองรับทั้ง Supabase และ JSON)
 */
export async function findUserByUsername(username: string): Promise<UserRecord | undefined> {
  const clean = username.trim();
  if (!clean) return undefined;

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return db.users.find((u) => u.username.toLowerCase() === clean.toLowerCase());
  }

  const { data, error } = await sb
    .from('users')
    .select('*')
    .ilike('username', escapeSqlLikePattern(clean));

  if (error) throw new Error(error.message);
  const matched = (data || []).find(
    (row) => String(row.username || '').toLowerCase() === clean.toLowerCase(),
  );
  if (!matched) return undefined;

  const role = String(matched.role || 'Officer');
  const fallback = DEFAULT_ROLE_PERMISSIONS[role] || DEFAULT_ROLE_PERMISSIONS.Officer;
  return mapUserRow(matched, fallback);
}

/**
 * ตรวจสอบรหัสผ่านผู้ใช้ รองรับทั้ง scrypt (Node), bcrypt (create_sm_user บน Supabase), และ Supabase Auth
 */
export async function verifyUserPassword(user: UserRecord, rawPassword: string): Promise<boolean> {
  if (!rawPassword) return false;
  if (user.passwordHash.includes(':')) {
    return verifyPassword(rawPassword, user.passwordHash);
  }

  const sb = getSupabaseAdmin();
  if (!sb) return false;

  if (user.passwordHash.startsWith('$2')) {
    const { data, error } = await sb.rpc('verify_sm_user_password', {
      p_username: user.username,
      p_password: rawPassword,
    });
    if (error) {
      console.error('Supabase verify_sm_user_password RPC error:', error.message);
      return false;
    }
    return Boolean(data);
  }

  if (user.passwordHash === 'supabase_auth' && user.email) {
    const rawUrl = (process.env.SUPABASE_URL || '').trim();
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!rawUrl || !serviceKey) return false;
    const authClient = createClient(rawUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await authClient.auth.signInWithPassword({
      email: user.email,
      password: rawPassword,
    });
    return !error && Boolean(data.user);
  }

  return false;
}

/**
 * ตรวจสอบว่าจำเป็นต้องแสดงหน้าตั้งค่า Admin ครั้งแรก (First-Run Setup) หรือไม่
 */
export async function isInitialSetupRequired(): Promise<boolean> {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
    return false;
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return !db.users.some((u) => u.role === 'Admin' && Boolean(u.passwordHash));
  }

  const { data, error } = await sb
    .from('users')
    .select('username')
    .eq('role', 'Admin')
    .neq('password_hash', '')
    .limit(1);

  if (error) throw new Error(error.message);
  return !data || data.length === 0;
}

/**
 * สร้างหรือคืนค่าบัญชี admin เมื่อล็อกอินผ่าน ADMIN_PASSCODE ใน env
 */
export async function ensureEnvAdminUser(envPasscode: string): Promise<UserRecord> {
  const existing = await findUserByUsername('admin');
  if (existing) return existing;

  const newAdmin: UserRecord = {
    username: 'admin',
    passwordHash: hashPassword(envPasscode),
    name: 'Pentadbir Pusat',
    email: '',
    role: 'Admin',
    level: 'Central',
    areaId: '',
    require2FA: false,
    menuPermissions: { ...DEFAULT_ROLE_PERMISSIONS.Admin },
  };

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    db.users.push(newAdmin);
    writeDatabase(db);
    return newAdmin;
  }

  const { error } = await sb.from('users').insert({
    username: newAdmin.username,
    password_hash: newAdmin.passwordHash,
    name: newAdmin.name,
    email: newAdmin.email,
    role: newAdmin.role,
    level: newAdmin.level,
    area_id: newAdmin.areaId,
    require_2fa: newAdmin.require2FA,
    menu_permissions: newAdmin.menuPermissions,
  });
  if (error) throw new Error(error.message);
  return newAdmin;
}

/**
 * บัญชี Admin เริ่มต้นครั้งเดียว (One-Time Bootstrap)
 */
export async function bootstrapInitialAdmin(params: {
  username: string;
  name: string;
  email: string;
  password: string;
}): Promise<{ success: boolean; user?: UserRecord; message?: string }> {
  if (!(await isInitialSetupRequired())) {
    return { success: false, message: 'Akaun Pentadbir telah ditetapkan sebelum ini.' };
  }
  const username = params.username.trim();
  const name = params.name.trim();
  const password = params.password;
  if (!username || username.length < 3) {
    return { success: false, message: 'Nama pengguna mestilah sekurang-kurangnya 3 aksara.' };
  }
  if (!password || password.length < 6) {
    return { success: false, message: 'Kata laluan mestilah sekurang-kurangnya 6 aksara.' };
  }

  const newAdmin: UserRecord = {
    username,
    passwordHash: hashPassword(password),
    name: name || 'Pentadbir Pusat',
    email: params.email.trim(),
    role: 'Admin',
    level: 'Central',
    areaId: '',
    require2FA: false,
    menuPermissions: { ...DEFAULT_ROLE_PERMISSIONS.Admin },
  };

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    db.users.push(newAdmin);
    writeDatabase(db);
    await writeLog(username, 'ADMIN_SETUP', 'Central', `Tetapan awal akaun Pentadbir (${username})`);
    return { success: true, user: newAdmin };
  }

  const { error } = await sb.from('users').insert({
    username: newAdmin.username,
    password_hash: newAdmin.passwordHash,
    name: newAdmin.name,
    email: newAdmin.email,
    role: newAdmin.role,
    level: newAdmin.level,
    area_id: newAdmin.areaId,
    require_2fa: newAdmin.require2FA,
    menu_permissions: newAdmin.menuPermissions,
  });
  if (error) return { success: false, message: error.message };

  await writeLog(username, 'ADMIN_SETUP', 'Central', `Tetapan awal akaun Pentadbir (${username})`);
  return { success: true, user: newAdmin };
}

/**
 * อัปเดตชื่อ อีเมล และเปลี่ยนรหัสผ่านส่วนตัวของผู้ใช้งานปัจจุบัน
 */
export async function updateMyProfile(
  actorUsername: string,
  payload: { name?: string; email?: string; oldPwd?: string; newPwd?: string },
): Promise<{ success: boolean; message: string; user?: UserRecord }> {
  const existing = await findUserByUsername(actorUsername);
  if (!existing) {
    return { success: false, message: 'Pengguna tidak dijumpai' };
  }

  let nextHash = existing.passwordHash;
  if (payload.newPwd) {
    if (!payload.oldPwd || !(await verifyUserPassword(existing, payload.oldPwd))) {
      return { success: false, message: 'Kata laluan lama tidak tepat' };
    }
    nextHash = hashPassword(payload.newPwd);
  }

  const nextName = payload.name !== undefined ? payload.name.trim() : existing.name;
  const nextEmail = payload.email !== undefined ? payload.email.trim() : existing.email;

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    const idx = db.users.findIndex((u) => u.username === existing.username);
    if (idx === -1) return { success: false, message: 'Pengguna tidak dijumpai' };
    db.users[idx] = {
      ...db.users[idx],
      passwordHash: nextHash,
      name: nextName,
      email: nextEmail,
    };
    writeDatabase(db);
    await writeLog(existing.username, 'PROFILE_UPDATE', existing.level, 'Kemas kini profil dan kata laluan peribadi');
    return { success: true, message: 'Profil berjaya dikemas kini', user: db.users[idx] };
  }

  const { data, error } = await sb
    .from('users')
    .update({
      password_hash: nextHash,
      name: nextName,
      email: nextEmail,
    })
    .eq('username', existing.username)
    .select('*')
    .single();

  if (error) return { success: false, message: error.message };
  await writeLog(existing.username, 'PROFILE_UPDATE', existing.level, 'Kemas kini profil dan kata laluan peribadi');

  const fallback = DEFAULT_ROLE_PERMISSIONS[existing.role] || DEFAULT_ROLE_PERMISSIONS.Officer;
  return {
    success: true,
    message: 'Profil berjaya dikemas kini',
    user: mapUserRow(data, fallback),
  };
}

// ============================================================================
// 3. ACTIVITY LOGS & SECURITY NOTIFICATIONS
// ============================================================================

export async function writeLog(
  username: string,
  action: string,
  targetLevel: string,
  details: string,
): Promise<void> {
  const timestampLabel = new Date().toLocaleString('ms-MY');
  const sb = getSupabaseAdmin();

  if (!sb) {
    const db = readDatabase();
    const entry: ActivityLog = {
      timestamp: timestampLabel,
      username,
      action,
      level: targetLevel,
      details,
    };
    db.logs.push(entry);
    if (db.logs.length > 500) {
      db.logs = db.logs.slice(-500);
    }
    writeDatabase(db);

    const levelCfg = db.notificationConfigs[targetLevel];
    const centralCfg = db.notificationConfigs['Central'];
    void dispatchSecurityNotification({ username, action, targetLevel, details }, levelCfg, centralCfg);
    return;
  }

  const { error } = await sb.from('activity_logs').insert({
    timestamp_label: timestampLabel,
    username,
    action,
    level: targetLevel,
    details,
  });
  if (error) {
    console.error('Supabase writeLog error:', error.message);
  }

  const [levelCfg, centralCfg] = await Promise.all([
    getSystemNotificationConfig(targetLevel),
    getSystemNotificationConfig('Central'),
  ]);
  void dispatchSecurityNotification({ username, action, targetLevel, details }, levelCfg, centralCfg);
}

export async function getRecentLogs(filterUser?: PublicUser): Promise<ActivityLog[]> {
  const uName = filterUser?.username?.trim() || '';
  const uLevel = filterUser?.level || '';
  const uRole = filterUser?.role || '';
  const restrictToSelf = uRole !== 'Admin' && uLevel !== 'Central' && uName !== '';

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    const filtered: ActivityLog[] = [];
    for (let i = db.logs.length - 1; i >= 0; i--) {
      if (filtered.length >= 50) break;
      const log = db.logs[i];
      if (restrictToSelf && log.username !== uName) continue;
      filtered.push(log);
    }
    return filtered;
  }

  let query = sb
    .from('activity_logs')
    .select('*')
    .order('logged_at', { ascending: false })
    .limit(50);

  if (restrictToSelf) {
    query = query.eq('username', uName);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(mapActivityLogRow);
}

// ============================================================================
// 4. AREA HIERARCHY & SETTINGS DATA
// ============================================================================

function computeAreaHierarchy(
  areas: {
    provinces: ProvinceItem[];
    districts: DistrictItem[];
    subDistricts: SubDistrictItem[];
    villages: VillageItem[];
  },
  userLevel: AreaLevel,
  areaId: string,
) {
  const cleanAreaId = (areaId || '').trim();
  const allProvs = areas.provinces.map((p) => ({ id: p.id, name: p.name, parentId: '', no: '' }));
  const allDists = areas.districts.map((d) => ({ id: d.id, name: d.name, parentId: d.provId, no: '' }));
  const allSubs = areas.subDistricts.map((s) => ({ id: s.id, name: s.name, parentId: s.distId, no: '' }));
  const allVils = areas.villages.map((v) => ({ id: v.id, name: v.name, parentId: v.subDistId, no: v.no }));

  if (userLevel === 'Central') {
    return { provinces: allProvs, districts: allDists, subDistricts: allSubs, villages: allVils };
  }

  let allowedProvIds: string[] = [];
  let allowedDistIds: string[] = [];
  let allowedSubIds: string[] = [];

  if (userLevel === 'Province') {
    allowedProvIds = [cleanAreaId];
    allowedDistIds = allDists.filter((d) => d.parentId === cleanAreaId).map((d) => d.id);
    allowedSubIds = allSubs.filter((s) => allowedDistIds.includes(s.parentId)).map((s) => s.id);
  } else if (userLevel === 'District') {
    allowedDistIds = [cleanAreaId];
    allowedSubIds = allSubs.filter((s) => s.parentId === cleanAreaId).map((s) => s.id);
  } else if (userLevel === 'SubDistrict') {
    allowedSubIds = [cleanAreaId];
  }

  return {
    provinces: allProvs.filter((p) => allowedProvIds.includes(p.id)),
    districts: allDists.filter((d) => allowedDistIds.includes(d.id)),
    subDistricts: allSubs.filter((s) => allowedSubIds.includes(s.id)),
    villages: allVils.filter((v) => allowedSubIds.includes(v.parentId) || userLevel === 'Village'),
  };
}

export async function getAreaHierarchy(userLevel: AreaLevel, areaId: string) {
  const areas = await loadAllAreas();
  return computeAreaHierarchy(areas, userLevel, areaId);
}

export async function getAvailableSubdistricts(userLevel: AreaLevel, areaId: string): Promise<string[]> {
  const hierarchy = await getAreaHierarchy(userLevel, areaId);
  return hierarchy.subDistricts.map((s) => s.name);
}

/**
 * แปลง "Z (อำเภอ) ที่แอดมินเลือกบันทึก" ให้เป็นขอบเขตพื้นที่จริงที่ใช้กรอง/บันทึกข้อมูล
 * - Central และ Y (Province) เลือก Z ได้ — Y เลือกได้เฉพาะ Z ที่อยู่ในจังหวัดของตนเอง
 * - Z (District) เลือกได้เฉพาะ Z ของตนเอง
 * - ไม่ส่ง districtId มา = ใช้ขอบเขตเดิมของผู้ใช้ (พฤติกรรมเดิม)
 */
export async function resolveWorkScope(
  userLevel: AreaLevel,
  areaId: string,
  districtId?: string,
): Promise<{ level: AreaLevel; areaId: string }> {
  const dist = (districtId || '').trim();
  const own = (areaId || '').trim();
  if (!dist) return { level: userLevel, areaId: own };

  if (userLevel === 'District') {
    if (dist !== own) throw new Error('Tiada kebenaran untuk memilih daerah (Z) ini');
    return { level: 'District', areaId: dist };
  }
  if (userLevel !== 'Central' && userLevel !== 'Province') {
    throw new Error('Peringkat anda tidak boleh memilih daerah (Z)');
  }

  const areas = await loadAllAreas();
  const found = areas.districts.find((d) => d.id === dist);
  if (!found) throw new Error('Daerah (Z) tidak dijumpai');
  if (userLevel === 'Province' && found.provId !== own) {
    throw new Error('Daerah (Z) ini bukan di bawah Y anda');
  }
  return { level: 'District', areaId: dist };
}

export async function getSettingsData(userLevel: AreaLevel, areaId: string) {
  const cleanAreaId = (areaId || '').trim();
  const sb = getSupabaseAdmin();

  let allUsers: UserRecord[] = [];
  let tugasList: TugasItem[] = [];
  let areas: {
    provinces: ProvinceItem[];
    districts: DistrictItem[];
    subDistricts: SubDistrictItem[];
    villages: VillageItem[];
  };

  if (!sb) {
    const db = readDatabase();
    allUsers = db.users;
    tugasList = db.tugasList;
    areas = {
      provinces: db.provinces,
      districts: db.districts,
      subDistricts: db.subDistricts,
      villages: db.villages,
    };
  } else {
    const [loadedAreas, uRes, tRes] = await Promise.all([
      loadAllAreas(),
      sb.from('users').select('*').order('username'),
      sb.from('tugas_list').select('*').order('number'),
    ]);
    if (uRes.error) throw new Error(uRes.error.message);
    if (tRes.error) throw new Error(tRes.error.message);

    areas = loadedAreas;
    allUsers = (uRes.data || []).map((row) => {
      const role = String(row.role || 'Officer');
      return mapUserRow(row, DEFAULT_ROLE_PERMISSIONS[role] || DEFAULT_ROLE_PERMISSIONS.Officer);
    });
    tugasList = (tRes.data || []).map(mapTugasRow);
  }

  const users = allUsers
    .filter((u) => userLevel === 'Central' || u.areaId === cleanAreaId)
    .map((u) => ({
      username: u.username,
      name: u.name,
      email: u.email,
      role: u.role,
      level: u.level,
      areaId: u.areaId,
      menuPermissions:
        u.menuPermissions || DEFAULT_ROLE_PERMISSIONS[u.role] || DEFAULT_ROLE_PERMISSIONS.Viewer,
    }));

  const provinces = areas.provinces;
  const districts = areas.districts.filter(
    (d) =>
      userLevel === 'Central' ||
      (userLevel === 'Province' && d.provId === cleanAreaId) ||
      (userLevel === 'District' && d.id === cleanAreaId),
  );
  const distIds = districts.map((d) => d.id);

  const subDistricts = areas.subDistricts.filter(
    (sd) =>
      userLevel === 'Central' ||
      (userLevel === 'Province' && distIds.includes(sd.distId)) ||
      (userLevel === 'District' && sd.distId === cleanAreaId) ||
      (userLevel === 'SubDistrict' && sd.id === cleanAreaId),
  );
  const subIds = subDistricts.map((s) => s.id);

  const villages = areas.villages.filter(
    (v) =>
      userLevel === 'Central' ||
      ((userLevel === 'Province' || userLevel === 'District') && subIds.includes(v.subDistId)) ||
      (userLevel === 'SubDistrict' && v.subDistId === cleanAreaId),
  );

  return {
    provinces,
    districts,
    subDistricts,
    villages,
    users,
    tugasList,
  };
}

// ============================================================================
// 5. DASHBOARD SUMMARY
// ============================================================================

export async function getDashboardData(
  currentUser: PublicUser,
  filterOverride?: { level?: AreaLevel; areaId?: string },
  financeMonth = '',
) {
  const level: AreaLevel = filterOverride?.level || currentUser.level || 'Central';
  const areaId = (
    filterOverride?.areaId !== undefined ? filterOverride.areaId : currentUser.areaId || ''
  ).trim();
  const cleanMonth = normalizeMonth(financeMonth);

  const sb = getSupabaseAdmin();

  let areas: {
    provinces: ProvinceItem[];
    districts: DistrictItem[];
    subDistricts: SubDistrictItem[];
    villages: VillageItem[];
  };
  let population: PopulationRecord[] = [];
  let popGroups: PopGroup[] = [];
  let popGroupMembers: PopGroupMember[] = [];
  let financeTypes: FinanceType[] = [];
  let financeRecords: FinanceRecord[] = [];

  if (!sb) {
    const db = readDatabase();
    areas = {
      provinces: db.provinces,
      districts: db.districts,
      subDistricts: db.subDistricts,
      villages: db.villages,
    };
    population = db.population;
    popGroups = db.popGroups;
    popGroupMembers = db.popGroupMembers;
    financeTypes = db.financeTypes;
    financeRecords = db.financeRecords;
  } else {
    const [loadedAreas, popRes, grpRes, memRes, ftRes, frRes] = await Promise.all([
      loadAllAreas(),
      sb.from('population').select('*'),
      sb.from('pop_groups').select('*'),
      sb.from('pop_group_members').select('*'),
      sb.from('finance_types').select('*'),
      sb.from('finance_records').select('*'),
    ]);
    if (popRes.error) throw new Error(popRes.error.message);
    if (grpRes.error) throw new Error(grpRes.error.message);
    if (memRes.error) throw new Error(memRes.error.message);
    if (ftRes.error) throw new Error(ftRes.error.message);
    if (frRes.error) throw new Error(frRes.error.message);

    areas = loadedAreas;
    population = (popRes.data || []).map(mapPopulationRow);
    popGroups = (grpRes.data || []).map(mapPopGroupRow);
    popGroupMembers = (memRes.data || []).map(mapPopGroupMemberRow);
    financeTypes = (ftRes.data || []).map(mapFinanceTypeRow);
    financeRecords = (frRes.data || []).map(mapFinanceRecordRow);
  }

  const hierarchy = computeAreaHierarchy(areas, level, areaId);
  const stats = {
    totalProvinces: level === 'Central' ? areas.provinces.length : 0,
    totalDistricts: level === 'Central' ? areas.districts.length : hierarchy.districts.length,
    totalSubDistricts:
      level === 'Central' ? areas.subDistricts.length : hierarchy.subDistricts.length,
    totalVillages: level === 'Central' ? areas.villages.length : hierarchy.villages.length,
    totalPopGroups: 0,
  };

  let visibleCards: string[] = ['popGroup'];
  if (level === 'Central') visibleCards = ['province', 'district', 'subdistrict', 'village', 'popGroup'];
  else if (level === 'Province') visibleCards = ['district', 'subdistrict', 'village', 'popGroup'];
  else if (level === 'District') visibleCards = ['subdistrict', 'village', 'popGroup'];
  else if (level === 'SubDistrict') visibleCards = ['village', 'popGroup'];

  const provMap = new Map(areas.provinces.map((p) => [p.id, p.name]));
  const distMap = new Map(areas.districts.map((d) => [d.id, d]));
  const subByName = new Map(
    areas.subDistricts.map((s) => {
      const dist = distMap.get(s.distId);
      return [
        s.name,
        { id: s.id, name: s.name, distId: s.distId, provId: dist?.provId || '' },
      ];
    }),
  );

  const popByDistrict: Record<string, number> = {};
  const popBySubDistrict: Record<string, number> = {};
  let totalPop = 0;

  for (const person of population) {
    const sdInfo = subByName.get(person.subdistrict);
    let isVisible = level === 'Central';
    if (!isVisible && sdInfo) {
      if (level === 'Province' && sdInfo.provId === areaId) isVisible = true;
      else if (level === 'District' && sdInfo.distId === areaId) isVisible = true;
      else if (level === 'SubDistrict' && sdInfo.id === areaId) isVisible = true;
      else if (level === 'Village') isVisible = true;
    }

    if (isVisible) {
      totalPop += 1;
      if (sdInfo?.distId) popByDistrict[sdInfo.distId] = (popByDistrict[sdInfo.distId] || 0) + 1;
      if (sdInfo?.id) popBySubDistrict[sdInfo.id] = (popBySubDistrict[sdInfo.id] || 0) + 1;
    }
  }

  const byDistrict =
    level === 'Central' || level === 'Province'
      ? Object.entries(popByDistrict).map(([dId, count]) => ({
          name: distMap.get(dId)?.name || dId,
          count,
        }))
      : [];

  const subById = new Map(areas.subDistricts.map((s) => [s.id, s]));
  const bySubDistrict =
    level === 'Central' || level === 'Province' || level === 'District'
      ? Object.entries(popBySubDistrict).map(([sId, count]) => ({
          name: subById.get(sId)?.name || sId,
          count,
        }))
      : [];

  let chartTitle = 'Proporsi Penduduk Berdasarkan Wilayah';
  const chartLabels: string[] = [];
  const chartValues: number[] = [];

  if (level === 'Central') {
    chartTitle = 'Proporsi Penduduk Mengikut Daerah (Z)';
    for (const [dId, count] of Object.entries(popByDistrict)) {
      const dist = distMap.get(dId);
      const pName = dist ? provMap.get(dist.provId) || dist.provId : '';
      chartLabels.push(`${dist?.name || dId} (${pName})`);
      chartValues.push(count);
    }
  } else if (level === 'Province' || level === 'District') {
    chartTitle = 'Proporsi Penduduk Mengikut Mukim (R)';
    for (const [sId, count] of Object.entries(popBySubDistrict)) {
      const sd = subById.get(sId);
      chartLabels.push(sd?.name || sId);
      chartValues.push(count);
    }
  } else {
    chartLabels.push('Jumlah Penduduk');
    chartValues.push(totalPop);
  }

  // --- สรุปกลุ่มเป้าหมาย ---
  const visibleGroups = filterPopGroupsList(popGroups, areas.districts, level, areaId);
  stats.totalPopGroups = visibleGroups.length;
  const memberCountMap = new Map<string, number>();
  for (const m of popGroupMembers) {
    memberCountMap.set(m.groupId, (memberCountMap.get(m.groupId) || 0) + 1);
  }
  const popGroupsSummary = visibleGroups.map((g) => ({
    id: g.id,
    name: g.name,
    count: memberCountMap.get(g.id) || 0,
    scope: g.village ? 'KP' : g.subdistrict ? 'R' : g.district ? 'Z' : g.province ? 'Y' : 'Pusat',
  }));

  // --- สรุปการเงิน ---
  const allowedSubdistricts = hierarchy.subDistricts.map((s) => s.name);
  const typeMap = new Map(financeTypes.map((t) => [t.id, t]));
  const typeByName = new Map(financeTypes.map((t) => [t.name, t]));
  const typeSumMap: Record<string, { budget: number; expense: number }> = {};
  for (const t of financeTypes) {
    typeSumMap[t.name] = { budget: 0, expense: 0 };
  }

  const incomeRows: Array<{
    year: string;
    month: string;
    type: string;
    subdist: string;
    distId: string;
    provId: string;
    amount: number;
  }> = [];
  const compMap: Record<
    string,
    { month: string; subdist: string; distId: string; provId: string; budget: number; expense: number }
  > = {};

  // ยอดที่บันทึกในระดับ Y / Z (อ่านทีละ 1000 แถว)
  let memberRows: Array<Record<string, unknown>> = [];
  if (!sb) {
    memberRows = (readDatabase().financeMemberRecords || []) as unknown as Array<Record<string, unknown>>;
  } else {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb
        .from('finance_member_records')
        .select('*')
        .in('area_level', ['Province', 'District'])
        .order('year').order('month').order('type').order('area_level').order('area_id').order('person_key')
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      memberRows.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
  }

  for (const rec of [...financeRecords, ...ownLevelFinanceRecords(memberRows, areas.districts)]) {
    const own = 'own' in rec ? rec.own : undefined;
    if (own) {
      const visible =
        level === 'Central' ||
        (level === 'Province' && own.provId === areaId) ||
        (level === 'District' && own.distId === areaId);
      if (!visible) continue;
    } else if (level !== 'Central' && !allowedSubdistricts.includes(rec.subdistrict)) continue;
    const month = normalizeMonth(rec.month);
    const tObj = typeMap.get(rec.type) || typeByName.get(rec.type);
    const typeName = tObj?.name || rec.type;
    const colsCount = tObj?.colsCount || 1;

    const val1 = Number(rec.val1) || 0;
    const val2 = Number(rec.val2) || 0;
    // ระบบบันทึกเฉพาะรายรับ: ไม่มีรายจ่าย
    const budgetAdd = colsCount === 2 ? val1 + val2 : val1;
    const expenseAdd = 0;

    const sdInfo = own || subByName.get(rec.subdistrict);
    if (month && rec.subdistrict) {
      incomeRows.push({
        year: String(rec.year || ''),
        month,
        type: typeName,
        subdist: rec.subdistrict,
        distId: sdInfo?.distId || '',
        provId: sdInfo?.provId || '',
        amount: budgetAdd,
      });
      const key = `${month}_${rec.subdistrict}_${sdInfo?.distId || ''}`;
      if (!compMap[key]) {
        compMap[key] = {
          month,
          subdist: rec.subdistrict,
          distId: sdInfo?.distId || '',
          provId: sdInfo?.provId || '',
          budget: 0,
          expense: 0,
        };
      }
      compMap[key].budget += budgetAdd;
      compMap[key].expense += expenseAdd;
    }

    if (cleanMonth && month !== cleanMonth) continue;
    if (!typeSumMap[typeName]) typeSumMap[typeName] = { budget: 0, expense: 0 };
    typeSumMap[typeName].budget += budgetAdd;
    typeSumMap[typeName].expense += expenseAdd;
  }

  let totalBudget = 0;
  let totalExpense = 0;
  const byType = Object.entries(typeSumMap).map(([typeName, vals]) => {
    totalBudget += vals.budget;
    totalExpense += vals.expense;
    return {
      typeName,
      budget: vals.budget,
      expense: vals.expense,
      balance: vals.budget - vals.expense,
    };
  });

  const provNames: Record<string, string> = {};
  areas.provinces.forEach((p) => {
    provNames[p.id] = p.name;
  });
  const distNames: Record<string, string> = {};
  areas.districts.forEach((d) => {
    distNames[d.id] = d.name;
  });

  const activities = await getRecentLogs(currentUser);
  const notifications: Array<{ id: string; text: string; type: 'warning' | 'info' | 'success' }> = [];
  const lastLogin = activities.find((a) => a.action === 'LOGIN_SUCCESS');
  if (lastLogin) {
    notifications.push({
      id: `login_${lastLogin.username}_${lastLogin.timestamp.replace(/\D/g, '')}`,
      text: `Log Masuk: ${lastLogin.username} (${lastLogin.level}) pada ${lastLogin.timestamp}`,
      type: 'warning',
    });
  }
  const lastAction = activities.find(
    (a) => a.action !== 'LOGIN_SUCCESS' && a.action !== 'LOGIN_FAILED',
  );
  if (lastAction) {
    notifications.push({
      id: `act_${lastAction.username}_${lastAction.timestamp.replace(/\D/g, '')}`,
      text: `Aktiviti: ${lastAction.username} — ${lastAction.details} (${lastAction.timestamp})`,
      type: 'info',
    });
  }

  return {
    ...stats,
    visibleCards,
    notifications,
    activities,
    popSummary: {
      total: totalPop,
      byDistrict,
      bySubDistrict,
      chartTitle,
      chartLabels,
      chartValues,
    },
    popGroupsSummary,
    financeSummary: {
      totalBudget,
      totalExpense,
      netBalance: totalBudget - totalExpense,
      byType,
      comparisonData: Object.values(compMap),
      areaDict: { provNames, distNames },
      incomeRows,
    },
    chartData: {
      labels: chartLabels.length > 0 ? chartLabels : ['Tiada Data'],
      values: chartValues.length > 0 ? chartValues : [0],
      title: chartTitle,
    },
  };
}

// ============================================================================
// 6. POPULATION CRUD
// ============================================================================

export async function getPopProfiles(userLevel: AreaLevel, areaId: string): Promise<PopulationRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    if (userLevel === 'Central') return db.population;
    const allowedSubdistricts = await getAvailableSubdistricts(userLevel, areaId);
    return db.population.filter((p) => allowedSubdistricts.includes(p.subdistrict));
  }

  let query = sb.from('population').select('*').order('created_at', { ascending: false });
  if (userLevel !== 'Central') {
    const allowedSubdistricts = await getAvailableSubdistricts(userLevel, areaId);
    if (allowedSubdistricts.length === 0) return [];
    query = query.in('subdistrict', allowedSubdistricts);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(mapPopulationRow);
}

export async function savePopProfile(
  data: Partial<PopulationRecord>,
  recorder: string,
  level: AreaLevel,
  userAreaId?: string,
  districtId?: string,
): Promise<string> {
  // ตรวจว่า R ทุกรายการที่บันทึก อยู่ใน Z ที่เลือก (หรือในขอบเขตของผู้ใช้เอง)
  if (userAreaId !== undefined) {
    const scope = await resolveWorkScope(level, userAreaId, districtId);
    if (scope.level !== 'Central') {
      const allowed = await getAvailableSubdistricts(scope.level, scope.areaId);
      const bad = items.find((it) => !allowed.includes(it.subdistrict));
      if (bad) {
        throw new Error(`R "${bad.subdistrict}" tidak berada dalam kawasan yang dipilih`);
      }
    }
  }
  const sb = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  if (!sb) {
    const db = readDatabase();
    if (data.uuid) {
      const idx = db.population.findIndex((p) => p.uuid === data.uuid);
      if (idx !== -1) {
        db.population[idx] = {
          ...db.population[idx],
          idCard: data.idCard ?? db.population[idx].idCard,
          fullName: data.fullName ?? db.population[idx].fullName,
          dob: data.dob ?? db.population[idx].dob,
          subdistrict: data.subdistrict ?? db.population[idx].subdistrict,
          gender: data.gender ?? db.population[idx].gender,
          nationality: data.nationality ?? db.population[idx].nationality,
          marital: data.marital ?? db.population[idx].marital,
          address: data.address ?? db.population[idx].address,
          job: data.job ?? db.population[idx].job,
          children: Number(data.children ?? db.population[idx].children) || 0,
          status: data.status ?? db.population[idx].status,
          updatedAt: nowIso,
        };
        writeDatabase(db);
        await writeLog(recorder, 'POPULATION_EDIT', level, `Kemaskini data ${db.population[idx].fullName}`);
        return 'Kemaskini berjaya disimpan';
      }
    }

    const newRecord: PopulationRecord = {
      uuid: crypto.randomUUID(),
      idCard: (data.idCard || '').trim(),
      fullName: (data.fullName || '').trim(),
      dob: (data.dob || '').trim(),
      subdistrict: (data.subdistrict || '').trim(),
      gender: data.gender || 'Lelaki',
      nationality: data.nationality || 'Tidak sk.',
      marital: data.marital || 'Belum',
      address: data.address || '',
      job: data.job || '',
      children: Number(data.children) || 0,
      status: data.status || 'Ahli Biasa',
      createdAt: nowIso,
      updatedAt: nowIso,
      recorder,
      level,
    };
    db.population.push(newRecord);
    writeDatabase(db);
    await writeLog(recorder, 'POPULATION_ADD', level, `Daftar penduduk baru: ${newRecord.fullName}`);
    return 'Pendaftaran berjaya disimpan';
  }

  // Resolve sub_dist_id cleanly when subdistrict name is provided
  let subDistId: string | null | undefined;
  if (data.subdistrict !== undefined) {
    const cleanSub = data.subdistrict.trim();
    if (cleanSub) {
      const { data: sdRow } = await sb
        .from('sub_districts')
        .select('id')
        .eq('name', cleanSub)
        .maybeSingle();
      subDistId = sdRow?.id ? String(sdRow.id) : null;
    } else {
      subDistId = null;
    }
  }

  if (data.uuid) {
    const { data: existing, error: fetchErr } = await sb
      .from('population')
      .select('*')
      .eq('uuid', data.uuid)
      .maybeSingle();
    if (fetchErr) throw new Error(fetchErr.message);

    if (existing) {
      const cleanDob = data.dob !== undefined ? data.dob.trim() : existing.dob;
      const updatedName = data.fullName !== undefined ? data.fullName.trim() : String(existing.full_name);
      const { error: updErr } = await sb
        .from('population')
        .update({
          id_card: data.idCard !== undefined ? data.idCard.trim() : existing.id_card,
          full_name: updatedName,
          dob: cleanDob ? String(cleanDob).slice(0, 10) : null,
          subdistrict: data.subdistrict !== undefined ? data.subdistrict.trim() : existing.subdistrict,
          sub_dist_id: subDistId !== undefined ? subDistId : existing.sub_dist_id,
          gender: data.gender ?? existing.gender,
          nationality: data.nationality ?? existing.nationality,
          marital: data.marital ?? existing.marital,
          address: data.address ?? existing.address,
          job: data.job ?? existing.job,
          children: Number(data.children ?? existing.children) || 0,
          status: data.status ?? existing.status,
        })
        .eq('uuid', data.uuid);
      if (updErr) throw new Error(updErr.message);

      await writeLog(recorder, 'POPULATION_EDIT', level, `Kemaskini data ${updatedName}`);
      return 'Kemaskini berjaya disimpan';
    }
  }

  const fullName = (data.fullName || '').trim();
  const cleanDob = (data.dob || '').trim();
  const { error: insErr } = await sb.from('population').insert({
    uuid: crypto.randomUUID(),
    id_card: (data.idCard || '').trim(),
    full_name: fullName,
    dob: cleanDob || null,
    subdistrict: (data.subdistrict || '').trim(),
    sub_dist_id: subDistId ?? null,
    gender: data.gender || 'Lelaki',
    nationality: data.nationality || 'Tidak sk.',
    marital: data.marital || 'Belum',
    address: data.address || '',
    job: data.job || '',
    children: Number(data.children) || 0,
    status: data.status || 'Ahli Biasa',
    recorder,
    level,
  });
  if (insErr) throw new Error(insErr.message);

  await writeLog(recorder, 'POPULATION_ADD', level, `Daftar penduduk baru: ${fullName}`);
  return 'Pendaftaran berjaya disimpan';
}

export async function deletePopProfile(uuid: string, actor: string, level: AreaLevel): Promise<string> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    const target = db.population.find((p) => p.uuid === uuid);
    if (!target) throw new Error('Data penduduk tidak dijumpai');
    db.population = db.population.filter((p) => p.uuid !== uuid);
    db.popGroupMembers = db.popGroupMembers.filter((m) => m.memberUuid !== uuid);
    writeDatabase(db);
    await writeLog(actor, 'POPULATION_DELETE', level, `Padam data penduduk: ${target.fullName}`);
    return `Data ${target.fullName} berjaya dipadam`;
  }

  const { data: target, error: findErr } = await sb
    .from('population')
    .select('uuid, full_name')
    .eq('uuid', uuid)
    .maybeSingle();
  if (findErr) throw new Error(findErr.message);
  if (!target) throw new Error('Data penduduk tidak dijumpai');

  const { error: delErr } = await sb.from('population').delete().eq('uuid', uuid);
  if (delErr) throw new Error(delErr.message);

  await writeLog(actor, 'POPULATION_DELETE', level, `Padam data penduduk: ${target.full_name}`);
  return `Data ${target.full_name} berjaya dipadam`;
}

// ============================================================================
// 7. POPULATION GROUPS & MEMBERS
// ============================================================================

function filterPopGroupsList(
  groups: PopGroup[],
  districts: DistrictItem[],
  userLevel: AreaLevel,
  areaId: string,
): PopGroup[] {
  if (userLevel === 'Central') return groups;

  const cleanAreaId = (areaId || '').trim();
  const userDist = districts.find((d) => d.id === cleanAreaId);
  const myProvId = userDist?.provId || '';

  return groups.filter((g) => {
    if (userLevel === 'Province') return g.province === '' || g.province === cleanAreaId;
    if (userLevel === 'District') {
      return g.province === '' || g.district === cleanAreaId || (g.district === '' && g.province === myProvId);
    }
    if (userLevel === 'SubDistrict') return g.province === '' || g.subdistrict === cleanAreaId;
    if (userLevel === 'Village') return g.province === '' || g.village === cleanAreaId;
    return false;
  });
}

export async function getPopGroups(userLevel: AreaLevel, areaId: string): Promise<PopGroup[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return filterPopGroupsList(db.popGroups, db.districts, userLevel, areaId);
  }

  const [grpRes, distRes] = await Promise.all([
    sb.from('pop_groups').select('*').order('created_at', { ascending: false }),
    sb.from('districts').select('*'),
  ]);
  if (grpRes.error) throw new Error(grpRes.error.message);
  if (distRes.error) throw new Error(distRes.error.message);

  return filterPopGroupsList(
    (grpRes.data || []).map(mapPopGroupRow),
    (distRes.data || []).map(mapDistrictRow),
    userLevel,
    areaId,
  );
}

export async function managePopGroup(
  action: 'add' | 'edit' | 'delete',
  data: Partial<PopGroup> & { id?: string },
  actor: string,
  level: AreaLevel,
): Promise<string> {
  const sb = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  if (!sb) {
    const db = readDatabase();
    if (action === 'add') {
      const newGroup: PopGroup = {
        id: `G${Date.now()}`,
        name: (data.name || '').trim(),
        description: (data.description || '').trim(),
        createdBy: actor,
        createdAt: nowIso,
        province: data.province || '',
        district: data.district || '',
        subdistrict: data.subdistrict || '',
        village: data.village || '',
      };
      db.popGroups.push(newGroup);
      writeDatabase(db);
      await writeLog(actor, 'GROUP_ADD', level, `Buat kelompok baru: ${newGroup.name}`);
      return 'Kelompok baru berjaya dicipta';
    }

    if (action === 'edit') {
      const idx = db.popGroups.findIndex((g) => g.id === data.id);
      if (idx === -1) throw new Error('Kelompok yang hendak disunting tidak dijumpai');
      db.popGroups[idx] = {
        ...db.popGroups[idx],
        name: data.name !== undefined ? data.name.trim() : db.popGroups[idx].name,
        description: data.description !== undefined ? data.description.trim() : db.popGroups[idx].description,
        province: data.province !== undefined ? data.province : db.popGroups[idx].province,
        district: data.district !== undefined ? data.district : db.popGroups[idx].district,
        subdistrict: data.subdistrict !== undefined ? data.subdistrict : db.popGroups[idx].subdistrict,
        village: data.village !== undefined ? data.village : db.popGroups[idx].village,
      };
      writeDatabase(db);
      await writeLog(actor, 'GROUP_EDIT', level, `Sunting kelompok: ${db.popGroups[idx].name}`);
      return 'Perubahan kelompok berjaya disimpan';
    }

    if (action === 'delete') {
      const target = db.popGroups.find((g) => g.id === data.id);
      if (!target) throw new Error('Kelompok yang hendak dipadam tidak dijumpai');
      db.popGroups = db.popGroups.filter((g) => g.id !== data.id);
      db.popGroupMembers = db.popGroupMembers.filter((m) => m.groupId !== data.id);
      writeDatabase(db);
      await writeLog(actor, 'GROUP_DELETE', level, `Padam kelompok: ${target.name}`);
      return 'Kelompok berjaya dipadam';
    }

    throw new Error('Tindakan tidak sah');
  }

  if (action === 'add') {
    const newName = (data.name || '').trim();
    const { error } = await sb.from('pop_groups').insert({
      id: `G${Date.now()}`,
      name: newName,
      description: (data.description || '').trim(),
      created_by: actor,
      province: data.province || '',
      district: data.district || '',
      subdistrict: data.subdistrict || '',
      village: data.village || '',
    });
    if (error) throw new Error(error.message);
    await writeLog(actor, 'GROUP_ADD', level, `Buat kelompok baru: ${newName}`);
    return 'Kelompok baru berjaya dicipta';
  }

  if (action === 'edit') {
    if (!data.id) throw new Error('Kelompok yang hendak disunting tidak dijumpai');
    const { data: existing, error: findErr } = await sb
      .from('pop_groups')
      .select('*')
      .eq('id', data.id)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!existing) throw new Error('Kelompok yang hendak disunting tidak dijumpai');

    const nextName = data.name !== undefined ? data.name.trim() : String(existing.name);
    const { error: updErr } = await sb
      .from('pop_groups')
      .update({
        name: nextName,
        description: data.description !== undefined ? data.description.trim() : existing.description,
        province: data.province !== undefined ? data.province : existing.province,
        district: data.district !== undefined ? data.district : existing.district,
        subdistrict: data.subdistrict !== undefined ? data.subdistrict : existing.subdistrict,
        village: data.village !== undefined ? data.village : existing.village,
      })
      .eq('id', data.id);
    if (updErr) throw new Error(updErr.message);

    await writeLog(actor, 'GROUP_EDIT', level, `Sunting kelompok: ${nextName}`);
    return 'Perubahan kelompok berjaya disimpan';
  }

  if (action === 'delete') {
    if (!data.id) throw new Error('Kelompok yang hendak dipadam tidak dijumpai');
    const { data: target, error: findErr } = await sb
      .from('pop_groups')
      .select('id, name')
      .eq('id', data.id)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!target) throw new Error('Kelompok yang hendak dipadam tidak dijumpai');

    const { error: delErr } = await sb.from('pop_groups').delete().eq('id', data.id);
    if (delErr) throw new Error(delErr.message);

    await writeLog(actor, 'GROUP_DELETE', level, `Padam kelompok: ${target.name}`);
    return 'Kelompok berjaya dipadam';
  }

  throw new Error('Tindakan tidak sah');
}

export async function getGroupMembers(groupId: string) {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    const uuids = new Set(
      db.popGroupMembers.filter((m) => m.groupId === groupId).map((m) => m.memberUuid),
    );
    return db.population
      .filter((p) => uuids.has(p.uuid))
      .map((p) => ({
        uuid: p.uuid,
        name: p.fullName,
        idCard: p.idCard,
        subdistrict: p.subdistrict,
      }));
  }

  const { data: memRows, error: memErr } = await sb
    .from('pop_group_members')
    .select('member_uuid')
    .eq('group_id', groupId);
  if (memErr) throw new Error(memErr.message);

  const memberUuids = (memRows || []).map((m) => String(m.member_uuid));
  if (memberUuids.length === 0) return [];

  const { data: popRows, error: popErr } = await sb
    .from('population')
    .select('uuid, full_name, id_card, subdistrict')
    .in('uuid', memberUuids);
  if (popErr) throw new Error(popErr.message);

  return (popRows || []).map((p) => ({
    uuid: String(p.uuid),
    name: String(p.full_name || ''),
    idCard: String(p.id_card || ''),
    subdistrict: String(p.subdistrict || ''),
  }));
}

export async function addMemberToGroup(
  groupId: string,
  uuid: string,
  actor: string,
  level: AreaLevel,
): Promise<string> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    const exists = db.popGroupMembers.some((m) => m.groupId === groupId && m.memberUuid === uuid);
    if (exists) throw new Error('Individu ini sudah berada dalam kelompok');
    db.popGroupMembers.push({ groupId, memberUuid: uuid, addedAt: new Date().toISOString() });
    writeDatabase(db);
    await writeLog(actor, 'GROUP_MEMBER_ADD', level, `Tambah ahli (${uuid}) ke kelompok ${groupId}`);
    return 'Ahli berjaya ditambah ke kelompok';
  }

  const { data: existing, error: chkErr } = await sb
    .from('pop_group_members')
    .select('group_id')
    .eq('group_id', groupId)
    .eq('member_uuid', uuid)
    .maybeSingle();
  if (chkErr) throw new Error(chkErr.message);
  if (existing) throw new Error('Individu ini sudah berada dalam kelompok');

  const { error: insErr } = await sb.from('pop_group_members').insert({
    group_id: groupId,
    member_uuid: uuid,
  });
  if (insErr) throw new Error(insErr.message);

  await writeLog(actor, 'GROUP_MEMBER_ADD', level, `Tambah ahli (${uuid}) ke kelompok ${groupId}`);
  return 'Ahli berjaya ditambah ke kelompok';
}

export async function removeMemberFromGroup(
  groupId: string,
  uuid: string,
  actor: string,
  level: AreaLevel,
): Promise<string> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    const before = db.popGroupMembers.length;
    db.popGroupMembers = db.popGroupMembers.filter(
      (m) => !(m.groupId === groupId && m.memberUuid === uuid),
    );
    if (db.popGroupMembers.length === before) throw new Error('Ahli tidak dijumpai dalam kelompok ini');
    writeDatabase(db);
    await writeLog(actor, 'GROUP_MEMBER_REMOVE', level, `Keluarkan ahli (${uuid}) dari kelompok ${groupId}`);
    return 'Ahli dikeluarkan daripada kelompok';
  }

  const { data: deleted, error } = await sb
    .from('pop_group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('member_uuid', uuid)
    .select('member_uuid');
  if (error) throw new Error(error.message);
  if (!deleted || deleted.length === 0) throw new Error('Ahli tidak dijumpai dalam kelompok ini');

  await writeLog(actor, 'GROUP_MEMBER_REMOVE', level, `Keluarkan ahli (${uuid}) dari kelompok ${groupId}`);
  return 'Ahli dikeluarkan daripada kelompok';
}

// ============================================================================
// 8. FINANCE & REPORTS
// ============================================================================

export async function getFinanceYears(): Promise<FinanceYear[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return [...db.financeYears].sort((a, b) => b.year - a.year);
  }
  const { data, error } = await sb
    .from('finance_years')
    .select('*')
    .order('year', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(mapFinanceYearRow);
}

export async function getFinanceTypes(): Promise<FinanceType[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return db.financeTypes;
  }
  const { data, error } = await sb.from('finance_types').select('*').order('id');
  if (error) throw new Error(error.message);
  return (data || []).map(mapFinanceTypeRow);
}

export async function getFinanceRecords(
  year: string,
  month: string,
  type: string,
  userLevelRaw: AreaLevel,
  areaIdRaw: string,
  districtId?: string,
): Promise<Record<string, { val1: number; val2: number }>> {
  // ถ้าแอดมิน Y/Central เลือก Z ให้ดึงเฉพาะ R ที่อยู่ใน Z นั้น
  const { level: userLevel, areaId } = await resolveWorkScope(userLevelRaw, areaIdRaw, districtId);
  const allowedSubdistricts = await getAvailableSubdistricts(userLevel, areaId);
  const cleanMonth = normalizeMonth(month);
  const result: Record<string, { val1: number; val2: number }> = {};

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    for (const r of db.financeRecords) {
      if (userLevel !== 'Central' && !allowedSubdistricts.includes(r.subdistrict)) continue;
      if (
        r.year.toString() === year.toString() &&
        normalizeMonth(r.month) === cleanMonth &&
        r.type === type
      ) {
        result[r.subdistrict] = { val1: r.val1, val2: r.val2 };
      }
    }
    return result;
  }

  let query = sb
    .from('finance_records')
    .select('*')
    .eq('year', String(year))
    .eq('month', cleanMonth)
    .eq('type', type);

  if (userLevel !== 'Central') {
    if (allowedSubdistricts.length === 0) return result;
    query = query.in('subdistrict', allowedSubdistricts);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  for (const row of data || []) {
    const mapped = mapFinanceRecordRow(row);
    result[mapped.subdistrict] = { val1: mapped.val1, val2: mapped.val2 };
  }
  return result;
}

export async function saveFinanceRecordsBatch(
  items: Array<{ year: string; month: string; type: string; subdistrict: string; val1: number; val2: number }>,
  recorder: string,
  level: AreaLevel,
): Promise<string> {
  const sb = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  if (!sb) {
    const db = readDatabase();
    for (const item of items) {
      const cleanMonth = normalizeMonth(item.month);
      const val1 = Number(item.val1) || 0;
      const val2 = Number(item.val2) || 0;
      const existingIdx = db.financeRecords.findIndex(
        (r) =>
          r.year === String(item.year) &&
          normalizeMonth(r.month) === cleanMonth &&
          r.type === item.type &&
          r.subdistrict === item.subdistrict,
      );

      if (existingIdx !== -1) {
        db.financeRecords[existingIdx] = {
          ...db.financeRecords[existingIdx],
          val1,
          val2,
          updatedBy: recorder,
          updatedAt: nowIso,
        };
      } else {
        const newRec: FinanceRecord = {
          recordId: `FR${Date.now()}${Math.floor(Math.random() * 1000)}`,
          year: String(item.year),
          month: cleanMonth,
          type: item.type,
          subdistrict: item.subdistrict,
          val1,
          val2,
          updatedBy: recorder,
          updatedAt: nowIso,
        };
        db.financeRecords.push(newRec);
      }
    }

    writeDatabase(db);
    await writeLog(recorder, 'FINANCE_SAVE', level, `Simpan ${items.length} rekod kewangan`);
    return `Berjaya menyimpan ${items.length} item`;
  }

  for (const item of items) {
    const cleanYear = String(item.year);
    const cleanMonth = normalizeMonth(item.month);
    const val1 = Number(item.val1) || 0;
    const val2 = Number(item.val2) || 0;

    const { data: existing, error: findErr } = await sb
      .from('finance_records')
      .select('record_id')
      .eq('year', cleanYear)
      .eq('month', cleanMonth)
      .eq('type', item.type)
      .eq('subdistrict', item.subdistrict)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);

    if (existing?.record_id) {
      const { error: updErr } = await sb
        .from('finance_records')
        .update({
          val1,
          val2,
          updated_by: recorder,
        })
        .eq('record_id', existing.record_id);
      if (updErr) throw new Error(updErr.message);
    } else {
      const { error: insErr } = await sb.from('finance_records').insert({
        record_id: `FR${Date.now()}${Math.floor(Math.random() * 1000)}`,
        year: cleanYear,
        month: cleanMonth,
        type: item.type,
        subdistrict: item.subdistrict,
        val1,
        val2,
        updated_by: recorder,
      });
      if (insErr) throw new Error(insErr.message);
    }
  }

  await writeLog(recorder, 'FINANCE_SAVE', level, `Simpan ${items.length} rekod kewangan`);
  return `Berjaya menyimpan ${items.length} item`;
}

export async function getFinanceDataForReport(userLevel: AreaLevel, areaId: string) {
  const allowedSubdistricts = await getAvailableSubdistricts(userLevel, areaId);
  const sb = getSupabaseAdmin();

  let financeTypes: FinanceType[] = [];
  let financeRecords: FinanceRecord[] = [];

  if (!sb) {
    const db = readDatabase();
    financeTypes = db.financeTypes;
    financeRecords = db.financeRecords;
  } else {
    const [ftRes, frRes] = await Promise.all([
      sb.from('finance_types').select('*'),
      sb.from('finance_records').select('*'),
    ]);
    if (ftRes.error) throw new Error(ftRes.error.message);
    if (frRes.error) throw new Error(frRes.error.message);
    financeTypes = (ftRes.data || []).map(mapFinanceTypeRow);
    financeRecords = (frRes.data || []).map(mapFinanceRecordRow);
  }

  const typeById = new Map(financeTypes.map((t) => [t.id, t]));
  const typeByName = new Map(financeTypes.map((t) => [t.name, t]));

  const rows: Array<{
    date: string;
    category: 'Pendapatan';
    amount: number;
    subdistrict: string;
    description: string;
  }> = [];

  for (const r of financeRecords) {
    if (userLevel !== 'Central' && !allowedSubdistricts.includes(r.subdistrict)) continue;
    const tObj = typeById.get(r.type) || typeByName.get(r.type);
    const typeName = tObj?.name || r.type;
    const colsCount = tObj?.colsCount || 1;
    const val1 = Number(r.val1) || 0;
    const val2 = Number(r.val2) || 0;

    if (colsCount === 2) {
      if (val1 > 0 || val2 > 0) {
        rows.push({
          date: r.updatedAt,
          category: 'Pendapatan',
          amount: val1 + val2,
          subdistrict: r.subdistrict,
          description: `${typeName} (${r.subdistrict})`,
        });
      }
    } else {
      if (val1 > 0) {
        rows.push({
          date: r.updatedAt,
          category: 'Pendapatan',
          amount: val1,
          subdistrict: r.subdistrict,
          description: `${typeName} (${r.subdistrict})`,
        });
      }
    }
  }

  rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return rows;
}

export async function getKaderReportData(
  userLevel: AreaLevel,
  areaId: string,
  periodType: 'yearly' | 'monthly',
  periodValue: string,
): Promise<PopulationRecord[]> {
  const profiles = await getPopProfiles(userLevel, areaId);
  return profiles.filter((p) => {
    if (!p.createdAt) return false;
    const d = new Date(p.createdAt);
    if (Number.isNaN(d.getTime())) return false;
    if (periodType === 'yearly') {
      return d.getFullYear().toString() === periodValue.toString();
    }
    if (periodType === 'monthly') {
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return ym === periodValue;
    }
    return true;
  });
}

// ============================================================================
// 9. SETTINGS CRUD (USERS, AREAS, PERMISSIONS, BUDGET YEARS/TYPES, TUGAS, NOTIFICATIONS)
// ============================================================================

export async function saveUser(
  payload: {
    action: 'add' | 'edit' | 'delete';
    username: string;
    password?: string;
    name?: string;
    email?: string;
    role?: string;
    level?: AreaLevel;
    areaId?: string;
    require2FA?: boolean;
    menuPermissions?: MenuPermissions;
  },
  actor: PublicUser,
): Promise<{ success: boolean; message: string }> {
  const username = (payload.username || '').trim();
  if (!username) return { success: false, message: 'Nama pengguna diperlukan' };

  const sb = getSupabaseAdmin();

  if (payload.action === 'delete') {
    if (username === actor.username) {
      return { success: false, message: 'Tidak boleh memadam akaun yang sedang log masuk' };
    }
    if (!sb) {
      const db = readDatabase();
      const idx = db.users.findIndex((u) => u.username === username);
      if (idx === -1) return { success: false, message: 'Pengguna tidak dijumpai' };
      const targetLevel = db.users[idx].level;
      db.users.splice(idx, 1);
      writeDatabase(db);
      await writeLog(actor.username, 'USER_DELETE', targetLevel, `Padam pengguna: ${username}`);
      return { success: true, message: 'Pengguna berjaya dipadam' };
    }

    const existing = await findUserByUsername(username);
    if (!existing) return { success: false, message: 'Pengguna tidak dijumpai' };
    const { error } = await sb.from('users').delete().eq('username', existing.username);
    if (error) return { success: false, message: error.message };
    await writeLog(actor.username, 'USER_DELETE', existing.level, `Padam pengguna: ${existing.username}`);
    return { success: true, message: 'Pengguna berjaya dipadam' };
  }

  const requestedLevel: AreaLevel = payload.level || 'SubDistrict';
  const actorIdx = LEVEL_HIERARCHY.indexOf(actor.level);
  const targetIdx = LEVEL_HIERARCHY.indexOf(requestedLevel);
  if (actorIdx !== -1 && targetIdx !== -1 && targetIdx < actorIdx) {
    return { success: false, message: 'Tidak dibenarkan menetapkan peringkat lebih tinggi daripada anda' };
  }

  const defaultPerms =
    DEFAULT_ROLE_PERMISSIONS[payload.role || 'Officer'] || DEFAULT_ROLE_PERMISSIONS.Officer;

  if (!sb) {
    const db = readDatabase();
    if (payload.action === 'edit') {
      const idx = db.users.findIndex((u) => u.username === username);
      if (idx === -1) return { success: false, message: 'Pengguna tidak dijumpai' };
      const existing = db.users[idx];
      db.users[idx] = {
        ...existing,
        passwordHash: payload.password ? hashPassword(payload.password) : existing.passwordHash,
        name: payload.name ?? existing.name,
        email: payload.email ?? existing.email,
        role: payload.role ?? existing.role,
        level: requestedLevel,
        areaId: payload.areaId ?? existing.areaId,
        require2FA: payload.require2FA ?? existing.require2FA,
        menuPermissions: payload.menuPermissions || existing.menuPermissions || defaultPerms,
      };
      writeDatabase(db);
      await writeLog(actor.username, 'USER_EDIT', requestedLevel, `Sunting pengguna: ${username}`);
      return { success: true, message: 'Maklumat pengguna berjaya dikemas kini' };
    }

    if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      return { success: false, message: 'Nama pengguna ini sudah wujud dalam sistem' };
    }
    if (!payload.password || payload.password.length < 4) {
      return { success: false, message: 'Kata laluan mestilah sekurang-kurangnya 4 aksara' };
    }

    db.users.push({
      username,
      passwordHash: hashPassword(payload.password),
      name: (payload.name || username).trim(),
      email: (payload.email || '').trim(),
      role: payload.role || 'Officer',
      level: requestedLevel,
      areaId: (payload.areaId || '').trim(),
      require2FA: Boolean(payload.require2FA),
      menuPermissions: payload.menuPermissions || defaultPerms,
    });
    writeDatabase(db);
    await writeLog(actor.username, 'USER_ADD', requestedLevel, `Tambah pengguna baru: ${username}`);
    return { success: true, message: 'Pengguna baru berjaya ditambah' };
  }

  if (payload.action === 'edit') {
    const existing = await findUserByUsername(username);
    if (!existing) return { success: false, message: 'Pengguna tidak dijumpai' };
    const { error } = await sb
      .from('users')
      .update({
        password_hash: payload.password ? hashPassword(payload.password) : existing.passwordHash,
        name: payload.name !== undefined ? payload.name.trim() : existing.name,
        email: payload.email !== undefined ? payload.email.trim() : existing.email,
        role: payload.role ?? existing.role,
        level: requestedLevel,
        area_id: payload.areaId !== undefined ? payload.areaId.trim() : existing.areaId,
        require_2fa: payload.require2FA ?? existing.require2FA,
        menu_permissions: payload.menuPermissions || existing.menuPermissions || defaultPerms,
      })
      .eq('username', existing.username);

    if (error) return { success: false, message: error.message };
    await writeLog(actor.username, 'USER_EDIT', requestedLevel, `Sunting pengguna: ${existing.username}`);
    return { success: true, message: 'Maklumat pengguna berjaya dikemas kini' };
  }

  const dup = await findUserByUsername(username);
  if (dup) {
    return { success: false, message: 'Nama pengguna ini sudah wujud dalam sistem' };
  }
  if (!payload.password || payload.password.length < 4) {
    return { success: false, message: 'Kata laluan mestilah sekurang-kurangnya 4 aksara' };
  }

  const { error } = await sb.from('users').insert({
    username,
    password_hash: hashPassword(payload.password),
    name: (payload.name || username).trim(),
    email: (payload.email || '').trim(),
    role: payload.role || 'Officer',
    level: requestedLevel,
    area_id: (payload.areaId || '').trim(),
    require_2fa: Boolean(payload.require2FA),
    menu_permissions: payload.menuPermissions || defaultPerms,
  });
  if (error) return { success: false, message: error.message };

  await writeLog(actor.username, 'USER_ADD', requestedLevel, `Tambah pengguna baru: ${username}`);
  return { success: true, message: 'Pengguna baru berjaya ditambah' };
}

export async function saveArea(
  areaType: 'Province' | 'District' | 'SubDistrict' | 'Village',
  data: {
    action?: 'add' | 'edit' | 'delete';
    id: string;
    oldId?: string;
    name?: string;
    parentId?: string;
    no?: string;
  },
  actor: PublicUser,
): Promise<{ success: boolean; message: string }> {
  const action = data.action || 'add';
  const nowIso = new Date().toISOString();

  let parentId = (data.parentId || '').trim();
  if (areaType === 'District' && actor.level === 'Province') parentId = actor.areaId;
  if (areaType === 'SubDistrict' && actor.level === 'District') parentId = actor.areaId;
  if (areaType === 'Village' && actor.level === 'SubDistrict') parentId = actor.areaId;

  if (action !== 'delete') {
    if (actor.level === 'Province' && areaType === 'Province') {
      return { success: false, message: 'Tidak dibenarkan mengurus peringkat Y' };
    }
    if (actor.level === 'District' && (areaType === 'Province' || areaType === 'District')) {
      return { success: false, message: 'Tidak dibenarkan mengurus peringkat Y atau Z' };
    }
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    if (areaType === 'Province') {
      if (action === 'delete') {
        const distIds = new Set(db.districts.filter((d) => d.provId === data.id).map((d) => d.id));
        const subIds = new Set(db.subDistricts.filter((s) => distIds.has(s.distId)).map((s) => s.id));
        db.villages = db.villages.filter((v) => !subIds.has(v.subDistId));
        db.subDistricts = db.subDistricts.filter((s) => !distIds.has(s.distId));
        db.districts = db.districts.filter((d) => d.provId !== data.id);
        db.provinces = db.provinces.filter((p) => p.id !== data.id);
      } else if (action === 'edit') {
        const idx = db.provinces.findIndex((p) => p.id === (data.oldId || data.id));
        if (idx === -1) return { success: false, message: 'Wilayah tidak dijumpai' };
        db.provinces[idx] = { id: data.id, name: data.name || '', lastUpdate: nowIso };
      } else {
        if (db.provinces.some((p) => p.id === data.id)) return { success: false, message: 'Kod wilayah sudah wujud' };
        db.provinces.push({ id: data.id, name: data.name || '', lastUpdate: nowIso });
      }
    } else if (areaType === 'District') {
      if (action === 'delete') {
        const subIds = new Set(db.subDistricts.filter((s) => s.distId === data.id).map((s) => s.id));
        db.villages = db.villages.filter((v) => !subIds.has(v.subDistId));
        db.subDistricts = db.subDistricts.filter((s) => s.distId !== data.id);
        db.districts = db.districts.filter((d) => d.id !== data.id);
      } else if (action === 'edit') {
        const idx = db.districts.findIndex((d) => d.id === (data.oldId || data.id));
        if (idx === -1) return { success: false, message: 'Daerah tidak dijumpai' };
        db.districts[idx] = { id: data.id, provId: parentId, name: data.name || '', lastUpdate: nowIso };
      } else {
        if (db.districts.some((d) => d.id === data.id)) return { success: false, message: 'Kod daerah sudah wujud' };
        db.districts.push({ id: data.id, provId: parentId, name: data.name || '', lastUpdate: nowIso });
      }
    } else if (areaType === 'SubDistrict') {
      if (action === 'delete') {
        db.villages = db.villages.filter((v) => v.subDistId !== data.id);
        db.subDistricts = db.subDistricts.filter((s) => s.id !== data.id);
      } else if (action === 'edit') {
        const idx = db.subDistricts.findIndex((s) => s.id === (data.oldId || data.id));
        if (idx === -1) return { success: false, message: 'Mukim tidak dijumpai' };
        const oldName = db.subDistricts[idx].name;
        const newName = (data.name || '').trim();
        db.subDistricts[idx] = { id: data.id, distId: parentId, name: newName, lastUpdate: nowIso };
        if (oldName && newName && oldName !== newName) {
          db.population = db.population.map((p) => (p.subdistrict === oldName ? { ...p, subdistrict: newName } : p));
          db.financeRecords = db.financeRecords.map((f) => (f.subdistrict === oldName ? { ...f, subdistrict: newName } : f));
        }
      } else {
        if (db.subDistricts.some((s) => s.id === data.id)) return { success: false, message: 'Kod mukim sudah wujud' };
        db.subDistricts.push({ id: data.id, distId: parentId, name: data.name || '', lastUpdate: nowIso });
      }
    } else if (areaType === 'Village') {
      if (action === 'delete') db.villages = db.villages.filter((v) => v.id !== data.id);
      else if (action === 'edit') {
        const idx = db.villages.findIndex((v) => v.id === (data.oldId || data.id));
        if (idx === -1) return { success: false, message: 'Kampung tidak dijumpai' };
        db.villages[idx] = { id: data.id, subDistId: parentId, no: data.no || '', name: data.name || '', lastUpdate: nowIso };
      } else {
        if (db.villages.some((v) => v.id === data.id)) return { success: false, message: 'Kod kampung sudah wujud' };
        db.villages.push({ id: data.id, subDistId: parentId, no: data.no || '', name: data.name || '', lastUpdate: nowIso });
      }
    }

    writeDatabase(db);
    await writeLog(actor.username, 'AREA_UPDATE', actor.level, `${action.toUpperCase()} ${areaType}: ${data.id}`);
    return { success: true, message: 'Maklumat kawasan berjaya dikemas kini' };
  }

  const targetId = data.oldId || data.id;
  if (areaType === 'Province') {
    if (action === 'delete') {
      const { data: distRows, error: dFindErr } = await sb.from('districts').select('id').eq('prov_id', data.id);
      if (dFindErr) return { success: false, message: dFindErr.message };
      const distIds = (distRows || []).map((d) => String(d.id));
      if (distIds.length > 0) {
        const { data: subRows, error: sFindErr } = await sb.from('sub_districts').select('id').in('dist_id', distIds);
        if (sFindErr) return { success: false, message: sFindErr.message };
        const subIds = (subRows || []).map((s) => String(s.id));
        if (subIds.length > 0) {
          const { error: vDelErr } = await sb.from('villages').delete().in('sub_dist_id', subIds);
          if (vDelErr) return { success: false, message: vDelErr.message };
        }
        const { error: sDelErr } = await sb.from('sub_districts').delete().in('dist_id', distIds);
        if (sDelErr) return { success: false, message: sDelErr.message };
        const { error: dDelErr } = await sb.from('districts').delete().eq('prov_id', data.id);
        if (dDelErr) return { success: false, message: dDelErr.message };
      }
      const { error } = await sb.from('provinces').delete().eq('id', data.id);
      if (error) return { success: false, message: error.message };
    } else if (action === 'edit') {
      const { error } = await sb.from('provinces').update({ id: data.id, name: data.name || '' }).eq('id', targetId);
      if (error) return { success: false, message: error.message };
    } else {
      const { error } = await sb.from('provinces').insert({ id: data.id, name: data.name || '' });
      if (error) return { success: false, message: error.message };
    }
  } else if (areaType === 'District') {
    if (action === 'delete') {
      const { data: subRows, error: sFindErr } = await sb.from('sub_districts').select('id').eq('dist_id', data.id);
      if (sFindErr) return { success: false, message: sFindErr.message };
      const subIds = (subRows || []).map((s) => String(s.id));
      if (subIds.length > 0) {
        const { error: vDelErr } = await sb.from('villages').delete().in('sub_dist_id', subIds);
        if (vDelErr) return { success: false, message: vDelErr.message };
        const { error: sDelErr } = await sb.from('sub_districts').delete().eq('dist_id', data.id);
        if (sDelErr) return { success: false, message: sDelErr.message };
      }
      const { error } = await sb.from('districts').delete().eq('id', data.id);
      if (error) return { success: false, message: error.message };
    } else if (action === 'edit') {
      const { error } = await sb
        .from('districts')
        .update({ id: data.id, prov_id: parentId, name: data.name || '' })
        .eq('id', targetId);
      if (error) return { success: false, message: error.message };
    } else {
      const { error } = await sb.from('districts').insert({ id: data.id, prov_id: parentId, name: data.name || '' });
      if (error) return { success: false, message: error.message };
    }
  } else if (areaType === 'SubDistrict') {
    if (action === 'delete') {
      const { error: vDelErr } = await sb.from('villages').delete().eq('sub_dist_id', data.id);
      if (vDelErr) return { success: false, message: vDelErr.message };
      const { error } = await sb.from('sub_districts').delete().eq('id', data.id);
      if (error) return { success: false, message: error.message };
    } else if (action === 'edit') {
      const { data: existingSub } = await sb.from('sub_districts').select('name').eq('id', targetId).maybeSingle();
      const oldSubName = existingSub?.name ? String(existingSub.name) : '';
      const newSubName = (data.name || '').trim();
      const { error } = await sb
        .from('sub_districts')
        .update({ id: data.id, dist_id: parentId, name: newSubName })
        .eq('id', targetId);
      if (error) return { success: false, message: error.message };
      if (oldSubName && newSubName && oldSubName !== newSubName) {
        await Promise.all([
          sb.from('population').update({ subdistrict: newSubName }).eq('subdistrict', oldSubName),
          sb.from('finance_records').update({ subdistrict: newSubName }).eq('subdistrict', oldSubName),
        ]);
      }
    } else {
      const { error } = await sb.from('sub_districts').insert({ id: data.id, dist_id: parentId, name: data.name || '' });
      if (error) return { success: false, message: error.message };
    }
  } else if (areaType === 'Village') {
    if (action === 'delete') {
      const { error } = await sb.from('villages').delete().eq('id', data.id);
      if (error) return { success: false, message: error.message };
    } else if (action === 'edit') {
      const { error } = await sb
        .from('villages')
        .update({ id: data.id, sub_dist_id: parentId, no: data.no || '', name: data.name || '' })
        .eq('id', targetId);
      if (error) return { success: false, message: error.message };
    } else {
      const { error } = await sb
        .from('villages')
        .insert({ id: data.id, sub_dist_id: parentId, no: data.no || '', name: data.name || '' });
      if (error) return { success: false, message: error.message };
    }
  }

  await writeLog(actor.username, 'AREA_UPDATE', actor.level, `${action.toUpperCase()} ${areaType}: ${data.id}`);
  return { success: true, message: 'Maklumat kawasan berjaya dikemas kini' };
}

export async function getRolePermissions(): Promise<Record<string, MenuPermissions>> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return db.rolePermissions;
  }

  const { data, error } = await sb.from('role_permissions').select('*');
  if (error) throw new Error(error.message);

  const mapped: Record<string, MenuPermissions> = { ...DEFAULT_ROLE_PERMISSIONS };
  for (const row of data || []) {
    mapped[String(row.role_name)] = {
      population: Boolean(row.population),
      idcard: Boolean(row.idcard),
      grouping: Boolean(row.grouping),
      finance: Boolean(row.finance),
      report: Boolean(row.report),
    };
  }
  return mapped;
}

export async function saveRolePermissions(
  permissions: Record<string, MenuPermissions>,
  actor: PublicUser,
): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    db.rolePermissions = permissions;
    writeDatabase(db);
    await writeLog(actor.username, 'PERMISSIONS_UPDATE', actor.level, 'Kemas kini hak akses menu');
    return;
  }

  const rows = Object.entries(permissions).map(([roleName, p]) => ({
    role_name: roleName,
    population: Boolean(p.population),
    idcard: Boolean(p.idcard),
    grouping: Boolean(p.grouping),
    finance: Boolean(p.finance),
    report: Boolean(p.report),
  }));

  if (rows.length > 0) {
    const { error: upErr } = await sb
      .from('role_permissions')
      .upsert(rows, { onConflict: 'role_name' });
    if (upErr) throw new Error(upErr.message);
  }

  await writeLog(actor.username, 'PERMISSIONS_UPDATE', actor.level, 'Kemas kini hak akses menu');
}

export async function saveBudgetYear(
  action: 'add' | 'edit' | 'delete',
  year: number,
  isActive = true,
  oldYear?: number,
): Promise<{ success: boolean; message: string }> {
  const yNum = Number(year);
  if (!yNum || Number.isNaN(yNum)) return { success: false, message: 'Tahun kewangan tidak sah' };

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    if (action === 'add') {
      if (db.financeYears.some((y) => y.year === yNum)) {
        return { success: false, message: 'Tahun kewangan ini sudah wujud' };
      }
      db.financeYears.push({ year: yNum, isActive });
      db.financeYears.sort((a, b) => b.year - a.year);
      writeDatabase(db);
      return { success: true, message: 'Tahun kewangan berjaya ditambah' };
    }

    if (action === 'edit') {
      const targetYear = oldYear !== undefined ? Number(oldYear) : yNum;
      const idx = db.financeYears.findIndex((y) => y.year === targetYear);
      if (idx === -1) return { success: false, message: 'Tahun kewangan tidak dijumpai' };
      if (targetYear !== yNum && db.financeYears.some((y) => y.year === yNum)) {
        return { success: false, message: 'Tahun kewangan baru ini sudah wujud' };
      }
      db.financeYears[idx] = { year: yNum, isActive };
      db.financeYears.sort((a, b) => b.year - a.year);
      writeDatabase(db);
      return { success: true, message: 'Tahun kewangan berjaya dikemas kini' };
    }

    if (action === 'delete') {
      const before = db.financeYears.length;
      db.financeYears = db.financeYears.filter((y) => y.year !== yNum);
      if (db.financeYears.length === before) return { success: false, message: 'Tahun kewangan tidak dijumpai' };
      writeDatabase(db);
      return { success: true, message: 'Tahun kewangan berjaya dipadam' };
    }

    return { success: false, message: 'Tindakan tidak sah' };
  }

  if (action === 'add') {
    const { error } = await sb.from('finance_years').insert({ year: yNum, is_active: isActive });
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Tahun kewangan berjaya ditambah' };
  }

  if (action === 'edit') {
    const targetYear = oldYear !== undefined ? Number(oldYear) : yNum;
    const { error } = await sb
      .from('finance_years')
      .update({ year: yNum, is_active: isActive })
      .eq('year', targetYear);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Tahun kewangan berjaya dikemas kini' };
  }

  if (action === 'delete') {
    const { error } = await sb.from('finance_years').delete().eq('year', yNum);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Tahun kewangan berjaya dipadam' };
  }

  return { success: false, message: 'Tindakan tidak sah' };
}

export async function saveBudgetType(
  action: 'add' | 'edit' | 'delete',
  payload: { id?: string; name?: string; colsCount?: number },
): Promise<{ success: boolean; message: string }> {
  const colsCount = Number(payload.colsCount) === 2 ? 2 : 1;
  const sb = getSupabaseAdmin();

  if (!sb) {
    const db = readDatabase();
    if (action === 'add') {
      const id = (payload.id || `FT${Date.now()}`).trim();
      const name = (payload.name || '').trim();
      if (!name) return { success: false, message: 'Nama jenis belanjawan diperlukan' };
      if (db.financeTypes.some((t) => t.id === id)) {
        return { success: false, message: 'Kod jenis kewangan ini sudah wujud' };
      }
      db.financeTypes.push({ id, name, colsCount });
      writeDatabase(db);
      return { success: true, message: 'Jenis belanjawan berjaya ditambah' };
    }

    if (action === 'edit') {
      const idx = db.financeTypes.findIndex((t) => t.id === payload.id);
      if (idx === -1) return { success: false, message: 'Jenis belanjawan tidak dijumpai' };
      db.financeTypes[idx] = {
        ...db.financeTypes[idx],
        name: (payload.name || db.financeTypes[idx].name).trim(),
        colsCount,
      };
      writeDatabase(db);
      return { success: true, message: 'Jenis belanjawan berjaya dikemas kini' };
    }

    if (action === 'delete') {
      const before = db.financeTypes.length;
      db.financeTypes = db.financeTypes.filter((t) => t.id !== payload.id);
      if (db.financeTypes.length === before) return { success: false, message: 'Jenis belanjawan tidak dijumpai' };
      writeDatabase(db);
      return { success: true, message: 'Jenis belanjawan berjaya dipadam' };
    }

    return { success: false, message: 'Tindakan tidak sah' };
  }

  if (action === 'add') {
    const id = (payload.id || `FT${Date.now()}`).trim();
    const name = (payload.name || '').trim();
    if (!name) return { success: false, message: 'Nama jenis belanjawan diperlukan' };
    const { error } = await sb.from('finance_types').insert({ id, name, cols_count: colsCount });
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Jenis belanjawan berjaya ditambah' };
  }

  if (action === 'edit') {
    if (!payload.id) return { success: false, message: 'Jenis belanjawan tidak dijumpai' };
    const { error } = await sb
      .from('finance_types')
      .update({
        ...(payload.name ? { name: payload.name.trim() } : {}),
        cols_count: colsCount,
      })
      .eq('id', payload.id);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Jenis belanjawan berjaya dikemas kini' };
  }

  if (action === 'delete') {
    if (!payload.id) return { success: false, message: 'Jenis belanjawan tidak dijumpai' };
    const { error } = await sb.from('finance_types').delete().eq('id', payload.id);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Jenis belanjawan berjaya dipadam' };
  }

  return { success: false, message: 'Tindakan tidak sah' };
}

export async function saveTugasItem(
  action: 'add' | 'edit' | 'delete',
  payload: { id?: string; name?: string; number?: string },
): Promise<{ success: boolean; message: string }> {
  const sb = getSupabaseAdmin();

  if (!sb) {
    const db = readDatabase();
    if (action === 'add') {
      const name = (payload.name || '').trim();
      if (!name) return { success: false, message: 'Nama tugas diperlukan' };
      db.tugasList.push({
        id: `T${Date.now()}`,
        name,
        number: (payload.number || '').trim(),
      });
      writeDatabase(db);
      return { success: true, message: 'Tugas berjaya ditambah' };
    }

    if (action === 'edit') {
      const idx = db.tugasList.findIndex((t) => t.id === payload.id);
      if (idx === -1) return { success: false, message: 'Data tugas tidak dijumpai' };
      db.tugasList[idx] = {
        ...db.tugasList[idx],
        name: (payload.name || db.tugasList[idx].name).trim(),
        number: payload.number !== undefined ? payload.number.toString().trim() : db.tugasList[idx].number,
      };
      writeDatabase(db);
      return { success: true, message: 'Tugas berjaya dikemas kini' };
    }

    if (action === 'delete') {
      const before = db.tugasList.length;
      db.tugasList = db.tugasList.filter((t) => t.id !== payload.id);
      if (db.tugasList.length === before) return { success: false, message: 'Data tugas tidak dijumpai' };
      writeDatabase(db);
      return { success: true, message: 'Tugas berjaya dipadam' };
    }

    return { success: false, message: 'Tindakan tidak sah' };
  }

  if (action === 'add') {
    const name = (payload.name || '').trim();
    if (!name) return { success: false, message: 'Nama tugas diperlukan' };
    const { error } = await sb.from('tugas_list').insert({
      id: `T${Date.now()}`,
      name,
      number: (payload.number || '').trim(),
    });
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Tugas berjaya ditambah' };
  }

  if (action === 'edit') {
    if (!payload.id) return { success: false, message: 'Data tugas tidak dijumpai' };
    const { error } = await sb
      .from('tugas_list')
      .update({
        ...(payload.name ? { name: payload.name.trim() } : {}),
        ...(payload.number !== undefined ? { number: payload.number.toString().trim() } : {}),
      })
      .eq('id', payload.id);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Tugas berjaya dikemas kini' };
  }

  if (action === 'delete') {
    if (!payload.id) return { success: false, message: 'Data tugas tidak dijumpai' };
    const { error } = await sb.from('tugas_list').delete().eq('id', payload.id);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Tugas berjaya dipadam' };
  }

  return { success: false, message: 'Tindakan tidak sah' };
}

// ============================================================================
// STAFF CHECKLIST (เช็กลิสต์ความครบถ้วนของพนักงานในแต่ละ Y / Z / R)
// ============================================================================

const ALL_CHECKLIST_LEVELS: StaffChecklistLevel[] = ['Province', 'District', 'SubDistrict'];

function cleanChecklistLevels(raw: unknown): StaffChecklistLevel[] {
  const list = Array.isArray(raw) ? raw : [];
  return ALL_CHECKLIST_LEVELS.filter((l) => list.includes(l));
}

export async function getStaffChecklist(): Promise<{
  types: StaffChecklistType[];
  statuses: StaffChecklistStatus[];
}> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return {
      types: [...db.staffChecklistTypes]
        .map((t) => ({ ...t, levels: Array.isArray(t.levels) ? cleanChecklistLevels(t.levels) : ALL_CHECKLIST_LEVELS }))
        .sort((a, b) => a.sortOrder - b.sortOrder),
      statuses: db.staffChecklistStatus,
    };
  }
  const [tRes, sRes] = await Promise.all([
    sb.from('staff_checklist_types').select('*').order('sort_order', { ascending: true }),
    sb.from('staff_checklist_status').select('*'),
  ]);
  if (tRes.error) throw new Error(tRes.error.message);
  if (sRes.error) throw new Error(sRes.error.message);
  return {
    types: (tRes.data || []).map((t) => ({
      id: String(t.id),
      name: String(t.name),
      sortOrder: Number(t.sort_order) || 0,
      levels: Array.isArray(t.levels) ? cleanChecklistLevels(t.levels) : ALL_CHECKLIST_LEVELS,
    })),
    statuses: (sRes.data || []).map((r) => ({
      areaLevel: String(r.area_level) as StaffChecklistStatus['areaLevel'],
      areaId: String(r.area_id),
      typeId: String(r.type_id),
      isComplete: Boolean(r.is_complete),
      notRequired: Boolean(r.not_required),
    })),
  };
}

export async function saveStaffChecklistType(
  action: 'add' | 'edit' | 'delete',
  payload: { id?: string; name?: string; levels?: StaffChecklistLevel[] },
): Promise<{ success: boolean; message: string }> {
  const sb = getSupabaseAdmin();
  const name = (payload.name || '').trim();
  const levels = cleanChecklistLevels(payload.levels);
  if (action !== 'delete' && levels.length === 0) {
    return { success: false, message: 'Sila pilih sekurang-kurangnya satu peringkat (Y / Z / R)' };
  }

  if (!sb) {
    const db = readDatabase();
    if (action === 'add') {
      if (!name) return { success: false, message: 'Nama jenis diperlukan' };
      if (db.staffChecklistTypes.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
        return { success: false, message: 'Nama jenis ini sudah wujud' };
      }
      const nextOrder = Math.max(0, ...db.staffChecklistTypes.map((t) => t.sortOrder)) + 1;
      db.staffChecklistTypes.push({ id: `SC${Date.now()}`, name, sortOrder: nextOrder, levels });
      writeDatabase(db);
      return { success: true, message: 'Jenis senarai semak berjaya ditambah' };
    }
    const idx = db.staffChecklistTypes.findIndex((t) => t.id === payload.id);
    if (idx === -1) return { success: false, message: 'Data jenis tidak dijumpai' };
    if (action === 'edit') {
      if (!name) return { success: false, message: 'Nama jenis diperlukan' };
      if (db.staffChecklistTypes.some((t, i) => i !== idx && t.name.toLowerCase() === name.toLowerCase())) {
        return { success: false, message: 'Nama jenis ini sudah wujud' };
      }
      db.staffChecklistTypes[idx] = { ...db.staffChecklistTypes[idx], name, levels };
      writeDatabase(db);
      return { success: true, message: 'Jenis senarai semak berjaya dikemas kini' };
    }
    if (action === 'delete') {
      db.staffChecklistTypes.splice(idx, 1);
      db.staffChecklistStatus = db.staffChecklistStatus.filter((s) => s.typeId !== payload.id);
      writeDatabase(db);
      return { success: true, message: 'Jenis senarai semak berjaya dipadam' };
    }
    return { success: false, message: 'Tindakan tidak sah' };
  }

  if (action === 'add') {
    if (!name) return { success: false, message: 'Nama jenis diperlukan' };
    const { data: last } = await sb
      .from('staff_checklist_types')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);
    const nextOrder = (Number(last?.[0]?.sort_order) || 0) + 1;
    const { error } = await sb
      .from('staff_checklist_types')
      .insert({ id: `SC${Date.now()}`, name, sort_order: nextOrder, levels });
    if (error) return { success: false, message: error.code === '23505' ? 'Nama jenis ini sudah wujud' : error.message };
    return { success: true, message: 'Jenis senarai semak berjaya ditambah' };
  }
  if (!payload.id) return { success: false, message: 'Data jenis tidak dijumpai' };
  if (action === 'edit') {
    if (!name) return { success: false, message: 'Nama jenis diperlukan' };
    const { error } = await sb.from('staff_checklist_types').update({ name, levels }).eq('id', payload.id);
    if (error) return { success: false, message: error.code === '23505' ? 'Nama jenis ini sudah wujud' : error.message };
    return { success: true, message: 'Jenis senarai semak berjaya dikemas kini' };
  }
  if (action === 'delete') {
    const { error } = await sb.from('staff_checklist_types').delete().eq('id', payload.id);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Jenis senarai semak berjaya dipadam' };
  }
  return { success: false, message: 'Tindakan tidak sah' };
}

/** ตรวจว่าผู้ใช้มีสิทธิ์ติ๊กพื้นที่นี้หรือไม่ (ตัวเอง + พื้นที่ใต้สังกัดเท่านั้น) */
async function canEditStaffArea(
  user: PublicUser,
  areaLevel: StaffChecklistStatus['areaLevel'],
  areaId: string,
): Promise<boolean> {
  if (user.role === 'Viewer') return false;
  if (user.level === 'Central') return true;
  const areas = await loadAllAreas();
  const scope = computeAreaHierarchy(areas, user.level, user.areaId);
  if (areaLevel === 'Province') return scope.provinces.some((p) => p.id === areaId);
  if (areaLevel === 'District') return scope.districts.some((d) => d.id === areaId);
  return scope.subDistricts.some((s) => s.id === areaId);
}

export async function setStaffChecklistStatus(
  user: PublicUser,
  payload: {
    areaLevel: StaffChecklistStatus['areaLevel'];
    areaId: string;
    typeId: string;
    isComplete: boolean;
    notRequired?: boolean;
  },
): Promise<{ success: boolean; message: string }> {
  if (!['Province', 'District', 'SubDistrict'].includes(payload.areaLevel) || !payload.areaId || !payload.typeId) {
    return { success: false, message: 'Data tidak lengkap' };
  }
  if (!(await canEditStaffArea(user, payload.areaLevel, payload.areaId))) {
    return { success: false, message: 'Anda tiada kebenaran mengemas kini kawasan ini' };
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    if (!db.staffChecklistTypes.some((t) => t.id === payload.typeId)) {
      return { success: false, message: 'Jenis tidak dijumpai' };
    }
    const idx = db.staffChecklistStatus.findIndex(
      (s) => s.areaLevel === payload.areaLevel && s.areaId === payload.areaId && s.typeId === payload.typeId,
    );
    const row: StaffChecklistStatus = {
      areaLevel: payload.areaLevel,
      areaId: payload.areaId,
      typeId: payload.typeId,
      isComplete: Boolean(payload.isComplete),
      notRequired: Boolean(payload.notRequired),
    };
    if (idx === -1) db.staffChecklistStatus.push(row);
    else db.staffChecklistStatus[idx] = row;
    writeDatabase(db);
    return { success: true, message: 'Senarai semak dikemas kini' };
  }

  const { error } = await sb.from('staff_checklist_status').upsert(
    {
      area_level: payload.areaLevel,
      area_id: payload.areaId,
      type_id: payload.typeId,
      is_complete: Boolean(payload.isComplete),
      not_required: Boolean(payload.notRequired),
      updated_by: user.username,
    },
    { onConflict: 'area_level,area_id,type_id' },
  );
  if (error) return { success: false, message: error.message };
  return { success: true, message: 'Senarai semak dikemas kini' };
}

export async function getSystemNotificationConfig(level = 'Central'): Promise<NotificationConfig> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return (
      db.notificationConfigs[level] ||
      db.notificationConfigs['Central'] || {
        emailEnabled: false,
        emailRecipient: '',
        telegramEnabled: false,
        telegramToken: '',
        telegramChatId: '',
      }
    );
  }

  const { data, error } = await sb
    .from('notification_configs')
    .select('*')
    .in('level', level === 'Central' ? ['Central'] : [level, 'Central']);

  if (error) {
    console.error('getSystemNotificationConfig error:', error.message);
    return {
      emailEnabled: false,
      emailRecipient: '',
      telegramEnabled: false,
      telegramToken: '',
      telegramChatId: '',
    };
  }

  const rows = data || [];
  const exact = rows.find((r) => r.level === level);
  const central = rows.find((r) => r.level === 'Central');
  const chosen = exact || central;

  if (!chosen) {
    return {
      emailEnabled: false,
      emailRecipient: '',
      telegramEnabled: false,
      telegramToken: '',
      telegramChatId: '',
    };
  }
  return mapNotificationConfigRow(chosen);
}

export async function saveSystemNotificationConfig(
  config: NotificationConfig,
  level = 'Central',
): Promise<{ success: boolean; message: string }> {
  const cleanConfig: NotificationConfig = {
    emailEnabled: Boolean(config.emailEnabled),
    emailRecipient: (config.emailRecipient || '').trim(),
    telegramEnabled: Boolean(config.telegramEnabled),
    telegramToken: (config.telegramToken || '').trim(),
    telegramChatId: (config.telegramChatId || '').trim(),
  };

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    db.notificationConfigs[level] = cleanConfig;
    writeDatabase(db);
    return { success: true, message: 'Tetapan pemberitahuan sistem berjaya disimpan' };
  }

  const { error } = await sb.from('notification_configs').upsert(
    {
      level,
      email_enabled: cleanConfig.emailEnabled,
      email_recipient: cleanConfig.emailRecipient,
      telegram_enabled: cleanConfig.telegramEnabled,
      telegram_token: cleanConfig.telegramToken,
      telegram_chat_id: cleanConfig.telegramChatId,
    },
    { onConflict: 'level' },
  );
  if (error) return { success: false, message: error.message };
  return { success: true, message: 'Tetapan pemberitahuan sistem berjaya disimpan' };
}

// ============================================================================
// 10. BACKUP & SCOPED CLEAR DATA
// ============================================================================

function resolveServerScope(
  actor: PublicUser,
  provinceId: string,
  districtId: string,
): { provinceId: string; districtId: string } {
  if (actor.level === 'Province') {
    return { provinceId: actor.areaId.trim(), districtId: (districtId || 'ALL').trim() || 'ALL' };
  }
  if (actor.level === 'District') {
    return { provinceId: 'ALL', districtId: actor.areaId.trim() };
  }
  return { provinceId: (provinceId || 'ALL').trim() || 'ALL', districtId: (districtId || 'ALL').trim() || 'ALL' };
}

export async function getBackupDataset(
  actor: PublicUser,
  provinceId = 'ALL',
  districtId = 'ALL',
  targetEmailOverride?: string,
): Promise<DataBackupBundle> {
  const scope = resolveServerScope(actor, provinceId, districtId);
  const isAll = scope.provinceId === 'ALL' && scope.districtId === 'ALL';
  const sb = getSupabaseAdmin();

  let allProvs: ProvinceItem[] = [];
  let allDists: DistrictItem[] = [];
  let allSubs: SubDistrictItem[] = [];
  let allVils: VillageItem[] = [];
  let allPop: PopulationRecord[] = [];
  let allGroups: PopGroup[] = [];
  let allMembers: Array<{ groupId: string; memberUuid: string }> = [];
  let allFin: FinanceRecord[] = [];
  let allLogs: ActivityLog[] = [];
  let defaultEmail = actor.email || '';

  if (!sb) {
    const db = readDatabase();
    allProvs = db.provinces;
    allDists = db.districts;
    allSubs = db.subDistricts;
    allVils = db.villages;
    allPop = db.population;
    allGroups = db.popGroups;
    allMembers = db.popGroupMembers;
    allFin = db.financeRecords;
    allLogs = db.logs.slice(-500).reverse();
    defaultEmail = db.notificationConfigs['Central']?.emailRecipient || actor.email || '';
  } else {
    const [pRes, dRes, sRes, vRes, popRes, grpRes, memRes, finRes, logRes, notiRes] = await Promise.all([
      sb.from('provinces').select('*').order('id'),
      sb.from('districts').select('*').order('id'),
      sb.from('sub_districts').select('*').order('id'),
      sb.from('villages').select('*').order('id'),
      sb.from('population').select('*').order('created_at', { ascending: false }),
      sb.from('pop_groups').select('*').order('created_at', { ascending: false }),
      sb.from('pop_group_members').select('*'),
      sb.from('finance_records').select('*').order('year', { ascending: false }),
      sb.from('activity_logs').select('*').order('logged_at', { ascending: false }).limit(500),
      sb.from('notification_configs').select('email_recipient').eq('level', 'Central').maybeSingle(),
    ]);
    const errs = [pRes, dRes, sRes, vRes, popRes, grpRes, memRes, finRes, logRes].map((r) => r.error).filter(Boolean);
    if (errs.length > 0) throw new Error(errs[0]!.message);

    allProvs = (pRes.data || []).map(mapProvinceRow);
    allDists = (dRes.data || []).map(mapDistrictRow);
    allSubs = (sRes.data || []).map(mapSubDistrictRow);
    allVils = (vRes.data || []).map(mapVillageRow);
    allPop = (popRes.data || []).map(mapPopulationRow);
    allGroups = (grpRes.data || []).map(mapPopGroupRow);
    allMembers = (memRes.data || []).map(mapPopGroupMemberRow);
    allFin = (finRes.data || []).map(mapFinanceRecordRow);
    allLogs = (logRes.data || []).map(mapActivityLogRow);
    defaultEmail = String(notiRes?.data?.email_recipient || actor.email || '').trim();
  }

  const filteredDists =
    scope.districtId !== 'ALL'
      ? allDists.filter((d) => d.id === scope.districtId)
      : scope.provinceId !== 'ALL'
        ? allDists.filter((d) => d.provId === scope.provinceId)
        : allDists;
  const distIdSet = new Set(filteredDists.map((d) => d.id));
  const provIdSet = new Set(scope.provinceId !== 'ALL' ? [scope.provinceId] : filteredDists.map((d) => d.provId));
  const filteredProvs = isAll ? allProvs : allProvs.filter((p) => provIdSet.has(p.id));
  const filteredSubs = isAll ? allSubs : allSubs.filter((s) => distIdSet.has(s.distId));
  const subIdSet = new Set(filteredSubs.map((s) => s.id));
  const subNameSet = new Set(filteredSubs.map((s) => s.name));
  const filteredVils = isAll ? allVils : allVils.filter((v) => subIdSet.has(v.subDistId));

  const filteredPop = isAll ? allPop : allPop.filter((p) => subNameSet.has(p.subdistrict));
  const popByUuid = new Map(allPop.map((p) => [p.uuid, p]));
  const filteredPopUuidSet = new Set(filteredPop.map((p) => p.uuid));

  const filteredGroups = isAll
    ? allGroups
    : allGroups.filter((g) =>
        scope.districtId !== 'ALL'
          ? g.district === scope.districtId || subIdSet.has(g.subdistrict)
          : g.province === scope.provinceId || distIdSet.has(g.district) || subIdSet.has(g.subdistrict),
      );
  const groupById = new Map(allGroups.map((g) => [g.id, g]));
  const groupIdSet = new Set(filteredGroups.map((g) => g.id));

  const groupMembers = allMembers
    .filter((m) => isAll || groupIdSet.has(m.groupId) || filteredPopUuidSet.has(m.memberUuid))
    .map((m) => {
      const grp = groupById.get(m.groupId);
      const pop = popByUuid.get(m.memberUuid);
      return {
        groupId: m.groupId,
        groupName: grp?.name || m.groupId,
        memberUuid: m.memberUuid,
        memberName: pop?.fullName || '',
        idCard: pop?.idCard || '',
        subdistrict: pop?.subdistrict || '',
      };
    });

  const financeRecords = allFin
    .filter((f) => isAll || subNameSet.has(f.subdistrict))
    .map((f) => ({
      recordId: f.recordId,
      year: f.year,
      month: f.month,
      type: f.type,
      subdistrict: f.subdistrict,
      val1: f.val1,
      val2: f.val2,
      updatedBy: f.updatedBy,
    }));

  const scopeLabel =
    scope.districtId !== 'ALL'
      ? `Daerah ${allDists.find((d) => d.id === scope.districtId)?.name || scope.districtId}`
      : scope.provinceId !== 'ALL'
        ? `Wilayah ${allProvs.find((p) => p.id === scope.provinceId)?.name || scope.provinceId}`
        : 'Semua Wilayah (Pusat)';

  await writeLog(actor.username, 'DATA_BACKUP', actor.level, `Jana sandaran data (${scopeLabel})`);

  return {
    generatedAt: new Date().toLocaleString('ms-MY'),
    scopeLabel,
    targetEmail: (targetEmailOverride ?? defaultEmail).trim(),
    provinces: filteredProvs,
    districts: filteredDists,
    subDistricts: filteredSubs,
    villages: filteredVils,
    population: filteredPop,
    groups: filteredGroups,
    groupMembers,
    financeRecords,
    activities: allLogs,
  };
}

export async function clearScopedData(
  actor: PublicUser,
  payload: ClearDataPayload,
): Promise<ClearDataResult> {
  if (!payload.clearPopulation && !payload.clearGroups && !payload.clearFinance && !payload.clearLogs) {
    return {
      success: false,
      message: 'Sila pilih sekurang-kurangnya satu jenis data untuk dipadam',
      deletedPopulation: 0,
      deletedGroups: 0,
      deletedFinance: 0,
      deletedLogs: 0,
    };
  }

  const scope = resolveServerScope(actor, payload.provinceId, payload.districtId);
  const isAll = scope.provinceId === 'ALL' && scope.districtId === 'ALL';
  const sb = getSupabaseAdmin();

  let deletedPopulation = 0;
  let deletedGroups = 0;
  let deletedFinance = 0;
  let deletedLogs = 0;

  if (!sb) {
    const db = readDatabase();
    const matchedDistIds = new Set(
      (scope.districtId !== 'ALL'
        ? db.districts.filter((d) => d.id === scope.districtId)
        : scope.provinceId !== 'ALL'
          ? db.districts.filter((d) => d.provId === scope.provinceId)
          : db.districts
      ).map((d) => d.id),
    );
    const matchedSubs = isAll ? db.subDistricts : db.subDistricts.filter((s) => matchedDistIds.has(s.distId));
    const matchedSubIds = new Set(matchedSubs.map((s) => s.id));
    const matchedSubNames = new Set(matchedSubs.map((s) => s.name));

    if (payload.clearPopulation) {
      const removedUuids = new Set(
        db.population.filter((p) => isAll || matchedSubNames.has(p.subdistrict)).map((p) => p.uuid),
      );
      deletedPopulation = removedUuids.size;
      db.population = db.population.filter((p) => !removedUuids.has(p.uuid));
      db.popGroupMembers = db.popGroupMembers.filter((m) => !removedUuids.has(m.memberUuid));
    }

    if (payload.clearGroups) {
      const removedGroupIds = new Set(
        db.popGroups
          .filter((g) => {
            if (isAll) return true;
            if (scope.districtId !== 'ALL') {
              return g.district === scope.districtId || matchedSubIds.has(g.subdistrict);
            }
            return g.province === scope.provinceId || matchedDistIds.has(g.district) || matchedSubIds.has(g.subdistrict);
          })
          .map((g) => g.id),
      );
      deletedGroups = removedGroupIds.size;
      db.popGroups = db.popGroups.filter((g) => !removedGroupIds.has(g.id));
      db.popGroupMembers = db.popGroupMembers.filter((m) => !removedGroupIds.has(m.groupId));
    }

    if (payload.clearFinance) {
      const before = db.financeRecords.length;
      db.financeRecords = db.financeRecords.filter((f) => !(isAll || matchedSubNames.has(f.subdistrict)));
      deletedFinance = before - db.financeRecords.length;
    }

    if (payload.clearLogs) {
      deletedLogs = db.logs.length;
      db.logs = [];
    }

    writeDatabase(db);
  } else {
    const [dRes, sRes, popRes, grpRes, finRes] = await Promise.all([
      sb.from('districts').select('id, prov_id, name'),
      sb.from('sub_districts').select('id, dist_id, name'),
      sb.from('population').select('uuid, subdistrict, sub_dist_id'),
      sb.from('pop_groups').select('id, province, district, subdistrict'),
      sb.from('finance_records').select('record_id, subdistrict'),
    ]);
    const errs = [dRes, sRes, popRes, grpRes, finRes].map((r) => r.error).filter(Boolean);
    if (errs.length > 0) throw new Error(errs[0]!.message);

    const districts = dRes.data || [];
    const subDistricts = sRes.data || [];
    const matchedDistIds = new Set(
      (scope.districtId !== 'ALL'
        ? districts.filter((d) => String(d.id) === scope.districtId)
        : scope.provinceId !== 'ALL'
          ? districts.filter((d) => String(d.prov_id) === scope.provinceId)
          : districts
      ).map((d) => String(d.id)),
    );
    const matchedSubs = isAll ? subDistricts : subDistricts.filter((s) => matchedDistIds.has(String(s.dist_id)));
    const matchedSubIds = new Set(matchedSubs.map((s) => String(s.id)));
    const matchedSubNames = new Set(matchedSubs.map((s) => String(s.name)));

    if (payload.clearPopulation) {
      const popUuids = (popRes.data || [])
        .filter((p) => isAll || matchedSubNames.has(String(p.subdistrict || '')) || matchedSubIds.has(String(p.sub_dist_id || '')))
        .map((p) => String(p.uuid));
      if (popUuids.length > 0) {
        await sb.from('pop_group_members').delete().in('member_uuid', popUuids);
        const { error } = await sb.from('population').delete().in('uuid', popUuids);
        if (error) throw new Error(error.message);
        deletedPopulation = popUuids.length;
      }
    }

    if (payload.clearGroups) {
      const groupIds = (grpRes.data || [])
        .filter((g) => {
          if (isAll) return true;
          if (scope.districtId !== 'ALL') {
            return String(g.district || '') === scope.districtId || matchedSubIds.has(String(g.subdistrict || ''));
          }
          return (
            String(g.province || '') === scope.provinceId ||
            matchedDistIds.has(String(g.district || '')) ||
            matchedSubIds.has(String(g.subdistrict || ''))
          );
        })
        .map((g) => String(g.id));
      if (groupIds.length > 0) {
        await sb.from('pop_group_members').delete().in('group_id', groupIds);
        const { error } = await sb.from('pop_groups').delete().in('id', groupIds);
        if (error) throw new Error(error.message);
        deletedGroups = groupIds.length;
      }
    }

    if (payload.clearFinance) {
      const finIds = (finRes.data || [])
        .filter((f) => isAll || matchedSubNames.has(String(f.subdistrict || '')))
        .map((f) => String(f.record_id));
      if (finIds.length > 0) {
        const { error } = await sb.from('finance_records').delete().in('record_id', finIds);
        if (error) throw new Error(error.message);
        deletedFinance = finIds.length;
      }
    }

    if (payload.clearLogs) {
      const { data: allLogRows, error: logFetchErr } = await sb.from('activity_logs').select('id');
      if (logFetchErr) throw new Error(logFetchErr.message);
      const logIds = (allLogRows || []).map((l) => l.id);
      if (logIds.length > 0) {
        const { error } = await sb.from('activity_logs').delete().in('id', logIds);
        if (error) throw new Error(error.message);
        deletedLogs = logIds.length;
      }
    }
  }

  const scopeTxt =
    scope.districtId !== 'ALL'
      ? `Daerah ${scope.districtId}`
      : scope.provinceId !== 'ALL'
        ? `Wilayah ${scope.provinceId}`
        : 'Semua Wilayah';

  await writeLog(
    actor.username,
    'DATA_CLEAR',
    actor.level,
    `Bersihkan data (${scopeTxt}): Penduduk=${deletedPopulation}, Kelompok=${deletedGroups}, Kewangan=${deletedFinance}, Log=${deletedLogs}`,
  );

  return {
    success: true,
    message: `Berjaya membersihkan data untuk ${scopeTxt}`,
    deletedPopulation,
    deletedGroups,
    deletedFinance,
    deletedLogs,
  };
}


// ============================================================================
// E-MS — Mesyuarat (Meeting Records)
// ============================================================================

export async function fetchMeetingMeta(): Promise<{
  types: MeetingType[];
  typeRoles: MeetingTypeRole[];
  staffTypes: StaffChecklistType[];
}> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    return {
      types: [...db.meetingTypes].sort((a, b) => a.sortOrder - b.sortOrder),
      typeRoles: [...db.meetingTypeRoles],
      staffTypes: [...db.staffChecklistTypes].sort((a, b) => a.sortOrder - b.sortOrder),
    };
  }
  const [typesRes, rolesRes, staffRes] = await Promise.all([
    sb.from('meeting_types').select('*').order('sort_order', { ascending: true }),
    sb.from('meeting_type_roles').select('*'),
    sb.from('staff_checklist_types').select('*').order('sort_order', { ascending: true }),
  ]);
  if (typesRes.error) throw new Error(typesRes.error.message);
  if (rolesRes.error) throw new Error(rolesRes.error.message);
  if (staffRes.error) throw new Error(staffRes.error.message);
  return {
    types: (typesRes.data || []).map((r) => ({
      id: r.id,
      name: r.name,
      sortOrder: r.sort_order,
    })),
    typeRoles: (rolesRes.data || []).map((r) => ({
      meetingTypeId: r.meeting_type_id,
      areaLevel: r.area_level as StaffChecklistLevel,
      staffTypeId: r.staff_type_id,
    })),
    staffTypes: (staffRes.data || []).map((r) => ({
      id: r.id,
      name: r.name,
      sortOrder: r.sort_order,
      levels: (r.levels || ['Province', 'District', 'SubDistrict']) as StaffChecklistLevel[],
    })),
  };
}

export async function saveMeetingType(
  user: PublicUser,
  payload: {
    action: 'create' | 'update' | 'delete';
    id?: string;
    name?: string;
    rolesByLevel?: Partial<Record<StaffChecklistLevel, string[]>>;
  },
): Promise<{ success: boolean; message: string; id?: string }> {
  if (user.level !== 'Central') {
    return { success: false, message: 'Hanya admin Pusat boleh urus jenis mesyuarat' };
  }

  const sb = getSupabaseAdmin();
  const name = (payload.name || '').trim();

  if (!sb) {
    const db = readDatabase();
    if (payload.action === 'create') {
      if (!name) return { success: false, message: 'Nama jenis diperlukan' };
      if (db.meetingTypes.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
        return { success: false, message: 'Nama jenis sudah wujud' };
      }
      const id = `MT${Date.now()}`;
      const nextOrder = Math.max(0, ...db.meetingTypes.map((t) => t.sortOrder), 0) + 1;
      db.meetingTypes.push({ id, name, sortOrder: nextOrder });
      if (payload.rolesByLevel) {
        for (const level of ['Province', 'District', 'SubDistrict'] as StaffChecklistLevel[]) {
          const roles = payload.rolesByLevel[level] || [];
          for (const staffTypeId of roles) {
            db.meetingTypeRoles.push({ meetingTypeId: id, areaLevel: level, staffTypeId });
          }
        }
      }
      writeDatabase(db);
      return { success: true, message: 'Jenis mesyuarat ditambah', id };
    }
    if (payload.action === 'update') {
      const idx = db.meetingTypes.findIndex((t) => t.id === payload.id);
      if (idx === -1) return { success: false, message: 'Jenis tidak dijumpai' };
      if (name) {
        if (db.meetingTypes.some((t, i) => i !== idx && t.name.toLowerCase() === name.toLowerCase())) {
          return { success: false, message: 'Nama jenis sudah wujud' };
        }
        db.meetingTypes[idx] = { ...db.meetingTypes[idx], name };
      }
      if (payload.rolesByLevel) {
        db.meetingTypeRoles = db.meetingTypeRoles.filter((r) => r.meetingTypeId !== payload.id);
        for (const level of ['Province', 'District', 'SubDistrict'] as StaffChecklistLevel[]) {
          const roles = payload.rolesByLevel[level] || [];
          for (const staffTypeId of roles) {
            db.meetingTypeRoles.push({
              meetingTypeId: payload.id!,
              areaLevel: level,
              staffTypeId,
            });
          }
        }
      }
      writeDatabase(db);
      return { success: true, message: 'Jenis mesyuarat dikemas kini', id: payload.id };
    }
    // delete
    const idx = db.meetingTypes.findIndex((t) => t.id === payload.id);
    if (idx === -1) return { success: false, message: 'Jenis tidak dijumpai' };
    if (db.meetings.some((m) => m.meetingTypeId === payload.id)) {
      return { success: false, message: 'Tidak boleh padam: masih ada rekod mesyuarat menggunakan jenis ini' };
    }
    db.meetingTypes.splice(idx, 1);
    db.meetingTypeRoles = db.meetingTypeRoles.filter((r) => r.meetingTypeId !== payload.id);
    writeDatabase(db);
    return { success: true, message: 'Jenis mesyuarat dipadam' };
  }

  // Supabase path
  if (payload.action === 'create') {
    if (!name) return { success: false, message: 'Nama jenis diperlukan' };
    const id = `MT${Date.now()}`;
    const { data: existing } = await sb.from('meeting_types').select('sort_order').order('sort_order', { ascending: false }).limit(1);
    const nextOrder = ((existing && existing[0]?.sort_order) || 0) + 1;
    const { error } = await sb.from('meeting_types').insert({ id, name, sort_order: nextOrder });
    if (error) return { success: false, message: error.message };
    if (payload.rolesByLevel) {
      const rows: Array<{ meeting_type_id: string; area_level: string; staff_type_id: string }> = [];
      for (const level of ['Province', 'District', 'SubDistrict'] as StaffChecklistLevel[]) {
        for (const staffTypeId of payload.rolesByLevel[level] || []) {
          rows.push({ meeting_type_id: id, area_level: level, staff_type_id: staffTypeId });
        }
      }
      if (rows.length) {
        const { error: rErr } = await sb.from('meeting_type_roles').insert(rows);
        if (rErr) return { success: false, message: rErr.message };
      }
    }
    return { success: true, message: 'Jenis mesyuarat ditambah', id };
  }
  if (payload.action === 'update') {
    if (name) {
      const { error } = await sb.from('meeting_types').update({ name }).eq('id', payload.id);
      if (error) return { success: false, message: error.message };
    }
    if (payload.rolesByLevel) {
      await sb.from('meeting_type_roles').delete().eq('meeting_type_id', payload.id);
      const rows: Array<{ meeting_type_id: string; area_level: string; staff_type_id: string }> = [];
      for (const level of ['Province', 'District', 'SubDistrict'] as StaffChecklistLevel[]) {
        for (const staffTypeId of payload.rolesByLevel[level] || []) {
          rows.push({ meeting_type_id: payload.id!, area_level: level, staff_type_id: staffTypeId });
        }
      }
      if (rows.length) {
        const { error: rErr } = await sb.from('meeting_type_roles').insert(rows);
        if (rErr) return { success: false, message: rErr.message };
      }
    }
    return { success: true, message: 'Jenis mesyuarat dikemas kini', id: payload.id };
  }
  // delete
  const { count } = await sb
    .from('meetings')
    .select('id', { count: 'exact', head: true })
    .eq('meeting_type_id', payload.id);
  if ((count || 0) > 0) {
    return { success: false, message: 'Tidak boleh padam: masih ada rekod mesyuarat menggunakan jenis ini' };
  }
  const { error } = await sb.from('meeting_types').delete().eq('id', payload.id);
  if (error) return { success: false, message: error.message };
  return { success: true, message: 'Jenis mesyuarat dipadam' };
}

export async function fetchMeetings(
  user: PublicUser,
  filters?: { areaLevel?: StaffChecklistLevel; areaId?: string; year?: number; month?: number },
): Promise<Array<MeetingRecord & { attendees: MeetingAttendee[]; meetingTypeName?: string }>> {
  const areas = await loadAllAreas();
  const scope = computeAreaHierarchy(areas, user.level, user.areaId);
  const allowedLevels: StaffChecklistLevel[] = [];
  const allowedAreaIds = new Set<string>();

  if (user.level === 'Central') {
    // all
  } else {
    for (const p of scope.provinces) {
      allowedLevels.push('Province');
      allowedAreaIds.add(p.id);
    }
    for (const d of scope.districts) {
      allowedAreaIds.add(d.id);
    }
    for (const s of scope.subDistricts) {
      allowedAreaIds.add(s.id);
    }
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    let list = db.meetings.slice();
    if (user.level !== 'Central') {
      list = list.filter((m) => allowedAreaIds.has(m.areaId));
    }
    if (filters?.areaLevel) list = list.filter((m) => m.areaLevel === filters.areaLevel);
    if (filters?.areaId) list = list.filter((m) => m.areaId === filters.areaId);
    if (filters?.year) {
      list = list.filter((m) => new Date(m.meetingDate).getFullYear() === filters.year);
    }
    if (filters?.month) {
      list = list.filter((m) => new Date(m.meetingDate).getMonth() + 1 === filters.month);
    }
    list.sort((a, b) => (a.meetingDate < b.meetingDate ? 1 : -1));
    const typeMap = Object.fromEntries(db.meetingTypes.map((t) => [t.id, t.name]));
    return list.map((m) => ({
      ...m,
      meetingTypeName: typeMap[m.meetingTypeId],
      attendees: db.meetingAttendees.filter((a) => a.meetingId === m.id),
    }));
  }

  let q = sb.from('meetings').select('*').order('meeting_date', { ascending: false });
  if (filters?.areaLevel) q = q.eq('area_level', filters.areaLevel);
  if (filters?.areaId) q = q.eq('area_id', filters.areaId);
  if (filters?.year) {
    const y = filters.year;
    const start = `${y}-01-01`;
    const end = `${y}-12-31`;
    q = q.gte('meeting_date', start).lte('meeting_date', end);
  }
  if (filters?.month && filters?.year) {
    const m = String(filters.month).padStart(2, '0');
    const start = `${filters.year}-${m}-01`;
    const lastDay = new Date(filters.year, filters.month, 0).getDate();
    const end = `${filters.year}-${m}-${String(lastDay).padStart(2, '0')}`;
    q = q.gte('meeting_date', start).lte('meeting_date', end);
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  let rows = data || [];
  if (user.level !== 'Central') {
    rows = rows.filter((r) => allowedAreaIds.has(r.area_id));
  }
  const ids = rows.map((r) => r.id);
  let attendees: MeetingAttendee[] = [];
  if (ids.length) {
    const { data: attData, error: attErr } = await sb.from('meeting_attendees').select('*').in('meeting_id', ids);
    if (attErr) throw new Error(attErr.message);
    attendees = (attData || []).map((a) => ({
      meetingId: a.meeting_id,
      staffTypeId: a.staff_type_id,
      attended: a.attended,
    }));
  }
  const { data: typesData } = await sb.from('meeting_types').select('id, name');
  const typeMap = Object.fromEntries((typesData || []).map((t) => [t.id, t.name]));
  return rows.map((r) => ({
    id: r.id,
    areaLevel: r.area_level as StaffChecklistLevel,
    areaId: r.area_id,
    meetingTypeId: r.meeting_type_id,
    meetingTypeName: typeMap[r.meeting_type_id],
    meetingDate: r.meeting_date,
    sequenceNo: r.sequence_no,
    code: r.code,
    details: r.details || '',
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    attendees: attendees.filter((a) => a.meetingId === r.id),
  }));
}

export async function saveMeeting(
  user: PublicUser,
  payload: {
    id?: string;
    areaLevel: StaffChecklistLevel;
    areaId: string;
    meetingTypeId: string;
    meetingDate: string;
    details: string;
    attendees: Array<{ staffTypeId: string; attended: boolean }>;
  },
): Promise<{ success: boolean; message: string; id?: string; code?: string }> {
  if (user.role === 'Viewer') {
    return { success: false, message: 'Viewer tidak boleh merekod mesyuarat' };
  }
  if (!payload.areaLevel || !payload.areaId || !payload.meetingTypeId || !payload.meetingDate) {
    return { success: false, message: 'Data tidak lengkap' };
  }
  if (!(await canEditStaffArea(user, payload.areaLevel, payload.areaId))) {
    return { success: false, message: 'Anda tiada kebenaran merekod kawasan ini' };
  }

  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();

  if (!sb) {
    const db = readDatabase();
    if (!db.meetingTypes.some((t) => t.id === payload.meetingTypeId)) {
      return { success: false, message: 'Jenis mesyuarat tidak dijumpai' };
    }
    if (payload.id) {
      const idx = db.meetings.findIndex((m) => m.id === payload.id);
      if (idx === -1) return { success: false, message: 'Rekod tidak dijumpai' };
      db.meetings[idx] = {
        ...db.meetings[idx],
        meetingTypeId: payload.meetingTypeId,
        meetingDate: payload.meetingDate,
        details: payload.details || '',
        updatedAt: nowIso,
      };
      db.meetingAttendees = db.meetingAttendees.filter((a) => a.meetingId !== payload.id);
      for (const a of payload.attendees || []) {
        db.meetingAttendees.push({
          meetingId: payload.id,
          staffTypeId: a.staffTypeId,
          attended: Boolean(a.attended),
        });
      }
      writeDatabase(db);
      return { success: true, message: 'Rekod mesyuarat dikemas kini', id: payload.id, code: db.meetings[idx].code };
    }
    // create
    const existing = db.meetings.filter(
      (m) => m.areaLevel === payload.areaLevel && m.areaId === payload.areaId,
    );
    const nextSeq = Math.max(0, ...existing.map((m) => m.sequenceNo), 0) + 1;
    const code = `MS${nextSeq}`;
    const id = `M${Date.now()}`;
    db.meetings.push({
      id,
      areaLevel: payload.areaLevel,
      areaId: payload.areaId,
      meetingTypeId: payload.meetingTypeId,
      meetingDate: payload.meetingDate,
      sequenceNo: nextSeq,
      code,
      details: payload.details || '',
      createdBy: user.username,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    for (const a of payload.attendees || []) {
      db.meetingAttendees.push({
        meetingId: id,
        staffTypeId: a.staffTypeId,
        attended: Boolean(a.attended),
      });
    }
    writeDatabase(db);
    return { success: true, message: 'Rekod mesyuarat disimpan', id, code };
  }

  // Supabase
  if (payload.id) {
    const { error } = await sb
      .from('meetings')
      .update({
        meeting_type_id: payload.meetingTypeId,
        meeting_date: payload.meetingDate,
        details: payload.details || '',
      })
      .eq('id', payload.id);
    if (error) return { success: false, message: error.message };
    await sb.from('meeting_attendees').delete().eq('meeting_id', payload.id);
    if (payload.attendees?.length) {
      const { error: aErr } = await sb.from('meeting_attendees').insert(
        payload.attendees.map((a) => ({
          meeting_id: payload.id,
          staff_type_id: a.staffTypeId,
          attended: Boolean(a.attended),
        })),
      );
      if (aErr) return { success: false, message: aErr.message };
    }
    const { data } = await sb.from('meetings').select('code').eq('id', payload.id).maybeSingle();
    return { success: true, message: 'Rekod mesyuarat dikemas kini', id: payload.id, code: data?.code };
  }

  const { data: seqRows } = await sb
    .from('meetings')
    .select('sequence_no')
    .eq('area_level', payload.areaLevel)
    .eq('area_id', payload.areaId)
    .order('sequence_no', { ascending: false })
    .limit(1);
  const nextSeq = ((seqRows && seqRows[0]?.sequence_no) || 0) + 1;
  const code = `MS${nextSeq}`;
  const id = `M${Date.now()}`;
  const { error } = await sb.from('meetings').insert({
    id,
    area_level: payload.areaLevel,
    area_id: payload.areaId,
    meeting_type_id: payload.meetingTypeId,
    meeting_date: payload.meetingDate,
    sequence_no: nextSeq,
    code,
    details: payload.details || '',
    created_by: user.username,
  });
  if (error) return { success: false, message: error.message };
  if (payload.attendees?.length) {
    const { error: aErr } = await sb.from('meeting_attendees').insert(
      payload.attendees.map((a) => ({
        meeting_id: id,
        staff_type_id: a.staffTypeId,
        attended: Boolean(a.attended),
      })),
    );
    if (aErr) return { success: false, message: aErr.message };
  }
  return { success: true, message: 'Rekod mesyuarat disimpan', id, code };
}

export async function deleteMeeting(
  user: PublicUser,
  meetingId: string,
): Promise<{ success: boolean; message: string }> {
  if (user.role === 'Viewer') {
    return { success: false, message: 'Viewer tidak boleh memadam rekod' };
  }
  const sb = getSupabaseAdmin();
  if (!sb) {
    const db = readDatabase();
    const idx = db.meetings.findIndex((m) => m.id === meetingId);
    if (idx === -1) return { success: false, message: 'Rekod tidak dijumpai' };
    const m = db.meetings[idx];
    if (!(await canEditStaffArea(user, m.areaLevel, m.areaId))) {
      return { success: false, message: 'Anda tiada kebenaran memadam kawasan ini' };
    }
    db.meetings.splice(idx, 1);
    db.meetingAttendees = db.meetingAttendees.filter((a) => a.meetingId !== meetingId);
    writeDatabase(db);
    return { success: true, message: 'Rekod mesyuarat dipadam' };
  }
  const { data: row } = await sb.from('meetings').select('area_level, area_id').eq('id', meetingId).maybeSingle();
  if (!row) return { success: false, message: 'Rekod tidak dijumpai' };
  if (!(await canEditStaffArea(user, row.area_level as StaffChecklistLevel, row.area_id))) {
    return { success: false, message: 'Anda tiada kebenaran memadam kawasan ini' };
  }
  const { error } = await sb.from('meetings').delete().eq('id', meetingId);
  if (error) return { success: false, message: error.message };
  return { success: true, message: 'Rekod mesyuarat dipadam' };
}
