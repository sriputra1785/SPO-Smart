/**
 * ============================================================================
 * src/components/ReportView.tsx — หน้ารายงานสรุปสถิติและส่งออกเอกสาร (Laporan)
 * ============================================================================
 * แปลงมาจาก Report.html โดยแก้ไขปัญหาจากโค้ด GAS เดิม:
 * 1. ส่งออก Excel สรุป 3 ชีทโดยตรงจาก State (แก้บั๊ก parseInt ได้ค่า NaN)
 * 2. ส่งออก Excel ฟอร์ม "Borang Kader Organisasi" พร้อมตัวเลือกช่วงเวลารายปี / รายเดือนใน React Modal
 * 3. ส่งออกภาพ JPG ด้วย `html-to-image` แทน `html2canvas` เพื่อรองรับสี Tailwind CSS v4 (`oklch`)
 * 4. ส่งออก PDF ผ่าน `@media print` (`window.print()`) ที่ซ่อนปุ่มควบคุม (`.no-print`) อัตโนมัติ
 */

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BarChart3,
  CircleDollarSign,
  ClipboardList,
  FileSpreadsheet,
  FolderKanban,
  Image as ImageIcon,
  LayoutGrid,
  Printer,
  RefreshCw,
  TableProperties,
  Users,
  X,
} from 'lucide-react';
import {
  fetchFinanceReport,
  fetchKaderReport,
  fetchMeetings,
  fetchMeetingMeta,
  fetchPopGroups,
  fetchPopulationList,
  fetchSettingsData,
} from '../services/api';
import type {
  AreaLevel,
  FinanceReportRow,
  MeetingRecord,
  MeetingType,
  PopGroup,
  PopulationRecord,
  SettingsData,
  UserProfile,
} from '../types';
import {
  exportKaderToExcel,
  exportReportToJPG,
  exportSummaryToExcel,
  type ReportData,
  type ReportSection,
} from '../utils/exportUtils';
import { ReportDocument } from './ReportDocument';

