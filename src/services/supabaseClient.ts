/**
 * ============================================================================
 * src/services/supabaseClient.ts — ตัวเชื่อมต่อ Supabase โดยตรงฝั่ง Browser (Static / GitHub Pages Mode)
 * ============================================================================
 * ใช้เฉพาะ VITE_SUPABASE_URL และ VITE_SUPABASE_ANON_KEY (Public Key) ร่วมกับ
 * Supabase Auth + PostgreSQL Row Level Security (RLS) เพื่อให้สามารถ Deploy บน
 * GitHub Pages ได้โดยตรงโดยไม่ต้องตั้ง Node.js/Express Server แยก
 * หมายเหตุ: เก็บ Session ไว้ใน Memory เท่านั้น (persistSession: false) เพื่อความปลอดภัย
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { buildRoster, groupsOfArea, ownLevelFinanceRecords } from '../utils/financeMembers';
import type { FinanceMember, FinancePeriod, FinanceRoster, SavedMemberRow } from '../utils/financeMembers';
import type {
  ActivityLog,
  AreaLevel,
  ClearDataPayload,
  ClearDataResult,
  DashboardData,
  DataBackupBundle,
  DistrictItem,
  EaCategory,
  EaFieldType,
  EaMenu,
  EaMeta,
  EaQuestion,
  EaQuestionOption,
  EaRecord,
  EaRecordStatus,
  EBudgetData,
  EBudgetQuarter,
  FinanceIncomeRow,
  FinanceReportRow,
  FinanceType,
  FinanceYear,
  MenuPermissions,
  NotificationConfig,
  PopGroup,
  PopGroupMember,
  PopulationRecord,
  ProvinceItem,
  SettingsData,
  SettingsUserItem,
  StaffChecklistData,
  StaffChecklistLevel,
  StaffChecklistStatus,
  StaffChecklistType,
  SubDistrictItem,
  TugasItem,
  UserProfile,
  VillageItem,
} from '../types';

const DEFAULT_ROLE_PERMISSIONS: Record<string, MenuPermissions> = {
  Admin: { population: true, idcard: true, grouping: true, finance: true, ems: true, ebudget: true, earea: true, staffcheck: true, report: true },
  Officer: { population: true, idcard: true, grouping: true, finance: true, ems: true, ebudget: true, earea: true, staffcheck: true, report: true },
  Viewer: { population: false, idcard: false, grouping: false, finance: false, ems: false, ebudget: false, earea: false, staffcheck: true, report: true },
};

const ALL_CHECKLIST_LEVELS: StaffChecklistLevel[] = ['Province', 'District', 'SubDistrict'];

function cleanChecklistLevels(raw: unknown): StaffChecklistLevel[] {
  const list = Array.isArray(raw) ? raw : [];
  return ALL_CHECKLIST_LEVELS.filter((l) => list.includes(l));
}

const LEVEL_HIERARCHY: AreaLevel[] = ['Central', 'Province', 'District', 'SubDistrict', 'Village'];

let browserClient: SupabaseClient | null = null;
let cachedCurrentUser: UserProfile | null = null;
let cachedLoginEmail = '';

function getSupabaseEnv(): { url: string; anonKey: string } {
  const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!url || !anonKey) {
    throw new Error(
      'Konfigurasi Supabase tiada. Sila tetapkan VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY dalam GitHub Repository Variables/Secrets.',
    );
  }
  return { url, anonKey };
}

function getClient(): SupabaseClient {
  if (browserClient) return browserClient;
  const { url, anonKey } = getSupabaseEnv();
  browserClient = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return browserClient;
}

function createEphemeralClient(): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function toSyntheticAuthEmail(username: string): string {
  const safeLocal = username
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  return `${safeLocal || 'user'}@sm-smart.local`;
}

function normalizeMonth(m: string | number | undefined | null): string {
  if (m === undefined || m === null) return '';
  const raw = m.toString().trim().toLowerCase();
  if (!raw) return '';
  if (/^\d{1,2}$/.test(raw)) return raw.padStart(2, '0');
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

function mapUserProfile(row: Record<string, unknown>): UserProfile {
  const role = String(row.role || 'Officer');
  const fallback = DEFAULT_ROLE_PERMISSIONS[role] || DEFAULT_ROLE_PERMISSIONS.Officer;
  const rawPerms = (row.menu_permissions as Partial<MenuPermissions> | null) || {};
  return {
    username: String(row.username || ''),
    name: String(row.name || ''),
    email: String(row.email || ''),
    role,
    level: (String(row.level || 'SubDistrict') as AreaLevel),
    areaId: String(row.area_id || ''),
    require2FA: false,
    menuPermissions: {
      population: rawPerms.population ?? fallback.population,
      idcard: rawPerms.idcard ?? fallback.idcard,
      grouping: rawPerms.grouping ?? fallback.grouping,
      finance: rawPerms.finance ?? fallback.finance,
      ems: rawPerms.ems ?? (fallback as any).ems ?? true,
      ebudget: rawPerms.ebudget ?? fallback.ebudget ?? true,
      earea: rawPerms.earea ?? fallback.earea ?? true,
      staffcheck: rawPerms.staffcheck ?? fallback.staffcheck ?? true,
      report: rawPerms.report ?? fallback.report,
    },
  };
}

function mapPopulationRow(row: Record<string, unknown>): PopulationRecord {
  return {
    uuid: String(row.uuid || ''),
    idCard: String(row.id_card || ''),
    fullName: String(row.full_name || ''),
    dob: row.dob ? String(row.dob).slice(0, 10) : '',
    subdistrict: String(row.subdistrict || ''),
    posLevel: String(row.pos_level || ''),
    posAreaId: String(row.pos_area_id || ''),
    gender: String(row.gender || 'Lelaki'),
    nationality: String(row.nationality || 'Tidak sk.'),
    marital: String(row.marital || 'Belum'),
    address: String(row.address || ''),
    job: String(row.job || ''),
    children: Number(row.children) || 0,
    status: String(row.status || 'Ahli Biasa'),
    createdAt: row.created_at ? String(row.created_at) : '',
    updatedAt: row.updated_at ? String(row.updated_at) : '',
    recorder: String(row.recorder || ''),
    level: String(row.level || 'Central'),
  };
}

function mapPopGroupRow(row: Record<string, unknown>): PopGroup {
  return {
    id: String(row.id || ''),
    name: String(row.name || ''),
    description: String(row.description || ''),
    createdBy: String(row.created_by || ''),
    createdAt: row.created_at ? String(row.created_at) : '',
    province: String(row.province || ''),
    district: String(row.district || ''),
    subdistrict: String(row.subdistrict || ''),
    village: String(row.village || ''),
  };
}

async function requireActiveUser(): Promise<{ sb: SupabaseClient; user: UserProfile }> {
  const sb = getClient();
  const { data: sessionData } = await sb.auth.getSession();
  if (!sessionData.session?.user) {
    throw new Error('Sila log masuk terlebih dahulu.');
  }
  if (cachedCurrentUser) {
    return { sb, user: cachedCurrentUser };
  }
  const { data, error } = await sb
    .from('users')
    .select('*')
    .eq('auth_user_id', sessionData.session.user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Profil pengguna tidak dijumpai dalam pangkalan data.');
  cachedCurrentUser = mapUserProfile(data);
  return { sb, user: cachedCurrentUser };
}

async function writeActivityLog(sb: SupabaseClient, username: string, action: string, level: string, details: string) {
  await sb.from('activity_logs').insert({
    timestamp_label: new Date().toLocaleString('ms-MY'),
    username,
    action,
    level,
    details,
  });
}

async function getAllowedSubdistricts(
  sb: SupabaseClient,
  userLevel: AreaLevel,
  areaId: string,
): Promise<string[]> {
  const cleanAreaId = (areaId || '').trim();
  const [dRes, sRes] = await Promise.all([
    sb.from('districts').select('id, prov_id, name'),
    sb.from('sub_districts').select('id, dist_id, name'),
  ]);
  if (dRes.error) throw new Error(dRes.error.message);
  if (sRes.error) throw new Error(sRes.error.message);

  const districts = dRes.data || [];
  const subDistricts = sRes.data || [];

  if (userLevel === 'Central') return subDistricts.map((s) => String(s.name));
  if (userLevel === 'Province') {
    const distIds = districts.filter((d) => String(d.prov_id) === cleanAreaId).map((d) => String(d.id));
    return subDistricts.filter((s) => distIds.includes(String(s.dist_id))).map((s) => String(s.name));
  }
  if (userLevel === 'District') {
    return subDistricts.filter((s) => String(s.dist_id) === cleanAreaId).map((s) => String(s.name));
  }
  if (userLevel === 'SubDistrict') {
    return subDistricts.filter((s) => String(s.id) === cleanAreaId).map((s) => String(s.name));
  }
  return [];
}

/**
 * แปลง Z (อำเภอ) ที่แอดมิน Y/Central เลือก ให้เป็นขอบเขตพื้นที่จริง
 * - ไม่ส่ง districtId = ใช้ขอบเขตเดิมของผู้ใช้
 * - Y เลือกได้เฉพาะ Z ที่อยู่ในจังหวัดตนเอง, Z เลือกได้เฉพาะ Z ตนเอง
 */
async function resolveWorkScope(
  sb: SupabaseClient,
  user: { level: AreaLevel; areaId: string },
  districtId?: string,
): Promise<{ level: AreaLevel; areaId: string }> {
  const dist = (districtId || '').trim();
  const own = (user.areaId || '').trim();
  if (!dist) return { level: user.level, areaId: own };

  if (user.level === 'District') {
    if (dist !== own) throw new Error('Tiada kebenaran untuk memilih daerah (Z) ini');
    return { level: 'District', areaId: dist };
  }
  if (user.level !== 'Central' && user.level !== 'Province') {
    throw new Error('Peringkat anda tidak boleh memilih daerah (Z)');
  }
  const { data, error } = await sb.from('districts').select('id, prov_id').eq('id', dist).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Daerah (Z) tidak dijumpai');
  if (user.level === 'Province' && String(data.prov_id) !== own) {
    throw new Error('Daerah (Z) ini bukan di bawah Y anda');
  }
  return { level: 'District', areaId: dist };
}

// ============================================================================
// 1. AUTHENTICATION
// ============================================================================

export async function sbFetchAuthStatus(): Promise<{ setupRequired: boolean }> {
  const sb = getClient();
  const { data, error } = await sb.rpc('sm_setup_required');
  if (error) throw new Error(error.message);
  return { setupRequired: Boolean(data) };
}

export async function sbSetupInitialAdmin(payload: {
  username: string;
  name: string;
  email: string;
  password: string;
}): Promise<{ success: boolean; user: UserProfile; token: string }> {
  const sb = getClient();
  const cleanUser = payload.username.trim();
  if (cleanUser.length < 3) throw new Error('Username mestilah sekurang-kurangnya 3 aksara.');
  if (payload.password.length < 6) throw new Error('Password mestilah sekurang-kurangnya 6 aksara.');

  const authEmail = payload.email.trim() || toSyntheticAuthEmail(cleanUser);
  const { data, error } = await sb.auth.signUp({
    email: authEmail,
    password: payload.password,
    options: {
      data: {
        username: cleanUser,
        name: payload.name || 'Pentadbir Pusat',
        role: 'Admin',
        level: 'Central',
        area_id: '',
      },
    },
  });
  if (error) throw new Error(error.message);
  if (!data.session || !data.user) {
    throw new Error(
      'Akaun dicipta, tetapi sila matikan "Confirm email" dalam Supabase Auth (Authentication → Providers → Email) untuk log masuk terus.',
    );
  }

  const { data: userRow, error: userErr } = await sb
    .from('users')
    .select('*')
    .eq('auth_user_id', data.user.id)
    .maybeSingle();
  if (userErr) throw new Error(userErr.message);
  if (!userRow) throw new Error('Gagal memuatkan profil Pentadbir.');

  const profile = mapUserProfile(userRow);
  cachedCurrentUser = profile;
  cachedLoginEmail = authEmail;
  await writeActivityLog(sb, profile.username, 'ADMIN_SETUP', 'Central', `Tetapan awal akaun Pentadbir (${profile.username})`);
  return { success: true, user: profile, token: data.session.access_token };
}

type LoginResult = {
  success: boolean;
  require2FA: boolean;
  username?: string;
  user?: UserProfile;
  token?: string;
};

/** ข้อมูลล็อกอินที่รอยืนยันรหัส Telegram (ยังไม่ให้เข้าระบบจนกว่ารหัสจะถูกต้อง) */
let pendingLogin: { profile: UserProfile; email: string; token: string } | null = null;

async function finalizeLogin(
  sb: SupabaseClient,
  profile: UserProfile,
  email: string,
  token: string,
): Promise<LoginResult> {
  pendingLogin = null;
  cachedCurrentUser = profile;
  cachedLoginEmail = email;
  await writeActivityLog(sb, profile.username, 'LOGIN_SUCCESS', profile.level, 'Berjaya log masuk ke sistem');
  return { success: true, require2FA: false, user: profile, token };
}

/** แอดมินส่วนกลาง (Central) ต้องกรอกรหัสที่ส่งเข้า Telegram ก่อนเข้าระบบ */
async function completeLogin(
  sb: SupabaseClient,
  profile: UserProfile,
  email: string,
  token: string,
): Promise<LoginResult> {
  // แอดมินรองส่วนกลางใช้ PIN 4 หลัก (PinGate) แทนรหัส Telegram
  if (profile.level !== 'Central' || profile.role === 'Timbalan Admin') {
    return finalizeLogin(sb, profile, email, token);
  }

  const status = await requestLoginOtp(sb);
  if (status === 'sent') {
    pendingLogin = { profile, email, token };
    return { success: true, require2FA: true, username: profile.username };
  }
  // Central ยังไม่ได้เปิดใช้ Telegram จึงไม่บังคับ (กันแอดมินล็อกตัวเองออกจากระบบ)
  return finalizeLogin(sb, profile, email, token);
}

async function requestLoginOtp(sb: SupabaseClient): Promise<'not_required' | 'not_configured' | 'sent'> {
  const { data, error } = await sb.rpc('sm_issue_login_otp');
  if (error) {
    await sb.auth.signOut().catch(() => undefined);
    const m = error.message.toLowerCase();
    if (m.includes('sm_issue_login_otp') || m.includes('could not find the function')) {
      throw new Error('Sila jalankan supabase/patch_central_2fa.sql di Supabase SQL Editor dahulu.');
    }
    throw new Error(error.message);
  }
  const status = String(data || '');
  if (status === 'send_failed') {
    await sb.auth.signOut().catch(() => undefined);
    throw new Error(
      'Gagal menghantar kod ke Telegram. Semak Bot Token/Chat ID pusat dan pastikan sambungan pg_net diaktifkan.',
    );
  }
  if (status === 'sent') return 'sent';
  return status === 'not_required' ? 'not_required' : 'not_configured';
}

/** ส่งรหัส Telegram ใหม่ให้ผู้ใช้ที่กำลังรอยืนยัน */
export async function sbResendLogin2FA(): Promise<{ success: boolean; message: string }> {
  if (!pendingLogin) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  const sb = getClient();
  const { data, error } = await sb.rpc('sm_issue_login_otp');
  if (error) throw new Error(error.message);
  if (String(data) !== 'sent') throw new Error('Gagal menghantar kod ke Telegram.');
  return { success: true, message: 'Kod baharu telah dihantar ke Telegram.' };
}

