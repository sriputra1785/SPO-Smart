/**
 * ============================================================================
 * src/services/api.ts — ศูนย์กลางการเรียก API (รองรับทั้ง Express Backend และ GitHub Pages + Supabase)
 * ============================================================================
 * 1. เมื่อรันผ่าน Node.js/Express (Local Dev หรือ AI Studio Preview)
 *    จะเรียก REST API ภายใต้ /api/* ตามปกติ
 * 2. เมื่อ Deploy แบบ Static บน GitHub Pages (ไม่มี Node.js Server)
 *    จะสลับไปเชื่อมต่อ Supabase โดยตรงผ่าน src/services/supabaseClient.ts อัตโนมัติ
 */

import type {
  AreaLevel,
  ClearDataPayload,
  ClearDataResult,
  DashboardData,
  DataBackupBundle,
  EaFieldType,
  EaMeta,
  EaRecord,
  EaRecordStatus,
  EBudgetData,
  EBudgetQuarter,
  FinanceReportRow,
  FinanceType,
  FinanceYear,
  MeetingRecord,
  MeetingType,
  MeetingTypePayload,
  MeetingTypeRole,
  MenuPermissions,
  NotificationConfig,
  PopGroup,
  PopGroupMember,
  PopulationRecord,
  SettingsData,
  StaffChecklistData,
  StaffChecklistLevel,
  StaffChecklistStatus,
  StaffChecklistType,
  UserProfile,
} from '../types';
import {
  sbAddGroupMember,
  sbClearScopedData,
  sbDeletePopulationProfile,
  sbFetchAuthStatus,
  sbFetchBackupDataset,
  sbFetchDashboardData,
  sbFetchFinanceRecords,
  sbFetchFinanceReport,
  sbFetchFinanceTypes,
  sbFetchFinanceYears,
  sbFetchGroupMembers,
  sbFetchKaderReport,
  sbFetchMenuPermissions,
  sbFetchNotificationConfig,
  sbFetchPopGroups,
  sbFetchPopulationList,
  sbFetchSettingsData,
  sbFetchStaffChecklist,
  sbCancelLogin2FA,
  sbLoginUser,
  sbResendLogin2FA,
  sbVerifyLogin2FA,
  sbManagePopGroup,
  sbRemoveGroupMember,
  sbSaveFinanceRecords,
  sbSaveFinanceType,
  sbSaveFinanceYear,
  sbSaveMenuPermissions,
  sbSaveNotificationConfig,
  sbSavePopulationProfile,
  sbSaveSettingsArea,
  sbSaveSettingsUser,
  sbSaveStaffChecklistType,
  sbFetchFinancePeople,
  sbFetchFinancePersonRecords,
  sbSaveFinancePersonRecords,
  sbSaveTugasItem,
  sbSetStaffChecklistStatus,
  sbSetupInitialAdmin,
  sbSignOut,
  sbTestTelegramNotification,
  sbUpdateMyProfile,
  sbFetchMeetingMeta,
  sbSaveMeetingType,
  sbFetchMeetings,
  sbSaveMeeting,
  sbDeleteMeeting,
  sbEBDeleteExpense,
  sbEBDeleteIncome,
  sbEBFetchData,
  sbEBSaveCategory,
  sbEBSaveExpense,
  sbEBSaveIncome,
  sbEBSaveType,
  sbApproveEaRecord,
  sbDeleteEaCategory,
  sbDeleteEaMenu,
  sbDeleteEaQuestion,
  sbFetchEaMeta,
  sbFetchEaRecord,
  sbPublishEaForm,
  sbReopenEaRecord,
  sbSaveEaCategory,
  sbSaveEaMenu,
  sbSaveEaQuestion,
  sbSaveEaRecord,
  sbSubmitEaRecord,
} from './supabaseClient';

/** ตัวแปรเก็บ Bearer Token ใน Memory (ไม่เก็บใน localStorage เพื่อความปลอดภัย) */
let authToken: string | null = null;

