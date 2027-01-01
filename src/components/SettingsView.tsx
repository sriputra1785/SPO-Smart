/**
 * ============================================================================
 * src/components/SettingsView.tsx — ศูนย์การตั้งค่าระบบครบวงจร (Tetapan Sistem)
 * ============================================================================
 * แปลงมาจาก Settings.html โดยรวมการจัดการทั้ง 8 หมวดไว้ใน React Component เดียวที่ชัดเจน:
 * 1. Profil Peribadi (อัปเดตชื่อ อีเมล และเปลี่ยนรหัสผ่าน)
 * 2. Urus Pengguna (จัดการบัญชีผู้ใช้ ระดับสิทธิ์ 2FA และสิทธิ์เมนูรายบุคคล)
 * 3. Urus Kawasan (โครงสร้างพื้นที่แบบ Tree Y -> Z -> R -> KP)
 * 4. Urus Hak Akses (ตารางสิทธิ์เมนูตามบทบาท Role และเพิ่ม Role ใหม่)
 * 5. Urus Tahun Kewangan (แก้บั๊ก GAS เดิมที่ editBudgetYear ไม่บันทึกสถานะ isActive)
 * 6. Urus Jenis Belanjawan (จัดการประเภทงบ 1 หรือ 2 คอลัมน์)
 * 7. Urus Tugas (จัดการรหัสหน้าที่ Kader สำหรับฟอร์ม Excel)
 * 8. Pemberitahuan Keselamatan (ตั้งค่าและทดสอบ Telegram / Email)
 */

import { sbClient } from '../services/supabaseClient';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Bell,
  Building2,
  Calendar,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Copy,
  DatabaseBackup,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Mail,
  Pencil,
  Plus,
  Send,
  Settings as SettingsIcon,
  ShieldAlert,
  Trash2,
  User as UserIcon,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  clearScopedData,
  fetchBackupDataset,
  fetchFinanceTypes,
  fetchFinanceYears,
  fetchMenuPermissions,
  fetchNotificationConfig,
  fetchSettingsData,
  saveFinanceType,
  saveFinanceYear,
  saveMenuPermissions,
  saveNotificationConfig,
  saveSettingsArea,
  saveSettingsUser,
  saveTugasItem,
  testTelegramNotification,
  updateMyProfile,
} from '../services/api';
import type {
  AreaLevel,
  DataBackupBundle,
  FinanceType,
  FinanceYear,
  MenuPermissions,
  NotificationConfig,
  SettingsData,
  SettingsUserItem,
  TugasItem,
  UserProfile,
} from '../types';
import { buildBackupEmailHtml, buildGoogleSheetsTsv, exportBackupWorkbook } from '../utils/exportUtils';
import { ConfirmModal } from './ConfirmModal';
import { StaffChecklistPanel } from './StaffChecklistPanel';

type SettingsTab =
  | 'profile'
  | 'users'
  | 'area'
  | 'permissions'
  | 'budget-year'
  | 'budget-type'
  | 'tugas'
  | 'staff-check'
  | 'notification'
  | 'data-backup';

type AreaNodeType = 'Province' | 'District' | 'SubDistrict' | 'Village';

interface SettingsViewProps {
  currentUser: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onPermissionsUpdated: (perms: Record<string, MenuPermissions>) => void;
  onBackToDashboard: () => void;
  /** สิทธิ์เมนูที่มีผลจริงของผู้ใช้ปัจจุบัน */
  menuAccess?: MenuPermissions;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const ALL_LEVEL_OPTIONS: Array<{ value: AreaLevel; label: string }> = [
  { value: 'Central', label: 'Peringkat Pusat (Central)' },
  { value: 'Province', label: 'Peringkat Y (Province)' },
  { value: 'District', label: 'Peringkat Z (District)' },
  { value: 'SubDistrict', label: 'Peringkat R (SubDistrict)' },
  { value: 'Village', label: 'Peringkat KP (Village)' },
];

const DEFAULT_MENU_PERMS: MenuPermissions = {
  population: true,
  idcard: true,
  grouping: true,
  finance: true,
  ems: true,
  ebudget: true,
  earea: true,
  staffcheck: true,
  report: true,
};

/**
 * หน้าจอตั้งค่าระบบแบบครบวงจร
 */
export function SettingsView({
  currentUser,
  onUserUpdated,
  onPermissionsUpdated,
  onBackToDashboard,
  menuAccess,
  onNotify,
}: SettingsViewProps) {
  const isCentral = currentUser.level === 'Central';
  const isAdmin = currentUser.role === 'Admin';
  // Sandaran ke Sheet & Cuci Data Wilayah: ไม่แสดงสำหรับผู้ใช้ระดับ Z (District)
  const canUseDataBackup =
    (isCentral || isAdmin || currentUser.level === 'Province') && currentUser.level !== 'District';

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [rolePermissions, setRolePermissions] = useState<Record<string, MenuPermissions>>({});
  const [budgetYears, setBudgetYears] = useState<FinanceYear[]>([]);
  const [budgetTypes, setBudgetTypes] = useState<FinanceType[]>([]);
  const [notiConfig, setNotiConfig] = useState<NotificationConfig>({
    emailEnabled: false,
    emailRecipient: '',
    telegramEnabled: false,
    telegramToken: '',
    telegramChatId: '',
  });
  const [loadingData, setLoadingData] = useState(true);

  // --- Tab 1: Profile ---
  const [profileName, setProfileName] = useState(currentUser.name);
  const [profileEmail, setProfileEmail] = useState(currentUser.email);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // --- Tab 2: User Modal ---
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [userMode, setUserMode] = useState<'add' | 'edit'>('add');
  const [uUsername, setUUsername] = useState('');
  const [uPin, setUPin] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState('Officer');
  const [uLevel, setULevel] = useState<AreaLevel>('SubDistrict');
  const [uAreaId, setUAreaId] = useState('');
  const [uRequire2FA, setURequire2FA] = useState(false);
  const [uPerms, setUPerms] = useState<MenuPermissions>({ ...DEFAULT_MENU_PERMS });
  const [savingUser, setSavingUser] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<string | null>(null);

  // --- Tab 3: Area Modal ---
  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [areaMode, setAreaMode] = useState<'add' | 'edit'>('add');
  const [areaType, setAreaType] = useState<AreaNodeType>('Province');
  const [areaId, setAreaId] = useState('');
  const [areaOldId, setAreaOldId] = useState('');
  const [areaOldCode, setAreaOldCode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [areaParentId, setAreaParentId] = useState('');
  const [areaNo, setAreaNo] = useState('');
  const [savingArea, setSavingArea] = useState(false);
  const [deleteAreaTarget, setDeleteAreaTarget] = useState<{
    type: AreaNodeType;
    id: string;
    label: string;
  } | null>(null);

  // --- Tab 4: Permissions / Roles ---
  const [newRoleModalOpen, setNewRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [savingPerms, setSavingPerms] = useState(false);

  // --- Tab 5: Budget Year Modal ---
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [yearMode, setYearMode] = useState<'add' | 'edit'>('add');
  const [yearValue, setYearValue] = useState('');
  const [yearOldValue, setYearOldValue] = useState<number | undefined>(undefined);
  const [yearActive, setYearActive] = useState(true);
  const [savingYear, setSavingYear] = useState(false);
  const [deleteYearTarget, setDeleteYearTarget] = useState<number | null>(null);

  // --- Tab 6: Budget Type Modal ---
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [typeMode, setTypeMode] = useState<'add' | 'edit'>('add');
  const [typeId, setTypeId] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeCols, setTypeCols] = useState<number>(1);
  const [savingType, setSavingType] = useState(false);
  const [deleteTypeTarget, setDeleteTypeTarget] = useState<FinanceType | null>(null);

  // --- Tab 7: Tugas Modal ---
  const [tugasModalOpen, setTugasModalOpen] = useState(false);
  const [tugasMode, setTugasMode] = useState<'add' | 'edit'>('add');
  const [tugasId, setTugasId] = useState('');
  const [tugasName, setTugasName] = useState('');
  const [tugasNumber, setTugasNumber] = useState('');
  const [savingTugas, setSavingTugas] = useState(false);
  const [deleteTugasTarget, setDeleteTugasTarget] = useState<TugasItem | null>(null);

  // --- Tab 8: Notification Actions ---
  const [savingNoti, setSavingNoti] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [processingDelete, setProcessingDelete] = useState(false);

  // --- Tab 9: Backup & Scoped Clear Data ---
  const [backupEmail, setBackupEmail] = useState(currentUser.email || '');
  const [backupProvId, setBackupProvId] = useState(
    currentUser.level === 'Province' ? currentUser.areaId : 'ALL',
  );
  const [backupDistId, setBackupDistId] = useState('ALL');
  const [backingUp, setBackingUp] = useState(false);
  const [copyingSheet, setCopyingSheet] = useState(false);
  const [preparingEmail, setPreparingEmail] = useState(false);
  const [lastBackupBundle, setLastBackupBundle] = useState<DataBackupBundle | null>(null);

  const [clearProvId, setClearProvId] = useState(
    currentUser.level === 'Province' ? currentUser.areaId : 'ALL',
  );
  const [clearDistId, setClearDistId] = useState('ALL');
  const [clearPopulation, setClearPopulation] = useState(true);
  const [clearGroups, setClearGroups] = useState(true);
  const [clearFinance, setClearFinance] = useState(true);
  const [clearLogs, setClearLogs] = useState(false);
  const [autoBackupBeforeClear, setAutoBackupBeforeClear] = useState(true);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingData, setClearingData] = useState(false);

  /**
   * โหลดข้อมูลตั้งค่าทั้งหมดที่ผู้ใช้มีสิทธิ์เข้าถึง
   */
  async function loadAllSettings() {
    setLoadingData(true);
    try {
      const [sData, perms] = await Promise.all([fetchSettingsData(), fetchMenuPermissions()]);
      setSettings(sData);
      setRolePermissions(perms || {});

      if (isCentral) {
        const [yList, tList, nCfg] = await Promise.all([
          fetchFinanceYears(),
          fetchFinanceTypes(),
          fetchNotificationConfig('Central'),
        ]);
        setBudgetYears(yList || []);
        setBudgetTypes(tList || []);
        if (nCfg) {
          setNotiConfig(nCfg);
          if (nCfg.emailRecipient) {
            setBackupEmail((prev) => prev || nCfg.emailRecipient);
          }
        }
      }
    } catch (err) {
      onNotify(
        'error',
        'Ralat Memuatkan Tetapan',
        err instanceof Error ? err.message : 'Sila cuba lagi',
      );
    } finally {
      setLoadingData(false);
    }
  }

  useEffect(() => {
    void loadAllSettings();
  }, []);

  /**
   * ระดับสิทธิ์ที่อนุญาตให้ผู้ใช้ปัจจุบันสร้าง/แก้ไขได้ (ไม่เกินระดับของตนเอง)
   */
  const allowedLevelsForUser = useMemo(() => {
    const idx = ALL_LEVEL_OPTIONS.findIndex((l) => l.value === currentUser.level);
    return idx === -1 ? ALL_LEVEL_OPTIONS : ALL_LEVEL_OPTIONS.slice(idx);
  }, [currentUser.level]);

  /**
   * ชนิดของพื้นที่ที่ผู้ใช้ปัจจุบันสามารถเพิ่มได้ในระบบจัดการพื้นที่
   */
  const allowedAreaTypes: Array<{ value: AreaNodeType; label: string }> = useMemo(() => {
    if (currentUser.level === 'Central') {
      return [
        { value: 'Province', label: 'Y (Province)' },
        { value: 'District', label: 'Z (District)' },
        { value: 'SubDistrict', label: 'R (SubDistrict)' },
        { value: 'Village', label: 'KP (Village)' },
      ];
    }
    if (currentUser.level === 'Province') {
      return [
        { value: 'District', label: 'Z (District)' },
        { value: 'SubDistrict', label: 'R (SubDistrict)' },
        { value: 'Village', label: 'KP (Village)' },
      ];
    }
    if (currentUser.level === 'District') {
      return [
        { value: 'SubDistrict', label: 'R (SubDistrict)' },
        { value: 'Village', label: 'KP (Village)' },
      ];
    }
    return [{ value: 'Village', label: 'KP (Village)' }];
  }, [currentUser.level]);

  // ============================================================================
  // 1. PROFILE HANDLER
  // ============================================================================
  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (newPwd || confirmPwd || oldPwd) {
      if (!oldPwd) {
        onNotify('error', 'Maklumat Tidak Lengkap', 'Sila nyatakan kata laluan lama');
        return;
      }
      if (newPwd !== confirmPwd) {
        onNotify('error', 'Kata Laluan Tidak Sepadan', 'Sila sahkan kata laluan baru yang sama');
        return;
      }
      if (newPwd.length < 4) {
        onNotify('error', 'Kata Laluan Terlalu Pendek', 'Minimum 4 aksara diperlukan');
        return;
      }
    }

    setSavingProfile(true);
    try {
      const res = await updateMyProfile({
        name: profileName.trim(),
        email: profileEmail.trim(),
        oldPwd: oldPwd || undefined,
        newPwd: newPwd || undefined,
      });
      onUserUpdated(res.user);
      setOldPwd('');
      setNewPwd('');
      setConfirmPwd('');
      onNotify('success', 'Profil Dikemas Kini', res.message);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setSavingProfile(false);
    }
  }