/** ตรวจรหัส Telegram แล้วจึงให้เข้าระบบ */
export async function sbVerifyLogin2FA(code: string): Promise<{ success: boolean; user: UserProfile; token: string }> {
  if (!pendingLogin) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  const cleanCode = code.trim();
  if (!/^\d{6}$/.test(cleanCode)) throw new Error('Sila masukkan kod 6 digit.');

  const sb = getClient();
  const { data, error } = await sb.rpc('sm_verify_login_otp', { p_code: cleanCode });
  if (error) throw new Error(error.message);

  const result = String(data || '');
  if (result === 'ok') {
    const { profile, email, token } = pendingLogin;
    const res = await finalizeLogin(sb, profile, email, token);
    return { success: true, user: res.user!, token: res.token! };
  }
  if (result === 'invalid') throw new Error('Kod tidak sah. Sila cuba lagi.');

  // expired / locked: ต้องเริ่มล็อกอินใหม่
  await sbCancelLogin2FA();
  throw new Error(
    result === 'locked'
      ? 'Terlalu banyak percubaan gagal. Sila log masuk semula.'
      : 'Kod telah tamat tempoh. Sila log masuk semula.',
  );
}

/** ยกเลิกการยืนยันรหัส (ออกจาก Session ที่ยังไม่ผ่านการยืนยัน) */
export async function sbCancelLogin2FA(): Promise<void> {
  pendingLogin = null;
  if (browserClient) {
    await browserClient.auth.signOut().catch(() => undefined);
  }
}

export async function sbLoginUser(
  username: string,
  password: string,
): Promise<LoginResult> {
  const sb = getClient();
  const cleanUser = username.trim();
  if (!cleanUser || !password) throw new Error('Sila masukkan username dan password.');

  const { data: resolved, error: resErr } = await sb.rpc('sm_resolve_login_email', {
    p_username: cleanUser,
  });
  if (resErr) throw new Error(resErr.message);

  let loginEmail = String(resolved || '').trim();

  // รองรับบัญชีที่สร้างไว้ก่อนหน้านี้ด้วย SQL public.create_sm_user(...)
  if (loginEmail === '__LEGACY_SQL_USER__') {
    const { data: validLegacy, error: chkErr } = await sb.rpc('sm_verify_legacy_sql_password', {
      p_username: cleanUser,
      p_password: password,
    });
    if (chkErr) throw new Error(chkErr.message);
    if (!validLegacy) {
      throw new Error('Nama pengguna atau kata laluan salah');
    }

    // สร้างบัญชี Auth ฝั่งฐานข้อมูล (ไม่ผ่านการตรวจอีเมลของ Supabase เพราะโดเมน .local ถูกปฏิเสธ)
    const { data: provisioned, error: provErr } = await sb.rpc('sm_provision_legacy_auth', {
      p_username: cleanUser,
      p_password: password,
    });
    if (provErr) {
      const m = provErr.message.toLowerCase();
      if (m.includes('sm_provision_legacy_auth') || m.includes('could not find the function')) {
        throw new Error('Sila jalankan supabase/patch_legacy_login.sql di Supabase SQL Editor dahulu.');
      }
      throw new Error(provErr.message);
    }
    const syntheticEmail = String(provisioned || '').trim();
    if (!syntheticEmail) throw new Error('Nama pengguna atau kata laluan salah');

    const { data: signUpData, error: signUpErr } = await sb.auth.signInWithPassword({
      email: syntheticEmail,
      password,
    });
    if (signUpErr || !signUpData.session || !signUpData.user) {
      throw new Error('Gagal log masuk selepas mencipta akaun. Sila cuba lagi.');
    }

    const { data: userRow, error: uErr } = await sb
      .from('users')
      .select('*')
      .eq('auth_user_id', signUpData.user.id)
      .maybeSingle();
    if (uErr || !userRow) throw new Error(uErr?.message || 'Profil pengguna tidak dijumpai.');

    return completeLogin(sb, mapUserProfile(userRow), syntheticEmail, signUpData.session.access_token);
  }

  if (!loginEmail || !loginEmail.includes('@')) {
    loginEmail = toSyntheticAuthEmail(cleanUser);
  }

  const { data: authData, error: authErr } = await sb.auth.signInWithPassword({
    email: loginEmail,
    password,
  });
  if (authErr || !authData.session || !authData.user) {
    if (authErr?.message?.toLowerCase().includes('email not confirmed')) {
      throw new Error('Akaun belum disahkan. Sila klik Confirm user pada Authentication → Users di Supabase.');
    }
    throw new Error('Nama pengguna atau kata laluan salah');
  }

  const { data: userRow, error: uErr } = await sb
    .from('users')
    .select('*')
    .eq('auth_user_id', authData.user.id)
    .maybeSingle();
  if (uErr) throw new Error(uErr.message);
  if (!userRow) throw new Error('Profil pengguna tidak dijumpai.');

  return completeLogin(sb, mapUserProfile(userRow), loginEmail, authData.session.access_token);
}

export async function sbSignOut(): Promise<void> {
  pendingLogin = null;
  cachedCurrentUser = null;
  cachedLoginEmail = '';
  if (browserClient) {
    await browserClient.auth.signOut().catch(() => undefined);
  }
}

// ============================================================================
// 2. DASHBOARD
// ============================================================================

