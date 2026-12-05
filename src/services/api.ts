/**
 * ============================================================================
 * src/services/api.ts — ศูนย์กลางการเรียก API (แทนที่ google.script.run ทั้งหมด)
 * ============================================================================
 * ไฟล์นี้รวบรวมเมธอดสำหรับสื่อสารกับ Express Backend ผ่าน fetch API
 * โดยเก็บ Session Bearer Token ไว้ใน Memory ของแอปพลิเคชันเท่านั้น (ปลอดภัยกว่า localStorage)
 * และแนบ Header Authorization: Bearer <token> อัตโนมัติในทุก Request ที่ต้องการสิทธิ์
 */

import type {
  AreaLevel,
  DashboardData,
  FinanceReportRow,
  FinanceType,
  FinanceYear,
  MenuPermissions,
  NotificationConfig,
  PopGroup,
  PopGroupMember,
  PopulationRecord,
  SettingsData,
  UserProfile,
} from '../types';

/** ตัวแปรเก็บ Bearer Token ใน Memory (จะถูกล้างทันทีเมื่อ Logout หรือรีเฟรชหน้าเพื่อความปลอดภัย) */
let authToken: string | null = null;

/**
 * กำหนดหรือล้าง Session Bearer Token ใน Memory
 * @param token สตริง Token จาก Backend หรือ null เมื่อออกจากระบบ
 */
export function setAuthToken(token: string | null): void {
  authToken = token;
}

/**
 * ตรวจสอบว่ามี Session Token อยู่ใน Memory หรือไม่
 * @returns Token ปัจจุบันหรือ null
 */
export function getAuthToken(): string | null {
  return authToken;
}

/**
 * ฟังก์ชันตัวช่วยกลางสำหรับส่ง HTTP Request และแปลง JSON Response
 * @param url เส้นทาง API เช่น "/api/dashboard"
 * @param options ตัวเลือก RequestInit ของ fetch
 * @returns ข้อมูล JSON ที่แปลง Type แล้ว หรือโยน Error เมื่อสถานะไม่สำเร็จ
 */
async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const response = await fetch(url, { ...options, headers });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) {
    throw new Error(data.message || `Ralat pelayan (${response.status})`);
  }
  return data;
}

// ============================================================================
// 1. AUTHENTICATION API
// ============================================================================

/** ตรวจสอบสถานะการตั้งค่าเริ่มต้น (First-Run Admin Setup) */
export function fetchAuthStatus(): Promise<{ setupRequired: boolean }> {
  return requestJson('/api/auth/status');
}