/** ระบุว่ากำลังทำงานในโหมด Static (GitHub Pages + Supabase Direct) หรือไม่ */
let staticSupabaseMode: boolean | null =
  import.meta.env.VITE_STATIC_SUPABASE === 'true' ||
  (typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io'))
    ? true
    : null;

function isDirectSupabaseMode(): boolean {
  return staticSupabaseMode === true;
}

export function setAuthToken(token: string | null): void {
  authToken = token;
  if (token === null && isDirectSupabaseMode()) {
    void sbSignOut();
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const response = await fetch(url, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Ralat pelayan (${response.status})`);
  }
  const data = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) {
    throw new Error(data.message || `Ralat pelayan (${response.status})`);
  }
  return data;
}

// ============================================================================
// 1. AUTHENTICATION API
// ============================================================================

export async function fetchAuthStatus(): Promise<{ setupRequired: boolean }> {
  if (isDirectSupabaseMode()) {
    return sbFetchAuthStatus();
  }

  try {
    const res = await fetch('/api/auth/status');
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      staticSupabaseMode = false;
      return (await res.json()) as { setupRequired: boolean };
    }
  } catch {
    // กรณีไม่มี Express Backend ให้ลองโหมด Direct Supabase
  }

  if (import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY) {
    staticSupabaseMode = true;
    return sbFetchAuthStatus();
  }

  throw new Error('Tidak dapat menyambung ke pelayan API atau pangkalan data Supabase.');
}

export function setupInitialAdmin(payload: {
  username: string;
  name: string;
  email: string;
  password: string;
}): Promise<{ success: boolean; user: UserProfile; token: string }> {
  if (isDirectSupabaseMode()) {
    return sbSetupInitialAdmin(payload);
  }
  return requestJson('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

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
  if (isDirectSupabaseMode()) {
    return sbLoginUser(username, password);
  }
  return requestJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

/** ยืนยันรหัส 2FA ที่ส่งเข้า Telegram (แอดมินส่วนกลาง) */
export function verifyLogin2FA(
  username: string,
  code: string,
): Promise<{ success: boolean; user: UserProfile; token: string }> {
  if (isDirectSupabaseMode()) {
    return sbVerifyLogin2FA(code);
  }
  return requestJson('/api/auth/verify-2fa', {
    method: 'POST',
    body: JSON.stringify({ username, code }),
  });
}

/** ขอรหัส 2FA ใหม่ (โหมด Server ให้ล็อกอินใหม่เพื่อรับรหัสใหม่) */
export function resendLogin2FA(
  username: string,
  password: string,
): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbResendLogin2FA();
  }
  return requestJson<{ success: boolean }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  }).then(() => ({ success: true, message: 'Kod baharu telah dihantar ke Telegram.' }));
}

/** ยกเลิกขั้นตอนยืนยัน 2FA */
export function cancelLogin2FA(): void {
  if (isDirectSupabaseMode()) {
    void sbCancelLogin2FA();
  }
}

// ============================================================================
// 2. DASHBOARD API
// ============================================================================

export function fetchDashboardData(params?: {
  simLevel?: AreaLevel;
  simAreaId?: string;
  month?: string;
}): Promise<DashboardData> {
  if (isDirectSupabaseMode()) {
    return sbFetchDashboardData(params);
  }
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

export function fetchPopulationList(level?: AreaLevel, areaId?: string): Promise<PopulationRecord[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchPopulationList(level, areaId);
  }
  const qs = new URLSearchParams();
  if (level) qs.set('level', level);
  if (areaId !== undefined) qs.set('areaId', areaId);
  const query = qs.toString();
  return requestJson(`/api/population${query ? `?${query}` : ''}`);
}

export function savePopulationProfile(
  data: Partial<PopulationRecord>,
): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSavePopulationProfile(data);
  }
  return requestJson('/api/population', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function deletePopulationProfile(uuid: string): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbDeletePopulationProfile(uuid);
  }
  return requestJson(`/api/population/${encodeURIComponent(uuid)}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// 4. POPULATION GROUPING API
// ============================================================================

export function fetchPopGroups(level?: AreaLevel, areaId?: string): Promise<PopGroup[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchPopGroups(level, areaId);
  }
  const qs = new URLSearchParams();
  if (level) qs.set('level', level);
  if (areaId !== undefined) qs.set('areaId', areaId);
  const query = qs.toString();
  return requestJson(`/api/groups${query ? `?${query}` : ''}`);
}

export function managePopGroup(
  action: 'add' | 'edit' | 'delete',
  data: Partial<PopGroup> & { id?: string },
): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbManagePopGroup(action, data);
  }
  return requestJson('/api/groups', {
    method: 'POST',
    body: JSON.stringify({ action, ...data }),
  });
}

export function fetchGroupMembers(groupId: string): Promise<PopGroupMember[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchGroupMembers(groupId);
  }
  return requestJson(`/api/groups/${encodeURIComponent(groupId)}/members`);
}