  // ============================================================================
  // 2. USER MANAGEMENT HANDLERS
  // ============================================================================
  function getDefaultPermsForRole(role: string): MenuPermissions {
    if (rolePermissions[role]) return { ...rolePermissions[role] };
    if (role === 'Viewer') {
      return {
        population: false,
        idcard: false,
        grouping: false,
        finance: false,
        ems: false,
        ebudget: false,
        earea: false,
        staffcheck: true,
        report: true,
      };
    }
    return { ...DEFAULT_MENU_PERMS };
  }

  function openAddUserModal() {
    setUserMode('add');
    setUPin('');
    setUUsername('');
    setUPassword('');
    setUName('');
    setUEmail('');
    setURole('Officer');
    setULevel(allowedLevelsForUser[0]?.value || 'SubDistrict');
    setUAreaId(isCentral ? '' : currentUser.areaId);
    setURequire2FA(false);
    setUPerms(getDefaultPermsForRole('Officer'));
    setUserModalOpen(true);
  }

  function openEditUserModal(u: SettingsUserItem) {
    setUserMode('edit');
    setUPin('');
    setUUsername(u.username);
    setUPassword('');
    setUName(u.name);
    setUEmail(u.email || '');
    setURole(u.role || 'Officer');
    setULevel(u.level);
    setUAreaId(u.areaId || '');
    setURequire2FA(false);
    setUPerms(u.menuPermissions || getDefaultPermsForRole(u.role));
    setUserModalOpen(true);
  }

