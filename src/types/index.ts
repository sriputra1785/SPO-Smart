/**
 * ============================================================================
 * src/types/index.ts — โครงสร้าง TypeScript ฝั่ง Frontend
 * ============================================================================
 * ไฟล์นี้กำหนดโครงสร้างข้อมูลทั้งหมดที่ใช้ใน React Components และ API Client
 * เพื่อให้สอดคล้องกับ Backend 100% และง่ายต่อการขยายระบบในอนาคต
 */

export type AreaLevel = 'Central' | 'Province' | 'District' | 'SubDistrict' | 'Village';

export type DashboardTab = 'main' | 'population' | 'idcard' | 'grouping' | 'finance' | 'report';

export interface MenuPermissions {
  population: boolean;
  idcard: boolean;
  grouping: boolean;
  finance: boolean;
  report: boolean;
}

export interface UserProfile {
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
}

export interface DistrictItem {
  id: string;
  provId: string;
  name: string;
}

export interface SubDistrictItem {
  id: string;
  distId: string;
  name: string;
}

export interface VillageItem {
  id: string;
  subDistId: string;
  no: string;
  name: string;
}

export interface TugasItem {
  id: string;
  name: string;
  number: string;
}

export interface SettingsUserItem {
  username: string;
  name: string;
  email: string;
  role: string;
  level: AreaLevel;
  areaId: string;
  menuPermissions: MenuPermissions;
}

export interface SettingsData {
  provinces: ProvinceItem[];
  districts: DistrictItem[];
  subDistricts: SubDistrictItem[];
  villages: VillageItem[];
  users: SettingsUserItem[];
  tugasList: TugasItem[];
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
  uuid: string;
  name: string;
  idCard: string;
  subdistrict: string;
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

/** รายการรายรับรายเดือนแยกตามประเภทและ R (ใช้วาดกราฟ Dashboard) */
export interface FinanceIncomeRow {
  year: string;
  month: string;
  type: string;
  subdist: string;
  distId: string;
  provId: string;
  amount: number;
}

/** ประเภทตำแหน่งพนักงานที่ให้ติ๊กว่าครบหรือไม่ (ส่วนกลางเพิ่มเอง) */
export type StaffChecklistLevel = 'Province' | 'District' | 'SubDistrict';

export interface StaffChecklistType {
  id: string;
  name: string;
  sortOrder: number;
  /** ระดับที่ประเภทนี้ต้องแสดงให้ติ๊ก (Y = Province, Z = District, R = SubDistrict) */
  levels: StaffChecklistLevel[];
}

/** สถานะการติ๊ก 1 ช่อง = 1 พื้นที่ (Y/Z/R) x 1 ประเภท */
export interface StaffChecklistStatus {
  areaLevel: StaffChecklistLevel;
  areaId: string;
  typeId: string;
  isComplete: boolean;
}

export interface StaffChecklistData {
  types: StaffChecklistType[];
  statuses: StaffChecklistStatus[];
}

export interface FinanceReportRow {
  date: string;
  category: 'Pendapatan' | 'senaraiBayar';
  amount: number;
  subdistrict: string;
  description: string;
}

export interface ActivityLog {
  timestamp: string;
  username: string;
  action: string;
  level: string;
  details: string;
}

export interface DashboardNotification {
  id: string;
  text: string;
  type: 'warning' | 'info' | 'success';
}

export interface DashboardData {
  totalProvinces: number;
  totalDistricts: number;
  totalSubDistricts: number;
  totalVillages: number;
  totalPopGroups: number;
  visibleCards: string[];
  notifications: DashboardNotification[];
  activities: ActivityLog[];
  popSummary: {
    total: number;
    byDistrict: Array<{ name: string; count: number }>;
    bySubDistrict: Array<{ name: string; count: number }>;
    chartTitle: string;
    chartLabels: string[];
    chartValues: number[];
  };
  popGroupsSummary: Array<{ id: string; name: string; count: number }>;
  financeSummary: {
    totalBudget: number;
    totalExpense: number;
    netBalance: number;
    byType: Array<{ typeName: string; budget: number; expense: number; balance: number }>;
    comparisonData: Array<{
      month: string;
      subdist: string;
      distId: string;
      provId: string;
      budget: number;
      expense: number;
    }>;
    areaDict: {
      provNames: Record<string, string>;
      distNames: Record<string, string>;
    };
    /** รายรับรายเดือนแยกตามประเภท/พื้นที่ (ไม่กรองเดือน) */
    incomeRows: FinanceIncomeRow[];
  };
  chartData: {
    labels: string[];
    values: number[];
    title: string;
  };
}

export interface NotificationConfig {
  emailEnabled: boolean;
  emailRecipient: string;
  telegramEnabled: boolean;
  telegramToken: string;
  telegramChatId: string;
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
  groupMembers: Array<{ groupId: string; groupName: string; memberUuid: string; memberName: string; idCard: string; subdistrict: string }>;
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