export function addGroupMember(groupId: string, uuid: string): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbAddGroupMember(groupId, uuid);
  }
  return requestJson(`/api/groups/${encodeURIComponent(groupId)}/members`, {
    method: 'POST',
    body: JSON.stringify({ uuid }),
  });
}

export function removeGroupMember(groupId: string, uuid: string): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbRemoveGroupMember(groupId, uuid);
  }
  return requestJson(`/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(uuid)}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// 5. FINANCE API
// ============================================================================

export function fetchFinanceYears(): Promise<FinanceYear[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchFinanceYears();
  }
  return requestJson('/api/finance/years');
}

export function saveFinanceYear(payload: {
  action: 'add' | 'edit' | 'delete';
  year: number;
  isActive?: boolean;
  oldYear?: number;
}): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveFinanceYear(payload);
  }
  return requestJson('/api/finance/years', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchFinanceTypes(): Promise<FinanceType[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchFinanceTypes();
  }
  return requestJson('/api/finance/types');
}

export function saveFinanceType(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  colsCount?: number;
}): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveFinanceType(payload);
  }
  return requestJson('/api/finance/types', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchFinanceRecords(
  year: string,
  month: string,
  type: string,
  /** Z ที่แอดมิน Y/Central เลือกบันทึก (ว่าง = ขอบเขตเดิมของผู้ใช้) */
  districtId?: string,
): Promise<Record<string, { val1: number; val2: number }>> {
  if (isDirectSupabaseMode()) {
    return sbFetchFinanceRecords(year, month, type, districtId);
  }
  const qs = new URLSearchParams({ year, month, type });
  if (districtId) qs.set('districtId', districtId);
  return requestJson(`/api/finance/records?${qs.toString()}`);
}

export function saveFinanceRecords(
  items: Array<{ year: string; month: string; type: string; subdistrict: string; val1: number; val2: number }>,
  /** Z ที่แอดมิน Y/Central เลือกบันทึก (ว่าง = ขอบเขตเดิมของผู้ใช้) */
  districtId?: string,
): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveFinanceRecords(items, districtId);
  }
  return requestJson('/api/finance/records', {
    method: 'POST',
    body: JSON.stringify({ items, districtId }),
  });
}

// ============================================================================
// 6. REPORTS API
// ============================================================================

export function fetchFinanceReport(level?: AreaLevel, areaId?: string): Promise<FinanceReportRow[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchFinanceReport(level, areaId);
  }
  const qs = new URLSearchParams();
  if (level) qs.set('level', level);
  if (areaId !== undefined) qs.set('areaId', areaId);
  const query = qs.toString();
  return requestJson(`/api/reports/finance${query ? `?${query}` : ''}`);
}

export function fetchKaderReport(params: {
  level: AreaLevel;
  areaId: string;
  periodType: 'yearly' | 'monthly';
  periodValue: string;
}): Promise<PopulationRecord[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchKaderReport(params);
  }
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

export function fetchSettingsData(): Promise<SettingsData> {
  if (isDirectSupabaseMode()) {
    return sbFetchSettingsData();
  }
  return requestJson('/api/settings');
}

export function updateMyProfile(payload: {
  name: string;
  email: string;
  oldPwd?: string;
  newPwd?: string;
}): Promise<{ success: boolean; message: string; user: UserProfile }> {
  if (isDirectSupabaseMode()) {
    return sbUpdateMyProfile(payload);
  }
  return requestJson('/api/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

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
  if (isDirectSupabaseMode()) {
    return sbSaveSettingsUser(payload);
  }
  return requestJson('/api/settings/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function saveSettingsArea(payload: {
  areaType: 'Province' | 'District' | 'SubDistrict' | 'Village';
  action: 'add' | 'edit' | 'delete';
  id: string;
  oldId?: string;
  name?: string;
  parentId?: string;
  no?: string;
}): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveSettingsArea(payload);
  }
  return requestJson('/api/settings/areas', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMenuPermissions(): Promise<Record<string, MenuPermissions>> {
  if (isDirectSupabaseMode()) {
    return sbFetchMenuPermissions();
  }
  return requestJson('/api/settings/permissions');
}

export function saveMenuPermissions(
  permissions: Record<string, MenuPermissions>,
): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveMenuPermissions(permissions);
  }
  return requestJson('/api/settings/permissions', {
    method: 'POST',
    body: JSON.stringify(permissions),
  });
}

export function saveTugasItem(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  number?: string;
  levels?: string[];
}): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveTugasItem(payload);
  }
  return requestJson('/api/settings/tugas', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ----------------------------------------------------------------------------
// เช็กลิสต์ความครบถ้วนของพนักงานในแต่ละ Y / Z / R
// ----------------------------------------------------------------------------

export function fetchStaffChecklist(): Promise<StaffChecklistData> {
  if (isDirectSupabaseMode()) {
    return sbFetchStaffChecklist();
  }
  return requestJson('/api/staff-checklist');
}

export function saveStaffChecklistType(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  levels?: StaffChecklistLevel[];
}): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveStaffChecklistType(payload);
  }
  return requestJson('/api/staff-checklist/types', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setStaffChecklistStatus(payload: {
  areaLevel: StaffChecklistStatus['areaLevel'];
  areaId: string;
  typeId: string;
  isComplete: boolean;
}): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSetStaffChecklistStatus(payload);
  }
  return requestJson('/api/staff-checklist/status', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ----------------------------------------------------------------------------
// E-MS — Rekod Mesyuarat
// ----------------------------------------------------------------------------

export function fetchMeetingMeta(): Promise<{
  types: MeetingType[];
  typeRoles: MeetingTypeRole[];
  staffTypes: StaffChecklistType[];
}> {
  if (isDirectSupabaseMode()) {
    return sbFetchMeetingMeta();
  }
  return requestJson('/api/meetings/meta');
}

export function saveMeetingType(
  payload: MeetingTypePayload,
): Promise<{ success: boolean; message: string; id?: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveMeetingType(payload);
  }
  return requestJson('/api/meetings/types', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMeetings(filters?: {
  areaLevel?: StaffChecklistLevel;
  areaId?: string;
  year?: number;
  month?: number;
}): Promise<MeetingRecord[]> {
  if (isDirectSupabaseMode()) {
    return sbFetchMeetings(filters);
  }
  const qs = new URLSearchParams();
  if (filters?.areaLevel) qs.set('areaLevel', filters.areaLevel);
  if (filters?.areaId) qs.set('areaId', filters.areaId);
  if (filters?.year) qs.set('year', String(filters.year));
  if (filters?.month) qs.set('month', String(filters.month));
  const q = qs.toString();
  return requestJson(`/api/meetings${q ? `?${q}` : ''}`);
}

export function saveMeeting(payload: {
  id?: string;
  areaLevel: StaffChecklistLevel;
  areaId: string;
  meetingTypeId: string;
  meetingDate: string;
  details: string;
  attendees: Array<{ staffTypeId: string; attended: boolean }>;
}): Promise<{ success: boolean; message: string; id?: string; code?: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveMeeting(payload);
  }
  return requestJson('/api/meetings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteMeeting(id: string): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbDeleteMeeting(id);
  }
  return requestJson(`/api/meetings/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ----------------------------------------------------------------------------
// E-Budget — ระบบงบประมาณ (รองรับเฉพาะโหมด GitHub Pages + Supabase)
// ----------------------------------------------------------------------------

function requireEBudgetMode(): void {
  if (!isDirectSupabaseMode()) {
    throw new Error(
      'E-Budget memerlukan mod GitHub Pages + Supabase (tetapkan VITE_STATIC_SUPABASE=true atau deploy ke GitHub Pages).',
    );
  }
}

export async function fetchEBudgetData(): Promise<EBudgetData> {
  requireEBudgetMode();
  return sbEBFetchData();
}

export async function saveEBudgetIncome(payload: {
  id?: string;
  budgetType: string;
  item: string;
  allocated: number;
}): Promise<{ success: boolean; message: string }> {
  requireEBudgetMode();
  return sbEBSaveIncome(payload);
}

export async function deleteEBudgetIncome(id: string): Promise<{ success: boolean; message: string }> {
  requireEBudgetMode();
  return sbEBDeleteIncome(id);
}

export async function saveEBudgetExpense(payload: {
  id?: string;
  budgetType: string;
  item: string;
  amount: number;
  quarter: EBudgetQuarter;
}): Promise<{ success: boolean; message: string }> {
  requireEBudgetMode();
  return sbEBSaveExpense(payload);
}

export async function deleteEBudgetExpense(id: string): Promise<{ success: boolean; message: string }> {
  requireEBudgetMode();
  return sbEBDeleteExpense(id);
}

export async function saveEBudgetType(payload: {
  action: 'add' | 'rename' | 'delete';
  name: string;
  newName?: string;
}): Promise<{ success: boolean; message: string }> {
  requireEBudgetMode();
  return sbEBSaveType(payload);
}

export async function saveEBudgetCategory(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  budgetType?: string;
  item?: string;
}): Promise<{ success: boolean; message: string }> {
  requireEBudgetMode();
  return sbEBSaveCategory(payload);
}