interface ReportViewProps {
  currentUser: UserProfile;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

type FocusSection = 'all' | 'pop' | 'group' | 'fin' | 'ems';

const LEVEL_ORDER: AreaLevel[] = ['Central', 'Province', 'District', 'SubDistrict', 'Village'];

const LEVEL_LABELS: Record<AreaLevel, string> = {
  Central: 'Pusat (Central)',
  Province: 'Peringkat Y (Province)',
  District: 'Peringkat Z (District)',
  SubDistrict: 'Peringkat R (SubDistrict)',
  Village: 'Peringkat KP (Village)',
};

/**
 * หน้าจอรายงานสรุปประชากร กลุ่มเป้าหมาย การเงิน และเครื่องมือส่งออกไฟล์
 */
export function ReportView({ currentUser, onNotify }: ReportViewProps) {
  const reportAreaRef = useRef<HTMLDivElement | null>(null);

  const [geoData, setGeoData] = useState<SettingsData | null>(null);
  const [filterLevel, setFilterLevel] = useState<AreaLevel>(currentUser.level);
  const [filterAreaId, setFilterAreaId] = useState<string>(currentUser.areaId);
  const [focus, setFocus] = useState<FocusSection>('all');

  const [population, setPopulation] = useState<PopulationRecord[]>([]);
  const [groups, setGroups] = useState<PopGroup[]>([]);
  const [financeRows, setFinanceRows] = useState<FinanceReportRow[]>([]);
  const [meetingRecords, setMeetingRecords] = useState<MeetingRecord[]>([]);
  const [meetingTypes, setMeetingTypes] = useState<MeetingType[]>([]);
  const [emsYear, setEmsYear] = useState(() => new Date().getFullYear());
  const [emsMonth, setEmsMonth] = useState<number | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [exportingJpg, setExportingJpg] = useState(false);

  // Modal สำหรับสร้าง Excel Borang Kader Organisasi
  const [kaderModalOpen, setKaderModalOpen] = useState(false);
  const [kaderPeriodType, setKaderPeriodType] = useState<'yearly' | 'monthly'>('yearly');
  const [kaderYearValue, setKaderYearValue] = useState(String(new Date().getFullYear()));
  const [kaderMonthValue, setKaderMonthValue] = useState(new Date().toISOString().slice(0, 7));
  const [loadingKader, setLoadingKader] = useState(false);

  /**
   * ระดับพื้นที่ที่ผู้ใช้นี้มีสิทธิ์เลือกดูในหน้ารายงาน (ไม่สูงกว่าระดับของตนเอง)
   */
  const allowedLevels = useMemo(() => {
    const myIdx = LEVEL_ORDER.indexOf(currentUser.level);
    return LEVEL_ORDER.filter((_, idx) => idx >= (myIdx === -1 ? 0 : myIdx));
  }, [currentUser.level]);

  /**
   * คำนวณรายการตัวเลือกพื้นที่ย่อยตาม `filterLevel` ที่เลือก
   */
  const areaOptions = useMemo(() => {
    if (!geoData || filterLevel === 'Central') return [];
    const uLevel = currentUser.level;
    const uArea = currentUser.areaId;

    if (filterLevel === 'Province') {
      const list = geoData.provinces || [];
      return uLevel === 'Central' ? list : list.filter((p) => p.id === uArea);
    }

    if (filterLevel === 'District') {
      const list = geoData.districts || [];
      if (uLevel === 'Central') return list;
      if (uLevel === 'Province') return list.filter((d) => d.provId === uArea);
      return list.filter((d) => d.id === uArea);
    }

    if (filterLevel === 'SubDistrict') {
      const list = geoData.subDistricts || [];
      if (uLevel === 'Central') return list;
      if (uLevel === 'Province') {
        const distIds = new Set(
          (geoData.districts || []).filter((d) => d.provId === uArea).map((d) => d.id),
        );
        return list.filter((sd) => distIds.has(sd.distId));
      }
      if (uLevel === 'District') return list.filter((sd) => sd.distId === uArea);
      return list.filter((sd) => sd.id === uArea);
    }

    // Village (KP)
    const villages = geoData.villages || [];
    if (uLevel === 'Central') return villages;
    if (uLevel === 'Province') {
      const distIds = new Set(
        (geoData.districts || []).filter((d) => d.provId === uArea).map((d) => d.id),
      );
      const subIds = new Set(
        (geoData.subDistricts || []).filter((sd) => distIds.has(sd.distId)).map((sd) => sd.id),
      );
      return villages.filter((v) => subIds.has(v.subDistId));
    }
    if (uLevel === 'District') {
      const subIds = new Set(
        (geoData.subDistricts || []).filter((sd) => sd.distId === uArea).map((sd) => sd.id),
      );
      return villages.filter((v) => subIds.has(v.subDistId));
    }
    if (uLevel === 'SubDistrict') {
      return villages.filter((v) => v.subDistId === uArea);
    }
    return villages.filter((v) => v.id === uArea);
  }, [geoData, filterLevel, currentUser.level, currentUser.areaId]);

  /**
   * โหลดข้อมูลโครงสร้างพื้นที่เริ่มต้น
   */
  useEffect(() => {
    let active = true;
    async function initGeo() {
      try {
        const data = await fetchSettingsData();
        if (!active) return;
        setGeoData(data);
      } catch (err) {
        onNotify(
          'error',
          'Gagal Memuatkan Wilayah',
          err instanceof Error ? err.message : 'Sila cuba lagi',
        );
      }
    }
    void initGeo();
    return () => {
      active = false;
    };
  }, []);

  /**
   * ปรับ `filterAreaId` อัตโนมัติเมื่อผู้ใช้เปลี่ยนระดับพื้นที่ใน Dropdown
   */
  function handleLevelChange(nextLevel: AreaLevel) {
    setFilterLevel(nextLevel);
    if (nextLevel === 'Central') {
      setFilterAreaId('');
      return;
    }
    // เลือกรายการแรกที่ตรงสิทธิ์ไว้ล่วงหน้า
    if (!geoData) return;
    const uLevel = currentUser.level;
    const uArea = currentUser.areaId;
    if (nextLevel === uLevel) {
      setFilterAreaId(uArea);
      return;
    }
    if (nextLevel === 'Province') {
      setFilterAreaId(geoData.provinces[0]?.id || '');
    } else if (nextLevel === 'District') {
      const first =
        uLevel === 'Province'
          ? geoData.districts.find((d) => d.provId === uArea)
          : geoData.districts[0];
      setFilterAreaId(first?.id || '');
    } else if (nextLevel === 'SubDistrict') {
      setFilterAreaId(geoData.subDistricts[0]?.id || '');
    } else if (nextLevel === 'Village') {
      setFilterAreaId(geoData.villages[0]?.id || '');
    }
  }

  /**
   * ดึงข้อมูลรายงานทั้ง 3 ส่วน (ประชากร, กลุ่มเป้าหมาย, การเงิน) พร้อมกัน
   */
  async function loadReports(lvl = filterLevel, area = filterAreaId) {
    setLoading(true);
    try {
      const effectiveArea = lvl === 'Central' ? '' : area;
      const [popList, grpList, finList, meetList, meetMeta] = await Promise.all([
        fetchPopulationList(lvl, effectiveArea),
        fetchPopGroups(lvl, effectiveArea),
        fetchFinanceReport(lvl, effectiveArea),
        fetchMeetings(),
        fetchMeetingMeta(),
      ]);
      setPopulation(popList || []);
      setGroups(grpList || []);
      setFinanceRows(finList || []);
      setMeetingRecords(meetList || []);
      setMeetingTypes(meetMeta.types || []);
    } catch (err) {
      onNotify(
        'error',
        'Gagal Memuatkan Laporan',
        err instanceof Error ? err.message : 'Sila cuba lagi',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadReports(filterLevel, filterAreaId);
  }, [filterLevel, filterAreaId]);

  // สรุปจำนวนประชากรแยกตาม Mukim (R)
  const popBySubdistrict = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of population) {
      const sd = p.subdistrict || 'Tidak Dinyatakan';
      map[sd] = (map[sd] || 0) + 1;
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [population]);

  // สรุปตัวเลขการเงินรวม
  const financeTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of financeRows) {
      const amt = Number(tx.amount) || 0;
      if (tx.category === 'Pendapatan') income += amt;
      else expense += amt;
    }
    return {
      income,
      expense,
      balance: income - expense,
      count: financeRows.length,
    };
  }, [financeRows]);

  // ข้อมูลรายงานชุดเดียว ใช้ทั้ง Excel, PDF และ JPG
  const report: ReportData = useMemo(() => {
    const area = areaOptions.find((a) => a.id === filterAreaId);
    const scope = LEVEL_LABELS[filterLevel] + (filterLevel === 'Central' ? '' : ` — ${area?.name || filterAreaId}`);
    const date = (d: string) => (d ? new Date(d).toLocaleDateString('ms-MY') : '-');
    const meetings = meetingRecords.filter((m) => {
      const d = new Date(m.meetingDate);
      return d.getFullYear() === emsYear && (emsMonth === 'ALL' || d.getMonth() + 1 === emsMonth);
    });
    const emsRows = meetingTypes.flatMap((type) => {
      const rows = meetings.filter((m) => m.meetingTypeId === type.id);
      if (!rows.length) return [];
      const names = (attended: boolean) =>
        Array.from(new Set(rows.flatMap((m) => (m.attendees || [])
          .filter((a) => Boolean(a.attended) === attended)
          .map((a) => (a as { staffTypeName?: string }).staffTypeName || a.staffTypeId)))).join(', ') || '—';
      return [[type.name, rows.length, names(true), names(false)]];
    });
    const period = `${emsMonth === 'ALL' ? '' : `Bulan ${emsMonth} / `}${emsYear}`;
    const sections: ReportSection[] = [
      {
        title: 'Penduduk Mengikut Mukim (R)', sheet: 'Penduduk',
        columns: [{ h: 'Bil', w: 6 }, { h: 'Mukim (R)', w: 36 }, { h: 'Jumlah (Orang)', w: 18 }, { h: 'Peratus', w: 12 }],
        rows: popBySubdistrict.map(([sd, n], i) => [i + 1, sd, n, `${((n / population.length) * 100).toFixed(1)}%`]),
        total: ['', 'Jumlah Keseluruhan', population.length, '100%'],
      },
      {
        title: 'Kelompok Sasaran', sheet: 'Kelompok',
        columns: [{ h: 'Bil', w: 6 }, { h: 'Kod', w: 14 }, { h: 'Nama Kelompok', w: 34 }, { h: 'Mukim (R)', w: 20 }, { h: 'Perincian', w: 44 }],
        rows: groups.map((g, i) => [i + 1, g.id, g.name, g.subdistrict || '-', g.description || '-']),
      },
      {
        title: 'Kewangan & Dana Komuniti', sheet: 'Kewangan',
        columns: [{ h: 'Bil', w: 6 }, { h: 'Tarikh', w: 14 }, { h: 'Perincian / Tujuan', w: 46 }, { h: 'Jenis Akaun', w: 16 }, { h: 'Jumlah (Rp)', w: 20 }],
        rows: financeRows.map((tx, i) => [i + 1, date(tx.date), tx.description, tx.category === 'Pendapatan' ? 'Pendapatan' : 'Perbelanjaan', Number(tx.amount) || 0]),
        total: ['', '', 'Baki Bersih', '', financeTotals.balance],
      },
      {
        title: `E-MS (Mesyuarat) — ${period}`, sheet: 'E-MS',
        columns: [{ h: 'Jenis Mesyuarat', w: 32 }, { h: 'Bilangan', w: 12 }, { h: 'Hadir', w: 40 }, { h: 'Tidak Hadir', w: 40 }],
        rows: emsRows,
      },
    ];
    return {
      scope,
      meta: [['Dijana oleh', currentUser.name], ['Tarikh dijana', new Date().toLocaleString('ms-MY')]],
      summary: [
        ['Jumlah Penduduk (Orang)', population.length],
        ['Jumlah Kelompok Sasaran', groups.length],
        ['Jumlah Pendapatan (Rp)', financeTotals.income],
        ['Jumlah Perbelanjaan (Rp)', financeTotals.expense],
        ['Baki Bersih (Rp)', financeTotals.balance],
        [`Jumlah Mesyuarat (${period})`, meetings.length],
      ],
      sections,
    };
  }, [areaOptions, filterAreaId, filterLevel, meetingRecords, meetingTypes, emsYear, emsMonth, popBySubdistrict, population, groups, financeRows, financeTotals, currentUser.name]);

  // หมวดที่พิมพ์/บันทึกภาพ ตามแท็บที่เลือก
  const focusSheet = { all: '', pop: 'Penduduk', group: 'Kelompok', fin: 'Kewangan', ems: 'E-MS' }[focus];
  const printData: ReportData = focusSheet
    ? { ...report, sections: report.sections.filter((s) => s.sheet === focusSheet) }
    : report;

  /**
   * ส่งออกภาพ JPG จาก DOM ของพื้นที่รายงาน
   */
  async function handleExportJpg() {
    if (!reportAreaRef.current) return;
    setExportingJpg(true);
    try {
      await exportReportToJPG(reportAreaRef.current);
      onNotify('success', 'Berjaya', 'Gambar laporan (JPG) berjaya dimuat turun');
    } catch (err) {
      onNotify(
        'error',
        'Gagal Mengeksport JPG',
        err instanceof Error ? err.message : 'Ralat penjanaan gambar',
      );
    } finally {
      setExportingJpg(false);
    }
  }

  /**
   * ส่งออก Excel ฟอร์ม Kader Organisasi
   */
  async function handleSubmitKaderExport(e: FormEvent) {
    e.preventDefault();
    const periodVal = kaderPeriodType === 'yearly' ? kaderYearValue.trim() : kaderMonthValue.trim();
    if (!periodVal) {
      onNotify('error', 'Tempoh Diperlukan', 'Sila nyatakan tahun atau bulan laporan');
      return;
    }
    setLoadingKader(true);
    try {
      const data = await fetchKaderReport({
        level: filterLevel,
        areaId: filterLevel === 'Central' ? '' : filterAreaId,
        periodType: kaderPeriodType,
        periodValue: periodVal,
      });
      exportKaderToExcel({
        data,
        level: filterLevel,
        periodValue: periodVal,
        tugasList: geoData?.tugasList || [],
      });
      setKaderModalOpen(false);
      onNotify('success', 'Berjaya', 'Borang Kader Organisasi (Excel) berjaya dijana');
    } catch (err) {
      onNotify(
        'error',
        'Gagal Menjana Borang Kader',
        err instanceof Error ? err.message : 'Sila cuba lagi',
      );
    } finally {
      setLoadingKader(false);
    }
  }

  return (
    <div className="space-y-6 pb-8">
      {/* แถบหัวข้อและปุ่มส่งออกไฟล์ (ซ่อนอัตโนมัติเวลาพิมพ์ PDF) */}
      <div className="no-print bg-gradient-to-r from-white via-purple-50/40 to-indigo-50/50 rounded-2xl border border-purple-200/70 shadow-sm p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-gradient-to-br from-purple-600 to-indigo-600 text-white rounded-xl shadow-md shadow-purple-500/20 shrink-0">
              <BarChart3 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Laporan Ringkasan dan Statistik</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Ringkasan data penduduk, pengurusan kelompok sasaran dan kewangan mengikut peringkat wilayah
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportSummaryToExcel(report)
              }
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Muat Turun Excel
            </button>

            <button
              type="button"
              onClick={() => setKaderModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <TableProperties className="w-4 h-4" />
              Borang Kader (Excel)
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Cetak / PDF
            </button>

            <button
              type="button"
              disabled={exportingJpg || loading}
              onClick={() => void handleExportJpg()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <ImageIcon className="w-4 h-4" />
              {exportingJpg ? 'Menjana...' : 'Muat Turun JPG'}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadReports()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-lg shadow-xs transition-all whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Muat Semula
            </button>
          </div>
        </div>
      </div>

      {/* ปุ่มเลือกโฟกัสหมวดรายงาน (แสดงไอคอนบนสมาร์ทโฟน) */}
      <div className="no-print flex flex-wrap items-center gap-2">
        {(
          [
            {
              key: 'all',
              label: 'Semua Laporan',
              icon: LayoutGrid,
              activeClass: 'bg-purple-100 text-purple-800 border-purple-200',
            },
            {
              key: 'pop',
              label: 'Laporan Penduduk',
              icon: Users,
              activeClass: 'bg-blue-100 text-blue-800 border-blue-200',
            },
            {
              key: 'group',
              label: 'Laporan Kelompok',
              icon: FolderKanban,
              activeClass: 'bg-rose-100 text-rose-800 border-rose-200',
            },
            {
              key: 'fin',
              label: 'Laporan Kewangan',
              icon: CircleDollarSign,
              activeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
            },
            {
              key: 'ems',
              label: 'Laporan E-MS',
              icon: ClipboardList,
              activeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
            },
          ] as const
        ).map((tab) => {
          const isActive = focus === tab.key;
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFocus(tab.key)}
              aria-label={tab.label}
              title={tab.label}
              className={`inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[42px] sm:min-w-0 sm:min-h-0 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                isActive
                  ? tab.activeClass
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ตัวกรองระดับพื้นที่ */}
      <div className="no-print bg-white rounded-xl border border-slate-200 p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label htmlFor="rep-level" className="block text-xs font-semibold text-slate-600 mb-1.5">
              Peringkat Wilayah Laporan
            </label>
            <select
              id="rep-level"
              value={filterLevel}
              onChange={(e) => handleLevelChange(e.target.value as AreaLevel)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-slate-50 text-sm font-medium text-slate-900 outline-none focus:ring-2 focus:ring-purple-500"
            >
              {allowedLevels.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {LEVEL_LABELS[lvl]}
                </option>
              ))}
            </select>
          </div>

          {filterLevel !== 'Central' && (
            <div>
              <label htmlFor="rep-area" className="block text-xs font-semibold text-slate-600 mb-1.5">
                Nyatakan Wilayah
              </label>
              <select
                id="rep-area"
                value={filterAreaId}
                onChange={(e) => setFilterAreaId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-slate-50 text-sm font-medium text-slate-900 outline-none focus:ring-2 focus:ring-purple-500"
              >
                {areaOptions.length === 0 ? (
                  <option value="">Tiada wilayah tersedia</option>
                ) : (
                  areaOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {'no' in opt && opt.no ? `RT/RW ${opt.no} ${opt.name}` : opt.name} ({opt.id})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          <div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadReports()}
              className="w-full md:w-auto px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              Jana Laporan Ringkasan
            </button>
          </div>
        </div>
      </div>

      {/* พื้นที่หลักที่จะถูกจับภาพ JPG และพิมพ์ PDF */}
      <div className="space-y-6 bg-slate-50/40 p-1 rounded-xl">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* การ์ด 1: สรุปประชากร */}
          {(focus === 'all' || focus === 'pop') && (
            <div className="bg-white rounded-2xl border border-blue-200/70 shadow-sm overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-4 border-b border-blue-100 bg-gradient-to-r from-blue-50 via-indigo-50/60 to-white flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">Ringkasan Penduduk</h3>
              </div>
              <div className="p-5">
                <div className="flex items-baseline gap-2 border-b border-slate-100 pb-3 mb-4">
                  <span className="text-3xl font-bold text-blue-600 font-mono tabular-nums">
                    {loading ? '...' : population.length.toLocaleString()}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Orang berdaftar</span>
                </div>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {popBySubdistrict.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">Tiada data penduduk</p>
                  ) : (
                    popBySubdistrict.map(([sd, count]) => (
                      <div
                        key={sd}
                        className="flex items-center justify-between text-xs py-2 border-b border-slate-100 last:border-0"
                      >
                        <span className="text-slate-700 font-medium">R {sd}</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {count.toLocaleString()} orang
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* การ์ด 2: สรุปกลุ่มเป้าหมาย */}
          {(focus === 'all' || focus === 'group') && (
            <div className="bg-white rounded-2xl border border-rose-200/70 shadow-sm overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-4 border-b border-rose-100 bg-gradient-to-r from-rose-50 via-pink-50/60 to-white flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Ringkasan Kelompok Sasaran
                </h3>
              </div>
              <div className="p-5">
                <div className="flex items-baseline gap-2 border-b border-slate-100 pb-3 mb-4">
                  <span className="text-3xl font-bold text-rose-600 font-mono tabular-nums">
                    {loading ? '...' : groups.length.toLocaleString()}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Kelompok aktif</span>
                </div>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {groups.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                      Tiada data kelompok penduduk
                    </p>
                  ) : (
                    groups.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between text-xs py-2 border-b border-slate-100 last:border-0"
                      >
                        <span className="text-slate-800 font-medium truncate pr-2">{g.name}</span>
                        <span className="text-slate-400 font-mono text-[11px] shrink-0">{g.id}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* การ์ด 3: สรุปการเงิน */}
          {(focus === 'all' || focus === 'fin') && (
            <div className="bg-white rounded-2xl border border-emerald-200/70 shadow-sm overflow-hidden md:col-span-2 print-break-inside-avoid">
              <div className="px-5 py-4 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-teal-50/60 to-white flex items-center gap-2">
                <CircleDollarSign className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Statistik Kewangan &amp; Dana Komuniti
                </h3>
              </div>

              <div className="p-5 space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-emerald-50/60 rounded-xl p-4 border border-emerald-200/60">
                    <div className="text-xs font-semibold text-emerald-800">Jumlah Pendapatan</div>
                    <div className="text-lg font-bold text-emerald-700 font-mono tabular-nums mt-1">
                      Rp {financeTotals.income.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="bg-red-50/60 rounded-xl p-4 border border-red-200/60">
                    <div className="text-xs font-semibold text-red-800">Jumlah Perbelanjaan</div>
                    <div className="text-lg font-bold text-red-700 font-mono tabular-nums mt-1">
                      Rp {financeTotals.expense.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="bg-indigo-50/60 rounded-xl p-4 border border-indigo-200/60">
                    <div className="text-xs font-semibold text-indigo-800">Baki Bersih</div>
                    <div className="text-lg font-bold text-indigo-700 font-mono tabular-nums mt-1">
                      Rp {financeTotals.balance.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="bg-blue-50/60 rounded-xl p-4 border border-blue-200/60">
                    <div className="text-xs font-semibold text-blue-800">Bilangan Transaksi</div>
                    <div className="text-lg font-bold text-blue-700 font-mono tabular-nums mt-1">
                      {financeTotals.count.toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-slate-600 sticky top-0">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-semibold uppercase">Tarikh</th>
                        <th className="px-4 py-2.5 text-left font-semibold uppercase">
                          Perincian / Tujuan
                        </th>
                        <th className="px-4 py-2.5 text-left font-semibold uppercase">Jenis Akaun</th>
                        <th className="px-4 py-2.5 text-right font-semibold uppercase">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {financeRows.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                            Tiada rekod kewangan dalam skop ini
                          </td>
                        </tr>
                      ) : (
                        financeRows.map((tx, idx) => {
                          const isIncome = tx.category === 'Pendapatan';
                          return (
                            <tr key={`${tx.date}_${idx}`} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5 text-slate-500 font-mono tabular-nums whitespace-nowrap">
                                {tx.date ? new Date(tx.date).toLocaleDateString('ms-MY') : '-'}
                              </td>
                              <td className="px-4 py-2.5 text-slate-800 font-medium">
                                {tx.description}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`font-semibold ${
                                    isIncome ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {isIncome ? 'Pendapatan' : 'Perbelanjaan'}
                                </span>
                              </td>
                              <td
                                className={`px-4 py-2.5 text-right font-mono tabular-nums font-bold ${
                                  isIncome ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {isIncome ? '+' : '-'} Rp {Number(tx.amount).toLocaleString('id-ID')}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {(focus === 'all' || focus === 'ems') && (
            <div className="bg-white rounded-2xl border border-indigo-200/70 shadow-sm overflow-hidden md:col-span-2 print-break-inside-avoid">
              <div className="px-5 py-4 border-b border-indigo-100 bg-gradient-to-r from-indigo-50 via-violet-50/60 to-white flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-sm font-bold text-slate-900">Laporan E-MS (Mesyuarat)</h3>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={emsYear}
                    onChange={(e) => setEmsYear(Number(e.target.value))}
                    className="px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                  >
                    {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i).map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                  <select
                    value={emsMonth}
                    onChange={(e) =>
                      setEmsMonth(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                    }
                    className="px-2 py-1.5 border border-slate-200 rounded-lg text-xs"
                  >
                    <option value="ALL">Seluruh Tahun</option>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        Bulan {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="p-5 space-y-4">
                {(() => {
                  const filtered = meetingRecords.filter((m) => {
                    const d = new Date(m.meetingDate);
                    if (d.getFullYear() !== emsYear) return false;
                    if (emsMonth !== 'ALL' && d.getMonth() + 1 !== emsMonth) return false;
                    return true;
                  });
                  const byType = meetingTypes.map((t) => {
                    const rows = filtered.filter((m) => m.meetingTypeId === t.id);
                    const attended = new Set<string>();
                    const absent = new Set<string>();
                    for (const m of rows) {
                      for (const a of m.attendees || []) {
                        const name =
                          (a as { staffTypeName?: string }).staffTypeName || a.staffTypeId;
                        if (a.attended) attended.add(name);
                        else absent.add(name);
                      }
                    }
                    return {
                      typeName: t.name,
                      count: rows.length,
                      attended: Array.from(attended),
                      absent: Array.from(absent),
                    };
                  });
                  return (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-indigo-50/60 rounded-xl p-3 border border-indigo-200/60">
                          <div className="text-[11px] font-semibold text-indigo-800">Jumlah Mesyuarat</div>
                          <div className="text-xl font-bold text-indigo-700 font-mono tabular-nums mt-1">
                            {filtered.length}
                          </div>
                        </div>
                        {byType.slice(0, 3).map((t) => (
                          <div
                            key={t.typeName}
                            className="bg-slate-50 rounded-xl p-3 border border-slate-200"
                          >
                            <div className="text-[11px] font-semibold text-slate-600 truncate">
                              {t.typeName}
                            </div>
                            <div className="text-xl font-bold text-slate-800 font-mono tabular-nums mt-1">
                              {t.count}
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="min-w-full divide-y divide-slate-200 text-xs">
                          <thead className="bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-4 py-2.5 text-left font-semibold uppercase">Jenis</th>
                              <th className="px-4 py-2.5 text-right font-semibold uppercase">Bilangan</th>
                              <th className="px-4 py-2.5 text-left font-semibold uppercase">Hadir</th>
                              <th className="px-4 py-2.5 text-left font-semibold uppercase">Tidak Hadir</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {byType.every((t) => t.count === 0) ? (
                              <tr>
                                <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                                  Tiada rekod mesyuarat bagi tempoh ini
                                </td>
                              </tr>
                            ) : (
                              byType
                                .filter((t) => t.count > 0)
                                .map((t) => (
                                  <tr key={t.typeName} className="hover:bg-slate-50">
                                    <td className="px-4 py-2.5 font-medium text-slate-800">
                                      {t.typeName}
                                    </td>
                                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                                      {t.count}
                                    </td>
                                    <td className="px-4 py-2.5 text-emerald-700">
                                      {t.attended.length ? t.attended.join(', ') : '—'}
                                    </td>
                                    <td className="px-4 py-2.5 text-rose-700">
                                      {t.absent.length ? t.absent.join(', ') : '—'}
                                    </td>
                                  </tr>
                                ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      </div>

      <ReportDocument data={printData} docRef={reportAreaRef} />

      {/* Modal ส่งออก Excel ฟอร์ม Borang Kader Organisasi */}
      {kaderModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Eksport Borang Kader Organisasi
              </h3>
              <button
                type="button"
                onClick={() => setKaderModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitKaderExport(e)} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Jenis Tempoh Laporan
                </label>
                <select
                  value={kaderPeriodType}
                  onChange={(e) =>
                    setKaderPeriodType(e.target.value === 'monthly' ? 'monthly' : 'yearly')
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="yearly">Tahunan</option>
                  <option value="monthly">Bulanan</option>
                </select>
              </div>

              {kaderPeriodType === 'yearly' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tahun
                  </label>
                  <input
                    type="number"
                    value={kaderYearValue}
                    onChange={(e) => setKaderYearValue(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums outline-none focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Bulan &amp; Tahun
                  </label>
                  <input
                    type="month"
                    value={kaderMonthValue}
                    onChange={(e) => setKaderMonthValue(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums outline-none focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setKaderModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={loadingKader}
                  className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50"
                >
                  {loadingKader ? 'Menjana Excel...' : 'Jana & Muat Turun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
