/**
 * ============================================================================
 * src/components/FinanceView.tsx — ระบบบันทึกข้อมูลการเงินรายเดือน (Kewangan)
 * ============================================================================
 * แปลงมาจาก Finance.html โดยแก้ไขบั๊กสำคัญจากโค้ด GAS เดิม:
 * 1. แก้บั๊ก setupFinanceUI ที่ค้นหา `#financeContent h2` แต่หัวข้อจริงเป็น `<h4>` ทำให้ปุ่มตั้งค่าไม่แสดงสำหรับ Central
 * 2. แก้บั๊ก closeFinanceSettingsModal ที่เรียก `loadFinanceTypes()` ซึ่งไม่มีอยู่จริงในสคริปต์เดิม
 * 3. แก้บั๊กการเลือกเดือนปัจจุบันอัตโนมัติ (เดิมเทียบชื่อเดือนภาษาไทยกับค่า `"01"-"12"` ทำให้ไม่เคยตรงกัน)
 * 4. ใช้ React State สำหรับตารางแก้ไขราย R, บันทึกรายแถว, บันทึกทั้งหมด (Batch Save) ผ่าน ConfirmModal
 * 5. Modal ตั้งค่าปีงบประมาณและประเภทการเงินแบบครบวงจรสำหรับผู้ใช้ระดับ Central (รวมแก้ไข status isActive)
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CircleDollarSign,
  Pencil,
  Plus,
  Save,
  Settings,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  fetchFinanceRecords,
  fetchFinanceTypes,
  fetchFinanceYears,
  fetchSettingsData,
  saveFinanceRecords,
  saveFinanceType,
  saveFinanceYear,
} from '../services/api';
import type {
  FinanceType,
  FinanceYear,
  SettingsData,
  SubDistrictItem,
  UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface FinanceViewProps {
  currentUser: UserProfile;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const MONTH_OPTIONS = [
  { value: '01', label: '01 — Januari' },
  { value: '02', label: '02 — Februari' },
  { value: '03', label: '03 — Mac' },
  { value: '04', label: '04 — April' },
  { value: '05', label: '05 — Mei' },
  { value: '06', label: '06 — Jun' },
  { value: '07', label: '07 — Julai' },
  { value: '08', label: '08 — Ogos' },
  { value: '09', label: '09 — September' },
  { value: '10', label: '10 — Oktober' },
  { value: '11', label: '11 — November' },
  { value: '12', label: '12 — Disember' },
];

/**
 * แปลงตัวเลขให้อยู่ในรูปแบบทศนิยม 2 ตำแหน่งแบบ Tabular
 */