export function fetchNotificationConfig(level = 'Central'): Promise<NotificationConfig> {
  if (isDirectSupabaseMode()) {
    return sbFetchNotificationConfig(level);
  }
  return requestJson(`/api/settings/notifications?level=${encodeURIComponent(level)}`);
}

export function saveNotificationConfig(
  config: NotificationConfig,
  level = 'Central',
): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbSaveNotificationConfig(config, level);
  }
  return requestJson('/api/settings/notifications', {
    method: 'POST',
    body: JSON.stringify({ config, level }),
  });
}

export function testTelegramNotification(
  token: string,
  chatId: string,
): Promise<{ success: boolean; message: string }> {
  if (isDirectSupabaseMode()) {
    return sbTestTelegramNotification(token, chatId);
  }
  return requestJson('/api/settings/notifications/test-telegram', {
    method: 'POST',
    body: JSON.stringify({ token, chatId }),
  });
}

// ============================================================================
// 8. BACKUP & SCOPED CLEAR DATA API
// ============================================================================

export function fetchBackupDataset(
  provinceId = 'ALL',
  districtId = 'ALL',
  targetEmail?: string,
): Promise<DataBackupBundle> {
  if (isDirectSupabaseMode()) {
    return sbFetchBackupDataset(provinceId, districtId, targetEmail);
  }
  const qs = new URLSearchParams({ provinceId, districtId });
  if (targetEmail !== undefined) qs.set('targetEmail', targetEmail);
  return requestJson(`/api/data/backup?${qs.toString()}`);
}