export async function sbFetchDashboardData(params?: {
  simLevel?: AreaLevel;
  simAreaId?: string;
  month?: string;
}): Promise<DashboardData> {
  const { sb, user } = await requireActiveUser();

  let level: AreaLevel = user.level || 'Central';
  let areaId = (user.areaId || '').trim();
  if (
    params?.simLevel &&
    (user.level === 'Central' || (user.level === 'Province' && params.simLevel === 'District'))
  ) {
    level = params.simLevel;
    areaId = (params.simAreaId || '').trim();
  }
  const cleanMonth = normalizeMonth(params?.month || '');

  const [pRes, dRes, sRes, vRes, popRes, grpRes, memRes, ftRes, frRes, logRes] = await Promise.all([
    sb.from('provinces').select('*').order('id'),
    sb.from('districts').select('*').order('id'),
    sb.from('sub_districts').select('*').order('id'),
    sb.from('villages').select('*').order('id'),
    sb.from('population').select('*'),
    sb.from('pop_groups').select('*'),
    sb.from('pop_group_members').select('*'),
    sb.from('finance_types').select('*'),
    sb.from('finance_records').select('*'),
    sb.from('activity_logs').select('*').order('logged_at', { ascending: false }).limit(50),
  ]);

  const errors = [pRes, dRes, sRes, vRes, popRes, grpRes, memRes, ftRes, frRes, logRes]
    .map((r) => r.error)
    .filter(Boolean);
  if (errors.length > 0) throw new Error(errors[0]!.message);

  const provinces = (pRes.data || []) as Array<{ id: string; name: string }>;
  const districts = (dRes.data || []).map((d) => ({
    id: String(d.id),
    provId: String(d.prov_id),
    name: String(d.name),
  }));
  const subDistricts = (sRes.data || []).map((s) => ({
    id: String(s.id),
    distId: String(s.dist_id),
    name: String(s.name),
  }));
  const villages = (vRes.data || []).map((v) => ({
    id: String(v.id),
    subDistId: String(v.sub_dist_id),
    no: String(v.no || ''),
    name: String(v.name),
  }));

  let allowedDistIds: string[] = [];
  let allowedSubIds: string[] = [];
  if (level === 'Central') {
    allowedDistIds = districts.map((d) => d.id);
    allowedSubIds = subDistricts.map((s) => s.id);
  } else if (level === 'Province') {
    allowedDistIds = districts.filter((d) => d.provId === areaId).map((d) => d.id);
    allowedSubIds = subDistricts.filter((s) => allowedDistIds.includes(s.distId)).map((s) => s.id);
  } else if (level === 'District') {
    allowedDistIds = [areaId];
    allowedSubIds = subDistricts.filter((s) => s.distId === areaId).map((s) => s.id);
  } else if (level === 'SubDistrict') {
    allowedSubIds = [areaId];
  }

  const scopedDists = level === 'Central' ? districts : districts.filter((d) => allowedDistIds.includes(d.id));
  const scopedSubs = level === 'Central' ? subDistricts : subDistricts.filter((s) => allowedSubIds.includes(s.id));
  const scopedVils =
    level === 'Central'
      ? villages
      : villages.filter((v) => allowedSubIds.includes(v.subDistId) || level === 'Village');

  let visibleCards: string[] = ['popGroup'];
  if (level === 'Central') visibleCards = ['province', 'district', 'subdistrict', 'village', 'popGroup'];
  else if (level === 'Province') visibleCards = ['district', 'subdistrict', 'village', 'popGroup'];
  else if (level === 'District') visibleCards = ['subdistrict', 'village', 'popGroup'];
  else if (level === 'SubDistrict') visibleCards = ['village', 'popGroup'];

  const provMap = new Map(provinces.map((p) => [p.id, p.name]));
  const distMap = new Map(districts.map((d) => [d.id, d]));
  const subById = new Map(subDistricts.map((s) => [s.id, s]));
  const subByName = new Map(
    subDistricts.map((s) => {
      const dist = distMap.get(s.distId);
      return [s.name, { id: s.id, name: s.name, distId: s.distId, provId: dist?.provId || '' }];
    }),
  );

  const population = (popRes.data || []).map(mapPopulationRow);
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
      chartLabels.push(subById.get(sId)?.name || sId);
      chartValues.push(count);
    }
  } else {
    chartLabels.push('Jumlah Penduduk');
    chartValues.push(totalPop);
  }

  const allGroups = (grpRes.data || []).map(mapPopGroupRow);
  const myProvId = distMap.get(areaId)?.provId || '';
  const visibleGroups =
    level === 'Central'
      ? allGroups
      : allGroups.filter((g) => {
          if (level === 'Province') return g.province === '' || g.province === areaId;
          if (level === 'District') {
            return g.province === '' || g.district === areaId || (g.district === '' && g.province === myProvId);
          }
          if (level === 'SubDistrict') return g.province === '' || g.subdistrict === areaId;
          if (level === 'Village') return g.province === '' || g.village === areaId;
          return false;
        });

  const memberCountMap = new Map<string, number>();
  for (const m of memRes.data || []) {
    const gId = String(m.group_id);
    memberCountMap.set(gId, (memberCountMap.get(gId) || 0) + 1);
  }
  const popGroupsSummary = visibleGroups.map((g) => ({
    id: g.id,
    name: g.name,
    count: memberCountMap.get(g.id) || 0,
    scope: g.village ? 'KP' : g.subdistrict ? 'R' : g.district ? 'Z' : g.province ? 'Y' : 'Pusat',
  }));

  const financeTypes: FinanceType[] = (ftRes.data || []).map((t) => ({
    id: String(t.id),
    name: String(t.name),
    colsCount: Number(t.cols_count) === 2 ? 2 : 1,
  }));
  const typeMap = new Map(financeTypes.map((t) => [t.id, t]));
  const typeByName = new Map(financeTypes.map((t) => [t.name, t]));
  const typeSumMap: Record<string, { budget: number; expense: number }> = {};
  for (const t of financeTypes) {
    typeSumMap[t.name] = { budget: 0, expense: 0 };
  }

  const allowedSubNames = scopedSubs.map((s) => s.name);
  const incomeRows: FinanceIncomeRow[] = [];
  const compMap: Record<
    string,
    { month: string; subdist: string; distId: string; provId: string; budget: number; expense: number }
  > = {};

  // ยอดที่บันทึกในระดับ Y / Z
  const memberRes = await selectAllRows(sb, 'finance_member_records', '*', [
    'year', 'month', 'type', 'area_level', 'area_id', 'person_key',
  ]);
  if (memberRes.error) throw new Error(memberRes.error.message);

  for (const rec of [...(frRes.data || []), ...ownLevelFinanceRecords(memberRes.data, districts)]) {
    const subdistrict = String(rec.subdistrict || '');
    const own: { distId: string; provId: string } | undefined = rec.own;
    if (own) {
      const visible =
        level === 'Central' ||
        (level === 'Province' && own.provId === areaId) ||
        (level === 'District' && own.distId === areaId);
      if (!visible) continue;
    } else if (level !== 'Central' && !allowedSubNames.includes(subdistrict)) continue;
    const month = normalizeMonth(String(rec.month || ''));
    const recType = String(rec.type || '');
    const tObj = typeMap.get(recType) || typeByName.get(recType);
    const typeName = tObj?.name || recType;
    const colsCount = tObj?.colsCount || 1;
    const val1 = Number(rec.val1) || 0;
    const val2 = Number(rec.val2) || 0;
    // ระบบบันทึกเฉพาะรายรับ: 2 คอลัมน์ = รายรับสองช่อง, 1 คอลัมน์ = รายรับช่องเดียว (ไม่มีรายจ่าย)
    const budgetAdd = colsCount === 2 ? val1 + val2 : val1;
    const expenseAdd = 0;

    const sdInfo = own || subByName.get(subdistrict);
    if (month && subdistrict) {
      incomeRows.push({
        year: String(rec.year || ''),
        month,
        type: typeName,
        subdist: subdistrict,
        distId: sdInfo?.distId || '',
        provId: sdInfo?.provId || '',
        amount: budgetAdd,
      });
      const key = `${month}_${subdistrict}_${sdInfo?.distId || ''}`;
      if (!compMap[key]) {
        compMap[key] = {
          month,
          subdist: subdistrict,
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
  provinces.forEach((p) => {
    provNames[p.id] = p.name;
  });
  const distNames: Record<string, string> = {};
  districts.forEach((d) => {
    distNames[d.id] = d.name;
  });

  const restrictSelf = user.role !== 'Admin' && user.level !== 'Central';
  const activities: ActivityLog[] = (logRes.data || [])
    .filter((l) => !restrictSelf || String(l.username) === user.username)
    .map((l) => ({
      timestamp: String(l.timestamp_label || l.logged_at || ''),
      username: String(l.username || ''),
      action: String(l.action || ''),
      level: String(l.level || 'Central'),
      details: String(l.details || ''),
    }));

  const notifications: DashboardData['notifications'] = [];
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
    totalProvinces: level === 'Central' ? provinces.length : 0,
    totalDistricts: scopedDists.length,
    totalSubDistricts: scopedSubs.length,
    totalVillages: scopedVils.length,
    totalPopGroups: visibleGroups.length,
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
// 3. POPULATION & ID CARD
// ============================================================================

export async function sbFetchPopulationList(
  level?: AreaLevel,
  areaId?: string,
): Promise<PopulationRecord[]> {
  const { sb, user } = await requireActiveUser();
  const effectiveLevel = user.level === 'Central' && level ? level : user.level;
  const effectiveAreaId = user.level === 'Central' && areaId !== undefined ? areaId : areaId || user.areaId;

  let query = sb.from('population').select('*').order('created_at', { ascending: false });
  if (effectiveLevel !== 'Central') {
    const allowed = await getAllowedSubdistricts(sb, effectiveLevel, effectiveAreaId);
    if (allowed.length === 0) return [];
    query = query.in('subdistrict', allowed);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(mapPopulationRow);
}

export async function sbSavePopulationProfile(
  data: Partial<PopulationRecord>,
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();

  let subDistId: string | null | undefined;
  if (data.subdistrict !== undefined) {
    const cleanSub = data.subdistrict.trim();
    if (cleanSub) {
      const { data: sd } = await sb.from('sub_districts').select('id').eq('name', cleanSub).maybeSingle();
      subDistId = sd?.id ? String(sd.id) : null;
    } else {
      subDistId = null;
    }
  }

  if (data.uuid) {
    const { data: existing, error: findErr } = await sb
      .from('population')
      .select('*')
      .eq('uuid', data.uuid)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (existing) {
      const cleanDob = data.dob !== undefined ? data.dob.trim() : existing.dob;
      const fullName = data.fullName !== undefined ? data.fullName.trim() : String(existing.full_name);
      const { error: updErr } = await sb
        .from('population')
        .update({
          id_card: data.idCard !== undefined ? data.idCard.trim() : existing.id_card,
          full_name: fullName,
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
          ...(data.posLevel ? { pos_level: data.posLevel, pos_area_id: data.posAreaId || '' } : {}),
        })
        .eq('uuid', data.uuid);
      if (updErr) throw new Error(updErr.message);
      await writeActivityLog(sb, user.username, 'POPULATION_EDIT', user.level, `Kemaskini data ${fullName}`);
      return { success: true, message: 'Kemaskini berjaya disimpan' };
    }
  }

  const fullName = (data.fullName || '').trim();
  const cleanDob = (data.dob || '').trim();
  const { error: insErr } = await sb.from('population').insert({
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
    ...(data.posLevel ? { pos_level: data.posLevel, pos_area_id: data.posAreaId || '' } : {}),
    recorder: user.username,
    level: user.level,
  });
  if (insErr) throw new Error(insErr.message);
  await writeActivityLog(sb, user.username, 'POPULATION_ADD', user.level, `Daftar penduduk baru: ${fullName}`);
  return { success: true, message: 'Pendaftaran berjaya disimpan' };
}

export async function sbDeletePopulationProfile(
  uuid: string,
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const { data: target, error: findErr } = await sb
    .from('population')
    .select('uuid, full_name')
    .eq('uuid', uuid)
    .maybeSingle();
  if (findErr) throw new Error(findErr.message);
  if (!target) throw new Error('Data penduduk tidak dijumpai');

  const { error: memDelErr } = await sb.from('pop_group_members').delete().eq('member_uuid', uuid);
  if (memDelErr) throw new Error(memDelErr.message);
  const { error: delErr } = await sb.from('population').delete().eq('uuid', uuid);
  if (delErr) throw new Error(delErr.message);
  await writeActivityLog(sb, user.username, 'POPULATION_DELETE', user.level, `Padam data penduduk: ${target.full_name}`);
  return { success: true, message: `Data ${target.full_name} berjaya dipadam` };
}

// ============================================================================
// 4. POPULATION GROUPS
// ============================================================================

export async function sbFetchPopGroups(level?: AreaLevel, areaId?: string): Promise<PopGroup[]> {
  const { sb, user } = await requireActiveUser();
  const effectiveLevel = user.level === 'Central' && level ? level : user.level;
  const effectiveAreaId = (user.level === 'Central' && areaId !== undefined ? areaId : areaId || user.areaId).trim();

  const [grpRes, distRes] = await Promise.all([
    sb.from('pop_groups').select('*').order('created_at', { ascending: false }),
    sb.from('districts').select('id, prov_id'),
  ]);
  if (grpRes.error) throw new Error(grpRes.error.message);
  if (distRes.error) throw new Error(distRes.error.message);

  const groups = (grpRes.data || []).map(mapPopGroupRow);
  if (effectiveLevel === 'Central') return groups;

  const myProvId =
    String((distRes.data || []).find((d) => String(d.id) === effectiveAreaId)?.prov_id || '');
  return groups.filter((g) => {
    if (effectiveLevel === 'Province') return g.province === '' || g.province === effectiveAreaId;
    if (effectiveLevel === 'District') {
      return g.province === '' || g.district === effectiveAreaId || (g.district === '' && g.province === myProvId);
    }
    if (effectiveLevel === 'SubDistrict') return g.province === '' || g.subdistrict === effectiveAreaId;
    if (effectiveLevel === 'Village') return g.province === '' || g.village === effectiveAreaId;
    return false;
  });
}

export async function sbManagePopGroup(
  action: 'add' | 'edit' | 'delete',
  data: Partial<PopGroup> & { id?: string },
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();

  if (action === 'add') {
    const newName = (data.name || '').trim();
    const { error } = await sb.from('pop_groups').insert({
      id: `G${Date.now()}`,
      name: newName,
      description: (data.description || '').trim(),
      created_by: user.username,
      province: data.province || '',
      district: data.district || '',
      subdistrict: data.subdistrict || '',
      village: data.village || '',
    });
    if (error) throw new Error(error.message);
    await writeActivityLog(sb, user.username, 'GROUP_ADD', user.level, `Buat kelompok baru: ${newName}`);
    return { success: true, message: 'Kelompok baru berjaya dicipta' };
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
    await writeActivityLog(sb, user.username, 'GROUP_EDIT', user.level, `Sunting kelompok: ${nextName}`);
    return { success: true, message: 'Perubahan kelompok berjaya disimpan' };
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

    const { error: memDelErr } = await sb.from('pop_group_members').delete().eq('group_id', data.id);
    if (memDelErr) throw new Error(memDelErr.message);
    const { error: delErr } = await sb.from('pop_groups').delete().eq('id', data.id);
    if (delErr) throw new Error(delErr.message);
    await writeActivityLog(sb, user.username, 'GROUP_DELETE', user.level, `Padam kelompok: ${target.name}`);
    return { success: true, message: 'Kelompok berjaya dipadam' };
  }

  throw new Error('Tindakan tidak sah');
}

export async function sbFetchGroupMembers(groupId: string): Promise<PopGroupMember[]> {
  const { sb } = await requireActiveUser();
  const { data: memRows, error: memErr } = await sb
    .from('pop_group_members')
    .select('member_uuid')
    .eq('group_id', groupId);
  if (memErr) throw new Error(memErr.message);
  const uuids = (memRows || []).map((m) => String(m.member_uuid));
  if (uuids.length === 0) return [];

  const { data: popRows, error: popErr } = await sb
    .from('population')
    .select('uuid, full_name, id_card, subdistrict')
    .in('uuid', uuids);
  if (popErr) throw new Error(popErr.message);
  return (popRows || []).map((p) => ({
    uuid: String(p.uuid),
    name: String(p.full_name || ''),
    idCard: String(p.id_card || ''),
    subdistrict: String(p.subdistrict || ''),
  }));
}

export async function sbAddGroupMember(
  groupId: string,
  uuid: string,
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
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
  await writeActivityLog(sb, user.username, 'GROUP_MEMBER_ADD', user.level, `Tambah ahli (${uuid}) ke kelompok ${groupId}`);
  return { success: true, message: 'Ahli berjaya ditambah ke kelompok' };
}

export async function sbRemoveGroupMember(
  groupId: string,
  uuid: string,
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const { data: deleted, error } = await sb
    .from('pop_group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('member_uuid', uuid)
    .select('member_uuid');
  if (error) throw new Error(error.message);
  if (!deleted || deleted.length === 0) throw new Error('Ahli tidak dijumpai dalam kelompok ini');
  await writeActivityLog(sb, user.username, 'GROUP_MEMBER_REMOVE', user.level, `Keluarkan ahli (${uuid}) dari kelompok ${groupId}`);
  return { success: true, message: 'Ahli dikeluarkan daripada kelompok' };
}

// ============================================================================
// 5. FINANCE & REPORTS
// ============================================================================

export async function sbFetchFinanceYears(): Promise<FinanceYear[]> {
  const { sb } = await requireActiveUser();
  const { data, error } = await sb.from('finance_years').select('*').order('year', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map((y) => ({ year: Number(y.year), isActive: Boolean(y.is_active) }));
}

export async function sbSaveFinanceYear(payload: {
  action: 'add' | 'edit' | 'delete';
  year: number;
  isActive?: boolean;
  oldYear?: number;
}): Promise<{ success: boolean; message: string }> {
  const { sb } = await requireActiveUser();
  const yNum = Number(payload.year);
  if (!yNum || Number.isNaN(yNum)) throw new Error('Tahun kewangan tidak sah');

  if (payload.action === 'add') {
    const { error } = await sb.from('finance_years').insert({ year: yNum, is_active: payload.isActive ?? true });
    if (error) throw new Error(error.message);
    return { success: true, message: 'Tahun kewangan berjaya ditambah' };
  }
  if (payload.action === 'edit') {
    const targetYear = payload.oldYear !== undefined ? Number(payload.oldYear) : yNum;
    const { error } = await sb
      .from('finance_years')
      .update({ year: yNum, is_active: payload.isActive ?? true })
      .eq('year', targetYear);
    if (error) throw new Error(error.message);
    return { success: true, message: 'Tahun kewangan berjaya dikemas kini' };
  }
  const { error } = await sb.from('finance_years').delete().eq('year', yNum);
  if (error) throw new Error(error.message);
  return { success: true, message: 'Tahun kewangan berjaya dipadam' };
}

export async function sbFetchFinanceTypes(): Promise<FinanceType[]> {
  const { sb } = await requireActiveUser();
  const { data, error } = await sb.from('finance_types').select('*').order('id');
  if (error) throw new Error(error.message);
  return (data || []).map((t) => ({
    id: String(t.id),
    name: String(t.name),
    colsCount: Number(t.cols_count) === 2 ? 2 : 1,
  }));
}

export async function sbSaveFinanceType(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  colsCount?: number;
}): Promise<{ success: boolean; message: string }> {
  const { sb } = await requireActiveUser();
  const colsCount = Number(payload.colsCount) === 2 ? 2 : 1;

  if (payload.action === 'add') {
    const id = (payload.id || `FT${Date.now()}`).trim();
    const name = (payload.name || '').trim();
    if (!name) throw new Error('Nama jenis belanjawan diperlukan');
    const { error } = await sb.from('finance_types').insert({ id, name, cols_count: colsCount });
    if (error) throw new Error(error.message);
    return { success: true, message: 'Jenis belanjawan berjaya ditambah' };
  }
  if (payload.action === 'edit') {
    if (!payload.id) throw new Error('Jenis belanjawan tidak dijumpai');
    const { error } = await sb
      .from('finance_types')
      .update({ ...(payload.name ? { name: payload.name.trim() } : {}), cols_count: colsCount })
      .eq('id', payload.id);
    if (error) throw new Error(error.message);
    return { success: true, message: 'Jenis belanjawan berjaya dikemas kini' };
  }
  if (!payload.id) throw new Error('Jenis belanjawan tidak dijumpai');
  const { error } = await sb.from('finance_types').delete().eq('id', payload.id);
  if (error) throw new Error(error.message);
  return { success: true, message: 'Jenis belanjawan berjaya dipadam' };
}

export async function sbFetchFinanceRecords(
  year: string,
  month: string,
  type: string,
  districtId?: string,
): Promise<Record<string, { val1: number; val2: number }>> {
  const { sb, user } = await requireActiveUser();
  const scope = await resolveWorkScope(sb, user, districtId);
  const cleanMonth = normalizeMonth(month);
  let query = sb
    .from('finance_records')
    .select('subdistrict, val1, val2')
    .eq('year', String(year))
    .eq('month', cleanMonth)
    .eq('type', type);

  if (scope.level !== 'Central') {
    const allowed = await getAllowedSubdistricts(sb, scope.level, scope.areaId);
    if (allowed.length === 0) return {};
    query = query.in('subdistrict', allowed);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const result: Record<string, { val1: number; val2: number }> = {};
  for (const r of data || []) {
    result[String(r.subdistrict)] = { val1: Number(r.val1) || 0, val2: Number(r.val2) || 0 };
  }
  return result;
}

export async function sbSaveFinanceRecords(
  items: Array<{ year: string; month: string; type: string; subdistrict: string; val1: number; val2: number }>,
  districtId?: string,
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  if (!Array.isArray(items) || items.length === 0) throw new Error('Tiada data untuk disimpan');

  // R ทุกรายการต้องอยู่ใน Z ที่เลือก (หรือในขอบเขตของผู้ใช้เอง)
  const scope = await resolveWorkScope(sb, user, districtId);
  if (scope.level !== 'Central') {
    const allowed = await getAllowedSubdistricts(sb, scope.level, scope.areaId);
    const bad = items.find((it) => !allowed.includes(it.subdistrict));
    if (bad) throw new Error(`R "${bad.subdistrict}" tidak berada dalam kawasan yang dipilih`);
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
        .update({ val1, val2, updated_by: user.username })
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
        updated_by: user.username,
      });
      if (insErr) throw new Error(insErr.message);
    }
  }

  await writeActivityLog(sb, user.username, 'FINANCE_SAVE', user.level, `Simpan ${items.length} rekod kewangan`);
  return { success: true, message: `Berjaya menyimpan ${items.length} item` };
}

// ---------- Kewangan รายคน ----------
export async function sbFetchFinanceRoster(q: FinancePeriod): Promise<FinanceRoster> {
  const { sb } = await requireActiveUser();
  const groups = groupsOfArea(await sbFetchPopGroups(), q.level, q.areaId);

  // ดึงสมาชิกทีละหน้า เพื่อให้แสดงครบแม้เกิน 1,000 รายการ
  const links: Array<{ groupId: string; uuid: string }> = [];
  for (let from = 0; groups.length > 0; from += 1000) {
    const { data, error } = await sb
      .from('pop_group_members')
      .select('group_id, member_uuid')
      .in('group_id', groups.map((g) => g.id))
      .order('group_id')
      .order('member_uuid')
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    links.push(...(data || []).map((m) => ({ groupId: String(m.group_id), uuid: String(m.member_uuid) })));
    if ((data || []).length < 1000) break;
  }

  const uuids = [...new Set(links.map((l) => l.uuid))];
  const people: Parameters<typeof buildRoster>[2] = [];
  for (let i = 0; i < uuids.length; i += 200) {
    const { data, error } = await sb
      .from('population')
      .select('uuid, full_name, id_card, status')
      .in('uuid', uuids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    people.push(
      ...(data || []).map((p) => ({
        uuid: String(p.uuid),
        name: String(p.full_name || ''),
        idCard: String(p.id_card || ''),
        position: String(p.status || ''),
      })),
    );
  }

  const saved: SavedMemberRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('finance_member_records')
      .select('person_key, full_name, id_card, position, val1, val2')
      .eq('year', q.year)
      .eq('month', q.month)
      .eq('type', q.type)
      .eq('area_level', q.level)
      .eq('area_id', q.areaId)
      .order('person_key')
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    saved.push(...((data || []) as SavedMemberRow[]));
    if ((data || []).length < 1000) break;
  }

  let legacyTotal = 0;
  if (q.level === 'SubDistrict') {
    const sub = await sb.from('sub_districts').select('name').eq('id', q.areaId).maybeSingle();
    const ft = await sb.from('finance_types').select('name').eq('id', q.type).maybeSingle();
    const { data, error } = await sb
      .from('finance_records')
      .select('val1, val2')
      .eq('year', q.year)
      .eq('month', q.month)
      .eq('subdistrict', String(sub.data?.name || ''))
      .in('type', [q.type, String(ft.data?.name || q.type)]);
    if (error) throw new Error(error.message);
    legacyTotal = (data || []).reduce((n, r) => n + (Number(r.val1) || 0) + (Number(r.val2) || 0), 0);
  }

  return buildRoster(groups, links, people, saved, legacyTotal);
}

export async function sbSaveFinanceMembers(
  q: FinancePeriod,
  items: FinanceMember[],
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  if (items.length === 0) throw new Error('Tiada data untuk disimpan');
  const { error } = await sb.from('finance_member_records').upsert(
    items.map((m) => ({
      year: q.year,
      month: q.month,
      type: q.type,
      area_level: q.level,
      area_id: q.areaId,
      person_key: m.personKey,
      full_name: m.name,
      id_card: m.idCard,
      position: m.position,
      val1: m.val1,
      val2: m.val2,
      updated_by: user.username,
      updated_at: new Date().toISOString(),
    })),
    { onConflict: 'year,month,type,area_level,area_id,person_key' },
  );
  if (error) throw new Error(error.message);
  await writeActivityLog(sb, user.username, 'FINANCE_SAVE', user.level, `Simpan ${items.length} rekod kewangan individu`);
  return { success: true, message: `Berjaya menyimpan ${items.length} orang` };
}

export async function sbFetchFinanceReport(
  level?: AreaLevel,
  areaId?: string,
): Promise<FinanceReportRow[]> {
  const { sb, user } = await requireActiveUser();
  const effectiveLevel = user.level === 'Central' && level ? level : user.level;
  const effectiveAreaId = user.level === 'Central' && areaId !== undefined ? areaId : areaId || user.areaId;

  const allowed =
    effectiveLevel === 'Central'
      ? []
      : await getAllowedSubdistricts(sb, effectiveLevel, effectiveAreaId);

  const [ftRes, frRes] = await Promise.all([
    sb.from('finance_types').select('*'),
    sb.from('finance_records').select('*'),
  ]);
  if (ftRes.error) throw new Error(ftRes.error.message);
  if (frRes.error) throw new Error(frRes.error.message);

  const types: FinanceType[] = (ftRes.data || []).map((t) => ({
    id: String(t.id),
    name: String(t.name),
    colsCount: Number(t.cols_count) === 2 ? 2 : 1,
  }));
  const typeById = new Map(types.map((t) => [t.id, t]));
  const typeByName = new Map(types.map((t) => [t.name, t]));

  const rows: FinanceReportRow[] = [];
  for (const r of frRes.data || []) {
    const subdistrict = String(r.subdistrict || '');
    if (effectiveLevel !== 'Central' && !allowed.includes(subdistrict)) continue;
    const recType = String(r.type || '');
    const tObj = typeById.get(recType) || typeByName.get(recType);
    const typeName = tObj?.name || recType;
    const colsCount = tObj?.colsCount || 1;
    const val1 = Number(r.val1) || 0;
    const val2 = Number(r.val2) || 0;
    const date = String(r.updated_at || '');

    if (colsCount === 2) {
      if (val1 > 0 || val2 > 0) {
        rows.push({
          date,
          category: 'Pendapatan',
          amount: val1 + val2,
          subdistrict,
          description: `${typeName} (${subdistrict})`,
        });
      }
    } else {
      if (val1 > 0) {
        rows.push({
          date,
          category: 'Pendapatan',
          amount: val1,
          subdistrict,
          description: `${typeName} (${subdistrict})`,
        });
      }
    }
  }

  rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return rows;
}

export async function sbFetchKaderReport(params: {
  level: AreaLevel;
  areaId: string;
  periodType: 'yearly' | 'monthly';
  periodValue: string;
}): Promise<PopulationRecord[]> {
  const profiles = await sbFetchPopulationList(params.level, params.areaId);
  return profiles.filter((p) => {
    if (!p.createdAt) return false;
    const d = new Date(p.createdAt);
    if (Number.isNaN(d.getTime())) return false;
    if (params.periodType === 'yearly') {
      return d.getFullYear().toString() === params.periodValue.toString();
    }
    if (params.periodType === 'monthly') {
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return ym === params.periodValue;
    }
    return true;
  });
}

// ============================================================================
// 6. SETTINGS, USERS, AREAS, PERMISSIONS, TUGAS, NOTIFICATIONS
// ============================================================================

export async function sbFetchSettingsData(): Promise<SettingsData> {
  const { sb, user } = await requireActiveUser();
  const cleanAreaId = (user.areaId || '').trim();

  const [pRes, dRes, sRes, vRes, uRes, tRes] = await Promise.all([
    sb.from('provinces').select('*').order('id'),
    sb.from('districts').select('*').order('id'),
    sb.from('sub_districts').select('*').order('id'),
    sb.from('villages').select('*').order('id'),
    sb.from('users').select('*').order('username'),
    sb.from('tugas_list').select('*').order('number'),
  ]);
  const errs = [pRes, dRes, sRes, vRes, uRes, tRes].map((r) => r.error).filter(Boolean);
  if (errs.length > 0) throw new Error(errs[0]!.message);

  const provinces: ProvinceItem[] = (pRes.data || []).map((p) => ({
    id: String(p.id),
    name: String(p.name),
  }));
  const allDists: DistrictItem[] = (dRes.data || []).map((d) => ({
    id: String(d.id),
    provId: String(d.prov_id),
    name: String(d.name),
  }));
  const allSubs: SubDistrictItem[] = (sRes.data || []).map((s) => ({
    id: String(s.id),
    distId: String(s.dist_id),
    name: String(s.name),
  }));
  const allVils: VillageItem[] = (vRes.data || []).map((v) => ({
    id: String(v.id),
    subDistId: String(v.sub_dist_id),
    no: String(v.no || ''),
    name: String(v.name),
  }));

  const districts = allDists.filter(
    (d) =>
      user.level === 'Central' ||
      (user.level === 'Province' && d.provId === cleanAreaId) ||
      (user.level === 'District' && d.id === cleanAreaId),
  );
  const distIds = districts.map((d) => d.id);

  const subDistricts = allSubs.filter(
    (sd) =>
      user.level === 'Central' ||
      (user.level === 'Province' && distIds.includes(sd.distId)) ||
      (user.level === 'District' && sd.distId === cleanAreaId) ||
      (user.level === 'SubDistrict' && sd.id === cleanAreaId),
  );
  const subIds = subDistricts.map((s) => s.id);

  const villages = allVils.filter(
    (v) =>
      user.level === 'Central' ||
      ((user.level === 'Province' || user.level === 'District') && subIds.includes(v.subDistId)) ||
      (user.level === 'SubDistrict' && v.subDistId === cleanAreaId),
  );

  const users: SettingsUserItem[] = (uRes.data || [])
    .map(mapUserProfile)
    .filter((u) => user.level === 'Central' || u.areaId === cleanAreaId ||
      [...distIds, ...subIds, ...villages.map((v) => v.id)].includes(u.areaId))
    .map((u) => ({
      username: u.username,
      name: u.name,
      email: u.email,
      role: u.role,
      level: u.level,
      areaId: u.areaId,
      menuPermissions: u.menuPermissions,
    }));

  const tugasList: TugasItem[] = (tRes.data || []).map((t) => ({
    id: String(t.id),
    name: String(t.name),
    number: String(t.number || ''),
  }));

  return { provinces, districts, subDistricts, villages, users, tugasList };
}

export async function sbUpdateMyProfile(payload: {
  name: string;
  email: string;
  oldPwd?: string;
  newPwd?: string;
}): Promise<{ success: boolean; message: string; user: UserProfile }> {
  const { sb, user } = await requireActiveUser();

  if (payload.newPwd) {
    if (!payload.oldPwd) throw new Error('Kata laluan lama diperlukan');
    if (cachedLoginEmail) {
      const checkClient = createEphemeralClient();
      const { error: chkErr } = await checkClient.auth.signInWithPassword({
        email: cachedLoginEmail,
        password: payload.oldPwd,
      });
      if (chkErr) throw new Error('Kata laluan lama tidak tepat');
    }
    const { error: pwdErr } = await sb.auth.updateUser({ password: payload.newPwd });
    if (pwdErr) throw new Error(pwdErr.message);
  }

  const { data, error } = await sb
    .from('users')
    .update({
      name: payload.name.trim(),
      email: payload.email.trim(),
    })
    .eq('username', user.username)
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  const updated = mapUserProfile(data);
  cachedCurrentUser = updated;
  await writeActivityLog(sb, user.username, 'PROFILE_UPDATE', user.level, 'Kemas kini profil dan kata laluan peribadi');
  return { success: true, message: 'Profil berjaya dikemas kini', user: updated };
}

export async function sbSaveSettingsUser(payload: {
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
  const { sb, user: actor } = await requireActiveUser();
  const username = (payload.username || '').trim();
  if (!username) throw new Error('Nama pengguna diperlukan');

  if (payload.action === 'delete') {
    if (username === actor.username) {
      throw new Error('Tidak boleh memadam akaun yang sedang log masuk');
    }
    const { data: target } = await sb.from('users').select('username, level').eq('username', username).maybeSingle();
    if (!target) throw new Error('Pengguna tidak dijumpai');
    const { error } = await sb.from('users').delete().eq('username', username);
    if (error) throw new Error(error.message);
    await writeActivityLog(sb, actor.username, 'USER_DELETE', String(target.level || actor.level), `Padam pengguna: ${username}`);
    return { success: true, message: 'Pengguna berjaya dipadam' };
  }

  const requestedLevel: AreaLevel = payload.level || 'SubDistrict';
  const actorIdx = LEVEL_HIERARCHY.indexOf(actor.level);
  const targetIdx = LEVEL_HIERARCHY.indexOf(requestedLevel);
  if (actorIdx !== -1 && targetIdx !== -1 && targetIdx < actorIdx) {
    throw new Error('Tidak dibenarkan menetapkan peringkat lebih tinggi daripada anda');
  }

  const defaultPerms =
    DEFAULT_ROLE_PERMISSIONS[payload.role || 'Officer'] || DEFAULT_ROLE_PERMISSIONS.Officer;

  if (payload.action === 'edit') {
    const { data: existing } = await sb.from('users').select('*').eq('username', username).maybeSingle();
    if (!existing) throw new Error('Pengguna tidak dijumpai');
    const { error } = await sb
      .from('users')
      .update({
        name: payload.name !== undefined ? payload.name.trim() : existing.name,
        email: payload.email !== undefined ? payload.email.trim() : existing.email,
        role: payload.role ?? existing.role,
        level: requestedLevel,
        area_id: payload.areaId !== undefined ? payload.areaId.trim() : existing.area_id,
        menu_permissions: payload.menuPermissions || existing.menu_permissions || defaultPerms,
      })
      .eq('username', username);
    if (error) throw new Error(error.message);
    await writeActivityLog(sb, actor.username, 'USER_EDIT', requestedLevel, `Sunting pengguna: ${username}`);
    return { success: true, message: 'Maklumat pengguna berjaya dikemas kini' };
  }

  if (!payload.password || payload.password.length < 6) {
    throw new Error('Kata laluan mestilah sekurang-kurangnya 6 aksara');
  }
  const { data: dup } = await sb.from('users').select('username').ilike('username', username).maybeSingle();
  if (dup) throw new Error('Nama pengguna ini sudah wujud dalam sistem');

  const cleanEmail = (payload.email || '').trim();
  const finalName = (payload.name || username).trim();
  const finalRole = payload.role || 'Officer';
  const finalAreaId = (payload.areaId || '').trim();
  const finalPerms = payload.menuPermissions || defaultPerms;

  let createdViaRpc = false;
  if (!cleanEmail) {
    const { error: rpcErr } = await sb.rpc('sm_admin_create_user', {
      p_username: username,
      p_password: payload.password,
      p_name: finalName,
      p_role: finalRole,
      p_level: requestedLevel,
      p_area_id: finalAreaId,
      p_menu_permissions: finalPerms,
    });
    if (!rpcErr) {
      createdViaRpc = true;
    } else {
      const msg = rpcErr.message.toLowerCase();
      const missingRpc =
        msg.includes('sm_admin_create_user') ||
        msg.includes('could not find the function') ||
        msg.includes('42883');
      if (!missingRpc) {
        throw new Error(rpcErr.message);
      }
    }
  }

  if (!createdViaRpc) {
    // สร้างบัญชีผ่าน Ephemeral Client เพื่อไม่ให้ Session ของ Admin ปัจจุบันเปลี่ยน
    const tempClient = createEphemeralClient();
    const authEmail = cleanEmail || toSyntheticAuthEmail(username);
    const { data: signUpData, error: signUpErr } = await tempClient.auth.signUp({
      email: authEmail,
      password: payload.password,
      options: {
        data: {
          username,
          name: finalName,
        },
      },
    });

    if (signUpErr) {
      // หากติด Rate limit ของ Supabase Auth ให้ลองสร้างผ่าน RPC โดยตรงอีกครั้่ง
      const { error: fallbackRpcErr } = await sb.rpc('sm_admin_create_user', {
        p_username: username,
        p_password: payload.password,
        p_name: finalName,
        p_role: finalRole,
        p_level: requestedLevel,
        p_area_id: finalAreaId,
        p_menu_permissions: finalPerms,
      });
      if (fallbackRpcErr) {
        throw new Error(signUpErr.message);
      }
    } else if (signUpData.user) {
      const { error: updErr } = await sb
        .from('users')
        .update({
          name: finalName,
          email: cleanEmail,
          role: finalRole,
          level: requestedLevel,
          area_id: finalAreaId,
          menu_permissions: finalPerms,
        })
        .eq('username', username);
      if (updErr) throw new Error(updErr.message);
    }
  }

  await writeActivityLog(sb, actor.username, 'USER_ADD', requestedLevel, `Tambah pengguna baru: ${username}`);
  return { success: true, message: 'Pengguna baru berjaya ditambah' };
}

export async function sbSaveSettingsArea(payload: {
  areaType: 'Province' | 'District' | 'SubDistrict' | 'Village';
  action: 'add' | 'edit' | 'delete';
  id: string;
  oldId?: string;
  name?: string;
  parentId?: string;
  no?: string;
}): Promise<{ success: boolean; message: string }> {
  const { sb, user: actor } = await requireActiveUser();
  let parentId = (payload.parentId || '').trim();
  if (payload.areaType === 'District' && actor.level === 'Province') parentId = actor.areaId;
  if (payload.areaType === 'SubDistrict' && actor.level === 'District') parentId = actor.areaId;
  if (payload.areaType === 'Village' && actor.level === 'SubDistrict') parentId = actor.areaId;

  if (payload.action !== 'delete') {
    if (actor.level === 'Province' && payload.areaType === 'Province') {
      throw new Error('Tidak dibenarkan mengurus peringkat Y');
    }
    if (actor.level === 'District' && (payload.areaType === 'Province' || payload.areaType === 'District')) {
      throw new Error('Tidak dibenarkan mengurus peringkat Y atau Z');
    }
  }

  const targetId = payload.oldId || payload.id;
  if (payload.areaType === 'Province') {
    if (payload.action === 'delete') {
      // Padam kawasan anak dari bawah ke atas (KP -> R -> Z -> Y) supaya sentiasa berjaya walaupun FK RESTRICT
      const { data: distRows, error: dFindErr } = await sb
        .from('districts')
        .select('id')
        .eq('prov_id', payload.id);
      if (dFindErr) throw new Error(dFindErr.message);
      const distIds = (distRows || []).map((d) => String(d.id));
      if (distIds.length > 0) {
        const { data: subRows, error: sFindErr } = await sb
          .from('sub_districts')
          .select('id')
          .in('dist_id', distIds);
        if (sFindErr) throw new Error(sFindErr.message);
        const subIds = (subRows || []).map((s) => String(s.id));
        if (subIds.length > 0) {
          const { error: vDelErr } = await sb.from('villages').delete().in('sub_dist_id', subIds);
          if (vDelErr) throw new Error(vDelErr.message);
        }
        const { error: sDelErr } = await sb.from('sub_districts').delete().in('dist_id', distIds);
        if (sDelErr) throw new Error(sDelErr.message);
        const { error: dDelErr } = await sb.from('districts').delete().eq('prov_id', payload.id);
        if (dDelErr) throw new Error(dDelErr.message);
      }
      const { error } = await sb.from('provinces').delete().eq('id', payload.id);
      if (error) throw new Error(error.message);
    } else if (payload.action === 'edit') {
      const { error } = await sb.from('provinces').update({ id: payload.id, name: payload.name || '' }).eq('id', targetId);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await sb.from('provinces').insert({ id: payload.id, name: payload.name || '' });
      if (error) throw new Error(error.message);
    }
  } else if (payload.areaType === 'District') {
    if (payload.action === 'delete') {
      const { data: subRows, error: sFindErr } = await sb
        .from('sub_districts')
        .select('id')
        .eq('dist_id', payload.id);
      if (sFindErr) throw new Error(sFindErr.message);
      const subIds = (subRows || []).map((s) => String(s.id));
      if (subIds.length > 0) {
        const { error: vDelErr } = await sb.from('villages').delete().in('sub_dist_id', subIds);
        if (vDelErr) throw new Error(vDelErr.message);
        const { error: sDelErr } = await sb.from('sub_districts').delete().eq('dist_id', payload.id);
        if (sDelErr) throw new Error(sDelErr.message);
      }
      const { error } = await sb.from('districts').delete().eq('id', payload.id);
      if (error) throw new Error(error.message);
    } else if (payload.action === 'edit') {
      const { error } = await sb
        .from('districts')
        .update({ id: payload.id, prov_id: parentId, name: payload.name || '' })
        .eq('id', targetId);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await sb.from('districts').insert({ id: payload.id, prov_id: parentId, name: payload.name || '' });
      if (error) throw new Error(error.message);
    }
  } else if (payload.areaType === 'SubDistrict') {
    if (payload.action === 'delete') {
      const { error: vDelErr } = await sb.from('villages').delete().eq('sub_dist_id', payload.id);
      if (vDelErr) throw new Error(vDelErr.message);
      const { error } = await sb.from('sub_districts').delete().eq('id', payload.id);
      if (error) throw new Error(error.message);
    } else if (payload.action === 'edit') {
      const { data: existingSub } = await sb.from('sub_districts').select('name').eq('id', targetId).maybeSingle();
      const oldSubName = existingSub?.name ? String(existingSub.name) : '';
      const newSubName = (payload.name || '').trim();
      const { error } = await sb
        .from('sub_districts')
        .update({ id: payload.id, dist_id: parentId, name: newSubName })
        .eq('id', targetId);
      if (error) throw new Error(error.message);
      if (oldSubName && newSubName && oldSubName !== newSubName) {
        await Promise.all([
          sb.from('population').update({ subdistrict: newSubName }).eq('subdistrict', oldSubName),
          sb.from('finance_records').update({ subdistrict: newSubName }).eq('subdistrict', oldSubName),
        ]);
      }
    } else {
      const { error } = await sb.from('sub_districts').insert({ id: payload.id, dist_id: parentId, name: payload.name || '' });
      if (error) throw new Error(error.message);
    }
  } else if (payload.areaType === 'Village') {
    if (payload.action === 'delete') {
      const { error } = await sb.from('villages').delete().eq('id', payload.id);
      if (error) throw new Error(error.message);
    } else if (payload.action === 'edit') {
      const { error } = await sb
        .from('villages')
        .update({ id: payload.id, sub_dist_id: parentId, no: payload.no || '', name: payload.name || '' })
        .eq('id', targetId);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await sb
        .from('villages')
        .insert({ id: payload.id, sub_dist_id: parentId, no: payload.no || '', name: payload.name || '' });
      if (error) throw new Error(error.message);
    }
  }

  await writeActivityLog(sb, actor.username, 'AREA_UPDATE', actor.level, `${payload.action.toUpperCase()} ${payload.areaType}: ${payload.id}`);
  return { success: true, message: 'Maklumat kawasan berjaya dikemas kini' };
}

export async function sbFetchMenuPermissions(): Promise<Record<string, MenuPermissions>> {
  const { sb } = await requireActiveUser();
  const { data, error } = await sb.from('role_permissions').select('*');
  if (error) throw new Error(error.message);
  const mapped: Record<string, MenuPermissions> = { ...DEFAULT_ROLE_PERMISSIONS };
  for (const r of data || []) {
    mapped[String(r.role_name)] = {
      population: Boolean(r.population),
      idcard: Boolean(r.idcard),
      grouping: Boolean(r.grouping),
      finance: Boolean(r.finance),
      ems: r.ems === undefined || r.ems === null ? (DEFAULT_ROLE_PERMISSIONS[String(r.role_name)]?.ems ?? true) : Boolean(r.ems),
      ebudget: r.ebudget === undefined || r.ebudget === null ? true : Boolean(r.ebudget),
      earea: r.earea === undefined || r.earea === null ? true : Boolean(r.earea),
      staffcheck: r.staffcheck === undefined || r.staffcheck === null ? true : Boolean(r.staffcheck),
      report: Boolean(r.report),
    };
  }
  return mapped;
}

export async function sbSaveMenuPermissions(
  permissions: Record<string, MenuPermissions>,
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const rows = Object.entries(permissions).map(([roleName, p]) => ({
    role_name: roleName,
    population: Boolean(p.population),
    idcard: Boolean(p.idcard),
    grouping: Boolean(p.grouping),
    finance: Boolean(p.finance),
    ems: p.ems !== false,
    ebudget: p.ebudget !== false,
    earea: p.earea !== false,
    staffcheck: p.staffcheck !== false,
    report: Boolean(p.report),
  }));
  let missingColumns = false;
  if (rows.length > 0) {
    const { error } = await sb.from('role_permissions').upsert(rows, { onConflict: 'role_name' });
    if (error) {
      // ฐานข้อมูลยังไม่มีคอลัมน์ ems / staffcheck → บันทึกส่วนที่เหลือก่อน แล้วแจ้งให้รัน SQL
      if (!/column|schema cache/i.test(error.message)) throw new Error(error.message);
      missingColumns = true;
      const legacyRows = rows.map(({ ems: _e, staffcheck: _s, ...rest }) => rest);
      const retry = await sb.from('role_permissions').upsert(legacyRows, { onConflict: 'role_name' });
      if (retry.error) throw new Error(retry.error.message);
    }
  }
  await writeActivityLog(sb, user.username, 'PERMISSIONS_UPDATE', user.level, 'Kemas kini hak akses menu');
  return {
    success: true,
    message: missingColumns
      ? 'Disimpan sebahagian: sila jalankan supabase/permissions.sql untuk menyimpan hak akses E-MS dan Senarai Semak'
      : 'Tetapan hak akses menu berjaya disimpan',
  };
}

export async function sbSaveTugasItem(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  number?: string;
}): Promise<{ success: boolean; message: string }> {
  const { sb } = await requireActiveUser();
  if (payload.action === 'add') {
    const name = (payload.name || '').trim();
    if (!name) throw new Error('Nama tugas diperlukan');
    const { error } = await sb.from('tugas_list').insert({
      id: `T${Date.now()}`,
      name,
      number: (payload.number || '').trim(),
    });
    if (error) throw new Error(error.message);
    return { success: true, message: 'Tugas berjaya ditambah' };
  }
  if (payload.action === 'edit') {
    if (!payload.id) throw new Error('Data tugas tidak dijumpai');
    const { error } = await sb
      .from('tugas_list')
      .update({
        ...(payload.name ? { name: payload.name.trim() } : {}),
        ...(payload.number !== undefined ? { number: payload.number.toString().trim() } : {}),
      })
      .eq('id', payload.id);
    if (error) throw new Error(error.message);
    return { success: true, message: 'Tugas berjaya dikemas kini' };
  }
  if (!payload.id) throw new Error('Data tugas tidak dijumpai');
  const { error } = await sb.from('tugas_list').delete().eq('id', payload.id);
  if (error) throw new Error(error.message);
  return { success: true, message: 'Tugas berjaya dipadam' };
}

// ============================================================================
// STAFF CHECKLIST (เช็กลิสต์ความครบถ้วนของพนักงานในแต่ละ Y / Z / R)
// ============================================================================

export async function sbFetchStaffChecklist(): Promise<StaffChecklistData> {
  const { sb } = await requireActiveUser();
  const [tRes, sRes] = await Promise.all([
    sb.from('staff_checklist_types').select('*').order('sort_order', { ascending: true }),
    sb.from('staff_checklist_status').select('*'),
  ]);
  if (tRes.error) throw new Error(tRes.error.message);
  if (sRes.error) throw new Error(sRes.error.message);

  const types: StaffChecklistType[] = (tRes.data || []).map((t) => ({
    id: String(t.id),
    name: String(t.name),
    sortOrder: Number(t.sort_order) || 0,
    levels: Array.isArray(t.levels) ? cleanChecklistLevels(t.levels) : ALL_CHECKLIST_LEVELS,
  }));
  const statuses: StaffChecklistStatus[] = (sRes.data || []).map((r) => ({
    areaLevel: String(r.area_level) as StaffChecklistStatus['areaLevel'],
    areaId: String(r.area_id),
    typeId: String(r.type_id),
    isComplete: Boolean(r.is_complete),
    notRequired: Boolean(r.not_required),
  }));
  return { types, statuses };
}

export async function sbSaveStaffChecklistType(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  name?: string;
  levels?: StaffChecklistLevel[];
}): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  if (user.level !== 'Central') throw new Error('Hanya Pentadbir Pusat boleh mengurus jenis senarai semak.');

  if (payload.action === 'add') {
    const name = (payload.name || '').trim();
    if (!name) throw new Error('Nama jenis diperlukan');
    const levels = cleanChecklistLevels(payload.levels);
    if (levels.length === 0) throw new Error('Sila pilih sekurang-kurangnya satu peringkat (Y / Z / R)');
    const { data: last } = await sb
      .from('staff_checklist_types')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);
    const nextOrder = (Number(last?.[0]?.sort_order) || 0) + 1;
    const { error } = await sb
      .from('staff_checklist_types')
      .insert({ id: `SC${Date.now()}`, name, sort_order: nextOrder, levels });
    if (error) throw new Error(error.code === '23505' ? 'Nama jenis ini sudah wujud' : error.message);
    return { success: true, message: 'Jenis senarai semak berjaya ditambah' };
  }
  if (!payload.id) throw new Error('Data jenis tidak dijumpai');
  if (payload.action === 'edit') {
    const name = (payload.name || '').trim();
    if (!name) throw new Error('Nama jenis diperlukan');
    const levels = cleanChecklistLevels(payload.levels);
    if (levels.length === 0) throw new Error('Sila pilih sekurang-kurangnya satu peringkat (Y / Z / R)');
    const { error } = await sb.from('staff_checklist_types').update({ name, levels }).eq('id', payload.id);
    if (error) throw new Error(error.code === '23505' ? 'Nama jenis ini sudah wujud' : error.message);
    return { success: true, message: 'Jenis senarai semak berjaya dikemas kini' };
  }
  const { error } = await sb.from('staff_checklist_types').delete().eq('id', payload.id);
  if (error) throw new Error(error.message);
  return { success: true, message: 'Jenis senarai semak berjaya dipadam' };
}

export async function sbSetStaffChecklistStatus(payload: {
  areaLevel: StaffChecklistStatus['areaLevel'];
  areaId: string;
  typeId: string;
  isComplete: boolean;
  notRequired?: boolean;
}): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const { error } = await sb.from('staff_checklist_status').upsert(
    {
      area_level: payload.areaLevel,
      area_id: payload.areaId,
      type_id: payload.typeId,
      is_complete: payload.isComplete,
      not_required: Boolean(payload.notRequired),
      updated_by: user.username,
    },
    { onConflict: 'area_level,area_id,type_id' },
  );
  if (error) throw new Error(error.message);
  return { success: true, message: 'Senarai semak dikemas kini' };
}