  async function handleSaveUser(e: FormEvent) {
    e.preventDefault();
    if (!uUsername.trim() || !uName.trim()) {
      onNotify('error', 'Data Tidak Lengkap', 'Username dan nama penuh diperlukan');
      return;
    }
    if (userMode === 'add' && uPassword.length < 6) {
      onNotify('error', 'Kata Laluan Lemah', 'Kata laluan mestilah sekurang-kurangnya 6 aksara');
      return;
    }

    if (!isMainAdmin && uLevel === 'Central' && (uRole === 'Admin' || uRole === 'Timbalan Admin')) {
      onNotify('error', 'Tiada Kebenaran', 'Hanya Admin utama boleh mengurus akaun ini');
      return;
    }
    if (!isCentral && !scopeAreas.some((a) => a.id === uAreaId)) {
      onNotify('error', 'Kawasan', 'Sila pilih kawasan di bawah seliaan anda');
      return;
    }
    const isDeputy = uRole === 'Timbalan Admin';
    if (isDeputy && (userMode === 'add' || uPin) && !/^\d{4}$/.test(uPin)) {
      onNotify('error', 'PIN', 'PIN mestilah 4 digit');
      return;
    }

    setSavingUser(true);
    try {
      const res = await saveSettingsUser({
        action: userMode,
        username: uUsername.trim(),
        password: uPassword || undefined,
        name: uName.trim(),
        email: userMode === 'edit' ? uEmail.trim() : '',
        role: uRole,
        level: uLevel,
        areaId: uAreaId.trim(),
        require2FA: uRequire2FA,
        menuPermissions: isMainAdmin
          ? uPerms
          : (Object.fromEntries(Object.entries(uPerms).map(([k, v]) => [k, v && Boolean(menuAccess?.[k as keyof MenuPermissions])])) as unknown as MenuPermissions),
      });
      if (isDeputy && uPin) {
        const { error } = await sbClient().rpc('sm_pin_admin_set', { p_username: uUsername.trim(), p_pin: uPin });
        if (error) onNotify('error', 'PIN tidak disimpan', error.message);
      }
      setUserModalOpen(false);
      onNotify('success', 'Berjaya', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyimpan pengguna');
    } finally {
      setSavingUser(false);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteUserTarget) return;
    setProcessingDelete(true);
    try {
      const res = await saveSettingsUser({ action: 'delete', username: deleteUserTarget });
      setDeleteUserTarget(null);
      onNotify('success', 'Dipadam', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam pengguna');
    } finally {
      setProcessingDelete(false);
    }
  }

  // ============================================================================
  // 3. AREA MANAGEMENT HANDLERS
  // ============================================================================
  function getDefaultParentForType(t: AreaNodeType): string {
    if (!settings) return '';
    if (t === 'District') {
      return currentUser.level === 'Province'
        ? currentUser.areaId
        : settings.provinces[0]?.id || '';
    }
    if (t === 'SubDistrict') {
      return currentUser.level === 'District'
        ? currentUser.areaId
        : settings.districts[0]?.id || '';
    }
    if (t === 'Village') {
      return currentUser.level === 'SubDistrict'
        ? currentUser.areaId
        : settings.subDistricts[0]?.id || '';
    }
    return '';
  }

  function openAddAreaModal() {
    const firstType = allowedAreaTypes[0]?.value || 'Village';
    setAreaMode('add');
    setAreaType(firstType);
    setAreaId('');
    setAreaOldId('');
    setAreaOldCode('');
    setAreaName('');
    setAreaParentId(getDefaultParentForType(firstType));
    setAreaNo('');
    setAreaModalOpen(true);
  }

  function openEditAreaModal(
    type: AreaNodeType,
    id: string,
    name: string,
    parentId = '',
    no = '',
  ) {
    const displayCode = type === 'SubDistrict' || type === 'Village' ? getSubDistrictCode(id, parentId) : id;
    setAreaMode('edit');
    setAreaType(type);
    setAreaId(displayCode);
    setAreaOldId(id);
    setAreaOldCode(displayCode);
    setAreaName(name);
    setAreaParentId(parentId);
    setAreaNo(no);
    setAreaModalOpen(true);
  }

  async function handleSaveArea(e: FormEvent) {
    e.preventDefault();
    if (!areaId.trim() || !areaName.trim()) {
      onNotify('error', 'Maklumat Tidak Lengkap', 'Sila isi kod dan nama kawasan');
      return;
    }
    setSavingArea(true);
    try {
      // R: เติมรหัสอำเภอนำหน้า เพื่อให้ใช้รหัส R เดิม (เช่น R1, R2) ซ้ำข้ามอำเภอได้
      const codeInput = areaId.trim();
      const parentForSave =
        areaType === 'Province'
          ? ''
          : areaParentId || (areaType === 'SubDistrict' ? settings?.districts[0]?.id || '' : areaParentId);
      if (areaType !== 'Province' && !parentForSave) {
        onNotify('error', 'Maklumat Tidak Lengkap', 'Sila pilih Kawasan Induk');
        setSavingArea(false);
        return;
      }
      let finalId = codeInput;
      if (areaType === 'SubDistrict' || areaType === 'Village') {
        // KP: เติมรหัส R นำหน้า เพื่อให้ใช้เลข KP เดิม (เช่น KP01) ซ้ำข้าม R / Z ได้
        finalId =
          areaMode === 'edit' && codeInput === areaOldCode
            ? areaOldId
            : `${parentForSave}-${codeInput}`;
      }
      const res = await saveSettingsArea({
        areaType,
        action: areaMode,
        id: finalId,
        oldId: areaMode === 'edit' ? areaOldId : undefined,
        name: areaName.trim(),
        parentId: parentForSave,
        no: areaType === 'Village' ? areaNo.trim() : '',
      });
      setAreaModalOpen(false);
      onNotify('success', 'Berjaya', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyimpan kawasan');
    } finally {
      setSavingArea(false);
    }
  }

  async function handleConfirmDeleteArea() {
    if (!deleteAreaTarget) return;
    setProcessingDelete(true);
    try {
      const res = await saveSettingsArea({
        areaType: deleteAreaTarget.type,
        action: 'delete',
        id: deleteAreaTarget.id,
      });
      setDeleteAreaTarget(null);
      onNotify('success', 'Dipadam', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam kawasan');
    } finally {
      setProcessingDelete(false);
    }
  }

  // ============================================================================
  // 4. ROLE PERMISSIONS HANDLERS
  // ============================================================================
  function handleToggleRolePerm(role: string, menuKey: keyof MenuPermissions, checked: boolean) {
    setRolePermissions((prev) => ({
      ...prev,
      [role]: {
        ...(prev[role] || DEFAULT_MENU_PERMS),
        [menuKey]: checked,
      },
    }));
  }

  function handleAddRole(e: FormEvent) {
    e.preventDefault();
    const clean = newRoleName.trim();
    if (!clean) return;
    if (rolePermissions[clean]) {
      onNotify('error', 'Peranan Sudah Wujud', `Peranan "${clean}" sudah ada dalam jadual`);
      return;
    }
    setRolePermissions((prev) => ({
      ...prev,
      [clean]: {
        population: true,
        idcard: false,
        grouping: true,
        finance: false,
        ems: true,
        ebudget: false,
        earea: true,
        staffcheck: true,
        report: true,
      },
    }));
    setNewRoleName('');
    setNewRoleModalOpen(false);
  }

  async function handleSaveRolePermissions() {
    setSavingPerms(true);
    try {
      const res = await saveMenuPermissions(rolePermissions);
      onPermissionsUpdated(rolePermissions);
      onNotify('success', 'Disimpan', res.message);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyimpan hak akses');
    } finally {
      setSavingPerms(false);
    }
  }

  // ============================================================================
  // 5. BUDGET YEAR HANDLERS (แก้ไขบั๊ก GAS เดิมที่ editBudgetYear ไม่บันทึก isActive)
  // ============================================================================
  async function handleSaveYear(e: FormEvent) {
    e.preventDefault();
    const yNum = Number(yearValue);
    if (!yNum || Number.isNaN(yNum)) {
      onNotify('error', 'Tahun Tidak Sah', 'Sila nyatakan angka tahun kewangan');
      return;
    }
    setSavingYear(true);
    try {
      const res = await saveFinanceYear({
        action: yearMode,
        year: yNum,
        oldYear: yearMode === 'edit' ? yearOldValue : undefined,
        isActive: yearActive,
      });
      setYearModalOpen(false);
      onNotify('success', 'Berjaya', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyimpan tahun');
    } finally {
      setSavingYear(false);
    }
  }

  async function handleConfirmDeleteYear() {
    if (deleteYearTarget === null) return;
    setProcessingDelete(true);
    try {
      const res = await saveFinanceYear({ action: 'delete', year: deleteYearTarget });
      setDeleteYearTarget(null);
      onNotify('success', 'Dipadam', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam tahun');
    } finally {
      setProcessingDelete(false);
    }
  }

  // ============================================================================
  // 6. BUDGET TYPE HANDLERS
  // ============================================================================
  async function handleSaveType(e: FormEvent) {
    e.preventDefault();
    if (!typeName.trim()) {
      onNotify('error', 'Nama Diperlukan', 'Sila masukkan nama jenis belanjawan');
      return;
    }
    setSavingType(true);
    try {
      const res = await saveFinanceType({
        action: typeMode,
        id: typeMode === 'edit' ? typeId : typeId.trim() || undefined,
        name: typeName.trim(),
        colsCount: typeCols,
      });
      setTypeModalOpen(false);
      onNotify('success', 'Berjaya', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyimpan jenis');
    } finally {
      setSavingType(false);
    }
  }

  async function handleConfirmDeleteType() {
    if (!deleteTypeTarget) return;
    setProcessingDelete(true);
    try {
      const res = await saveFinanceType({ action: 'delete', id: deleteTypeTarget.id });
      setDeleteTypeTarget(null);
      onNotify('success', 'Dipadam', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam jenis');
    } finally {
      setProcessingDelete(false);
    }
  }

  // ============================================================================
  // 7. TUGAS (KADER) HANDLERS
  // ============================================================================
  async function handleSaveTugas(e: FormEvent) {
    e.preventDefault();
    if (!tugasName.trim()) {
      onNotify('error', 'Nama Diperlukan', 'Sila masukkan nama tugas');
      return;
    }
    setSavingTugas(true);
    try {
      const res = await saveTugasItem({
        action: tugasMode,
        id: tugasMode === 'edit' ? tugasId : undefined,
        name: tugasName.trim(),
        number: tugasNumber.trim(),
      });
      setTugasModalOpen(false);
      onNotify('success', 'Berjaya', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyimpan tugas');
    } finally {
      setSavingTugas(false);
    }
  }

  async function handleConfirmDeleteTugas() {
    if (!deleteTugasTarget) return;
    setProcessingDelete(true);
    try {
      const res = await saveTugasItem({ action: 'delete', id: deleteTugasTarget.id });
      setDeleteTugasTarget(null);
      onNotify('success', 'Dipadam', res.message);
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam tugas');
    } finally {
      setProcessingDelete(false);
    }
  }

  // ============================================================================
  // 8. NOTIFICATION HANDLERS
  // ============================================================================
  async function handleSaveNotifications(e: FormEvent) {
    e.preventDefault();
    if (notiConfig.emailEnabled && !notiConfig.emailRecipient.trim()) {
      onNotify('error', 'Data Tidak Lengkap', 'Sila nyatakan alamat e-mel penerima');
      return;
    }
    if (
      notiConfig.telegramEnabled &&
      (!notiConfig.telegramToken.trim() || !notiConfig.telegramChatId.trim())
    ) {
      onNotify('error', 'Data Tidak Lengkap', 'Sila nyatakan Bot Token dan Chat ID Telegram');
      return;
    }

    setSavingNoti(true);
    try {
      const res = await saveNotificationConfig(notiConfig, 'Central');
      onNotify('success', 'Disimpan', res.message);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyimpan tetapan');
    } finally {
      setSavingNoti(false);
    }
  }

  async function handleTestTelegram() {
    if (!notiConfig.telegramToken.trim() || !notiConfig.telegramChatId.trim()) {
      onNotify('error', 'Data Tidak Lengkap', 'Sila isi Bot Token dan Chat ID dahulu');
      return;
    }
    setTestingTelegram(true);
    try {
      const res = await testTelegramNotification(
        notiConfig.telegramToken.trim(),
        notiConfig.telegramChatId.trim(),
      );
      if (res.success) {
        onNotify('success', 'Mesej Dihantar', res.message);
      } else {
        onNotify('error', 'Ujian Gagal', res.message);
      }
    } catch (err) {
      onNotify('error', 'Ralat Telegram', err instanceof Error ? err.message : 'Sila semak token');
    } finally {
      setTestingTelegram(false);
    }
  }

  // ============================================================================
  // 9. BACKUP TO SHEET / EMAIL & SCOPED CLEAR DATA HANDLERS
  // ============================================================================
  const backupDistrictOptions = useMemo(() => {
    const list = settings?.districts || [];
    if (currentUser.level === 'Province') {
      return list.filter((d) => d.provId === currentUser.areaId);
    }
    if (backupProvId === 'ALL') return list;
    return list.filter((d) => d.provId === backupProvId);
  }, [settings?.districts, currentUser.level, currentUser.areaId, backupProvId]);

  const clearDistrictOptions = useMemo(() => {
    const list = settings?.districts || [];
    if (currentUser.level === 'Province') {
      return list.filter((d) => d.provId === currentUser.areaId);
    }
    if (clearProvId === 'ALL') return list;
    return list.filter((d) => d.provId === clearProvId);
  }, [settings?.districts, currentUser.level, currentUser.areaId, clearProvId]);

  async function handleDownloadBackupExcel() {
    setBackingUp(true);
    try {
      const bundle = await fetchBackupDataset(backupProvId, backupDistId, backupEmail.trim());
      setLastBackupBundle(bundle);
      if (isCentral && backupEmail.trim() && backupEmail.trim() !== notiConfig.emailRecipient) {
        const nextCfg = { ...notiConfig, emailRecipient: backupEmail.trim() };
        setNotiConfig(nextCfg);
        await saveNotificationConfig(nextCfg, 'Central').catch(() => undefined);
      }
      const filename = exportBackupWorkbook(bundle);
      onNotify(
        'success',
        'Sandaran Excel Berjaya',
        `Fail ${filename} telah dimuat turun (${bundle.population.length} penduduk, ${bundle.financeRecords.length} kewangan).`,
      );
    } catch (err) {
      onNotify('error', 'Sandaran Gagal', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setBackingUp(false);
    }
  }

  async function handleCopyToGoogleSheets() {
    setCopyingSheet(true);
    try {
      const bundle = await fetchBackupDataset(backupProvId, backupDistId, backupEmail.trim());
      setLastBackupBundle(bundle);
      const tsv = buildGoogleSheetsTsv(bundle);
      await navigator.clipboard.writeText(tsv);
      onNotify(
        'success',
        'Data Disalin untuk Google Sheets',
        'Klik "Buka Google Sheets" dan tekan Ctrl+V / Tampal ke dalam helaian baharu.',
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal Menyalin',
        err instanceof Error ? err.message : 'Sila guna butang Muat Turun Excel (.xlsx)',
      );
    } finally {
      setCopyingSheet(false);
    }
  }

  /** สร้างตารางสี (HTML) คัดลอกลงคลิปบอร์ด แล้วเปิดหน้าเขียนอีเมล Gmail — กด Ctrl+V เพื่อวางตารางในเนื้ออีเมล */
  async function handleEmailSheet() {
    const to = backupEmail.trim();
    setPreparingEmail(true);
    try {
      const bundle = await fetchBackupDataset(backupProvId, backupDistId, to);
      setLastBackupBundle(bundle);
      const html = buildBackupEmailHtml(bundle);
      const plain = buildGoogleSheetsTsv(bundle);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(plain);
      }
      const subject = encodeURIComponent(`SPO-Smart Sandaran Data (${bundle.scopeLabel})`);
      window.open(
        `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${subject}`,
        '_blank',
        'noopener',
      );
      onNotify(
        'success',
        'Jadual Sedia untuk E-mel',
        'Data telah disalin. Dalam tetingkap e-mel yang dibuka, tekan Ctrl+V untuk menampal jadual.',
      );
    } catch (err) {
      onNotify('error', 'Gagal Menyediakan E-mel', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setPreparingEmail(false);
    }
  }

  function buildBackupMailtoHref(): string {
    const email = encodeURIComponent(backupEmail.trim());
    const scopeText =
      lastBackupBundle?.scopeLabel ||
      (clearDistId !== 'ALL' ? clearDistId : backupDistId !== 'ALL' ? backupDistId : backupProvId);
    const subject = encodeURIComponent(`SPO-Smart Sandaran Data (${scopeText})`);
    const body = encodeURIComponent(
      [
        'Salam sejahtera,',
        '',
        `Berikut adalah ringkasan sandaran data SPO-Smart untuk skop: ${scopeText}`,
        `Akaun E-mel / Google Sheets sasaran: ${backupEmail.trim() || '-'}`,
        lastBackupBundle
          ? `Jumlah rekod: Penduduk=${lastBackupBundle.population.length}, Kelompok=${lastBackupBundle.groups.length}, Kewangan=${lastBackupBundle.financeRecords.length}`
          : 'Sila lampirkan fail Excel sandaran (.xlsx) yang baru dimuat turun.',
        '',
        'Nota: Anda boleh import fail .xlsx tersebut terus ke Google Sheets (File → Import → Upload) menggunakan akaun Google e-mel ini.',
      ].join('\n'),
    );
    return `mailto:${email}?subject=${subject}&body=${body}`;
  }

  function openClearConfirmation() {
    if (!clearPopulation && !clearGroups && !clearFinance && !clearLogs) {
      onNotify('error', 'Tiada Kategori Dipilih', 'Sila tandakan sekurang-kurangnya satu jenis data untuk dicuci.');
      return;
    }
    setConfirmClearOpen(true);
  }

  async function handleConfirmClearData() {
    setClearingData(true);
    try {
      if (autoBackupBeforeClear) {
        const backup = await fetchBackupDataset(clearProvId, clearDistId, backupEmail.trim());
        setLastBackupBundle(backup);
        exportBackupWorkbook(backup);
      }

      const res = await clearScopedData({
        provinceId: clearProvId,
        districtId: clearDistId,
        clearPopulation,
        clearGroups,
        clearFinance,
        clearLogs: isCentral && clearProvId === 'ALL' && clearDistId === 'ALL' ? clearLogs : false,
      });
      setConfirmClearOpen(false);
      onNotify(
        'success',
        'Pembersihan Data Selesai',
        `${res.message}. Dipadam: Penduduk=${res.deletedPopulation}, Kelompok=${res.deletedGroups}, Kewangan=${res.deletedFinance}, Log=${res.deletedLogs}.`,
      );
      await loadAllSettings();
    } catch (err) {
      onNotify('error', 'Gagal Membersihkan Data', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setClearingData(false);
    }
  }

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    icon: typeof UserIcon;
    visible: boolean;
  }> = [
    { id: 'profile', label: 'Profil Peribadi', icon: UserIcon, visible: true },
    { id: 'users', label: 'Urus Pengguna', icon: Users, visible: isCentral || isAdmin },
    { id: 'area', label: 'Urus Kawasan', icon: Building2, visible: true },
    { id: 'permissions', label: 'Urus Hak Akses', icon: Lock, visible: isCentral },
    { id: 'budget-year', label: 'Tahun Kewangan', icon: Calendar, visible: isCentral },
    { id: 'budget-type', label: 'Jenis Belanjawan', icon: CircleDollarSign, visible: isCentral },
    { id: 'tugas', label: 'Urus Tugas (Kader)', icon: ClipboardList, visible: isCentral },
    {
      id: 'staff-check',
      label: 'Senarai Semak Kakitangan',
      icon: UserCheck,
      visible: currentUser.level !== 'Village' && (menuAccess?.staffcheck ?? true),
    },
    { id: 'notification', label: 'Pemberitahuan', icon: Bell, visible: isCentral },
    {
      id: 'data-backup',
      label: 'Sandaran & Cuci Data',
      icon: DatabaseBackup,
      visible: canUseDataBackup,
    },
  ];

  const isMainAdmin = isCentral && isAdmin;
  // พื้นที่ในกำกับของผู้ใช้ปัจจุบัน แยกตามระดับที่เลือกในฟอร์ม
  const scopeAreas: Array<{ id: string; name: string }> =
    uLevel === 'Province' ? (settings?.provinces || []).filter((p) => p.id === currentUser.areaId)
    : uLevel === 'District' ? settings?.districts || []
    : uLevel === 'SubDistrict' ? settings?.subDistricts || []
    : uLevel === 'Village' ? settings?.villages || [] : [];
  const availableRoles = Array.from(new Set([
    ...(Object.keys(rolePermissions).length > 0 ? Object.keys(rolePermissions) : ['Admin', 'Officer', 'Viewer']),
    'Timbalan Admin',
  ])).filter((r) => isMainAdmin || r !== 'Timbalan Admin');

  return (
    <div className="space-y-6 pb-8">
      {/* แถบหัวข้อการตั้งค่า */}
      <div className="bg-white rounded-2xl border border-slate-200 px-6 py-4 shadow-xs flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="p-2 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors"
            title="Kembali ke Dashboard"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="p-2.5 bg-gradient-to-br from-indigo-600 via-blue-600 to-teal-600 text-white rounded-xl shadow-xs">
            <SettingsIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Tetapan Sistem</h2>
            <p className="text-xs font-medium text-emerald-700">
              {currentUser.name} · {currentUser.role} · {currentUser.level}
            </p>
          </div>
        </div>
      </div>

      {/* กรอบหลัก Sidebar + Content */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col md:flex-row min-h-[540px]">
        {/* เมนูด้านซ้าย (แสดงเฉพาะไอคอนบนสมาร์ทโฟน) */}
        <aside className="w-full md:w-64 bg-gradient-to-b from-slate-50 via-blue-50/30 to-indigo-50/30 border-b md:border-b-0 md:border-r border-slate-200 p-2 sm:p-3 shrink-0">
          <nav
            aria-label="Menu Tetapan"
            className="grid grid-cols-4 gap-1 md:flex md:flex-col"
          >
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-label={item.label}
                    title={item.label}
                    className={`flex flex-col md:flex-row items-center justify-center md:justify-start gap-1 md:gap-2.5 min-w-[42px] min-h-[42px] md:min-h-0 px-1 md:px-3 py-2.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap text-left shrink-0 ${
                      active
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-blue-50/80 hover:text-blue-700'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-[10px] md:text-xs leading-tight text-center md:text-left whitespace-normal md:whitespace-nowrap">{item.label}</span>
                  </button>
                );
              })}
          </nav>
        </aside>

        {/* พื้นที่เนื้อหาแต่ละแท็บ */}
        <div className="flex-1 p-4 sm:p-6 lg:p-8 overflow-x-auto">
          {/* 1. PROFILE TAB */}
          {activeTab === 'profile' && (
            <div className="max-w-lg space-y-6">
              <div className="border-b border-slate-100 pb-4">
                <h3 className="text-base font-bold text-slate-900">Profil Peribadi</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Kemas kini nama paparan, alamat e-mel dan kata laluan akaun anda
                </p>
              </div>
              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nama Penuh
                  </label>
                  <input
                    type="text"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">E-mel</label>
                  <input
                    type="email"
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    placeholder="example@email.com"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <p className="text-xs font-semibold text-slate-700">
                    Tukar Kata Laluan{' '}
                    <span className="font-normal text-slate-400">
                      (Biarkan kosong jika tidak mahu menukar)
                    </span>
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Kata Laluan Lama
                    </label>
                    <input
                      type="password"
                      value={oldPwd}
                      onChange={(e) => setOldPwd(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Kata Laluan Baru
                      </label>
                      <input
                        type="password"
                        value={newPwd}
                        onChange={(e) => setNewPwd(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Sahkan Kata Laluan Baru
                      </label>
                      <input
                        type="password"
                        value={confirmPwd}
                        onChange={(e) => setConfirmPwd(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
                  >
                    {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* 2. USERS TAB */}
          {activeTab === 'users' && (isCentral || isAdmin) && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Senarai Pengguna</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Urus akaun pegawai, peranan dan hak akses menu individu
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddUserModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Pengguna
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Username</th>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Nama Penuh</th>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Peranan</th>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Peringkat / Kawasan</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase w-28">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {loadingData ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                          Memuatkan senarai pengguna...
                        </td>
                      </tr>
                    ) : (settings?.users || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                          Tiada data pengguna
                        </td>
                      </tr>
                    ) : (
                      (settings?.users || []).map((u) => (
                        <tr key={u.username} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                            {u.username}
                          </td>
                          <td className="px-4 py-3 text-slate-800">{u.name}</td>
                          <td className="px-4 py-3 font-medium text-slate-700">{u.role}</td>
                          <td className="px-4 py-3 text-slate-600">
                            {u.level}
                            {u.areaId ? (
                              <span className="ml-1.5 text-slate-400 font-mono">· {u.areaId}</span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditUserModal(u)}
                                className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-md"
                                title="Sunting Pengguna"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={u.username === currentUser.username}
                                onClick={() => setDeleteUserTarget(u.username)}
                                className="p-1.5 text-red-600 hover:bg-red-50 rounded-md disabled:opacity-30"
                                title="Padam Pengguna"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. AREA TREE TAB */}
          {activeTab === 'area' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Urus Kawasan Tanggungjawab (Y / Z / R / KP)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Struktur hierarki wilayah pentadbiran
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddAreaModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Kawasan
                </button>
              </div>

              {loadingData || !settings ? (
                <p className="text-xs text-slate-500 text-center py-8">Memuatkan struktur kawasan...</p>
              ) : (
                <AreaTreeList
                  settings={settings}
                  userLevel={currentUser.level}
                  onEdit={openEditAreaModal}
                  onDelete={(type, id, label) => setDeleteAreaTarget({ type, id, label })}
                />
              )}
            </div>
          )}

          {/* 4. ROLE PERMISSIONS TAB */}
          {activeTab === 'permissions' && (isCentral || isAdmin) && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Urus Hak Akses Menu (Role)</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tetapkan menu lalai bagi setiap peranan dalam sistem
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Hak akses juga mengawal paparan Dashboard: Penduduk → ringkasan penduduk · Kelompok → ringkasan kelompok · Kewangan → ringkasan pendapatan · E-Budget / E-Area → panel masing-masing · Senarai Semak → ringkasan kakitangan
                  </p>
                </div>
                {isCentral && (
                  <button
                    type="button"
                    onClick={() => setNewRoleModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Peranan
                  </button>
                )}
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Peranan (Role)</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">Penduduk</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">ID Card</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">Kelompok</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">Kewangan</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">E-MS</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">E-Budget</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">E-Area</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">Senarai Semak</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase">Laporan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {availableRoles.map((role) => {
                      const perms = rolePermissions[role] || DEFAULT_MENU_PERMS;
                      const isLockedAdmin = role === 'Admin';
                      return (
                        <tr key={role} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {role}
                            {isLockedAdmin && (
                              <span className="ml-2 text-[11px] font-normal text-slate-400">
                                · Akses Penuh
                              </span>
                            )}
                          </td>
                          {(['population', 'idcard', 'grouping', 'finance', 'ems', 'ebudget', 'earea', 'staffcheck', 'report'] as const).map(
                            (k) => (
                              <td key={k} className="px-4 py-3 text-center">
                                <input
                                  type="checkbox"
                                  disabled={isLockedAdmin}
                                  checked={isLockedAdmin ? true : Boolean(perms[k])}
                                  onChange={(e) => handleToggleRolePerm(role, k, e.target.checked)}
                                  className="rounded border-slate-300 text-blue-600 h-4 w-4 disabled:opacity-50"
                                />
                              </td>
                            ),
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingPerms}
                  onClick={() => void handleSaveRolePermissions()}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
                >
                  {savingPerms ? 'Menyimpan...' : 'Simpan Hak Akses'}
                </button>
              </div>
            </div>
          )}

          {/* 5. BUDGET YEAR TAB */}
          {activeTab === 'budget-year' && isCentral && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Urus Tahun Kewangan</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tambah atau kemas kini status aktif tahun kewangan
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setYearMode('add');
                    setYearValue(String(new Date().getFullYear() + 543));
                    setYearOldValue(undefined);
                    setYearActive(true);
                    setYearModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Tahun
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Tahun Kewangan</th>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Status</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase w-28">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {budgetYears.map((y) => (
                      <tr key={y.year} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono tabular-nums font-bold text-slate-900">
                          {y.year}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-semibold ${
                              y.isActive ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {y.isActive ? 'Aktif' : 'Ditutup'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setYearMode('edit');
                                setYearValue(String(y.year));
                                setYearOldValue(y.year);
                                setYearActive(y.isActive);
                                setYearModalOpen(true);
                              }}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-md"
                              title="Sunting Tahun"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteYearTarget(y.year)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                              title="Padam Tahun"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. BUDGET TYPE TAB */}
          {activeTab === 'budget-type' && isCentral && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Urus Jenis Belanjawan</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tetapkan kategori belanjawan (1 Lajur atau 2 Lajur)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTypeMode('add');
                    setTypeId('');
                    setTypeName('');
                    setTypeCols(1);
                    setTypeModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Jenis
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Kod</th>
                      <th className="px-4 py-3 text-left font-semibold uppercase">
                        Nama Jenis Belanjawan
                      </th>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Format</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase w-28">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {budgetTypes.map((bt) => (
                      <tr key={bt.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono text-slate-500">{bt.id}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{bt.name}</td>
                        <td className="px-4 py-3 text-slate-600">{bt.colsCount} Lajur</td>
                        <td className="px-4 py-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setTypeMode('edit');
                                setTypeId(bt.id);
                                setTypeName(bt.name);
                                setTypeCols(bt.colsCount);
                                setTypeModalOpen(true);
                              }}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-md"
                              title="Sunting"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTypeTarget(bt)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                              title="Padam"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 7.1 STAFF CHECKLIST TAB (ติ๊กความครบถ้วนของพนักงานราย Y/Z/R) */}
          {activeTab === 'staff-check' && (
            <StaffChecklistPanel currentUser={currentUser} onNotify={onNotify} />
          )}

          {/* 7. TUGAS (KADER) TAB */}
          {activeTab === 'tugas' && isCentral && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Urus Tugas (Kader)</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pemetaan nama jawatan Kader kepada nombor kod untuk eksport Borang Kader Excel
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTugasMode('add');
                    setTugasId('');
                    setTugasName('');
                    setTugasNumber('');
                    setTugasModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Tugas
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Nama Tugas</th>
                      <th className="px-4 py-3 text-left font-semibold uppercase">Nombor (Excel)</th>
                      <th className="px-4 py-3 text-center font-semibold uppercase w-28">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {(settings?.tugasList || []).map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-semibold text-slate-900">{t.name}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-600">
                          {t.number}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setTugasMode('edit');
                                setTugasId(t.id);
                                setTugasName(t.name);
                                setTugasNumber(t.number);
                                setTugasModalOpen(true);
                              }}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-md"
                              title="Sunting"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTugasTarget(t)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                              title="Padam"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 8. SECURITY NOTIFICATION TAB */}
          {activeTab === 'notification' && isCentral && (
            <div className="max-w-xl space-y-6">
              <div className="border-b border-slate-100 pb-4">
                <h3 className="text-base font-bold text-slate-900">Pemberitahuan Keselamatan</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Hantar amaran log masuk, kod 2FA dan aktiviti kritikal ke E-mel atau Bot Telegram pentadbir
                </p>
              </div>

              <form onSubmit={(e) => void handleSaveNotifications(e)} className="space-y-5">
                {/* Email */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Mail className="w-4 h-4 text-blue-600" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">Pemberitahuan E-mel</p>
                        <p className="text-[11px] text-slate-500">Rekod alamat e-mel penerima laporan</p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={notiConfig.emailEnabled}
                      onChange={(e) =>
                        setNotiConfig((c) => ({ ...c, emailEnabled: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600 h-4 w-4"
                    />
                  </div>
                  <div className={notiConfig.emailEnabled ? '' : 'opacity-45 pointer-events-none'}>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      E-mel Penerima
                    </label>
                    <input
                      type="email"
                      value={notiConfig.emailRecipient}
                      onChange={(e) =>
                        setNotiConfig((c) => ({ ...c, emailRecipient: e.target.value }))
                      }
                      placeholder="admin@domain.com"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Telegram */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Send className="w-4 h-4 text-sky-600" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">Pemberitahuan Telegram</p>
                        <p className="text-[11px] text-slate-500">
                          Penghantaran terus melalui Telegram Bot API
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={notiConfig.telegramEnabled}
                      onChange={(e) =>
                        setNotiConfig((c) => ({ ...c, telegramEnabled: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-sky-600 h-4 w-4"
                    />
                  </div>

                  <div
                    className={`space-y-3 ${
                      notiConfig.telegramEnabled ? '' : 'opacity-45 pointer-events-none'
                    }`}
                  >
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Telegram Bot Token
                      </label>
                      <input
                        type="password"
                        value={notiConfig.telegramToken}
                        onChange={(e) =>
                          setNotiConfig((c) => ({ ...c, telegramToken: e.target.value }))
                        }
                        placeholder="123456789:ABCdef..."
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Telegram Chat ID
                      </label>
                      <input
                        type="text"
                        value={notiConfig.telegramChatId}
                        onChange={(e) =>
                          setNotiConfig((c) => ({ ...c, telegramChatId: e.target.value }))
                        }
                        placeholder="-100123456789"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={testingTelegram}
                      onClick={() => void handleTestTelegram()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold"
                    >
                      <Send className="w-3.5 h-3.5 text-sky-600" />
                      {testingTelegram ? 'Menghantar...' : 'Hantar Mesej Ujian'}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={savingNoti}
                    className="px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50"
                  >
                    {savingNoti ? 'Menyimpan...' : 'Simpan Tetapan Pemberitahuan'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* 9. BACKUP & SCOPED CLEAR DATA TAB */}
          {activeTab === 'data-backup' && canUseDataBackup && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 pb-4">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <DatabaseBackup className="w-5 h-5 text-emerald-600" />
                  Sandaran ke Sheet &amp; Cuci Data Wilayah
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Muat turun atau salin data ke helaian (Google Sheets / Excel) mengikut e-mel yang ditetapkan, dan cuci data bagi Wilayah (Y) atau Z terpilih.
                </p>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Panel 1: Sandaran Data ke Sheet & E-mel */}
                <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/70 via-white to-teal-50/60 p-5 space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">Sandaran Data ke Sheet (Excel / Google Sheets)</h4>
                      <p className="text-xs text-slate-500">Pilih e-mel sasaran serta skop Wilayah / Z</p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      E-mel Akaun Google Sheets / Penerima Sandaran
                    </label>
                    <input
                      type="email"
                      value={backupEmail}
                      onChange={(e) => setBackupEmail(e.target.value)}
                      placeholder="contoh@gmail.com"
                      className="w-full px-3 py-2 bg-white border border-emerald-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Alamat e-mel ini akan direkodkan dalam helaian Info_Sandaran dan digunakan sebagai penerima e-mel sandaran.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Wilayah (Y)
                      </label>
                      <select
                        value={backupProvId}
                        disabled={currentUser.level === 'Province'}
                        onChange={(e) => {
                          setBackupProvId(e.target.value);
                          setBackupDistId('ALL');
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100"
                      >
                        {currentUser.level !== 'Province' && (
                          <option value="ALL">Semua Wilayah (Pusat)</option>
                        )}
                        {(settings?.provinces || []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.id})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Z
                      </label>
                      <select
                        value={backupDistId}
                        onChange={(e) => setBackupDistId(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="ALL">Semua Z</option>
                        {backupDistrictOptions.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.id})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={backingUp}
                      onClick={() => void handleDownloadBackupExcel()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-semibold shadow-xs disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      {backingUp ? 'Menjana...' : 'Muat Turun Sandaran (.xlsx)'}
                    </button>

                    <button
                      type="button"
                      disabled={copyingSheet}
                      onClick={() => void handleCopyToGoogleSheets()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold disabled:opacity-50"
                    >
                      <Copy className="w-4 h-4" />
                      {copyingSheet ? 'Menyalin...' : 'Salin untuk Google Sheets'}
                    </button>

                    <a
                      href="https://docs.google.com/spreadsheets/create"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Buka Google Sheets
                    </a>

                    {backupEmail.trim() && (
                      <button
                        type="button"
                        disabled={preparingEmail}
                        onClick={() => void handleEmailSheet()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-semibold shadow-xs disabled:opacity-50"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        {preparingEmail ? 'Menyediakan...' : 'Hantar Jadual ke E-mel'}
                      </button>
                    )}

                    {backupEmail.trim() && (
                      <a
                        href={buildBackupMailtoHref()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        Hantar ke {backupEmail.trim()}
                      </a>
                    )}
                  </div>

                  {lastBackupBundle && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 space-y-1">
                      <div className="font-bold">Sandaran Terakhir: {lastBackupBundle.scopeLabel}</div>
                      <div className="font-mono tabular-nums">
                        Penduduk: {lastBackupBundle.population.length} · Kelompok: {lastBackupBundle.groups.length} · Kewangan: {lastBackupBundle.financeRecords.length}
                      </div>
                    </div>
                  )}
                </div>

                {/* Panel 2: Cuci / Padam Data Wilayah */}
                {(isCentral || isAdmin) && (
                  <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50/70 via-white to-amber-50/40 p-5 space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-600 to-red-700 text-white flex items-center justify-center shrink-0">
                        <ShieldAlert className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">Cuci / Padam Data Wilayah</h4>
                        <p className="text-xs text-slate-500">Pilih Wilayah (Y) atau Z serta kategori data untuk dibersihkan</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Wilayah (Y) untuk Dicuci
                        </label>
                        <select
                          value={clearProvId}
                          disabled={currentUser.level === 'Province'}
                          onChange={(e) => {
                            setClearProvId(e.target.value);
                            setClearDistId('ALL');
                          }}
                          className="w-full px-3 py-2 bg-white border border-rose-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-rose-500 disabled:bg-slate-100"
                        >
                          {currentUser.level !== 'Province' && (
                            <option value="ALL">Semua Wilayah (Pusat)</option>
                          )}
                          {(settings?.provinces || []).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.id})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Z untuk Dicuci
                        </label>
                        <select
                          value={clearDistId}
                          onChange={(e) => setClearDistId(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-rose-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-rose-500"
                        >
                          <option value="ALL">Semua Z</option>
                          {clearDistrictOptions.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} ({d.id})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="bg-white/90 border border-rose-100 rounded-xl p-3.5 space-y-2.5 text-xs">
                      <p className="font-bold text-slate-800">Pilih Data yang Hendak Dipadam:</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearPopulation}
                            onChange={(e) => setClearPopulation(e.target.checked)}
                            className="rounded border-slate-300 text-rose-600 h-4 w-4"
                          />
                          <span>Data Penduduk</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearGroups}
                            onChange={(e) => setClearGroups(e.target.checked)}
                            className="rounded border-slate-300 text-rose-600 h-4 w-4"
                          />
                          <span>Kelompok &amp; Ahli</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearFinance}
                            onChange={(e) => setClearFinance(e.target.checked)}
                            className="rounded border-slate-300 text-rose-600 h-4 w-4"
                          />
                          <span>Rekod Kewangan</span>
                        </label>
                        {isCentral && clearProvId === 'ALL' && clearDistId === 'ALL' && (
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={clearLogs}
                              onChange={(e) => setClearLogs(e.target.checked)}
                              className="rounded border-slate-300 text-rose-600 h-4 w-4"
                            />
                            <span>Log Aktiviti Sistem</span>
                          </label>
                        )}
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoBackupBeforeClear}
                        onChange={(e) => setAutoBackupBeforeClear(e.target.checked)}
                        className="rounded border-amber-400 text-amber-600 h-4 w-4 shrink-0"
                      />
                      <span className="font-medium">
                        Muat turun fail sandaran Excel (.xlsx) secara automatik sebelum memadam data
                      </span>
                    </label>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={openClearConfirmation}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-rose-600 to-red-700 hover:from-rose-700 hover:to-red-800 text-white text-xs font-semibold shadow-xs"
                      >
                        <Trash2 className="w-4 h-4" />
                        Cuci Data Terpilih
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================
          MODALS (User, Area, Role, Year, Type, Tugas, Confirm Delete)
          ======================================================================== */}

      {/* User Add/Edit Modal (Tidak memerlukan e-mel) */}
      {userModalOpen && (
        <ModalFrame
          title={userMode === 'add' ? 'Tambah Pengguna Baru' : `Sunting Pengguna (${uUsername})`}
          onClose={() => setUserModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSaveUser(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
              <input
                type="text"
                required
                readOnly={userMode === 'edit'}
                value={uUsername}
                onChange={(e) => setUUsername(e.target.value)}
                className={`w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono outline-none ${
                  userMode === 'edit' ? 'bg-slate-100 text-slate-500' : 'bg-white focus:ring-2 focus:ring-blue-500'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kata Laluan{' '}
                {userMode === 'edit' ? (
                  <span className="font-normal text-slate-400">(Kosongkan jika tidak ditukar)</span>
                ) : (
                  <span className="font-normal text-slate-400">(Minimum 6 aksara)</span>
                )}
              </label>
              <input
                type="password"
                required={userMode === 'add'}
                minLength={userMode === 'add' ? 6 : undefined}
                value={uPassword}
                onChange={(e) => setUPassword(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Penuh
              </label>
              <input
                type="text"
                required
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Peranan (Role)
                </label>
                <select
                  value={uRole}
                  onChange={(e) => {
                    const nextRole = e.target.value;
                    setURole(nextRole);
                    if (nextRole === 'Timbalan Admin') setULevel('Central');
                    setUPerms(getDefaultPermsForRole(nextRole));
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Peringkat Wilayah
                </label>
                <select
                  value={uLevel}
                  onChange={(e) => {
                    const next = e.target.value as AreaLevel;
                    setULevel(next);
                    if (!isCentral) setUAreaId(next === currentUser.level ? currentUser.areaId : '');
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {allowedLevelsForUser.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kod Wilayah (Area ID)
              </label>
              {isCentral ? (
                <>
              <input
                type="text"
                list="sm-area-id-suggestions"
                value={uAreaId}
                onChange={(e) => setUAreaId(e.target.value)}
                placeholder="Contohnya Y-01, Z-01, R-01 (Kosongkan jika Central)"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono outline-none focus:ring-2 focus:ring-blue-500"
              />
              <datalist id="sm-area-id-suggestions">
                {(settings?.provinces || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    Y · {p.name}
                  </option>
                ))}
                {(settings?.districts || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    Z · {d.name}
                  </option>
                ))}
                {(settings?.subDistricts || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    R · {s.name}
                  </option>
                ))}
                {(settings?.villages || []).map((v) => (
                  <option key={v.id} value={v.id}>
                    KP · {v.name}
                  </option>
                ))}
              </datalist>
                </>
              ) : (
                <select required value={uAreaId} onChange={(e) => setUAreaId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white">
                  <option value="">Pilih kawasan</option>
                  {scopeAreas.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.id})</option>)}
                </select>
              )}
            </div>

            <div className="border-t border-slate-100 pt-3">
              {isMainAdmin && uRole === 'Timbalan Admin' && (
                <label className="block mb-3 text-xs font-semibold text-slate-700">
                  PIN 4 digit {userMode === 'edit' && '(kosongkan jika tidak mahu menukar)'}
                  <input type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={uPin}
                    onChange={(e) => setUPin(e.target.value.replace(/\D/g, ''))}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                </label>
              )}
              <p className="text-xs font-semibold text-slate-800 mb-2">Hak Akses Menu Individu</p>
              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                {(
                  [
                    { key: 'population', label: 'Penduduk' },
                    { key: 'idcard', label: 'ID Card' },
                    { key: 'grouping', label: 'Kelompok' },
                    { key: 'finance', label: 'Kewangan' },
                    { key: 'ems', label: 'E-MS' },
                    { key: 'ebudget', label: 'E-Budget' },
                    { key: 'earea', label: 'E-Area' },
                    { key: 'staffcheck', label: 'Senarai Semak Kakitangan' },
                    { key: 'report', label: 'Laporan' },
                  ] as const
                ).map((item) => (
                  <label key={item.key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isMainAdmin && !menuAccess?.[item.key]}
                      checked={uPerms[item.key] && (isMainAdmin || Boolean(menuAccess?.[item.key]))}
                      onChange={(e) =>
                        setUPerms((p) => ({ ...p, [item.key]: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600 h-4 w-4"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <ModalActions
              saving={savingUser}
              onCancel={() => setUserModalOpen(false)}
              submitLabel="Simpan Pengguna"
            />
          </form>
        </ModalFrame>
      )}

      {/* Area Add/Edit Modal */}
      {areaModalOpen && (
        <ModalFrame
          title={areaMode === 'add' ? 'Tambah Kawasan Baru' : `Sunting Kawasan (${areaOldCode || areaOldId})`}
          onClose={() => setAreaModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSaveArea(e)} className="space-y-3.5">
            {areaMode === 'add' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jenis Wilayah
                </label>
                <select
                  value={areaType}
                  onChange={(e) => {
                    const nextType = e.target.value as AreaNodeType;
                    setAreaType(nextType);
                    setAreaParentId(getDefaultParentForType(nextType));
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {allowedAreaTypes.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {areaType !== 'Province' && settings && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kawasan Induk
                </label>
                <select
                  value={areaParentId}
                  onChange={(e) => setAreaParentId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {areaType === 'District' &&
                    settings.provinces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.id})
                      </option>
                    ))}
                  {areaType === 'SubDistrict' &&
                    settings.districts.map((d) => {
                      const prov = settings.provinces.find((p) => p.id === d.provId);
                      return (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.id}){prov ? ` · Y: ${prov.name} (${prov.id})` : ''}
                        </option>
                      );
                    })}
                  {areaType === 'Village' &&
                    settings.subDistricts.map((sd) => {
                      const dist = settings.districts.find((d) => d.id === sd.distId);
                      return (
                        <option key={sd.id} value={sd.id}>
                          {sd.name} ({getSubDistrictCode(sd.id, sd.distId)})
                          {dist ? ` · Z: ${dist.name} (${dist.id})` : ''}
                        </option>
                      );
                    })}
                </select>
              </div>
            )}

            {areaType === 'Village' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombor KP / RT / RW
                </label>
                <input
                  type="text"
                  required
                  value={areaNo}
                  onChange={(e) => setAreaNo(e.target.value)}
                  placeholder="Contohnya 01"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kod Wilayah</label>
              <input
                type="text"
                required
                value={areaId}
                onChange={(e) => setAreaId(e.target.value)}
                placeholder="Contohnya Y01, Z01, R01, KP01"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono outline-none focus:ring-2 focus:ring-blue-500"
              />
              {(areaType === 'SubDistrict' || areaType === 'Village') && areaId.trim() && (
                <p className="mt-1 text-[11px] text-slate-400 font-mono">
                  ID sistem:{' '}
                  {areaMode === 'edit' && areaId.trim() === areaOldCode
                    ? areaOldId
                    : `${areaParentId || (areaType === 'Village' ? settings?.subDistricts[0]?.id : settings?.districts[0]?.id) || ''}-${areaId.trim()}`}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Wilayah</label>
              <input
                type="text"
                required
                value={areaName}
                onChange={(e) => setAreaName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <ModalActions
              saving={savingArea}
              onCancel={() => setAreaModalOpen(false)}
              submitLabel="Simpan Kawasan"
            />
          </form>
        </ModalFrame>
      )}

      {/* Add Role Modal */}
      {newRoleModalOpen && (
        <ModalFrame title="Tambah Peranan Baru (Role)" onClose={() => setNewRoleModalOpen(false)}>
          <form onSubmit={handleAddRole} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Peranan
              </label>
              <input
                type="text"
                required
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="Contohnya Ketua R"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <ModalActions
              saving={false}
              onCancel={() => setNewRoleModalOpen(false)}
              submitLabel="Tambah"
            />
          </form>
        </ModalFrame>
      )}

      {/* Budget Year Add/Edit Modal */}
      {yearModalOpen && (
        <ModalFrame
          title={yearMode === 'add' ? 'Tambah Tahun Kewangan' : 'Sunting Tahun Kewangan'}
          onClose={() => setYearModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSaveYear(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tahun Kewangan
              </label>
              <input
                type="number"
                required
                value={yearValue}
                onChange={(e) => setYearValue(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={yearActive ? 'true' : 'false'}
                onChange={(e) => setYearActive(e.target.value === 'true')}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="true">Aktif</option>
                <option value="false">Ditutup</option>
              </select>
            </div>
            <ModalActions
              saving={savingYear}
              onCancel={() => setYearModalOpen(false)}
              submitLabel="Simpan Tahun"
            />
          </form>
        </ModalFrame>
      )}

      {/* Budget Type Add/Edit Modal */}
      {typeModalOpen && (
        <ModalFrame
          title={typeMode === 'add' ? 'Tambah Jenis Belanjawan' : `Sunting Jenis (${typeId})`}
          onClose={() => setTypeModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSaveType(e)} className="space-y-4">
            {typeMode === 'add' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kod (Pilihan)
                </label>
                <input
                  type="text"
                  value={typeId}
                  onChange={(e) => setTypeId(e.target.value)}
                  placeholder="Contohnya FT3 (Auto jana jika kosong)"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Jenis Belanjawan
              </label>
              <input
                type="text"
                required
                value={typeName}
                onChange={(e) => setTypeName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jumlah Lajur Input
              </label>
              <select
                value={String(typeCols)}
                onChange={(e) => setTypeCols(e.target.value === '2' ? 2 : 1)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="1">1 Lajur (Belanjawan Utama)</option>
                <option value="2">2 Lajur (Rahmat &amp; Dana / Utama &amp; Tambahan)</option>
              </select>
            </div>
            <ModalActions
              saving={savingType}
              onCancel={() => setTypeModalOpen(false)}
              submitLabel="Simpan Jenis"
            />
          </form>
        </ModalFrame>
      )}

      {/* Tugas Add/Edit Modal */}
      {tugasModalOpen && (
        <ModalFrame
          title={tugasMode === 'add' ? 'Tambah Tugas Kader' : 'Sunting Tugas Kader'}
          onClose={() => setTugasModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSaveTugas(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Tugas</label>
              <input
                type="text"
                required
                value={tugasName}
                onChange={(e) => setTugasName(e.target.value)}
                placeholder="Contohnya AJK"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nombor (Borang Excel)
              </label>
              <input
                type="text"
                value={tugasNumber}
                onChange={(e) => setTugasNumber(e.target.value)}
                placeholder="Contohnya 1"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <ModalActions
              saving={savingTugas}
              onCancel={() => setTugasModalOpen(false)}
              submitLabel="Simpan Tugas"
            />
          </form>
        </ModalFrame>
      )}

      {/* Confirm Delete Modals */}
      <ConfirmModal
        open={deleteUserTarget !== null}
        danger
        title={`Padam Pengguna ${deleteUserTarget}?`}
        message="Tindakan ini akan membuang akaun pengguna secara kekal."
        confirmLabel="Ya, Padam"
        loading={processingDelete}
        onConfirm={() => void handleConfirmDeleteUser()}
        onCancel={() => setDeleteUserTarget(null)}
      />

      <ConfirmModal
        open={deleteAreaTarget !== null}
        danger
        title={`Padam Kawasan ${deleteAreaTarget?.label}?`}
        message="Adakah anda pasti mahu memadam kawasan ini?"
        confirmLabel="Ya, Padam"
        loading={processingDelete}
        onConfirm={() => void handleConfirmDeleteArea()}
        onCancel={() => setDeleteAreaTarget(null)}
      />

      <ConfirmModal
        open={deleteYearTarget !== null}
        danger
        title={`Padam Tahun ${deleteYearTarget}?`}
        message="Adakah anda pasti mahu memadam tahun kewangan ini?"
        confirmLabel="Ya, Padam"
        loading={processingDelete}
        onConfirm={() => void handleConfirmDeleteYear()}
        onCancel={() => setDeleteYearTarget(null)}
      />

      <ConfirmModal
        open={deleteTypeTarget !== null}
        danger
        title={`Padam Jenis ${deleteTypeTarget?.name}?`}
        message="Adakah anda pasti mahu memadam jenis belanjawan ini?"
        confirmLabel="Ya, Padam"
        loading={processingDelete}
        onConfirm={() => void handleConfirmDeleteType()}
        onCancel={() => setDeleteTypeTarget(null)}
      />

      <ConfirmModal
        open={deleteTugasTarget !== null}
        danger
        title={`Padam Tugas ${deleteTugasTarget?.name}?`}
        message="Adakah anda pasti mahu memadam tugas Kader ini?"
        confirmLabel="Ya, Padam"
        loading={processingDelete}
        onConfirm={() => void handleConfirmDeleteTugas()}
        onCancel={() => setDeleteTugasTarget(null)}
      />

      <ConfirmModal
        open={confirmClearOpen}
        danger
        title="Sahkan Pembersihan Data Wilayah?"
        message={
          autoBackupBeforeClear
            ? 'Sistem akan memuat turun sandaran Excel (.xlsx) secara automatik sebelum memadam data bagi Wilayah/Z yang dipilih.'
            : 'Data yang dipilih akan dipadam secara kekal daripada pangkalan data dan tidak boleh dikembalikan.'
        }
        confirmLabel="Ya, Cuci Data"
        loading={clearingData}
        onConfirm={() => void handleConfirmClearData()}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}

// ============================================================================
// HELPER SUB-COMPONENTS (แสดงต้นไม้พื้นที่ และกรอบ Modal มาตรฐาน)
// ============================================================================

interface AreaTreeListProps {
  settings: SettingsData;
  userLevel: AreaLevel;
  onEdit: (type: AreaNodeType, id: string, name: string, parentId?: string, no?: string) => void;
  onDelete: (type: AreaNodeType, id: string, label: string) => void;
}

/**
 * แสดงผลโครงสร้างพื้นที่แบบ Nested Tree (Province -> District -> SubDistrict -> Village)
 */
/**
 * รหัส R ซ้ำกันได้ข้ามอำเภอ: id ภายในเก็บเป็น "<รหัสอำเภอ>-<รหัสR>" (ไม่ซ้ำกันทั้งระบบ)
 * ฟังก์ชันนี้ตัด prefix อำเภอออกเพื่อแสดงเฉพาะรหัส R ที่ผู้ใช้กรอก (ข้อมูลเก่าที่ไม่มี prefix แสดงตามเดิม)
 */
function getSubDistrictCode(id: string, distId: string): string {
  const prefix = `${distId}-`;
  return distId && id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

function AreaTreeList({ settings, userLevel, onEdit, onDelete }: AreaTreeListProps) {
  const renderVillages = (subDistId: string | null) =>
    settings.villages
      .filter((v) => !subDistId || v.subDistId === subDistId)
      .map((v) => (
        <AreaRow
          key={v.id}
          dotColor="bg-emerald-500"
          label={`KP ${v.no} ${v.name}`}
          code={v.id}
          onEdit={() => onEdit('Village', v.id, v.name, v.subDistId, v.no)}
          onDelete={() => onDelete('Village', v.id, `KP ${v.no} ${v.name}`)}
        />
      ));

  const renderSubDistricts = (distId: string | null) =>
    settings.subDistricts
      .filter((sd) => !distId || sd.distId === distId)
      .map((sd) => {
        const vNodes = renderVillages(sd.id);
        return (
          <AreaBranch
            key={sd.id}
            dotColor="bg-purple-500"
            label={`R ${sd.name}`}
            code={getSubDistrictCode(sd.id, sd.distId)}
            onEdit={() => onEdit('SubDistrict', sd.id, sd.name, sd.distId)}
            onDelete={() => onDelete('SubDistrict', sd.id, `R ${sd.name}`)}
          >
            {vNodes}
          </AreaBranch>
        );
      });

  const renderDistricts = (provId: string | null) =>
    settings.districts
      .filter((d) => !provId || d.provId === provId)
      .map((d) => {
        const sdNodes = renderSubDistricts(d.id);
        return (
          <AreaBranch
            key={d.id}
            dotColor="bg-indigo-500"
            label={`Z ${d.name}`}
            code={d.id}
            onEdit={() => onEdit('District', d.id, d.name, d.provId)}
            onDelete={() => onDelete('District', d.id, `Z ${d.name}`)}
          >
            {sdNodes}
          </AreaBranch>
        );
      });

  if (userLevel === 'Central') {
    const provIds = new Set(settings.provinces.map((p) => p.id));
    const unlinkedDists = settings.districts.filter((d) => !d.provId || !provIds.has(d.provId));

    return (
      <div className="space-y-2">
        {settings.provinces.map((p) => (
          <AreaBranch
            key={p.id}
            dotColor="bg-blue-500"
            label={`Y ${p.name}`}
            code={p.id}
            onEdit={() => onEdit('Province', p.id, p.name)}
            onDelete={() => onDelete('Province', p.id, `Y ${p.name}`)}
          >
            {renderDistricts(p.id)}
          </AreaBranch>
        ))}

        {unlinkedDists.length > 0 && (
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <p className="text-xs font-semibold text-slate-500">Z tanpa pautan Y</p>
            {unlinkedDists.map((d) => (
              <AreaBranch
                key={d.id}
                dotColor="bg-indigo-500"
                label={`Z ${d.name}`}
                code={d.id}
                onEdit={() => onEdit('District', d.id, d.name, d.provId)}
                onDelete={() => onDelete('District', d.id, `Z ${d.name}`)}
              >
                {renderSubDistricts(d.id)}
              </AreaBranch>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (userLevel === 'Province') {
    return <div className="space-y-2">{renderDistricts(null)}</div>;
  }

  if (userLevel === 'District' || userLevel === 'SubDistrict') {
    return <div className="space-y-2">{renderSubDistricts(null)}</div>;
  }

  return <div className="space-y-2">{renderVillages(null)}</div>;
}

function AreaRow({
  dotColor,
  label,
  code,
  onEdit,
  onDelete,
}: {
  dotColor: string;
  label: string;
  code: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center justify-between p-2.5 bg-white border border-slate-200 rounded-lg text-xs">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
        <span className="font-semibold text-slate-900 truncate">{label}</span>
        <span className="text-slate-400 font-mono">· {code}</span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onEdit}
          className="p-1 text-amber-600 hover:bg-amber-50 rounded"
          title="Sunting"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="p-1 text-red-600 hover:bg-red-50 rounded"
          title="Padam"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function AreaBranch({
  dotColor,
  label,
  code,
  onEdit,
  onDelete,
  children,
}: {
  dotColor: string;
  label: string;
  code: string;
  onEdit: () => void;
  onDelete: () => void;
  children: React.ReactNode[];
}) {
  const [expanded, setExpanded] = useState(false);
  const hasChildren = children && children.length > 0;

  if (!hasChildren) {
    return (
      <AreaRow
        dotColor={dotColor}
        label={label}
        code={code}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between p-2.5 bg-white border border-slate-200 hover:border-slate-300 rounded-lg text-xs transition-colors">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="flex items-center gap-2 flex-1 min-w-0 text-left"
        >
          <ChevronRight
            className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
              expanded ? 'rotate-90' : ''
            }`}
          />
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
          <span className="font-bold text-slate-900 truncate">{label}</span>
          <span className="text-slate-400 font-mono">· {code}</span>
        </button>
        <div className="flex items-center gap-1 shrink-0 ml-2">
          <button
            type="button"
            onClick={onEdit}
            className="p-1 text-amber-600 hover:bg-amber-50 rounded"
            title="Sunting"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="p-1 text-red-600 hover:bg-red-50 rounded"
            title="Padam"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="pl-5 ml-3 border-l border-slate-200 space-y-1.5">{children}</div>
      )}
    </div>
  );
}

function ModalFrame({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

function ModalActions({
  saving,
  onCancel,
  submitLabel,
}: {
  saving: boolean;
  onCancel: () => void;
  submitLabel: string;
}) {
  return (
    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
      <button
        type="button"
        onClick={onCancel}
        className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
      >
        Batal
      </button>
      <button
        type="submit"
        disabled={saving}
        className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
      >
        {saving ? 'Menyimpan...' : submitLabel}
      </button>
    </div>
  );
}