export function clearScopedData(payload: ClearDataPayload): Promise<ClearDataResult> {
  if (isDirectSupabaseMode()) {
    return sbClearScopedData(payload);
  }
  return requestJson('/api/data/clear', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ----------------------------------------------------------------------------
// E-Area — ระบบบันทึกข้อมูลแบบฟอร์มยืดหยุ่น แยกตามพื้นที่
// ----------------------------------------------------------------------------

function requireEaMode(): void {
  if (!isDirectSupabaseMode()) {
    throw new Error(
      'E-Area ต้องใช้โหมด GitHub Pages + Supabase (ตั้ง VITE_STATIC_SUPABASE=true หรือ deploy ขึ้น GitHub Pages)',
    );
  }
}

export async function fetchEaMeta(): Promise<EaMeta> {
  requireEaMode();
  return sbFetchEaMeta();
}

export async function saveEaMenu(payload: {
  menuId?: string;
  menuName: string;
  description?: string;
  icon?: string;
  status?: 'active' | 'inactive';
}): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbSaveEaMenu(payload);
}

export async function deleteEaMenu(menuId: string): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbDeleteEaMenu(menuId);
}

export async function saveEaCategory(payload: {
  categoryId?: string;
  menuId: string;
  categoryName: string;
  description?: string;
}): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbSaveEaCategory(payload);
}