export async function sbFetchNotificationConfig(level = 'Central'): Promise<NotificationConfig> {
  const { sb } = await requireActiveUser();
  const { data, error } = await sb
    .from('notification_configs')
    .select('*')
    .in('level', level === 'Central' ? ['Central'] : [level, 'Central']);
  if (error) throw new Error(error.message);
  const rows = data || [];
  const chosen = rows.find((r) => r.level === level) || rows.find((r) => r.level === 'Central');
  if (!chosen) {
    return {
      emailEnabled: false,
      emailRecipient: '',
      telegramEnabled: false,
      telegramToken: '',
      telegramChatId: '',
    };
  }
  return {
    emailEnabled: Boolean(chosen.email_enabled),
    emailRecipient: String(chosen.email_recipient || ''),
    telegramEnabled: Boolean(chosen.telegram_enabled),
    telegramToken: String(chosen.telegram_token || ''),
    telegramChatId: String(chosen.telegram_chat_id || ''),
  };
}

export async function sbSaveNotificationConfig(
  config: NotificationConfig,
  level = 'Central',
): Promise<{ success: boolean; message: string }> {
  const { sb } = await requireActiveUser();
  const { error } = await sb.from('notification_configs').upsert(
    {
      level,
      email_enabled: Boolean(config.emailEnabled),
      email_recipient: (config.emailRecipient || '').trim(),
      telegram_enabled: Boolean(config.telegramEnabled),
      telegram_token: (config.telegramToken || '').trim(),
      telegram_chat_id: (config.telegramChatId || '').trim(),
    },
    { onConflict: 'level' },
  );
  if (error) throw new Error(error.message);
  return { success: true, message: 'Tetapan pemberitahuan sistem berjaya disimpan' };
}

