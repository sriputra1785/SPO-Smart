/**
 * ============================================================================
 * server/supabase.ts — ตัวเชื่อมต่อ Supabase PostgreSQL ฝั่ง Server
 * ============================================================================
 * เชื่อมต่อผ่าน SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY จาก process.env เท่านั้น
 * (ห้ามส่ง Service Role Key ไปยังฝั่ง Browser โดยเด็ดขาด)
 * พร้อมฟังก์ชันแปลง Row ระหว่างรูปแบบ snake_case ของ PostgreSQL และ camelCase ของระบบ
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityLog,
  AreaLevel,
  DistrictItem,
  FinanceRecord,
  FinanceType,
  FinanceYear,
  MenuPermissions,
  NotificationConfig,
  PopGroup,
  PopGroupMember,
  PopulationRecord,
  ProvinceItem,
  SubDistrictItem,
  TugasItem,
  UserRecord,
  VillageItem,
} from './types.ts';

let cachedClient: SupabaseClient | null | undefined;

/**
 * ตรวจสอบว่ามีการตั้งค่า SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ครบถ้วนหรือไม่
 */
export function isSupabaseEnabled(): boolean {
  return getSupabaseAdmin() !== null;
}

/**
 * สร้างหรือคืนค่า Supabase Admin Client (Service Role) สำหรับฝั่ง Backend
 * @returns SupabaseClient หรือ null หากยังไม่ได้ตั้งค่า env
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  if (cachedClient !== undefined) return cachedClient;

  const rawUrl = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!rawUrl || !serviceKey) {
    cachedClient = null;
    return null;
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      console.warn('Invalid SUPABASE_URL protocol. Falling back to local JSON storage.');
      cachedClient = null;
      return null;
    }
  } catch {
    console.warn('Invalid SUPABASE_URL format. Falling back to local JSON storage.');
    cachedClient = null;
    return null;
  }

  cachedClient = createClient(rawUrl, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return cachedClient;
}

/**
 * ป้องกัน Wildcard Injection ในการค้นหา ILIKE บน PostgreSQL
 */
export function escapeSqlLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// ============================================================================
// Row Mappers: PostgreSQL (snake_case) -> TypeScript (camelCase)
// ============================================================================

export function mapProvinceRow(row: Record<string, unknown>): ProvinceItem {
  return {
    id: String(row.id || ''),
    name: String(row.name || ''),
    lastUpdate: row.last_update ? String(row.last_update) : undefined,
  };
}

export function mapDistrictRow(row: Record<string, unknown>): DistrictItem {
  return {
    id: String(row.id || ''),
    provId: String(row.prov_id || ''),
    name: String(row.name || ''),
    lastUpdate: row.last_update ? String(row.last_update) : undefined,
  };
}

export function mapSubDistrictRow(row: Record<string, unknown>): SubDistrictItem {
  return {
    id: String(row.id || ''),
    distId: String(row.dist_id || ''),
    name: String(row.name || ''),
    lastUpdate: row.last_update ? String(row.last_update) : undefined,
  };
}

export function mapVillageRow(row: Record<string, unknown>): VillageItem {
  return {
    id: String(row.id || ''),
    subDistId: String(row.sub_dist_id || ''),
    no: String(row.no || ''),
    name: String(row.name || ''),
    lastUpdate: row.last_update ? String(row.last_update) : undefined,
  };
}

export function mapTugasRow(row: Record<string, unknown>): TugasItem {
  return {
    id: String(row.id || ''),
    name: String(row.name || ''),
    number: String(row.number || ''),
  };
}

export function mapUserRow(
  row: Record<string, unknown>,
  fallbackPermissions: MenuPermissions,
): UserRecord {
  const rawPerms = (row.menu_permissions as Partial<MenuPermissions> | null) || {};
  return {
    username: String(row.username || ''),
    passwordHash: String(row.password_hash || ''),
    name: String(row.name || ''),
    email: String(row.email || ''),
    role: String(row.role || 'Officer'),
    level: (String(row.level || 'SubDistrict') as AreaLevel),
    areaId: String(row.area_id || ''),
    require2FA: Boolean(row.require_2fa),
    menuPermissions: {
      population: rawPerms.population ?? fallbackPermissions.population,
      idcard: rawPerms.idcard ?? fallbackPermissions.idcard,
      grouping: rawPerms.grouping ?? fallbackPermissions.grouping,
      finance: rawPerms.finance ?? fallbackPermissions.finance,
      report: rawPerms.report ?? fallbackPermissions.report,
    },
  };
}

export function mapPopulationRow(row: Record<string, unknown>): PopulationRecord {
  return {
    uuid: String(row.uuid || ''),
    idCard: String(row.id_card || ''),
    fullName: String(row.full_name || ''),
    dob: row.dob ? String(row.dob).slice(0, 10) : '',
    subdistrict: String(row.subdistrict || ''),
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

export function mapPopGroupRow(row: Record<string, unknown>): PopGroup {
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

export function mapPopGroupMemberRow(row: Record<string, unknown>): PopGroupMember {
  return {
    groupId: String(row.group_id || ''),
    memberUuid: String(row.member_uuid || ''),
    addedAt: row.added_at ? String(row.added_at) : '',
  };
}

export function mapFinanceTypeRow(row: Record<string, unknown>): FinanceType {
  return {
    id: String(row.id || ''),
    name: String(row.name || ''),
    colsCount: Number(row.cols_count) === 2 ? 2 : 1,
  };
}

export function mapFinanceYearRow(row: Record<string, unknown>): FinanceYear {
  return {
    year: Number(row.year) || 0,
    isActive: Boolean(row.is_active),
  };
}

export function mapFinanceRecordRow(row: Record<string, unknown>): FinanceRecord {
  return {
    recordId: String(row.record_id || ''),
    year: String(row.year || ''),
    month: String(row.month || ''),
    type: String(row.type || ''),
    subdistrict: String(row.subdistrict || ''),
    val1: Number(row.val1) || 0,
    val2: Number(row.val2) || 0,
    updatedBy: String(row.updated_by || ''),
    updatedAt: row.updated_at ? String(row.updated_at) : '',
  };
}

export function mapActivityLogRow(row: Record<string, unknown>): ActivityLog {
  const loggedAt = row.logged_at ? new Date(String(row.logged_at)).toLocaleString('ms-MY') : '';
  return {
    timestamp: String(row.timestamp_label || loggedAt || ''),
    username: String(row.username || ''),
    action: String(row.action || ''),
    level: String(row.level || 'Central'),
    details: String(row.details || ''),
  };
}

export function mapNotificationConfigRow(row: Record<string, unknown>): NotificationConfig {
  return {
    emailEnabled: Boolean(row.email_enabled),
    emailRecipient: String(row.email_recipient || ''),
    telegramEnabled: Boolean(row.telegram_enabled),
    telegramToken: String(row.telegram_token || ''),
    telegramChatId: String(row.telegram_chat_id || ''),
  };
}
