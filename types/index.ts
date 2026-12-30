/**
 * ============================================================================
 * src/types/index.ts — โครงสร้าง TypeScript ฝั่ง Frontend
 * ============================================================================
 * ไฟล์นี้กำหนดโครงสร้างข้อมูลทั้งหมดที่ใช้ใน React Components และ API Client
 * เพื่อให้สอดคล้องกับ Backend 100% และง่ายต่อการขยายระบบในอนาคต
 */

export type AreaLevel = 'Central' | 'Province' | 'District' | 'SubDistrict' | 'Village';

export type DashboardTab = 'main' | 'population' | 'idcard' | 'grouping' | 'finance' | 'ems' | 'ebudget' | 'earea' | 'report';

export interface MenuPermissions {
  population: boolean;
  idcard: boolean;
  grouping: boolean;
  finance: boolean;
  ems: boolean;
  ebudget: boolean;
  earea: boolean;
  /** เมนูตั้งค่า: Senarai Semak Kakitangan */
  staffcheck: boolean;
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
  /** ระดับที่ใช้ตำแหน่งนี้ (Y/Z/R) */
  levels?: FinanceLevel[];
}

export type FinanceLevel = 'Province' | 'District' | 'SubDistrict';

export interface FinancePerson {
  key: string;
  idCard: string;
  name: string;
  status: string;
  groups: string;
}