export async function sbTestTelegramNotification(
  token: string,
  chatId: string,
): Promise<{ success: boolean; message: string }> {
  const cleanToken = token.trim();
  const cleanChatId = chatId.trim();
  if (!cleanToken || !cleanChatId) {
    return { success: false, message: 'Bot Token dan Chat ID diperlukan.' };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(cleanToken)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        parse_mode: 'HTML',
        text:
          `🟢🟢🟢🟢🟢🟢🟢🟢🟢🟢\n` +
          `✅ <b>UJIAN PEMBERITAHUAN TELEGRAM</b>\n` +
          `🟢🟢🟢🟢🟢🟢🟢🟢🟢🟢\n\n` +
          `📱 <b>Sistem:</b> SPO-Smart\n` +
          `🔐 <b>Status:</b> 🟢 Sambungan berjaya disahkan\n` +
          `🕒 <b>Masa:</b> ${new Date().toLocaleString('ms-MY')}\n\n` +
          `💡 <i>Bot ini sedia menerima amaran log masuk &amp; aktiviti kritikal.</i>`,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !json.ok) {
      return { success: false, message: json.description || 'Gagal menghantar mesej ke Telegram.' };
    }
    return { success: true, message: 'Mesej ujian berjaya dihantar ke Telegram!' };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Gagal menghubungi Telegram API.',
    };
  }
}