export async function deleteEaCategory(categoryId: string): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbDeleteEaCategory(categoryId);
}

export async function saveEaQuestion(payload: {
  questionId?: string;
  categoryId: string;
  questionLabel: string;
  fieldType: EaFieldType;
  description?: string;
  unit?: string;
  isRequired?: boolean;
  showDashboard?: boolean;
  options?: Array<{ optionLabel: string; optionValue: string; sortOrder: number }>;
}): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbSaveEaQuestion(payload);
}

export async function deleteEaQuestion(questionId: string): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbDeleteEaQuestion(questionId);
}

export async function publishEaForm(menuId: string): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbPublishEaForm(menuId);
}

export async function fetchEaRecord(
  menuId: string,
  areaLevel: AreaLevel | string,
  areaId: string,
): Promise<EaRecord | null> {
  requireEaMode();
  return sbFetchEaRecord(menuId, areaLevel, areaId);
}

export async function saveEaRecord(payload: {
  recordId?: string;
  menuId: string;
  areaLevel: AreaLevel | string;
  areaId: string;
  values: Record<string, string | number | string[] | null>;
  status?: EaRecordStatus;
}): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbSaveEaRecord(payload);
}

export async function submitEaRecord(
  menuId: string,
  areaLevel: AreaLevel | string,
  areaId: string,
): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbSubmitEaRecord(menuId, areaLevel, areaId);
}

export async function approveEaRecord(recordId: string): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbApproveEaRecord(recordId);
}

export async function reopenEaRecord(recordId: string): Promise<{ success: boolean; message: string }> {
  requireEaMode();
  return sbReopenEaRecord(recordId);
}

// ---------- Kewangan รายคน (รองรับเฉพาะโหมด Supabase โดยตรง) ----------
function requireDirect() {
  if (!isDirectSupabaseMode()) throw new Error('Kewangan memerlukan mod Supabase terus');
}
export async function fetchFinancePeople(...args: Parameters<typeof sbFetchFinancePeople>) {
  requireDirect();
  return sbFetchFinancePeople(...args);
}
export async function fetchFinancePersonRecords(...args: Parameters<typeof sbFetchFinancePersonRecords>) {
  requireDirect();
  return sbFetchFinancePersonRecords(...args);
}
export async function saveFinancePersonRecords(...args: Parameters<typeof sbSaveFinancePersonRecords>) {
  requireDirect();
  return sbSaveFinancePersonRecords(...args);
}