export interface FinancePersonRecord {
  personKey: string;
  fullName: string;
  position: string;
  val1: number;
  val2: number;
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
  popGroupsSummary: Array<{ id: string; name: string; count: number; scope?: string }>;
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

/** ============================================================================
 * E-MS — Sistem Rekod Mesyuarat
 * ============================================================================ */

/** Jenis mesyuarat (ditambah oleh Central) */
export interface MeetingType {
  id: string;
  name: string;
  sortOrder: number;
}

/** Peranan wajib hadir mengikut jenis mesyuarat + peringkat kawasan */
export interface MeetingTypeRole {
  meetingTypeId: string;
  areaLevel: StaffChecklistLevel;
  staffTypeId: string;
}

/** Rekod mesyuarat satu sesi */
export interface MeetingRecord {
  id: string;
  areaLevel: StaffChecklistLevel;
  areaId: string;
  meetingTypeId: string;
  meetingTypeName?: string;
  meetingDate: string; // YYYY-MM-DD
  sequenceNo: number;
  code: string; // MS1, MS2, ...
  details: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  attendees: MeetingAttendee[];
}

export interface MeetingAttendee {
  staffTypeId: string;
  staffTypeName?: string;
  attended: boolean;
}

export interface MeetingTypePayload {
  action: 'create' | 'update' | 'delete';
  id?: string;
  name?: string;
  /** staffTypeId yang wajib hadir, dikelompokkan mengikut peringkat */
  rolesByLevel?: Partial<Record<StaffChecklistLevel, string[]>>;
}

export interface MeetingSavePayload {
  id?: string; // kosong = cipta baharu
  areaLevel: StaffChecklistLevel;
  areaId: string;
  meetingTypeId: string;
  meetingDate: string;
  details: string;
  attendees: Array<{ staffTypeId: string; attended: boolean }>;
}

export interface MeetingSummary {
  totalMeetings: number;
  byType: Array<{ typeId: string; typeName: string; count: number }>;
}

export interface MeetingReportFilter {
  year: number;
  month?: number; // 1-12, undefined = seluruh tahun
  areaLevel?: StaffChecklistLevel | 'ALL';
  areaId?: string;
}

export interface MeetingReportRow {
  year: number;
  month: number;
  typeId: string;
  typeName: string;
  totalMeetings: number;
  attendedRoles: string[];
  absentRoles: string[];
}

export interface MeetingDashboardData {
  summary: MeetingSummary;
  recentMeetings: MeetingRecord[];
  types: MeetingType[];
  typeRoles: MeetingTypeRole[];
}



// ----------------------------------------------------------------------------
// E-Budget — ระบบงบประมาณ (ย้ายจาก Google Apps Script)
// ----------------------------------------------------------------------------

export type EBudgetQuarter = 1 | 2 | 3 | 4;

export interface EBudgetCategory {
  id: string;
  budgetType: string;
  item: string;
}

export interface EBudgetIncomeRow {
  id: string;
  budgetType: string;
  item: string;
  allocated: number;
  updatedAt: string;
  user: string;
}

export interface EBudgetExpenseRow {
  id: string;
  budgetType: string;
  item: string;
  amount: number;
  quarter: EBudgetQuarter;
  updatedAt: string;
  user: string;
}

/** ข้อมูลดิบทั้งหมดของ E-Budget (แดชบอร์ดและรายงานคำนวณฝั่ง Client จากชุดนี้) */
export interface EBudgetData {
  types: string[];
  categories: EBudgetCategory[];
  income: EBudgetIncomeRow[];
  expenses: EBudgetExpenseRow[];
}

export interface EBudgetTypeSummary {
  type: string;
  received: number;
  spent: number;
}

export interface EBudgetSummary {
  totalReceived: number;
  totalSpent: number;
  byType: EBudgetTypeSummary[];
}

export interface EBudgetReportRow {
  budgetType: string;
  item: string;
  allocated: number;
  q1: number;
  q2: number;
  q3: number;
  q4: number;
  totalSpent: number;
  remaining: number;
}


// ----------------------------------------------------------------------------
// E-Area — ระบบบันทึกข้อมูลแบบฟอร์มยืดหยุ่น แยกตามพื้นที่
// ----------------------------------------------------------------------------

export type EaFieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'decimal'
  | 'currency'
  | 'date'
  | 'month'
  | 'year'
  | 'time'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'yes_no'
  | 'email'
  | 'phone'
  | 'url';

export type EaRecordStatus = 'draft' | 'submitted' | 'approved' | 'reopened';

export interface EaMenu {
  menuId: string;
  menuName: string;
  menuSlug: string;
  description: string;
  icon: string;
  sortOrder: number;
  status: 'active' | 'inactive' | 'deleted';
  catCount?: number;
  qCount?: number;
  publishedVersion?: number;
}

export interface EaCategory {
  categoryId: string;
  menuId: string;
  categoryName: string;
  description: string;
  sortOrder: number;
  status: 'active' | 'inactive' | 'deleted';
}

export interface EaQuestionOption {
  optionId: string;
  questionId: string;
  optionLabel: string;
  optionValue: string;
  sortOrder: number;
}

export interface EaQuestion {
  questionId: string;
  categoryId: string;
  questionLabel: string;
  fieldType: EaFieldType;
  description: string;
  unit: string;
  isRequired: boolean;
  showDashboard: boolean;
  aggregation: string;
  configJson: Record<string, unknown>;
  sortOrder: number;
  status: 'active' | 'inactive' | 'deleted';
  options?: EaQuestionOption[];
}

export interface EaRecord {
  recordId: string;
  areaLevel: AreaLevel;
  areaId: string;
  menuId: string;
  formVersionId?: string;
  status: EaRecordStatus;
  createdBy: string;
  updatedBy: string;
  submittedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  updatedAt: string;
  /** ค่าคำตอบ key = questionId */
  values?: Record<string, string | number | string[] | null>;
}

export interface EaAreaOption {
  level: AreaLevel;
  id: string;
  name: string;
  parentId?: string;
}

export interface EaChartSeries {
  labels: string[];
  values: number[];
}

export interface EaDashboardSummary {
  menus: number;
  questions: number;
  areasWithData: number;
  areasWithoutData: number;
  draft: number;
  pending: number;
  approved: number;
  reopened: number;
  completeness: number;
  /** จำนวนบันทึกแยกตามสถานะ (สำหรับ Pie) */
  byStatus: EaChartSeries;
  /** จำนวนบันทึกแยกตามเมนู (สำหรับ Bar) */
  byMenu: EaChartSeries;
  /** พื้นที่ที่มีข้อมูลมากสุด 10 อันดับ (สำหรับ Bar) */
  byArea: EaChartSeries;
}

export interface EaMeta {
  menus: EaMenu[];
  categories: EaCategory[];
  questions: EaQuestion[];
  areas: EaAreaOption[];
  summary: EaDashboardSummary;
}