// ============================================================================
// 7. BACKUP & SCOPED CLEAR DATA
// ============================================================================

function resolveEffectiveScopeIds(
  actor: UserProfile,
  requestedProvinceId: string,
  requestedDistrictId: string,
): { provinceId: string; districtId: string } {
  if (actor.level === 'Province') {
    return {
      provinceId: actor.areaId.trim(),
      districtId: (requestedDistrictId || 'ALL').trim() || 'ALL',
    };
  }
  if (actor.level === 'District') {
    return {
      provinceId: 'ALL',
      districtId: actor.areaId.trim(),
    };
  }
  return {
    provinceId: (requestedProvinceId || 'ALL').trim() || 'ALL',
    districtId: (requestedDistrictId || 'ALL').trim() || 'ALL',
  };
}

/** ดึงข้อมูลทุกแถวแบบแบ่งหน้า (PostgREST จำกัด 1,000 แถวต่อคำขอ) — คืนรูปแบบ { data, error } เหมือน supabase-js */
async function selectAllRows(
  sb: SupabaseClient,
  table: string,
  columns: string,
  orderCols: string[],
): Promise<{ data: Record<string, unknown>[]; error: { message: string } | null }> {
  const PAGE = 1000;
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(table).select(columns);
    for (const c of orderCols) q = q.order(c, { ascending: true });
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) return { data: out, error };
    const rows = (data || []) as unknown as Record<string, unknown>[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return { data: out, error: null };
}

