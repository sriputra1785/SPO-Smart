/**
 * ============================================================================
 * server/types.ts — โครงสร้างข้อมูลหลักฝั่ง Server (Backend Type Definitions)
 * ============================================================================
 * ไฟล์นี้รวบรวม TypeScript Interfaces ทั้งหมดที่ใช้ร่วมกันในระบบ Backend
 * เพื่อให้การพัฒนาต่อยอดในอนาคตมี Type Safety ที่ชัดเจน
 */

export type AreaLevel = 'Central' | 'Province' | 'District' | 'SubDistrict' | 'Village';

export interface MenuPermissions {
  population: boolean;
  idcard: boolean;
  grouping: boolean;
  finance: boolean;
  ems: boolean;
  ebudget?: boolean;
  report: boolean;
}

export interface UserRecord {
  username: string;
  /** รหัสผ่านที่เข้ารหัสด้วย scrypt (รูปแบบ "salt:hash") — ไม่เก็บรหัสผ่าน Plaintext */
  passwordHash: string;
  name: string;
  email: string;
  role: string;
  level: AreaLevel;
  areaId: string;
  require2FA: boolean;
  menuPermissions: MenuPermissions;
}

/** ข้อมูลผู้ใช้ที่ปลอดภัยสำหรับส่งกลับไปยัง Frontend (ตัด passwordHash ออกแล้ว) */
export interface PublicUser {
  username: string;
  name: string;
  email: string;
  role: string;
  level: AreaLevel;
  areaId: string;
  require2FA: boolean;
  menuPermissions: MenuPermissions;
}

export interface ProvinceItem {
  id: string;
  name: string;
  lastUpdate?: string;
}

export interface DistrictItem {
  id: string;
  provId: string;
  name: string;
  lastUpdate?: string;
}

export interface SubDistrictItem {
  id: string;
  distId: string;
  name: string;
  lastUpdate?: string;
}

export interface VillageItem {
  id: string;
  subDistId: string;
  no: string;
  name: string;
  lastUpdate?: string;
}

export interface TugasItem {
  id: string;
  name: string;
  number: string;
}

export type StaffChecklistLevel = 'Province' | 'District' | 'SubDistrict';

export interface StaffChecklistType {
  id: string;
  name: string;
  sortOrder: number;
  levels: StaffChecklistLevel[];
}

export interface StaffChecklistStatus {
  areaLevel: StaffChecklistLevel;
  areaId: string;
  typeId: string;
  isComplete: boolean;
  /** พื้นที่นี้ไม่ต้องมีตำแหน่งนี้ (ไม่นำมานับ) */
  notRequired?: boolean;
}

export interface MeetingType {
  id: string;
  name: string;
  sortOrder: number;
}

export interface MeetingTypeRole {
  meetingTypeId: string;
  areaLevel: StaffChecklistLevel;
  staffTypeId: string;
}

export interface MeetingRecord {
  id: string;
  areaLevel: StaffChecklistLevel;
  areaId: string;
  meetingTypeId: string;
  meetingDate: string;
  sequenceNo: number;
  code: string;
  details: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingAttendee {
  meetingId: string;
  staffTypeId: string;
  attended: boolean;
}

export interface PopulationRecord {
  uuid: string;
  idCard: string;
  fullName: string;
  dob: string;
  subdistrict: string;
  gender: string;
  nationality: string;
  marital: string;
  address: string;
  job: string;
  children: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  recorder: string;
  level: string;
}

export interface PopGroup {
  id: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt: string;
  province: string;
  district: string;
  subdistrict: string;
  village: string;
}

export interface PopGroupMember {
  groupId: string;
  memberUuid: string;
  addedAt: string;
}

export interface FinanceType {
  id: string;
  name: string;
  colsCount: number;
}

export interface FinanceYear {
  year: number;
  isActive: boolean;
}

export interface FinanceRecord {
  recordId: string;
  year: string;
  month: string;
  type: string;
  subdistrict: string;
  val1: number;
  val2: number;
  updatedBy: string;
  updatedAt: string;
}

export interface ActivityLog {
  timestamp: string;
  username: string;
  action: string;
  level: string;
  details: string;
}

export interface NotificationConfig {
  emailEnabled: boolean;
  emailRecipient: string;
  telegramEnabled: boolean;
  telegramToken: string;
  telegramChatId: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  provinces: ProvinceItem[];
  districts: DistrictItem[];
  subDistricts: SubDistrictItem[];
  villages: VillageItem[];
  tugasList: TugasItem[];
  staffChecklistTypes: StaffChecklistType[];
  staffChecklistStatus: StaffChecklistStatus[];
  meetingTypes: MeetingType[];
  meetingTypeRoles: MeetingTypeRole[];
  meetings: MeetingRecord[];
  meetingAttendees: MeetingAttendee[];
  population: PopulationRecord[];
  popGroups: PopGroup[];
  popGroupMembers: PopGroupMember[];
  financeTypes: FinanceType[];
  financeYears: FinanceYear[];
  financeRecords: FinanceRecord[];
  financeMemberRecords?: Array<Record<string, string | number>>;
  logs: ActivityLog[];
  rolePermissions: Record<string, MenuPermissions>;
  notificationConfigs: Record<string, NotificationConfig>;
}

export interface DataBackupBundle {
  generatedAt: string;
  scopeLabel: string;
  targetEmail: string;
  provinces: ProvinceItem[];
  districts: DistrictItem[];
  subDistricts: SubDistrictItem[];
  villages: VillageItem[];
  population: PopulationRecord[];
  groups: PopGroup[];
  groupMembers: Array<{
    groupId: string;
    groupName: string;
    memberUuid: string;
    memberName: string;
    idCard: string;
    subdistrict: string;
  }>;
  financeRecords: Array<{
    recordId: string;
    year: string;
    month: string;
    type: string;
    subdistrict: string;
    val1: number;
    val2: number;
    updatedBy: string;
  }>;
  activities: ActivityLog[];
}

export interface ClearDataPayload {
  provinceId: string;
  districtId: string;
  clearPopulation: boolean;
  clearGroups: boolean;
  clearFinance: boolean;
  clearLogs: boolean;
}

export interface ClearDataResult {
  success: boolean;
  message: string;
  deletedPopulation: number;
  deletedGroups: number;
  deletedFinance: number;
  deletedLogs: number;
}