/** สร้างบัญชี Pentadbir (Admin) คนแรกของระบบ */
export function setupInitialAdmin(payload: {
  username: string;
  name: string;
  email: string;
  password: string;
}): Promise<{ success: boolean; user: UserProfile; token: string }> {
  return requestJson('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** เข้าสู่ระบบด้วย Username และ Password (แทน google.script.run.authenticateUser) */
export function loginUser(
  username: string,
  password: string,
): Promise<{
  success: boolean;
  require2FA: boolean;
  username?: string;
  user?: UserProfile;
  token?: string;
}> {
  return requestJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

/** ยืนยันรหัส OTP 2FA (แทน google.script.run.verify2FACode) */
export function verify2FACode(
  username: string,
  code: string,
): Promise<{ success: boolean; user: UserProfile; token: string }> {
  return requestJson('/api/auth/verify-2fa', {
    method: 'POST',
    body: JSON.stringify({ username, code }),
  });
}

// ============================================================================
// 2. DASHBOARD API
// ============================================================================

/** ดึงข้อมูลสรุป Dashboard (แทน google.script.run.getDashboardData) */
export function fetchDashboardData(params?: {
  simLevel?: AreaLevel;
  simAreaId?: string;
  month?: string;
}): Promise<DashboardData> {
  const qs = new URLSearchParams();
  if (params?.simLevel) qs.set('simLevel', params.simLevel);
  if (params?.simAreaId !== undefined) qs.set('simAreaId', params.simAreaId);
  if (params?.month) qs.set('month', params.month);
  const query = qs.toString();
  return requestJson(`/api/dashboard${query ? `?${query}` : ''}`);
}

// ============================================================================
// 3. POPULATION & ID CARD API
// ============================================================================

/** ดึงรายชื่อประชากรตามสิทธิ์พื้นที่ (แทน getPopProfileReportData) */
export function fetchPopulationList(level?: AreaLevel, areaId?: string): Promise<PopulationRecord[]> {
  const qs = new URLSearchParams();
  if (level) qs.set('level', level);
  if (areaId !== undefined) qs.set('areaId', areaId);
  const query = qs.toString();
  return requestJson(`/api/population${query ? `?${query}` : ''}`);
}

/** บันทึกหรือแก้ไขข้อมูลประชากรรายบุคคล (แทน savePopProfile) */
export function savePopulationProfile(
  data: Partial<PopulationRecord>,
): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/population', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

/** ลบข้อมูลประชากรรายบุคคล (แทน deletePopProfile) */
export function deletePopulationProfile(uuid: string): Promise<{ success: boolean; message: string }> {
  return requestJson(`/api/population/${encodeURIComponent(uuid)}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// 4. POPULATION GROUPING API
// ============================================================================

/** ดึงรายการกลุ่มเป้าหมายทั้งหมด (แทน getPopGroups) */
export function fetchPopGroups(level?: AreaLevel, areaId?: string): Promise<PopGroup[]> {
  const qs = new URLSearchParams();
  if (level) qs.set('level', level);
  if (areaId !== undefined) qs.set('areaId', areaId);
  const query = qs.toString();
  return requestJson(`/api/groups${query ? `?${query}` : ''}`);
}

/** สร้าง / แก้ไข / ลบกลุ่มเป้าหมาย (แทน managePopGroup) */
export function managePopGroup(
  action: 'add' | 'edit' | 'delete',
  data: Partial<PopGroup> & { id?: string },
): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/groups', {
    method: 'POST',
    body: JSON.stringify({ action, ...data }),
  });
}

/** ดึงรายชื่อสมาชิกภายในกลุ่ม (แทน getGroupMembers) */
export function fetchGroupMembers(groupId: string): Promise<PopGroupMember[]> {
  return requestJson(`/api/groups/${encodeURIComponent(groupId)}/members`);
}

/** เพิ่มสมาชิกเข้ากลุ่ม (แทน addMemberToGroup) */
export function addGroupMember(groupId: string, uuid: string): Promise<{ success: boolean; message: string }> {
  return requestJson(`/api/groups/${encodeURIComponent(groupId)}/members`, {
    method: 'POST',
    body: JSON.stringify({ uuid }),
  });
}

/** ลบสมาชิกออกจากกลุ่ม (แทน removeMemberFromGroup) */
export function removeGroupMember(groupId: string, uuid: string): Promise<{ success: boolean; message: string }> {
  return requestJson(`/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(uuid)}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// 5. FINANCE API
// ============================================================================

/** ดึงรายการปีงบประมาณ (แทน getFinanceYears / getBudgetYears) */
export function fetchFinanceYears(): Promise<FinanceYear[]> {
  return requestJson('/api/finance/years');
}

/** จัดการปีงบประมาณ (แทน saveBudgetYear / addFinanceYear / editFinanceYear / deleteFinanceYear) */
export function saveFinanceYear(payload: {
  action: 'add' | 'edit' | 'delete';
  year: number;
  isActive?: boolean;
  oldYear?: number;
}): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/finance/years', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** ดึงรายการประเภทงบประมาณ (แทน getFinanceTypes / getBudgetTypes) */
export function fetchFinanceTypes(): Promise<FinanceType[]> {
  return requestJson('/api/finance/types');
}

/** จัดการประเภทงบประมาณ (แทน saveBudgetType / addFinanceType / editFinanceType / deleteFinanceType) */
export function saveFinanceType(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  colsCount?: number;
}): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/finance/types', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** ดึงตัวเลขการเงินรายเดือนของแต่ละ R (แทน getFinanceRecords) */
export function fetchFinanceRecords(
  year: string,
  month: string,
  type: string,
): Promise<Record<string, { val1: number; val2: number }>> {
  const qs = new URLSearchParams({ year, month, type });
  return requestJson(`/api/finance/records?${qs.toString()}`);
}

/** บันทึกข้อมูลการเงินแบบรายการเดียวหรือหลายรายการพร้อมกัน (แทน saveFinanceRecord / saveFinanceRecordsBatch) */
export function saveFinanceRecords(
  items: Array<{ year: string; month: string; type: string; subdistrict: string; val1: number; val2: number }>,
): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/finance/records', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

// ============================================================================
// 6. REPORTS API
// ============================================================================

/** ดึงข้อมูลการเงินสำหรับหน้ารายงาน (แทน getFinanceDataForReport) */
export function fetchFinanceReport(level?: AreaLevel, areaId?: string): Promise<FinanceReportRow[]> {
  const qs = new URLSearchParams();
  if (level) qs.set('level', level);
  if (areaId !== undefined) qs.set('areaId', areaId);
  const query = qs.toString();
  return requestJson(`/api/reports/finance${query ? `?${query}` : ''}`);
}

/** ดึงข้อมูลประชากรสำหรับสร้าง Excel Borang Kader Organisasi (แทน getKaderReportData) */
export function fetchKaderReport(params: {
  level: AreaLevel;
  areaId: string;
  periodType: 'yearly' | 'monthly';
  periodValue: string;
}): Promise<PopulationRecord[]> {
  const qs = new URLSearchParams({
    level: params.level,
    areaId: params.areaId,
    periodType: params.periodType,
    periodValue: params.periodValue,
  });
  return requestJson(`/api/reports/kader?${qs.toString()}`);
}

// ============================================================================
// 7. SETTINGS, PERMISSIONS & NOTIFICATIONS API
// ============================================================================

/** ดึงข้อมูลพื้นที่ ผู้ใช้งาน และ Tugas (แทน getSettingsData) */
export function fetchSettingsData(): Promise<SettingsData> {
  return requestJson('/api/settings');
}

/** อัปเดตโปรไฟล์และรหัสผ่านส่วนตัว (แทน updateProfile) */
export function updateMyProfile(payload: {
  name: string;
  email: string;
  oldPwd?: string;
  newPwd?: string;
}): Promise<{ success: boolean; message: string; user: UserProfile }> {
  return requestJson('/api/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

/** จัดการบัญชีผู้ใช้ (แทน saveUser) */
export function saveSettingsUser(payload: {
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
}): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/settings/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** จัดการโครงสร้างพื้นที่ Y/Z/R/KP (แทน saveArea) */
export function saveSettingsArea(payload: {
  areaType: 'Province' | 'District' | 'SubDistrict' | 'Village';
  action: 'add' | 'edit' | 'delete';
  id: string;
  oldId?: string;
  name?: string;
  parentId?: string;
  no?: string;
}): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/settings/areas', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** ดึงสิทธิ์เมนูตามบทบาท (แทน getMenuPermissions) */
export function fetchMenuPermissions(): Promise<Record<string, MenuPermissions>> {
  return requestJson('/api/settings/permissions');
}

/** บันทึกสิทธิ์เมนูตามบทบาท (แทน saveMenuPermissions) */
export function saveMenuPermissions(
  permissions: Record<string, MenuPermissions>,
): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/settings/permissions', {
    method: 'POST',
    body: JSON.stringify(permissions),
  });
}

/** จัดการรายการ Tugas (แทน saveTugasItem) */
export function saveTugasItem(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  number?: string;
}): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/settings/tugas', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** ดึงการตั้งค่าการแจ้งเตือนความปลอดภัย (แทน getSystemConfig) */
export function fetchNotificationConfig(level = 'Central'): Promise<NotificationConfig> {
  return requestJson(`/api/settings/notifications?level=${encodeURIComponent(level)}`);
}

/** บันทึกการตั้งค่าการแจ้งเตือนความปลอดภัย (แทน saveSystemConfig) */
export function saveNotificationConfig(
  config: NotificationConfig,
  level = 'Central',
): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/settings/notifications', {
    method: 'POST',
    body: JSON.stringify({ config, level }),
  });
}

/** ทดสอบส่งข้อความแจ้งเตือนผ่าน Telegram (แทน testTelegramMessage) */
export function testTelegramNotification(
  token: string,
  chatId: string,
): Promise<{ success: boolean; message: string }> {
  return requestJson('/api/settings/notifications/test-telegram', {
    method: 'POST',
    body: JSON.stringify({ token, chatId }),
  });
}