/** ลบแบบแบ่งก้อน (ป้องกัน URL ยาวเกินเมื่อมีรายการจำนวนมาก) */
async function deleteInChunks(
  sb: SupabaseClient,
  table: string,
  column: string,
  ids: string[],
  chunk = 100,
): Promise<void> {
  for (let i = 0; i < ids.length; i += chunk) {
    const { error } = await sb.from(table).delete().in(column, ids.slice(i, i + chunk));
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

export async function sbFetchBackupDataset(
  provinceId = 'ALL',
  districtId = 'ALL',
  targetEmailOverride?: string,
): Promise<DataBackupBundle> {
  const { sb, user } = await requireActiveUser();
  if (user.role !== 'Admin' && user.level !== 'Central' && user.level !== 'Province') {
    throw new Error('Tiada kebenaran untuk membuat sandaran data');
  }

  const scope = resolveEffectiveScopeIds(user, provinceId, districtId);
  const [pRes, dRes, sRes, vRes, popRes, grpRes, memRes, finRes, logRes, notiRes] = await Promise.all([
    sb.from('provinces').select('*').order('id'),
    sb.from('districts').select('*').order('id'),
    sb.from('sub_districts').select('*').order('id'),
    sb.from('villages').select('*').order('id'),
    selectAllRows(sb, 'population', '*', ['created_at', 'uuid']),
    selectAllRows(sb, 'pop_groups', '*', ['created_at', 'id']),
    selectAllRows(sb, 'pop_group_members', '*', ['group_id', 'member_uuid']),
    selectAllRows(sb, 'finance_records', '*', ['record_id']),
    sb.from('activity_logs').select('*').order('logged_at', { ascending: false }).limit(500),
    user.level === 'Central'
      ? sb.from('notification_configs').select('email_recipient').eq('level', 'Central').maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const errs = [pRes, dRes, sRes, vRes, popRes, grpRes, memRes, finRes, logRes].map((r) => r.error).filter(Boolean);
  if (errs.length > 0) throw new Error(errs[0]!.message);

  const allProvs: ProvinceItem[] = (pRes.data || []).map((p) => ({ id: String(p.id), name: String(p.name) }));
  const allDists: DistrictItem[] = (dRes.data || []).map((d) => ({
    id: String(d.id),
    provId: String(d.prov_id),
    name: String(d.name),
  }));
  const allSubs: SubDistrictItem[] = (sRes.data || []).map((s) => ({
    id: String(s.id),
    distId: String(s.dist_id),
    name: String(s.name),
  }));
  const allVils: VillageItem[] = (vRes.data || []).map((v) => ({
    id: String(v.id),
    subDistId: String(v.sub_dist_id),
    no: String(v.no || ''),
    name: String(v.name),
  }));

  const isAll = scope.provinceId === 'ALL' && scope.districtId === 'ALL';
  const filteredDists =
    scope.districtId !== 'ALL'
      ? allDists.filter((d) => d.id === scope.districtId)
      : scope.provinceId !== 'ALL'
        ? allDists.filter((d) => d.provId === scope.provinceId)
        : allDists;

  const distIdSet = new Set(filteredDists.map((d) => d.id));
  const provIdSet = new Set(
    scope.provinceId !== 'ALL'
      ? [scope.provinceId]
      : filteredDists.map((d) => d.provId),
  );
  const filteredProvs = isAll ? allProvs : allProvs.filter((p) => provIdSet.has(p.id));
  const filteredSubs = isAll ? allSubs : allSubs.filter((s) => distIdSet.has(s.distId));
  const subIdSet = new Set(filteredSubs.map((s) => s.id));
  const subNameSet = new Set(filteredSubs.map((s) => s.name));
  const filteredVils = isAll ? allVils : allVils.filter((v) => subIdSet.has(v.subDistId));

  const allPop = (popRes.data || []).map(mapPopulationRow);
  const filteredPop = isAll ? allPop : allPop.filter((p) => subNameSet.has(p.subdistrict));
  const popByUuid = new Map(allPop.map((p) => [p.uuid, p]));
  const filteredPopUuidSet = new Set(filteredPop.map((p) => p.uuid));

  const allGroups = (grpRes.data || []).map(mapPopGroupRow);
  const filteredGroups = isAll
    ? allGroups
    : allGroups.filter((g) => {
        if (scope.districtId !== 'ALL') {
          return g.district === scope.districtId || subIdSet.has(g.subdistrict);
        }
        return g.province === scope.provinceId || distIdSet.has(g.district) || subIdSet.has(g.subdistrict);
      });
  const groupById = new Map(allGroups.map((g) => [g.id, g]));
  const groupIdSet = new Set(filteredGroups.map((g) => g.id));

  const groupMembers = (memRes.data || [])
    .filter((m) => isAll || groupIdSet.has(String(m.group_id)) || filteredPopUuidSet.has(String(m.member_uuid)))
    .map((m) => {
      const grp = groupById.get(String(m.group_id));
      const pop = popByUuid.get(String(m.member_uuid));
      return {
        groupId: String(m.group_id),
        groupName: grp?.name || String(m.group_id),
        memberUuid: String(m.member_uuid),
        memberName: pop?.fullName || '',
        idCard: pop?.idCard || '',
        subdistrict: pop?.subdistrict || '',
      };
    });

  const financeRecords = (finRes.data || [])
    .filter((f) => isAll || subNameSet.has(String(f.subdistrict || '')))
    .map((f) => ({
      recordId: String(f.record_id || ''),
      year: String(f.year || ''),
      month: String(f.month || ''),
      type: String(f.type || ''),
      subdistrict: String(f.subdistrict || ''),
      val1: Number(f.val1) || 0,
      val2: Number(f.val2) || 0,
      updatedBy: String(f.updated_by || ''),
    }));

  const activities: ActivityLog[] = (logRes.data || []).map((l) => ({
    timestamp: String(l.timestamp_label || ''),
    username: String(l.username || ''),
    action: String(l.action || ''),
    level: String(l.level || ''),
    details: String(l.details || ''),
  }));

  const scopeLabel =
    scope.districtId !== 'ALL'
      ? `Daerah ${allDists.find((d) => d.id === scope.districtId)?.name || scope.districtId}`
      : scope.provinceId !== 'ALL'
        ? `Wilayah ${allProvs.find((p) => p.id === scope.provinceId)?.name || scope.provinceId}`
        : 'Semua Wilayah (Pusat)';

  const defaultEmail = String(notiRes?.data?.email_recipient || user.email || '').trim();

  await writeActivityLog(sb, user.username, 'DATA_BACKUP', user.level, `Jana sandaran data (${scopeLabel})`);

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
    activities,
  };
}

export async function sbClearScopedData(payload: ClearDataPayload): Promise<ClearDataResult> {
  const { sb, user } = await requireActiveUser();
  if (user.role !== 'Admin' && user.level !== 'Central') {
    throw new Error('Hanya Pentadbir (Admin / Pusat) boleh membersihkan data');
  }
  if (!payload.clearPopulation && !payload.clearGroups && !payload.clearFinance && !payload.clearLogs) {
    throw new Error('Sila pilih sekurang-kurangnya satu jenis data untuk dipadam');
  }

  const scope = resolveEffectiveScopeIds(user, payload.provinceId, payload.districtId);
  const isAll = scope.provinceId === 'ALL' && scope.districtId === 'ALL';

  const [dRes, sRes, popRes, grpRes, finRes] = await Promise.all([
    sb.from('districts').select('id, prov_id, name'),
    sb.from('sub_districts').select('id, dist_id, name'),
    selectAllRows(sb, 'population', 'uuid, subdistrict, sub_dist_id', ['uuid']),
    selectAllRows(sb, 'pop_groups', 'id, province, district, subdistrict', ['id']),
    selectAllRows(sb, 'finance_records', 'record_id, subdistrict', ['record_id']),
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
  const matchedSubs = isAll
    ? subDistricts
    : subDistricts.filter((s) => matchedDistIds.has(String(s.dist_id)));
  const matchedSubIds = new Set(matchedSubs.map((s) => String(s.id)));
  const matchedSubNames = new Set(matchedSubs.map((s) => String(s.name)));

  let deletedPopulation = 0;
  let deletedGroups = 0;
  let deletedFinance = 0;
  let deletedLogs = 0;

  if (payload.clearPopulation) {
    const popUuids = (popRes.data || [])
      .filter((p) => isAll || matchedSubNames.has(String(p.subdistrict || '')) || matchedSubIds.has(String(p.sub_dist_id || '')))
      .map((p) => String(p.uuid));
    if (popUuids.length > 0) {
      await deleteInChunks(sb, 'pop_group_members', 'member_uuid', popUuids);
      await deleteInChunks(sb, 'population', 'uuid', popUuids);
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
      await deleteInChunks(sb, 'pop_group_members', 'group_id', groupIds);
      await deleteInChunks(sb, 'pop_groups', 'id', groupIds);
      deletedGroups = groupIds.length;
    }
  }

  if (payload.clearFinance) {
    const finIds = (finRes.data || [])
      .filter((f) => isAll || matchedSubNames.has(String(f.subdistrict || '')))
      .map((f) => String(f.record_id));
    if (finIds.length > 0) {
      await deleteInChunks(sb, 'finance_records', 'record_id', finIds);
      deletedFinance = finIds.length;
    }
  }

  if (payload.clearLogs) {
    const { error: logErr, count } = await sb.from('activity_logs').delete({ count: 'exact' }).gte('id', 0);
    if (logErr) throw new Error(`activity_logs: ${logErr.message}`);
    deletedLogs = count || 0;
  }

  const scopeTxt =
    scope.districtId !== 'ALL'
      ? `Daerah ${scope.districtId}`
      : scope.provinceId !== 'ALL'
        ? `Wilayah ${scope.provinceId}`
        : 'Semua Wilayah';
  await writeActivityLog(
    sb,
    user.username,
    'DATA_CLEAR',
    user.level,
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
// E-MS — Rekod Mesyuarat (Supabase Direct)
// ============================================================================

export async function sbFetchMeetingMeta(): Promise<{
  types: import('../types').MeetingType[];
  typeRoles: import('../types').MeetingTypeRole[];
  staffTypes: import('../types').StaffChecklistType[];
}> {
  const { sb } = await requireActiveUser();
  const [typesRes, rolesRes, staffRes] = await Promise.all([
    sb.from('meeting_types').select('*').order('sort_order', { ascending: true }),
    sb.from('meeting_type_roles').select('*'),
    sb.from('staff_checklist_types').select('*').order('sort_order', { ascending: true }),
  ]);
  if (typesRes.error) throw new Error(typesRes.error.message);
  if (rolesRes.error) throw new Error(rolesRes.error.message);
  if (staffRes.error) throw new Error(staffRes.error.message);
  return {
    types: (typesRes.data || []).map((r: any) => ({
      id: r.id,
      name: r.name,
      sortOrder: r.sort_order,
    })),
    typeRoles: (rolesRes.data || []).map((r: any) => ({
      meetingTypeId: r.meeting_type_id,
      areaLevel: r.area_level,
      staffTypeId: r.staff_type_id,
    })),
    staffTypes: (staffRes.data || []).map((r: any) => ({
      id: r.id,
      name: r.name,
      sortOrder: r.sort_order,
      levels: (r.levels || ['Province', 'District', 'SubDistrict']) as import('../types').StaffChecklistLevel[],
    })),
  };
}

export async function sbSaveMeetingType(
  payload: import('../types').MeetingTypePayload,
): Promise<{ success: boolean; message: string; id?: string }> {
  const { sb } = await requireActiveUser();
  const name = (payload.name || '').trim();
  if (payload.action === 'create') {
    if (!name) return { success: false, message: 'Nama jenis diperlukan' };
    const id = `MT${Date.now()}`;
    const { data: existing } = await sb
      .from('meeting_types')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);
    const nextOrder = ((existing && existing[0]?.sort_order) || 0) + 1;
    const { error } = await sb.from('meeting_types').insert({ id, name, sort_order: nextOrder });
    if (error) return { success: false, message: error.message };
    if (payload.rolesByLevel) {
      const rows: Array<{ meeting_type_id: string; area_level: string; staff_type_id: string }> = [];
      for (const level of ['Province', 'District', 'SubDistrict'] as const) {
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
      for (const level of ['Province', 'District', 'SubDistrict'] as const) {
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

export async function sbFetchMeetings(filters?: {
  areaLevel?: import('../types').StaffChecklistLevel;
  areaId?: string;
  year?: number;
  month?: number;
}): Promise<import('../types').MeetingRecord[]> {
  const { sb } = await requireActiveUser();
  let q = sb.from('meetings').select('*').order('meeting_date', { ascending: false });
  if (filters?.areaLevel) q = q.eq('area_level', filters.areaLevel);
  if (filters?.areaId) q = q.eq('area_id', filters.areaId);
  if (filters?.year && filters?.month) {
    const m = String(filters.month).padStart(2, '0');
    const lastDay = new Date(filters.year, filters.month, 0).getDate();
    q = q.gte('meeting_date', `${filters.year}-${m}-01`).lte('meeting_date', `${filters.year}-${m}-${String(lastDay).padStart(2, '0')}`);
  } else if (filters?.year) {
    q = q.gte('meeting_date', `${filters.year}-01-01`).lte('meeting_date', `${filters.year}-12-31`);
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = data || [];
  const ids = rows.map((r: any) => r.id);
  let attendees: Array<{ meetingId: string; staffTypeId: string; attended: boolean }> = [];
  if (ids.length) {
    const { data: attData, error: attErr } = await sb.from('meeting_attendees').select('*').in('meeting_id', ids);
    if (attErr) throw new Error(attErr.message);
    attendees = (attData || []).map((a: any) => ({
      meetingId: a.meeting_id,
      staffTypeId: a.staff_type_id,
      attended: a.attended,
    }));
  }
  const { data: typesData } = await sb.from('meeting_types').select('id, name');
  const typeMap = Object.fromEntries((typesData || []).map((t: any) => [t.id, t.name]));
  return rows.map((r: any) => ({
    id: r.id,
    areaLevel: r.area_level,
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

export async function sbSaveMeeting(payload: {
  id?: string;
  areaLevel: import('../types').StaffChecklistLevel;
  areaId: string;
  meetingTypeId: string;
  meetingDate: string;
  details: string;
  attendees: Array<{ staffTypeId: string; attended: boolean }>;
}): Promise<{ success: boolean; message: string; id?: string; code?: string }> {
  const { sb, user } = await requireActiveUser();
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

export async function sbDeleteMeeting(id: string): Promise<{ success: boolean; message: string }> {
  const { sb } = await requireActiveUser();
  const { error } = await sb.from('meetings').delete().eq('id', id);
  if (error) return { success: false, message: error.message };
  return { success: true, message: 'Rekod mesyuarat dipadam' };
}


// ============================================================================
// E-BUDGET — ระบบงบประมาณ (ตาราง eb_*)
// ============================================================================

type EBResult = { success: boolean; message: string };

/** แปลงรหัสข้อผิดพลาด PostgreSQL เป็นข้อความที่ผู้ใช้เข้าใจ */
function ebError(error: { code?: string; message: string }, fallbackUse = 'rekod lain'): Error {
  if (error.code === '23503') {
    return new Error(`Data ini masih digunakan oleh ${fallbackUse}. Sila padam/ubah rekod berkaitan dahulu.`);
  }
  if (error.code === '23505') return new Error('Data ini sudah wujud dalam sistem.');
  if (error.code === '42501') return new Error('Anda tidak mempunyai kebenaran untuk tindakan ini.');
  return new Error(error.message);
}

/** ดึงข้อมูลทั้งหมดแบบแบ่งหน้า (Supabase จำกัด 1,000 แถวต่อคำขอ) */
async function ebFetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const page = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw new Error(error.message);
    const rows = data || [];
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

export async function sbEBFetchData(): Promise<EBudgetData> {
  const { sb } = await requireActiveUser();
  const [types, categories, income, expenses] = await Promise.all([
    ebFetchAll<Record<string, unknown>>((a, b) =>
      sb.from('eb_budget_types').select('*').order('sort_order').order('name').range(a, b),
    ),
    ebFetchAll<Record<string, unknown>>((a, b) =>
      sb.from('eb_categories').select('*').order('budget_type').order('item_name').range(a, b),
    ),
    ebFetchAll<Record<string, unknown>>((a, b) => sb.from('eb_income').select('*').order('id').range(a, b)),
    ebFetchAll<Record<string, unknown>>((a, b) =>
      sb.from('eb_expenses').select('*').order('id', { ascending: false }).range(a, b),
    ),
  ]);

  return {
    types: types.map((r) => String(r.name)),
    categories: categories.map((r) => ({
      id: String(r.id),
      budgetType: String(r.budget_type),
      item: String(r.item_name),
    })),
    income: income.map((r) => ({
      id: String(r.id),
      budgetType: String(r.budget_type),
      item: String(r.item),
      allocated: Number(r.allocated) || 0,
      updatedAt: r.updated_at ? String(r.updated_at) : '',
      user: String(r.created_by || ''),
    })),
    expenses: expenses.map((r) => ({
      id: String(r.id),
      budgetType: String(r.budget_type),
      item: String(r.item),
      amount: Number(r.amount) || 0,
      quarter: (Number(r.quarter) || 1) as EBudgetQuarter,
      updatedAt: r.updated_at ? String(r.updated_at) : '',
      user: String(r.created_by || ''),
    })),
  };
}

export async function sbEBSaveIncome(payload: {
  id?: string;
  budgetType: string;
  item: string;
  allocated: number;
}): Promise<EBResult> {
  const { sb, user } = await requireActiveUser();
  if (!payload.budgetType || !payload.item) throw new Error('Sila pilih kategori dan item bajet.');
  const allocated = Number(payload.allocated);
  if (!Number.isFinite(allocated) || allocated < 0) throw new Error('Jumlah peruntukan tidak sah.');
  const row = {
    budget_type: payload.budgetType,
    item: payload.item,
    allocated,
    created_by: user.name,
  };
  const q = payload.id
    ? sb.from('eb_income').update(row).eq('id', Number(payload.id))
    : sb.from('eb_income').insert(row);
  const { error } = await q;
  if (error) throw ebError(error);
  await writeActivityLog(sb, user.username, 'EBUDGET_INCOME', user.level, `${payload.budgetType} / ${payload.item}: ${allocated}`);
  return { success: true, message: 'Peruntukan berjaya disimpan' };
}

export async function sbEBDeleteIncome(id: string): Promise<EBResult> {
  const { sb, user } = await requireActiveUser();
  const { error } = await sb.from('eb_income').delete().eq('id', Number(id));
  if (error) throw ebError(error);
  await writeActivityLog(sb, user.username, 'EBUDGET_INCOME_DELETE', user.level, `ID ${id}`);
  return { success: true, message: 'Peruntukan berjaya dipadam' };
}

export async function sbEBSaveExpense(payload: {
  id?: string;
  budgetType: string;
  item: string;
  amount: number;
  quarter: EBudgetQuarter;
}): Promise<EBResult> {
  const { sb, user } = await requireActiveUser();
  if (!payload.budgetType || !payload.item) throw new Error('Sila pilih kategori dan item bajet.');
  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Jumlah perbelanjaan mesti lebih daripada 0.');
  const base = { budget_type: payload.budgetType, item: payload.item, amount, quarter: payload.quarter };
  const q = payload.id
    ? sb.from('eb_expenses').update(base).eq('id', Number(payload.id))
    : sb.from('eb_expenses').insert({ ...base, created_by: user.name });
  const { error } = await q;
  if (error) throw ebError(error);
  await writeActivityLog(sb, user.username, 'EBUDGET_EXPENSE', user.level, `${payload.budgetType} / ${payload.item}: ${amount}`);
  return { success: true, message: payload.id ? 'Perbelanjaan berjaya dikemas kini' : 'Perbelanjaan berjaya disimpan' };
}

export async function sbEBDeleteExpense(id: string): Promise<EBResult> {
  const { sb, user } = await requireActiveUser();
  const { error } = await sb.from('eb_expenses').delete().eq('id', Number(id));
  if (error) throw ebError(error);
  await writeActivityLog(sb, user.username, 'EBUDGET_EXPENSE_DELETE', user.level, `ID ${id}`);
  return { success: true, message: 'Perbelanjaan berjaya dipadam' };
}

export async function sbEBSaveType(payload: {
  action: 'add' | 'rename' | 'delete';
  name: string;
  newName?: string;
}): Promise<EBResult> {
  const { sb, user } = await requireActiveUser();
  const name = payload.name.trim();
  if (!name) throw new Error('Nama kategori diperlukan.');

  if (payload.action === 'add') {
    const { data: last } = await sb
      .from('eb_budget_types')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);
    const next = (Number(last?.[0]?.sort_order) || 0) + 1;
    const { error } = await sb.from('eb_budget_types').insert({ name, sort_order: next });
    if (error) throw ebError(error);
    await writeActivityLog(sb, user.username, 'EBUDGET_TYPE_ADD', user.level, name);
    return { success: true, message: 'Kategori berjaya ditambah' };
  }
  if (payload.action === 'rename') {
    const newName = (payload.newName || '').trim();
    if (!newName) throw new Error('Nama baharu diperlukan.');
    const { error } = await sb.from('eb_budget_types').update({ name: newName }).eq('name', name);
    if (error) throw ebError(error);
    await writeActivityLog(sb, user.username, 'EBUDGET_TYPE_RENAME', user.level, `${name} -> ${newName}`);
    return { success: true, message: 'Nama kategori berjaya dikemas kini' };
  }
  const { error } = await sb.from('eb_budget_types').delete().eq('name', name);
  if (error) throw ebError(error, 'rekod peruntukan/perbelanjaan');
  await writeActivityLog(sb, user.username, 'EBUDGET_TYPE_DELETE', user.level, name);
  return { success: true, message: 'Kategori berjaya dipadam' };
}

export async function sbEBSaveCategory(payload: {
  action: 'add' | 'edit' | 'delete';
  id?: string;
  budgetType?: string;
  item?: string;
}): Promise<EBResult> {
  const { sb, user } = await requireActiveUser();

  if (payload.action === 'delete') {
    const { error } = await sb.from('eb_categories').delete().eq('id', Number(payload.id));
    if (error) throw ebError(error, 'rekod peruntukan/perbelanjaan');
    await writeActivityLog(sb, user.username, 'EBUDGET_ITEM_DELETE', user.level, `ID ${payload.id}`);
    return { success: true, message: 'Item berjaya dipadam' };
  }

  const budgetType = (payload.budgetType || '').trim();
  const item = (payload.item || '').trim();
  if (!budgetType || !item) throw new Error('Sila pilih kategori dan isi nama item.');

  const q =
    payload.action === 'edit'
      ? sb.from('eb_categories').update({ budget_type: budgetType, item_name: item }).eq('id', Number(payload.id))
      : sb.from('eb_categories').insert({ budget_type: budgetType, item_name: item });
  const { error } = await q;
  if (error) throw ebError(error);
  await writeActivityLog(sb, user.username, 'EBUDGET_ITEM_SAVE', user.level, `${budgetType} / ${item}`);
  return { success: true, message: payload.action === 'edit' ? 'Item berjaya dikemas kini' : 'Item berjaya ditambah' };
}


// ============================================================================
// E-Area — ระบบบันทึกข้อมูลแบบฟอร์มยืดหยุ่น แยกตามพื้นที่
// ============================================================================

function slugifyMenu(name: string): string {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'menu';
}

function mapMenu(r: Record<string, unknown>): EaMenu {
  return {
    menuId: String(r.menu_id),
    menuName: String(r.menu_name || ''),
    menuSlug: String(r.menu_slug || ''),
    description: String(r.description || ''),
    icon: String(r.icon || 'folder'),
    sortOrder: Number(r.sort_order) || 0,
    status: (r.status as EaMenu['status']) || 'active',
  };
}

function mapCategory(r: Record<string, unknown>): EaCategory {
  return {
    categoryId: String(r.category_id),
    menuId: String(r.menu_id),
    categoryName: String(r.category_name || ''),
    description: String(r.description || ''),
    sortOrder: Number(r.sort_order) || 0,
    status: (r.status as EaCategory['status']) || 'active',
  };
}

function mapQuestion(r: Record<string, unknown>, options: EaQuestionOption[] = []): EaQuestion {
  return {
    questionId: String(r.question_id),
    categoryId: String(r.category_id),
    questionLabel: String(r.question_label || ''),
    fieldType: (r.field_type as EaFieldType) || 'short_text',
    description: String(r.description || ''),
    unit: String(r.unit || ''),
    isRequired: Boolean(r.is_required),
    showDashboard: Boolean(r.show_dashboard),
    aggregation: String(r.aggregation || 'none'),
    configJson: (r.config_json as Record<string, unknown>) || {},
    sortOrder: Number(r.sort_order) || 0,
    status: (r.status as EaQuestion['status']) || 'active',
    options,
  };
}

export async function sbFetchEaMeta(): Promise<EaMeta> {
  const { sb } = await requireActiveUser();

  const [menusRes, catsRes, qsRes, optsRes, recsRes, provRes, distRes, subRes, vilRes] = await Promise.all([
    sb.from('ea_menus').select('*').neq('status', 'deleted').order('sort_order'),
    sb.from('ea_categories').select('*').neq('status', 'deleted').order('sort_order'),
    sb.from('ea_questions').select('*').neq('status', 'deleted').order('sort_order'),
    sb.from('ea_question_options').select('*').neq('status', 'deleted').order('sort_order'),
    sb.from('ea_records').select('record_id, area_level, area_id, menu_id, status'),
    sb.from('provinces').select('id, name'),
    sb.from('districts').select('id, prov_id, name'),
    sb.from('sub_districts').select('id, dist_id, name'),
    sb.from('villages').select('id, sub_dist_id, name'),
  ]);

  if (menusRes.error) throw new Error(menusRes.error.message);
  if (catsRes.error) throw new Error(catsRes.error.message);
  if (qsRes.error) throw new Error(qsRes.error.message);

  const optsByQ = new Map<string, EaQuestionOption[]>();
  (optsRes.data || []).forEach((o: Record<string, unknown>) => {
    const qid = String(o.question_id);
    if (!optsByQ.has(qid)) optsByQ.set(qid, []);
    optsByQ.get(qid)!.push({
      optionId: String(o.option_id),
      questionId: qid,
      optionLabel: String(o.option_label || ''),
      optionValue: String(o.option_value || ''),
      sortOrder: Number(o.sort_order) || 0,
    });
  });

  const cats = (catsRes.data || []).map((r: Record<string, unknown>) => mapCategory(r));
  const questions = (qsRes.data || []).map((r: Record<string, unknown>) =>
    mapQuestion(r, optsByQ.get(String(r.question_id)) || []),
  );
  const catCount: Record<string, number> = {};
  const qCount: Record<string, number> = {};
  cats.forEach((c) => {
    catCount[c.menuId] = (catCount[c.menuId] || 0) + 1;
  });
  const catMenu: Record<string, string> = {};
  cats.forEach((c) => {
    catMenu[c.categoryId] = c.menuId;
  });
  questions.forEach((q) => {
    const mid = catMenu[q.categoryId];
    if (mid) qCount[mid] = (qCount[mid] || 0) + 1;
  });

  const menus = (menusRes.data || []).map((r: Record<string, unknown>) => {
    const m = mapMenu(r);
    m.catCount = catCount[m.menuId] || 0;
    m.qCount = qCount[m.menuId] || 0;
    return m;
  });

  const records = recsRes.data || [];
  const areaKeys = new Set(records.map((r: Record<string, unknown>) => `${r.area_level}:${r.area_id}`));
  const draft = records.filter((r: Record<string, unknown>) => r.status === 'draft').length;
  const pending = records.filter((r: Record<string, unknown>) => r.status === 'submitted').length;
  const approved = records.filter((r: Record<string, unknown>) => r.status === 'approved').length;
  const reopened = records.filter((r: Record<string, unknown>) => r.status === 'reopened').length;

  const areas: EaMeta['areas'] = [];
  (provRes.data || []).forEach((p: Record<string, unknown>) =>
    areas.push({ level: 'Province', id: String(p.id), name: String(p.name) }),
  );
  (distRes.data || []).forEach((d: Record<string, unknown>) =>
    areas.push({ level: 'District', id: String(d.id), name: String(d.name), parentId: String(d.prov_id) }),
  );
  (subRes.data || []).forEach((s: Record<string, unknown>) =>
    areas.push({ level: 'SubDistrict', id: String(s.id), name: String(s.name), parentId: String(s.dist_id) }),
  );
  (vilRes.data || []).forEach((v: Record<string, unknown>) =>
    areas.push({ level: 'Village', id: String(v.id), name: String(v.name), parentId: String(v.sub_dist_id) }),
  );

  const areaNameMap = new Map(areas.map((a) => [`${a.level}:${a.id}`, a.name]));
  const menuNameMap = new Map(menus.map((m) => [m.menuId, m.menuName]));

  // by status
  const byStatus = {
    labels: ['Draf', 'Dihantar', 'Diluluskan', 'Dibuka semula'],
    values: [draft, pending, approved, reopened],
  };

  // by menu
  const menuCount: Record<string, number> = {};
  records.forEach((r: Record<string, unknown>) => {
    const mid = String(r.menu_id || '');
    if (mid) menuCount[mid] = (menuCount[mid] || 0) + 1;
  });
  const menuEntries = Object.entries(menuCount)
    .map(([id, n]) => ({ label: menuNameMap.get(id) || id, n }))
    .sort((a, b) => b.n - a.n);
  const byMenu = {
    labels: menuEntries.map((e) => e.label),
    values: menuEntries.map((e) => e.n),
  };

  // by area (top 10)
  const areaCount: Record<string, number> = {};
  records.forEach((r: Record<string, unknown>) => {
    const key = `${r.area_level}:${r.area_id}`;
    areaCount[key] = (areaCount[key] || 0) + 1;
  });
  const areaEntries = Object.entries(areaCount)
    .map(([key, n]) => ({ label: areaNameMap.get(key) || key, n }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 10);
  const byArea = {
    labels: areaEntries.map((e) => e.label),
    values: areaEntries.map((e) => e.n),
  };

  const totalAreas = areas.filter((a) => a.level === 'SubDistrict').length || areas.length || 1;
  const areasWithData = areaKeys.size;
  const completeness = Math.round((areasWithData / Math.max(totalAreas, 1)) * 100);

  return {
    menus,
    categories: cats,
    questions,
    areas,
    summary: {
      menus: menus.length,
      questions: questions.length,
      areasWithData,
      areasWithoutData: Math.max(0, totalAreas - areasWithData),
      draft,
      pending,
      approved,
      reopened,
      completeness,
      byStatus,
      byMenu,
      byArea,
    },
  };
}

export async function sbSaveEaMenu(payload: {
  menuId?: string;
  menuName: string;
  description?: string;
  icon?: string;
  status?: 'active' | 'inactive';
}): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const name = payload.menuName.trim();
  if (!name) throw new Error('กรุณากรอกชื่อเมนู');

  if (payload.menuId) {
    const { error } = await sb
      .from('ea_menus')
      .update({
        menu_name: name,
        description: payload.description || '',
        icon: payload.icon || 'folder',
        status: payload.status || 'active',
      })
      .eq('menu_id', payload.menuId);
    if (error) throw new Error(error.message);
    await writeActivityLog(sb, user.username, 'EA_MENU_UPDATE', user.level, name);
    return { success: true, message: 'อัปเดตเมนูเรียบร้อย' };
  }

  let slug = slugifyMenu(name);
  const { data: existing } = await sb.from('ea_menus').select('menu_slug').eq('menu_slug', slug).maybeSingle();
  if (existing) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;

  const { data: maxRow } = await sb.from('ea_menus').select('sort_order').order('sort_order', { ascending: false }).limit(1);
  const sortOrder = ((maxRow?.[0] as { sort_order?: number } | undefined)?.sort_order || 0) + 1;

  const { error } = await sb.from('ea_menus').insert({
    menu_name: name,
    menu_slug: slug,
    description: payload.description || '',
    icon: payload.icon || 'folder',
    status: payload.status || 'active',
    sort_order: sortOrder,
  });
  if (error) throw new Error(error.message);
  await writeActivityLog(sb, user.username, 'EA_MENU_CREATE', user.level, name);
  return { success: true, message: 'สร้างเมนูเรียบร้อย' };
}

export async function sbDeleteEaMenu(menuId: string): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const { error } = await sb.from('ea_menus').update({ status: 'deleted' }).eq('menu_id', menuId);
  if (error) throw new Error(error.message);
  await writeActivityLog(sb, user.username, 'EA_MENU_DELETE', user.level, menuId);
  return { success: true, message: 'ลบเมนูเรียบร้อย' };
}

export async function sbSaveEaCategory(payload: {
  categoryId?: string;
  menuId: string;
  categoryName: string;
  description?: string;
}): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const name = payload.categoryName.trim();
  if (!name) throw new Error('กรุณากรอกชื่อหมวดหมู่');

  if (payload.categoryId) {
    const { error } = await sb
      .from('ea_categories')
      .update({ category_name: name, description: payload.description || '' })
      .eq('category_id', payload.categoryId);
    if (error) throw new Error(error.message);
    return { success: true, message: 'อัปเดตหมวดหมู่เรียบร้อย' };
  }

  const { data: maxRow } = await sb
    .from('ea_categories')
    .select('sort_order')
    .eq('menu_id', payload.menuId)
    .order('sort_order', { ascending: false })
    .limit(1);
  const sortOrder = ((maxRow?.[0] as { sort_order?: number } | undefined)?.sort_order || 0) + 1;

  const { error } = await sb.from('ea_categories').insert({
    menu_id: payload.menuId,
    category_name: name,
    description: payload.description || '',
    sort_order: sortOrder,
    status: 'active',
  });
  if (error) throw new Error(error.message);
  await writeActivityLog(sb, user.username, 'EA_CAT_CREATE', user.level, name);
  return { success: true, message: 'สร้างหมวดหมู่เรียบร้อย' };
}

export async function sbDeleteEaCategory(categoryId: string): Promise<{ success: boolean; message: string }> {
  const { sb } = await requireActiveUser();
  const { error } = await sb.from('ea_categories').update({ status: 'deleted' }).eq('category_id', categoryId);
  if (error) throw new Error(error.message);
  await sb.from('ea_questions').update({ status: 'deleted' }).eq('category_id', categoryId);
  return { success: true, message: 'ลบหมวดหมู่เรียบร้อย' };
}

export async function sbSaveEaQuestion(payload: {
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
  const { sb, user } = await requireActiveUser();
  const label = payload.questionLabel.trim();
  if (!label) throw new Error('กรุณากรอกชื่อคำถาม');

  let questionId = payload.questionId;
  if (questionId) {
    const { error } = await sb
      .from('ea_questions')
      .update({
        question_label: label,
        field_type: payload.fieldType,
        description: payload.description || '',
        unit: payload.unit || '',
        is_required: Boolean(payload.isRequired),
        show_dashboard: Boolean(payload.showDashboard),
      })
      .eq('question_id', questionId);
    if (error) throw new Error(error.message);
    await sb.from('ea_question_options').delete().eq('question_id', questionId);
  } else {
    const { data: maxRow } = await sb
      .from('ea_questions')
      .select('sort_order')
      .eq('category_id', payload.categoryId)
      .order('sort_order', { ascending: false })
      .limit(1);
    const sortOrder = ((maxRow?.[0] as { sort_order?: number } | undefined)?.sort_order || 0) + 1;
    const { data, error } = await sb
      .from('ea_questions')
      .insert({
        category_id: payload.categoryId,
        question_label: label,
        field_type: payload.fieldType,
        description: payload.description || '',
        unit: payload.unit || '',
        is_required: Boolean(payload.isRequired),
        show_dashboard: Boolean(payload.showDashboard),
        sort_order: sortOrder,
        status: 'active',
      })
      .select('question_id')
      .single();
    if (error) throw new Error(error.message);
    questionId = String(data.question_id);
  }

  if (payload.options?.length && questionId) {
    const rows = payload.options.map((o, i) => ({
      question_id: questionId,
      option_label: o.optionLabel,
      option_value: o.optionValue || o.optionLabel,
      sort_order: o.sortOrder || i + 1,
      status: 'active',
    }));
    const { error } = await sb.from('ea_question_options').insert(rows);
    if (error) throw new Error(error.message);
  }

  await writeActivityLog(sb, user.username, 'EA_Q_SAVE', user.level, label);
  return { success: true, message: payload.questionId ? 'อัปเดตคำถามเรียบร้อย' : 'สร้างคำถามเรียบร้อย' };
}

export async function sbDeleteEaQuestion(questionId: string): Promise<{ success: boolean; message: string }> {
  const { sb } = await requireActiveUser();
  const { error } = await sb.from('ea_questions').update({ status: 'deleted' }).eq('question_id', questionId);
  if (error) throw new Error(error.message);
  return { success: true, message: 'ลบคำถามเรียบร้อย' };
}

export async function sbPublishEaForm(menuId: string): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const meta = await sbFetchEaMeta();
  const cats = meta.categories.filter((c) => c.menuId === menuId && c.status === 'active');
  const qs = meta.questions.filter((q) => cats.some((c) => c.categoryId === q.categoryId) && q.status === 'active');
  const schema = { categories: cats, questions: qs, publishedAt: new Date().toISOString() };

  const { data: vers } = await sb
    .from('ea_form_versions')
    .select('version_number')
    .eq('menu_id', menuId)
    .order('version_number', { ascending: false })
    .limit(1);
  const next = ((vers?.[0] as { version_number?: number } | undefined)?.version_number || 0) + 1;

  await sb.from('ea_form_versions').update({ status: 'archived' }).eq('menu_id', menuId).eq('status', 'published');
  const { error } = await sb.from('ea_form_versions').insert({
    menu_id: menuId,
    version_number: next,
    schema_json: schema,
    published_by: user.username,
    status: 'published',
  });
  if (error) throw new Error(error.message);
  return { success: true, message: `เผยแพร่แบบฟอร์มเวอร์ชัน ${next} เรียบร้อย` };
}

export async function sbFetchEaRecord(
  menuId: string,
  areaLevel: string,
  areaId: string,
): Promise<EaRecord | null> {
  const { sb } = await requireActiveUser();
  const { data: rec, error } = await sb
    .from('ea_records')
    .select('*')
    .eq('menu_id', menuId)
    .eq('area_level', areaLevel)
    .eq('area_id', areaId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!rec) return null;

  const { data: vals } = await sb.from('ea_record_values').select('*').eq('record_id', rec.record_id);
  const values: Record<string, string | number | string[] | null> = {};
  (vals || []).forEach((v: Record<string, unknown>) => {
    const qid = String(v.question_id);
    if (v.json_value != null) {
      values[qid] = v.json_value as string | number | string[];
    } else if (v.number_value != null) {
      values[qid] = Number(v.number_value);
    } else {
      values[qid] = v.text_value != null ? String(v.text_value) : null;
    }
  });

  return {
    recordId: String(rec.record_id),
    areaLevel: rec.area_level as EaRecord['areaLevel'],
    areaId: String(rec.area_id),
    menuId: String(rec.menu_id),
    formVersionId: rec.form_version_id ? String(rec.form_version_id) : undefined,
    status: (rec.status as EaRecordStatus) || 'draft',
    createdBy: String(rec.created_by || ''),
    updatedBy: String(rec.updated_by || ''),
    submittedAt: rec.submitted_at ? String(rec.submitted_at) : undefined,
    approvedBy: rec.approved_by ? String(rec.approved_by) : undefined,
    approvedAt: rec.approved_at ? String(rec.approved_at) : undefined,
    updatedAt: String(rec.updated_at || ''),
    values,
  };
}

export async function sbSaveEaRecord(payload: {
  recordId?: string;
  menuId: string;
  areaLevel: string;
  areaId: string;
  values: Record<string, string | number | string[] | null>;
  status?: EaRecordStatus;
}): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  if (!payload.menuId || !payload.areaId) throw new Error('ต้องระบุเมนูและพื้นที่');

  let recordId = payload.recordId;
  if (!recordId) {
    const existing = await sbFetchEaRecord(payload.menuId, payload.areaLevel, payload.areaId);
    recordId = existing?.recordId;
  }

  if (recordId) {
    const { error } = await sb
      .from('ea_records')
      .update({
        status: payload.status || 'draft',
        updated_by: user.username,
      })
      .eq('record_id', recordId);
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await sb
      .from('ea_records')
      .insert({
        menu_id: payload.menuId,
        area_level: payload.areaLevel,
        area_id: payload.areaId,
        status: payload.status || 'draft',
        created_by: user.username,
        updated_by: user.username,
      })
      .select('record_id')
      .single();
    if (error) throw new Error(error.message);
    recordId = String(data.record_id);
  }

  // upsert values
  const rows = Object.entries(payload.values || {}).map(([qid, val]) => {
    let text_value: string | null = null;
    let number_value: number | null = null;
    let json_value: unknown = null;
    if (Array.isArray(val) || (val !== null && typeof val === 'object')) {
      json_value = val;
    } else if (typeof val === 'number') {
      number_value = val;
    } else if (val !== null && val !== undefined) {
      text_value = String(val);
    }
    return {
      record_id: recordId,
      question_id: qid,
      text_value,
      number_value,
      json_value,
    };
  });

  if (rows.length) {
    const { error } = await sb.from('ea_record_values').upsert(rows, { onConflict: 'record_id,question_id' });
    if (error) throw new Error(error.message);
  }

  await writeActivityLog(
    sb,
    user.username,
    'EA_RECORD_SAVE',
    payload.areaLevel,
    `${payload.menuId} / ${payload.areaId}`,
  );
  return { success: true, message: 'บันทึกข้อมูลเรียบร้อย' };
}

export async function sbSubmitEaRecord(
  menuId: string,
  areaLevel: string,
  areaId: string,
): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  const rec = await sbFetchEaRecord(menuId, areaLevel, areaId);
  if (!rec) throw new Error('ไม่พบข้อมูลที่จะส่ง — กรุณาบันทึกร่างก่อน');
  const { error } = await sb
    .from('ea_records')
    .update({
      status: 'submitted',
      submitted_at: new Date().toISOString(),
      updated_by: user.username,
    })
    .eq('record_id', rec.recordId);
  if (error) throw new Error(error.message);
  return { success: true, message: 'ส่งข้อมูลเรียบร้อย รอการตรวจสอบ' };
}

export async function sbApproveEaRecord(recordId: string): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  if (user.role !== 'Admin' && user.level !== 'Central') throw new Error('เฉพาะแอดมินส่วนกลางอนุมัติได้');
  const { error } = await sb
    .from('ea_records')
    .update({
      status: 'approved',
      approved_by: user.username,
      approved_at: new Date().toISOString(),
      updated_by: user.username,
    })
    .eq('record_id', recordId);
  if (error) throw new Error(error.message);
  return { success: true, message: 'อนุมัติเรียบร้อย' };
}

export async function sbReopenEaRecord(recordId: string): Promise<{ success: boolean; message: string }> {
  const { sb, user } = await requireActiveUser();
  if (user.role !== 'Admin' && user.level !== 'Central') throw new Error('เฉพาะแอดมินส่วนกลางเปิดให้แก้ไขได้');
  const { error } = await sb
    .from('ea_records')
    .update({
      status: 'reopened',
      reopened_by: user.username,
      reopened_at: new Date().toISOString(),
      updated_by: user.username,
    })
    .eq('record_id', recordId);
  if (error) throw new Error(error.message);
  return { success: true, message: 'เปิดให้แก้ไขเรียบร้อย' };
}

export const sbClient = () => getClient();