function formatAmount(val: number): string {
  return val.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * หน้าจอบันทึกและตั้งค่าข้อมูลการเงินรายเดือนแยกตาม Mukim (R)
 */
export function FinanceView({ currentUser, onNotify }: FinanceViewProps) {
  const isCentral = currentUser.level === 'Central';

  // ข้อมูลอ้างอิง (พื้นที่, ปีงบประมาณ, ประเภทการเงิน)
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [years, setYears] = useState<FinanceYear[]>([]);
  const [types, setTypes] = useState<FinanceType[]>([]);

  // ตัวกรองปัจจุบัน (แก้ไขบั๊ก: auto-select เดือนปัจจุบันเป็นรูปแบบ "01".."12")
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    String(new Date().getMonth() + 1).padStart(2, '0'),
  );
  const [selectedType, setSelectedType] = useState<string>('');

  // ค่าที่กรอกในแต่ละแถว key = ชื่อ Mukim (R)
  const [rowValues, setRowValues] = useState<Record<string, { val1: string; val2: string }>>({});
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingRows, setLoadingRows] = useState(false);
  const [savingSub, setSavingSub] = useState<string | null>(null);
  const [savedSub, setSavedSub] = useState<string | null>(null);

  // ยืนยันการบันทึกทั้งหมด
  const [confirmSaveAll, setConfirmSaveAll] = useState(false);
  const [savingAll, setSavingAll] = useState(false);

  // Modal ตั้งค่าปีงบประมาณ & ประเภทการเงิน (เฉพาะ Central)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [newYearInput, setNewYearInput] = useState('');
  const [editingYear, setEditingYear] = useState<FinanceYear | null>(null);
  const [editYearValue, setEditYearValue] = useState('');
  const [editYearActive, setEditYearActive] = useState(true);
  const [deleteYearTarget, setDeleteYearTarget] = useState<number | null>(null);

  const [newTypeId, setNewTypeId] = useState('');
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeCols, setNewTypeCols] = useState<'1' | '2'>('1');
  const [editingType, setEditingType] = useState<FinanceType | null>(null);
  const [editTypeName, setEditTypeName] = useState('');
  const [editTypeCols, setEditTypeCols] = useState<'1' | '2'>('1');
  const [deleteTypeTarget, setDeleteTypeTarget] = useState<FinanceType | null>(null);
  const [processingModalAction, setProcessingModalAction] = useState(false);

  /**
   * โหลดข้อมูลตั้งค่าพื้นที่ ปีงบประมาณ และประเภทการเงินทั้งหมดจาก Backend
   */
  async function loadMetadata(preserveSelection = false) {
    if (!preserveSelection) setLoadingInit(true);
    try {
      const [sData, yList, tList] = await Promise.all([
        fetchSettingsData(),
        fetchFinanceYears(),
        fetchFinanceTypes(),
      ]);
      setSettings(sData);
      setYears(yList);
      setTypes(tList);

      // เลือกปีเริ่มต้น (ปีปัจจุบันแบบ พ.ศ. หรือปีที่ Active ล่าสุด)
      setSelectedYear((prev) => {
        if (preserveSelection && prev && yList.some((y) => String(y.year) === prev)) return prev;
        const curThYear = new Date().getFullYear() + 543;
        const matchCur = yList.find((y) => y.year === curThYear);
        const matchActive = yList.find((y) => y.isActive);
        if (matchCur) return String(matchCur.year);
        if (matchActive) return String(matchActive.year);
        return yList.length > 0 ? String(yList[0].year) : String(curThYear);
      });

      // เลือกประเภทการเงินเริ่มต้น
      setSelectedType((prev) => {
        if (preserveSelection && prev && tList.some((t) => t.name === prev)) return prev;
        return tList.length > 0 ? tList[0].name : '';
      });
    } catch (err) {
      onNotify(
        'error',
        'Gagal Memuatkan Data Kewangan',
        err instanceof Error ? err.message : 'Sila cuba lagi',
      );
    } finally {
      setLoadingInit(false);
    }
  }

  useEffect(() => {
    void loadMetadata(false);
  }, []);

  /**
   * กรองรายชื่อตำบล/Mukim (R) ตามสิทธิ์ระดับพื้นที่ของผู้ใช้
   */
  const visibleSubdistricts: SubDistrictItem[] = useMemo(() => {
    const allSubs = settings?.subDistricts || [];
    if (currentUser.level === 'Central') return allSubs;
    if (currentUser.level === 'Province') {
      const distIds = new Set(
        (settings?.districts || [])
          .filter((d) => d.provId === currentUser.areaId)
          .map((d) => d.id),
      );
      return allSubs.filter((s) => distIds.has(s.distId));
    }
    if (currentUser.level === 'District') {
      return allSubs.filter((s) => s.distId === currentUser.areaId);
    }
    if (currentUser.level === 'SubDistrict') {
      return allSubs.filter((s) => s.id === currentUser.areaId);
    }
    return allSubs;
  }, [settings, currentUser.level, currentUser.areaId]);

  /**
   * ตรวจสอบประเภทการเงินที่เลือกอยู่ว่ามีกี่คอลัมน์ (1 หรือ 2) และกำหนดหัวตาราง
   */
  const activeTypeObj = useMemo(
    () => types.find((t) => t.name === selectedType) || null,
    [types, selectedType],
  );
  const isTwoCols = activeTypeObj?.colsCount === 2;
  const col1Label =
    selectedType === 'Rahmat/Dana'
      ? 'Rahmat'
      : isTwoCols
        ? 'Jumlah Wang Utama'
        : 'Jumlah Wang Keseluruhan';
  const col2Label = selectedType === 'Rahmat/Dana' ? 'Dana' : 'Jumlah Tambahan';

  /**
   * โหลดตัวเลขที่เคยบันทึกไว้เมื่อเปลี่ยน ปี, เดือน, หรือ ประเภท
   */
  async function loadRecords() {
    if (!selectedYear || !selectedMonth || !selectedType) return;
    setLoadingRows(true);
    try {
      const saved = await fetchFinanceRecords(selectedYear, selectedMonth, selectedType);
      const nextValues: Record<string, { val1: string; val2: string }> = {};
      for (const s of visibleSubdistricts) {
        const rec = saved[s.name];
        nextValues[s.name] = {
          val1: rec && rec.val1 !== undefined ? String(rec.val1) : '',
          val2: rec && rec.val2 !== undefined ? String(rec.val2) : '',
        };
      }
      setRowValues(nextValues);
    } catch (err) {
      onNotify(
        'error',
        'Gagal Mengambil Rekod',
        err instanceof Error ? err.message : 'Sila cuba lagi',
      );
    } finally {
      setLoadingRows(false);
    }
  }

  useEffect(() => {
    if (!loadingInit && selectedYear && selectedMonth && selectedType) {
      void loadRecords();
    }
  }, [loadingInit, selectedYear, selectedMonth, selectedType, visibleSubdistricts.length]);

  /**
   * อัปเดตค่าตัวเลขใน State เมื่อผู้ใช้พิมพ์ในช่องกรอก
   */
  function handleCellChange(subName: string, field: 'val1' | 'val2', value: string) {
    setRowValues((prev) => ({
      ...prev,
      [subName]: {
        val1: field === 'val1' ? value : prev[subName]?.val1 ?? '',
        val2: field === 'val2' ? value : prev[subName]?.val2 ?? '',
      },
    }));
  }

  /**
   * บันทึกข้อมูลการเงินเฉพาะแถวที่เลือก
   */
  async function handleSaveSingleRow(subName: string) {
    if (!selectedYear || !selectedMonth || !selectedType) return;
    const row = rowValues[subName] || { val1: '0', val2: '0' };
    setSavingSub(subName);
    try {
      await saveFinanceRecords([
        {
          year: selectedYear,
          month: selectedMonth,
          type: selectedType,
          subdistrict: subName,
          val1: Number(row.val1) || 0,
          val2: isTwoCols ? Number(row.val2) || 0 : 0,
        },
      ]);
      setSavedSub(subName);
      onNotify('success', 'Rekod Disimpan', `Kewangan mukim ${subName} berjaya dikemas kini`);
      setTimeout(() => {
        setSavedSub((curr) => (curr === subName ? null : curr));
      }, 2000);
    } catch (err) {
      onNotify('error', 'Gagal Menyimpan', err instanceof Error ? err.message : 'Ralat pelayan');
    } finally {
      setSavingSub(null);
    }
  }

  /**
   * บันทึกข้อมูลการเงินทุกแถวในตารางพร้อมกัน (Batch Save)
   */
  async function handleConfirmSaveAll() {
    if (!selectedYear || !selectedMonth || !selectedType || visibleSubdistricts.length === 0) return;
    setSavingAll(true);
    try {
      const items = visibleSubdistricts.map((s) => {
        const row = rowValues[s.name] || { val1: '0', val2: '0' };
        return {
          year: selectedYear,
          month: selectedMonth,
          type: selectedType,
          subdistrict: s.name,
          val1: Number(row.val1) || 0,
          val2: isTwoCols ? Number(row.val2) || 0 : 0,
        };
      });
      const res = await saveFinanceRecords(items);
      setConfirmSaveAll(false);
      onNotify('success', 'Berjaya', res.message || 'Semua rekod berjaya disimpan');
      await loadRecords();
    } catch (err) {
      onNotify('error', 'Gagal Menyimpan Semua', err instanceof Error ? err.message : 'Ralat pelayan');
    } finally {
      setSavingAll(false);
    }
  }

  /**
   * คำนวณยอดรวมทั้งหมดในตารางปัจจุบันสำหรับสรุปท้ายตาราง
   */
  const tableTotals = useMemo(() => {
    let sum1 = 0;
    let sum2 = 0;
    for (const s of visibleSubdistricts) {
      const r = rowValues[s.name];
      sum1 += Number(r?.val1) || 0;
      sum2 += isTwoCols ? Number(r?.val2) || 0 : 0;
    }
    return { sum1, sum2, grand: sum1 + sum2 };
  }, [visibleSubdistricts, rowValues, isTwoCols]);

  // ============================================================================
  // ฟังก์ชันจัดการ Modal ตั้งค่าปีงบประมาณและประเภทการเงิน (Central เท่านั้น)
  // ============================================================================

  async function handleAddYear(e: FormEvent) {
    e.preventDefault();
    const yNum = Number(newYearInput);
    if (!yNum || Number.isNaN(yNum)) {
      onNotify('error', 'Tahun Tidak Sah', 'Sila masukkan nombor tahun yang sah');
      return;
    }
    setProcessingModalAction(true);
    try {
      const res = await saveFinanceYear({ action: 'add', year: yNum, isActive: true });
      onNotify('success', 'Berjaya', res.message);
      setNewYearInput('');
      await loadMetadata(true);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menambah tahun');
    } finally {
      setProcessingModalAction(false);
    }
  }

  async function handleSaveEditYear(e: FormEvent) {
    e.preventDefault();
    if (!editingYear) return;
    const newY = Number(editYearValue);
    if (!newY || Number.isNaN(newY)) {
      onNotify('error', 'Tahun Tidak Sah', 'Sila masukkan nombor tahun yang sah');
      return;
    }
    setProcessingModalAction(true);
    try {
      const res = await saveFinanceYear({
        action: 'edit',
        year: newY,
        oldYear: editingYear.year,
        isActive: editYearActive,
      });
      onNotify('success', 'Berjaya', res.message);
      setEditingYear(null);
      await loadMetadata(true);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat mengemas kini tahun');
    } finally {
      setProcessingModalAction(false);
    }
  }

  async function handleConfirmDeleteYear() {
    if (deleteYearTarget === null) return;
    setProcessingModalAction(true);
    try {
      const res = await saveFinanceYear({ action: 'delete', year: deleteYearTarget });
      onNotify('success', 'Dipadam', res.message);
      setDeleteYearTarget(null);
      await loadMetadata(true);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam tahun');
    } finally {
      setProcessingModalAction(false);
    }
  }

  async function handleAddType(e: FormEvent) {
    e.preventDefault();
    if (!newTypeId.trim() || !newTypeName.trim()) {
      onNotify('error', 'Maklumat Tidak Lengkap', 'Sila isi kod dan nama jenis kewangan');
      return;
    }
    setProcessingModalAction(true);
    try {
      const res = await saveFinanceType({
        action: 'add',
        id: newTypeId.trim(),
        name: newTypeName.trim(),
        colsCount: Number(newTypeCols),
      });
      onNotify('success', 'Berjaya', res.message);
      setNewTypeId('');
      setNewTypeName('');
      setNewTypeCols('1');
      await loadMetadata(true);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menambah jenis');
    } finally {
      setProcessingModalAction(false);
    }
  }

  async function handleSaveEditType(e: FormEvent) {
    e.preventDefault();
    if (!editingType || !editTypeName.trim()) return;
    setProcessingModalAction(true);
    try {
      const res = await saveFinanceType({
        action: 'edit',
        id: editingType.id,
        name: editTypeName.trim(),
        colsCount: Number(editTypeCols),
      });
      onNotify('success', 'Berjaya', res.message);
      setEditingType(null);
      await loadMetadata(true);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menyunting jenis');
    } finally {
      setProcessingModalAction(false);
    }
  }

  async function handleConfirmDeleteType() {
    if (!deleteTypeTarget) return;
    setProcessingModalAction(true);
    try {
      const res = await saveFinanceType({ action: 'delete', id: deleteTypeTarget.id });
      onNotify('success', 'Dipadam', res.message);
      setDeleteTypeTarget(null);
      await loadMetadata(true);
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam jenis');
    } finally {
      setProcessingModalAction(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-emerald-200/70 shadow-sm p-6 space-y-6">
        {/* ส่วนหัวและปุ่มคำสั่งหลัก (แก้ไขบั๊กปุ่ม Tetapkan สำหรับ Central ให้แสดงผลถูกต้อง) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-emerald-100 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-xl shadow-md shadow-emerald-500/20 shrink-0">
              <CircleDollarSign className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Simpan Data Kewangan</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Rekod kutipan dan belanjawan bulanan mengikut Mukim (R)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isCentral && (
              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Settings className="w-4 h-4" />
                Tetapkan Tahun &amp; Jenis
              </button>
            )}
            <button
              type="button"
              disabled={loadingInit || loadingRows || visibleSubdistricts.length === 0 || !selectedType}
              onClick={() => setConfirmSaveAll(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-600/20 disabled:opacity-50 rounded-lg transition-all whitespace-nowrap"
            >
              <UploadCloud className="w-4 h-4" />
              Simpan Semua
            </button>
          </div>
        </div>

        {/* ตัวกรอง ปี / เดือน / ประเภทการเงิน */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-gradient-to-r from-emerald-50/70 via-teal-50/40 to-blue-50/50 p-4 rounded-xl border border-emerald-200/70">
          <div>
            <label htmlFor="fin-year" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tahun Kewangan
            </label>
            <select
              id="fin-year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none font-mono tabular-nums"
            >
              {years.length === 0 ? (
                <option value={selectedYear}>{selectedYear || 'Memuatkan...'}</option>
              ) : (
                years.map((y) => (
                  <option key={y.year} value={String(y.year)}>
                    {y.year} {!y.isActive ? '(Tutup)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="fin-month" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Bulan
            </label>
            <select
              id="fin-month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="fin-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Jenis Kewangan
            </label>
            <select
              id="fin-type"
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:ring-2 focus:ring-emerald-500 outline-none"
            >
              {types.length === 0 ? (
                <option value="">-- Tiada Jenis Ditetapkan --</option>
              ) : (
                types.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name} ({t.colsCount} Lajur)
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* ตารางกรอกตัวเลขการเงินราย Mukim (R) */}
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider w-14">
                  #
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider">
                  Mukim (R)
                </th>
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider w-48">
                  {col1Label}
                </th>
                {isTwoCols && (
                  <>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider w-48">
                      {col2Label}
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider w-44">
                      Jumlah Keseluruhan
                    </th>
                  </>
                )}
                <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider w-28">
                  Simpan
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-slate-200 text-sm">
              {loadingInit || loadingRows ? (
                <tr>
                  <td colSpan={isTwoCols ? 6 : 4} className="px-4 py-10 text-center text-slate-500">
                    Sedang memuatkan rekod kewangan...
                  </td>
                </tr>
              ) : visibleSubdistricts.length === 0 ? (
                <tr>
                  <td colSpan={isTwoCols ? 6 : 4} className="px-4 py-10 text-center text-slate-500">
                    Tiada data Mukim (R) dalam skop kawasan anda.
                  </td>
                </tr>
              ) : (
                visibleSubdistricts.map((sub, idx) => {
                  const vals = rowValues[sub.name] || { val1: '', val2: '' };
                  const num1 = Number(vals.val1) || 0;
                  const num2 = Number(vals.val2) || 0;
                  const rowSum = num1 + num2;
                  const isRowSaving = savingSub === sub.name;
                  const isRowSaved = savedSub === sub.name;

                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3 text-slate-500 font-mono tabular-nums">{idx + 1}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {sub.name}
                        <span className="ml-2 text-xs text-slate-400 font-mono">{sub.id}</span>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={vals.val1}
                          onChange={(e) => handleCellChange(sub.name, 'val1', e.target.value)}
                          placeholder="0"
                          className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-right font-mono tabular-nums font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </td>
                      {isTwoCols && (
                        <>
                          <td className="px-4 py-3">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={vals.val2}
                              onChange={(e) => handleCellChange(sub.name, 'val2', e.target.value)}
                              placeholder="0"
                              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-right font-mono tabular-nums font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                            />
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                            {formatAmount(rowSum)}
                          </td>
                        </>
                      )}
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          disabled={isRowSaving}
                          onClick={() => void handleSaveSingleRow(sub.name)}
                          title={`Simpan ${sub.name}`}
                          className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                            isRowSaved
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                          } disabled:opacity-50`}
                        >
                          {isRowSaved ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Disimpan
                            </>
                          ) : (
                            <>
                              <Save className="w-3.5 h-3.5" /> {isRowSaving ? '...' : 'Simpan'}
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {visibleSubdistricts.length > 0 && !loadingRows && (
              <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-sm">
                <tr>
                  <td colSpan={2} className="px-4 py-3 text-slate-700">
                    Jumlah Keseluruhan ({visibleSubdistricts.length} Mukim)
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                    {formatAmount(tableTotals.sum1)}
                  </td>
                  {isTwoCols && (
                    <>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                        {formatAmount(tableTotals.sum2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {formatAmount(tableTotals.grand)}
                      </td>
                    </>
                  )}
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Modal ยืนยันการบันทึกทั้งหมด */}
      <ConfirmModal
        open={confirmSaveAll}
        title="Simpan Semua Rekod Kewangan?"
        message={`Adakah anda pasti mahu menyimpan belanjawan bagi kesemua ${visibleSubdistricts.length} mukim (Tahun ${selectedYear}, Bulan ${selectedMonth})?`}
        confirmLabel="Ya, Simpan Semua"
        loading={savingAll}
        onConfirm={() => void handleConfirmSaveAll()}
        onCancel={() => setConfirmSaveAll(false)}
      />

      {/* Modal ตั้งค่าปีงบประมาณและประเภทการเงิน (เฉพาะ Central) */}
      {settingsModalOpen && isCentral && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">
                  Tetapkan Tahun Kewangan &amp; Jenis Kewangan
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSettingsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {/* ส่วนที่ 1: จัดการปีงบประมาณ */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-900">Urus Tahun Kewangan</h4>
                <form onSubmit={(e) => void handleAddYear(e)} className="flex gap-2">
                  <input
                    type="number"
                    value={newYearInput}
                    onChange={(e) => setNewYearInput(e.target.value)}
                    placeholder="Contohnya 2569"
                    className="flex-1 px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-emerald-500 font-mono tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={processingModalAction}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Tahun
                  </button>
                </form>

                {/* ฟอร์มแก้ไขปี (เมื่อเลือกกด Edit ปีใดปีหนึ่ง) */}
                {editingYear && (
                  <form
                    onSubmit={(e) => void handleSaveEditYear(e)}
                    className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg flex flex-wrap items-center gap-3"
                  >
                    <span className="text-xs font-semibold text-amber-900">
                      Sunting Tahun {editingYear.year}:
                    </span>
                    <input
                      type="number"
                      value={editYearValue}
                      onChange={(e) => setEditYearValue(e.target.value)}
                      className="w-28 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-xs font-mono tabular-nums outline-none"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={editYearActive}
                        onChange={(e) => setEditYearActive(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      Aktif
                    </label>
                    <div className="flex gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => setEditingYear(null)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={processingModalAction}
                        className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md"
                      >
                        Simpan
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex flex-wrap gap-2">
                  {years.length === 0 ? (
                    <p className="text-xs text-slate-500">Tiada data tahun kewangan.</p>
                  ) : (
                    years.map((y) => (
                      <div
                        key={y.year}
                        className="inline-flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
                      >
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          {y.year}
                        </span>
                        <span className={y.isActive ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          · {y.isActive ? 'Aktif' : 'Tutup'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingYear(y);
                            setEditYearValue(String(y.year));
                            setEditYearActive(y.isActive);
                          }}
                          className="text-slate-500 hover:text-blue-600 p-0.5"
                          title="Sunting Tahun"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteYearTarget(y.year)}
                          className="text-slate-400 hover:text-red-600 p-0.5"
                          title="Padam Tahun"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <hr className="border-slate-100" />

              {/* ส่วนที่ 2: จัดการประเภทการเงิน */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-900">Urus Jenis Kewangan</h4>
                <form
                  onSubmit={(e) => void handleAddType(e)}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2"
                >
                  <input
                    type="text"
                    value={newTypeId}
                    onChange={(e) => setNewTypeId(e.target.value)}
                    placeholder="Kod (cth. FT3)"
                    className="px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                  <input
                    type="text"
                    value={newTypeName}
                    onChange={(e) => setNewTypeName(e.target.value)}
                    placeholder="Nama Jenis Kewangan"
                    className="sm:col-span-2 px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <select
                    value={newTypeCols}
                    onChange={(e) => setNewTypeCols(e.target.value === '2' ? '2' : '1')}
                    className="px-3 py-2 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                  >
                    <option value="1">1 Lajur</option>
                    <option value="2">2 Lajur</option>
                  </select>
                  <button
                    type="submit"
                    disabled={processingModalAction}
                    className="sm:col-span-4 inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Jenis Kewangan Baru
                  </button>
                </form>

                {editingType && (
                  <form
                    onSubmit={(e) => void handleSaveEditType(e)}
                    className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg grid grid-cols-1 sm:grid-cols-4 gap-2 items-center"
                  >
                    <div className="text-xs font-mono font-semibold text-blue-900">
                      Sunting {editingType.id}
                    </div>
                    <input
                      type="text"
                      value={editTypeName}
                      onChange={(e) => setEditTypeName(e.target.value)}
                      className="sm:col-span-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-xs outline-none"
                    />
                    <select
                      value={editTypeCols}
                      onChange={(e) => setEditTypeCols(e.target.value === '2' ? '2' : '1')}
                      className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-xs outline-none"
                    >
                      <option value="1">1 Lajur</option>
                      <option value="2">2 Lajur</option>
                    </select>
                    <div className="sm:col-span-4 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingType(null)}
                        className="px-3 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={processingModalAction}
                        className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md"
                      >
                        Simpan Perubahan
                      </button>
                    </div>
                  </form>
                )}

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 text-left font-semibold uppercase">Kod</th>
                        <th className="px-3 py-2 text-left font-semibold uppercase">Nama Jenis</th>
                        <th className="px-3 py-2 text-center font-semibold uppercase">Format</th>
                        <th className="px-3 py-2 text-center font-semibold uppercase w-24">Tindakan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {types.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                            Tiada jenis kewangan.
                          </td>
                        </tr>
                      ) : (
                        types.map((t) => (
                          <tr key={t.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono text-slate-600">{t.id}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">{t.name}</td>
                            <td className="px-3 py-2 text-center text-slate-600">
                              {t.colsCount} Lajur
                            </td>
                            <td className="px-3 py-2 text-center">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingType(t);
                                    setEditTypeName(t.name);
                                    setEditTypeCols(t.colsCount === 2 ? '2' : '1');
                                  }}
                                  className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                                  title="Sunting"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTypeTarget(t)}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  title="Padam"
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
            </div>
          </div>
        </div>
      )}

      {/* ยืนยันการลบปีงบประมาณ */}
      <ConfirmModal
        open={deleteYearTarget !== null}
        danger
        title={`Padam Tahun ${deleteYearTarget}?`}
        message="Adakah anda pasti mahu memadam tahun kewangan ini? Tindakan ini tidak boleh dibatalkan."
        confirmLabel="Ya, Padam"
        loading={processingModalAction}
        onConfirm={() => void handleConfirmDeleteYear()}
        onCancel={() => setDeleteYearTarget(null)}
      />

      {/* ยืนยันการลบประเภทการเงิน */}
      <ConfirmModal
        open={deleteTypeTarget !== null}
        danger
        title={`Padam Jenis ${deleteTypeTarget?.name}?`}
        message="Adakah anda pasti mahu memadam jenis kewangan ini?"
        confirmLabel="Ya, Padam"
        loading={processingModalAction}
        onConfirm={() => void handleConfirmDeleteType()}
        onCancel={() => setDeleteTypeTarget(null)}
      />
    </div>
  );
}
