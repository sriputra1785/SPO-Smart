/**
 * ============================================================================
 * src/components/DashboardView.tsx — หน้าหลัก Dashboard สรุปข้อมูลระดับองค์กร
 * ============================================================================
 * แปลงมาจาก Dashboard.html โดยแก้ไขปัญหาสำคัญ:
 * 1. แก้บั๊กตารางเปรียบเทียบรายเดือน (`financeComparisonSection`) ที่โค้ดเดิมอ้าง ID ผิดและซ่อนไว้ตลอด
 * 2. ใช้ Chart.js ผ่าน React Refs และทำลาย Instance เก่าอย่างถูกต้องเมื่ออัปเดตตัวกรอง
 * 3. ปฏิบัติตามหลัก Zero-Pill และ Tabular Numerals เพื่อความชัดเจนในการอ่านตัวเลข
 */

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Filter,
  FolderKanban,
  History,
  Home,
  MapPin,
  Search,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import Chart from 'chart.js/auto';
import { fetchDashboardData, fetchSettingsData } from '../services/api';
import { EAreaHomeSection } from './EAreaView';
import { EBudgetHomeSection } from './EBudgetDashboard';
import { StaffChecklistSummary } from './StaffChecklistSummary';
import type {
  AreaLevel,
  DashboardData,
  DashboardTab,
  DistrictItem,
  FinanceIncomeRow,
  ProvinceItem,
  MenuPermissions,
  UserProfile,
} from '../types';

interface DashboardViewProps {
  currentUser: UserProfile;
  /** แสดงแดชบอร์ด E-Budget บนหน้าหลัก (ผู้ใช้ต้องมีสิทธิ์เมนู E-Budget) */
  showEBudget?: boolean;
  /** แสดงแดชบอร์ด E-Area บนหน้าหลัก (ผู้ใช้ต้องมีสิทธิ์เมนู E-Area) */
  showEArea?: boolean;
  /** สิทธิ์เมนูที่เปิดให้ผู้ใช้ — ใช้ซ่อน/แสดงส่วนสรุปบนแดชบอร์ด (ไม่ส่ง = แสดงทั้งหมด) */
  permissions?: MenuPermissions;
  onNavigateTab: (tab: DashboardTab) => void;
  onDataLoaded?: (data: DashboardData) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const MONTH_OPTIONS = [
  { value: '', label: 'Semua Bulan' },
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Mac' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Jun' },
  { value: '07', label: 'Julai' },
  { value: '08', label: 'Ogos' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Disember' },
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];

/**
 * ฟอร์แมตตัวเลขการเงินให้จัดเรียงทศนิยม 2 ตำแหน่งอย่างเป็นระเบียบ
 */
function formatCurrency(val: number): string {
  return `Rp ${val.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** สีประจำแต่ละประเภทการเงินในกราฟแท่งซ้อน */
const FIN_PALETTE = [
  'rgba(16, 185, 129, 0.88)',
  'rgba(37, 99, 235, 0.88)',
  'rgba(245, 158, 11, 0.88)',
  'rgba(124, 58, 237, 0.88)',
  'rgba(244, 63, 94, 0.88)',
  'rgba(6, 182, 212, 0.88)',
  'rgba(132, 204, 22, 0.88)',
  'rgba(236, 72, 153, 0.88)',
];

/** สีหัวการ์ด/พื้นหลังของแต่ละประเภท (ลำดับโทนสีตรงกับ FIN_PALETTE) */
const FIN_CARD_THEMES = [
  { head: 'from-emerald-600 to-teal-700', body: 'bg-emerald-50', mark: 'text-emerald-600', border: 'border-emerald-200' },
  { head: 'from-blue-600 to-indigo-700', body: 'bg-blue-50', mark: 'text-blue-600', border: 'border-blue-200' },
  { head: 'from-amber-600 to-orange-700', body: 'bg-amber-50', mark: 'text-amber-600', border: 'border-amber-200' },
  { head: 'from-violet-600 to-purple-700', body: 'bg-violet-50', mark: 'text-violet-600', border: 'border-violet-200' },
  { head: 'from-rose-600 to-pink-700', body: 'bg-rose-50', mark: 'text-rose-600', border: 'border-rose-200' },
  { head: 'from-cyan-600 to-sky-700', body: 'bg-cyan-50', mark: 'text-cyan-600', border: 'border-cyan-200' },
  { head: 'from-lime-600 to-green-700', body: 'bg-lime-50', mark: 'text-lime-600', border: 'border-lime-200' },
  { head: 'from-pink-600 to-fuchsia-700', body: 'bg-pink-50', mark: 'text-pink-600', border: 'border-pink-200' },
];

const MONTH_KEYS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

/** ระดับที่ใช้จัดกลุ่มกราฟรายรับ: Central -> Y, Province -> Z, District/SubDistrict -> R */
type IncomeGroupBy = 'prov' | 'dist' | 'sub';

function incomeGroupKey(row: FinanceIncomeRow, by: IncomeGroupBy): string {
  if (by === 'prov') return row.provId;
  if (by === 'dist') return row.distId;
  return row.subdist;
}

export function DashboardView({
  currentUser,
  showEBudget = false,
  showEArea = false,
  permissions,
  onNavigateTab,
  onDataLoaded,
  onNotify,
}: DashboardViewProps) {
  const canPop = permissions?.population ?? true;
  const canGroup = permissions?.grouping ?? true;
  const canFinance = permissions?.finance ?? true;
  const canStaff = permissions?.staffcheck ?? true;

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  // ตัวกรองระดับภูมิภาคสำหรับ Central และ Province
  const [allProvinces, setAllProvinces] = useState<ProvinceItem[]>([]);
  const [allDistricts, setAllDistricts] = useState<DistrictItem[]>([]);
  const [selectedProv, setSelectedProv] = useState('ALL');
  const [selectedDist, setSelectedDist] = useState('ALL');
  const [financeMonth, setFinanceMonth] = useState('');
  const [financeYear, setFinanceYear] = useState('');
  // พื้นที่ที่กดดูรายรับรายเดือน (เฉพาะ Central / Y / Z)
  const [drillArea, setDrillArea] = useState<{ key: string; name: string } | null>(null);
  /** แถวพื้นที่ที่กางดูรายละเอียดระดับถัดไปใน Ringkasan Pendapatan (key = ประเภท|พื้นที่) */
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  // Modal แสดงประวัติกิจกรรมทั้งหมด 50 รายการ
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [activitySearch, setActivitySearch] = useState('');

  // Refs สำหรับ Chart.js
  const popCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const popChartRef = useRef<Chart | null>(null);
  const finCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const finChartRef = useRef<Chart | null>(null);

  /**
   * คำนวณระดับจำลองปัจจุบันจากตัวกรอง Dropdown
   */
  const simulatedScope = useMemo<{ level: AreaLevel; areaId: string }>(() => {
    if (currentUser.level === 'Central') {
      if (selectedProv !== 'ALL') {
        if (selectedDist !== 'ALL') {
          return { level: 'District', areaId: selectedDist };
        }
        return { level: 'Province', areaId: selectedProv };
      }
      return { level: 'Central', areaId: '' };
    }
    if (currentUser.level === 'Province') {
      if (selectedDist !== 'ALL') {
        return { level: 'District', areaId: selectedDist };
      }
      return { level: 'Province', areaId: currentUser.areaId };
    }
    return { level: currentUser.level, areaId: currentUser.areaId };
  }, [currentUser, selectedProv, selectedDist]);

  /**
   * โหลดข้อมูลพื้นที่สำหรับตัวกรอง (เฉพาะผู้ใช้ระดับ Central / Province)
   */
  useEffect(() => {
    if (currentUser.level !== 'Central' && currentUser.level !== 'Province') return;
    fetchSettingsData()
      .then((geo) => {
        setAllProvinces(geo.provinces || []);
        setAllDistricts(geo.districts || []);
      })
      .catch(() => {
        /* ข้ามเงียบๆ หากโหลดไม่ได้ */
      });
  }, [currentUser.level]);

  /**
   * ดึงข้อมูล Dashboard ทุกครั้งที่ตัวกรองเปลี่ยน
   */
  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchDashboardData({
      simLevel: simulatedScope.level,
      simAreaId: simulatedScope.areaId,
      month: financeMonth,
    })
      .then((res) => {
        if (!active) return;
        setData(res);
        onDataLoaded?.(res);
      })
      .catch((err) => {
        if (!active) return;
        onNotify('error', 'Gagal memuat data', err instanceof Error ? err.message : 'Sila cuba lagi');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [simulatedScope, financeMonth, onDataLoaded, onNotify]);

  /**
   * วาดกราฟแท่งแสดงสัดส่วนประชากรตามพื้นที่
   */
  useEffect(() => {
    if (!data || !popCanvasRef.current) return;
    if (popChartRef.current) {
      popChartRef.current.destroy();
    }
    const ctx = popCanvasRef.current.getContext('2d');
    if (!ctx) return;

    const palette = [
      'rgba(16, 185, 129, 0.88)',
      'rgba(37, 99, 235, 0.88)',
      'rgba(124, 58, 237, 0.88)',
      'rgba(245, 158, 11, 0.88)',
      'rgba(244, 63, 94, 0.88)',
      'rgba(6, 182, 212, 0.88)',
    ];

    popChartRef.current = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: data.chartData.labels,
        datasets: [
          {
            label: 'Penduduk (Orang)',
            data: data.chartData.values,
            backgroundColor: data.chartData.labels.map((_, idx) => palette[idx % palette.length]),
            hoverBackgroundColor: 'rgba(15, 23, 42, 0.9)',
            borderRadius: 8,
            barPercentage: 0.55,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#64748b' } },
          x: { grid: { display: false }, ticks: { color: '#334155' } },
        },
      },
    });

    return () => {
      popChartRef.current?.destroy();
    };
  }, [data]);

  /**
   * ข้อมูลกราฟรายรับ: Central แสดงราย Y, Y แสดงราย Z, Z แสดงราย R (แยกสีตามประเภทการเงิน)
   */
  const incomeGroupBy: IncomeGroupBy =
    simulatedScope.level === 'Central' ? 'prov' : simulatedScope.level === 'Province' ? 'dist' : 'sub';
  const incomeAreaLabel =
    incomeGroupBy === 'prov' ? 'Wilayah (Y)' : incomeGroupBy === 'dist' ? 'Z' : 'R';
  // ผู้ใช้ระดับ Central / Y / Z กดดูรายเดือนของแต่ละพื้นที่ได้
  const canDrill =
    currentUser.level === 'Central' || currentUser.level === 'Province' || currentUser.level === 'District';

  const incomeYears = useMemo(() => {
    const set = new Set<string>();
    (data?.financeSummary.incomeRows || []).forEach((r) => {
      if (r.year) set.add(r.year);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [data]);
  const effectiveYear = incomeYears.includes(financeYear) ? financeYear : incomeYears[0] || '';

  const incomeTypeOrder = useMemo(
    () => (data?.financeSummary.byType || []).map((t) => t.typeName),
    [data],
  );

  const incomeAreaName = (key: string): string => {
    if (!data) return key;
    if (incomeGroupBy === 'prov') return data.financeSummary.areaDict.provNames[key] || key;
    if (incomeGroupBy === 'dist') return data.financeSummary.areaDict.distNames[key] || key;
    return key;
  };

  const incomeChart = useMemo(() => {
    const rows = (data?.financeSummary.incomeRows || []).filter(
      (r) => r.year === effectiveYear && (!financeMonth || r.month === financeMonth),
    );
    const map = new Map<string, { key: string; name: string; total: number; byType: Record<string, number> }>();
    const typesUsed = new Set<string>();
    for (const r of rows) {
      const key = incomeGroupKey(r, incomeGroupBy);
      if (!key || !r.amount) continue;
      typesUsed.add(r.type);
      let entry = map.get(key);
      if (!entry) {
        entry = { key, name: incomeAreaName(key), total: 0, byType: {} };
        map.set(key, entry);
      }
      entry.byType[r.type] = (entry.byType[r.type] || 0) + r.amount;
      entry.total += r.amount;
    }
    const typeNames = [
      ...incomeTypeOrder.filter((t) => typesUsed.has(t)),
      ...Array.from(typesUsed).filter((t) => !incomeTypeOrder.includes(t)),
    ];
    const areas = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    return { areas, typeNames };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, effectiveYear, financeMonth, incomeGroupBy, incomeTypeOrder]);

  /**
   * วาดกราฟแท่งซ้อนรายรับแยกตามประเภทการเงิน (คลิกแท่งเพื่อดูรายเดือนของพื้นที่นั้น)
   */
  useEffect(() => {
    if (!data || !finCanvasRef.current) return;
    if (finChartRef.current) {
      finChartRef.current.destroy();
    }
    const ctx = finCanvasRef.current.getContext('2d');
    if (!ctx) return;

    const { areas, typeNames } = incomeChart;

    finChartRef.current = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: areas.map((a) => a.name),
        datasets: typeNames.map((t, i) => ({
          label: t,
          data: areas.map((a) => a.byType[t] || 0),
          backgroundColor: FIN_PALETTE[Math.max(0, incomeTypeOrder.indexOf(t)) % FIN_PALETTE.length],
          borderRadius: 4,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              footer: (items) =>
                `Jumlah: ${formatCurrency(items.reduce((sum, it) => sum + (Number(it.parsed.y) || 0), 0))}`,
            },
          },
        },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, grid: { color: '#f1f5f9' } },
        },
        onClick: (_evt, elements) => {
          if (!canDrill || elements.length === 0) return;
          const area = areas[elements[0].index];
          if (area) setDrillArea({ key: area.key, name: area.name });
        },
        onHover: (evt, elements) => {
          const target = evt.native?.target as HTMLElement | undefined;
          if (target) target.style.cursor = canDrill && elements.length > 0 ? 'pointer' : 'default';
        },
      },
    });

    return () => {
      finChartRef.current?.destroy();
    };
  }, [data, incomeChart, canDrill, incomeTypeOrder]);

  /**
   * รายรับรายเดือนของพื้นที่ที่กดดู (แยกตามประเภท) ตามปีที่เลือก
   */
  const drillData = useMemo(() => {
    if (!data || !drillArea) return null;
    const rows = data.financeSummary.incomeRows.filter(
      (r) => r.year === effectiveYear && incomeGroupKey(r, incomeGroupBy) === drillArea.key,
    );
    const typesUsed = new Set<string>();
    const months = MONTH_KEYS.map((m) => ({ month: m, byType: {} as Record<string, number>, total: 0 }));
    for (const r of rows) {
      const row = months.find((m) => m.month === r.month);
      if (!row || !r.amount) continue;
      typesUsed.add(r.type);
      row.byType[r.type] = (row.byType[r.type] || 0) + r.amount;
      row.total += r.amount;
    }
    const typeNames = [
      ...incomeTypeOrder.filter((t) => typesUsed.has(t)),
      ...Array.from(typesUsed).filter((t) => !incomeTypeOrder.includes(t)),
    ];
    return { months, typeNames, grandTotal: months.reduce((sum, m) => sum + m.total, 0) };
  }, [data, drillArea, effectiveYear, incomeGroupBy, incomeTypeOrder]);

  /**
   * ข้อมูลตารางเปรียบเทียบรายเดือน (รายรับเท่านั้น, ตามปีที่เลือก)
   */
  const monthlyComparisonRows = useMemo(() => {
    if (!data) return [];
    const aggMap: Record<string, { locName: string; month: string; income: number }> = {};

    data.financeSummary.incomeRows
      .filter((item) => item.year === effectiveYear)
      .forEach((item) => {
        let locName = 'Lain-lain';
        if (incomeGroupBy === 'prov') {
          locName = data.financeSummary.areaDict.provNames[item.provId] || item.provId || 'Lain-lain';
        } else if (incomeGroupBy === 'dist') {
          locName = data.financeSummary.areaDict.distNames[item.distId] || item.distId || 'Lain-lain';
        } else {
          locName = item.subdist || 'Lain-lain';
        }
        const key = `${locName}_${item.month}`;
        if (!aggMap[key]) aggMap[key] = { locName, month: item.month, income: 0 };
        aggMap[key].income += item.amount;
      });

    return Object.values(aggMap).sort((a, b) =>
      a.month !== b.month ? a.month.localeCompare(b.month) : a.locName.localeCompare(b.locName),
    );
  }, [data, effectiveYear, incomeGroupBy]);

  /**
   * Ringkasan Pendapatan แยกตามประเภทการเงิน (ตามปี/เดือนที่เลือก)
   * - Central      : แต่ละประเภทแยกรายY (กางดู Z ใต้ Y ได้)
   * - Y (Province) : แต่ละประเภทแยกราย Z ของตนเอง (กางดู R ใต้ Z ได้)
   * - Z (District) : แต่ละประเภทแยกราย R
   */
  const childGroupBy: IncomeGroupBy | null =
    incomeGroupBy === 'prov' ? 'dist' : incomeGroupBy === 'dist' ? 'sub' : null;

  const incomeByType = useMemo(() => {
    type Child = { key: string; name: string; total: number };
    type Area = { key: string; name: string; total: number; children: Map<string, Child> };
    type TypeBlock = { typeName: string; total: number; areas: Map<string, Area> };

    const nameOf = (key: string, by: IncomeGroupBy): string => {
      if (!key) return 'Lain-lain';
      if (by === 'prov') return data?.financeSummary.areaDict.provNames[key] || key;
      if (by === 'dist') return data?.financeSummary.areaDict.distNames[key] || key;
      return key;
    };

    const rows = (data?.financeSummary.incomeRows || []).filter(
      (r) => r.year === effectiveYear && (!financeMonth || r.month === financeMonth) && r.amount,
    );

    const blocks = new Map<string, TypeBlock>();
    for (const t of incomeTypeOrder) blocks.set(t, { typeName: t, total: 0, areas: new Map() });

    for (const r of rows) {
      let block = blocks.get(r.type);
      if (!block) {
        block = { typeName: r.type, total: 0, areas: new Map() };
        blocks.set(r.type, block);
      }
      const key = incomeGroupKey(r, incomeGroupBy) || '__none';
      let area = block.areas.get(key);
      if (!area) {
        area = { key, name: nameOf(key === '__none' ? '' : key, incomeGroupBy), total: 0, children: new Map() };
        block.areas.set(key, area);
      }
      area.total += r.amount;
      block.total += r.amount;
      if (childGroupBy) {
        const ck = incomeGroupKey(r, childGroupBy) || '__none';
        let child = area.children.get(ck);
        if (!child) {
          child = { key: ck, name: nameOf(ck === '__none' ? '' : ck, childGroupBy), total: 0 };
          area.children.set(ck, child);
        }
        child.total += r.amount;
      }
    }

    const list = Array.from(blocks.values()).map((b) => ({
      typeName: b.typeName,
      total: b.total,
      areas: Array.from(b.areas.values())
        .sort((a, c) => c.total - a.total || a.name.localeCompare(c.name))
        .map((a) => ({
          ...a,
          children: Array.from(a.children.values()).sort((x, y) => y.total - x.total || x.name.localeCompare(y.name)),
        })),
    }));
    const grandTotal = list.reduce((sum, b) => sum + b.total, 0);
    return { list, grandTotal, hasRows: rows.length > 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, effectiveYear, financeMonth, incomeGroupBy, childGroupBy, incomeTypeOrder]);

  function toggleIncomeRow(id: string) {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const filteredDistrictOptions = useMemo(() => {
    if (currentUser.level === 'Province') {
      return allDistricts.filter((d) => d.provId === currentUser.areaId);
    }
    if (selectedProv === 'ALL') return [];
    return allDistricts.filter((d) => d.provId === selectedProv);
  }, [allDistricts, currentUser, selectedProv]);

  const filteredModalActivities = useMemo(() => {
    const list = data?.activities || [];
    const q = activitySearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (a) =>
        a.action.toLowerCase().includes(q) ||
        a.details.toLowerCase().includes(q) ||
        a.username.toLowerCase().includes(q) ||
        a.level.toLowerCase().includes(q) ||
        a.timestamp.toLowerCase().includes(q),
    );
  }, [data?.activities, activitySearch]);

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  const visibleCards = data?.visibleCards || [];
  const kpiCards = [
    {
      key: 'totalPop',
      show: canPop,
      label: 'Total Penduduk',
      value: data?.popSummary.total ?? 0,
      unit: 'Orang',
      icon: Users,
      gradient: 'from-emerald-500 via-teal-600 to-emerald-700',
    },
    {
      key: 'province',
      show: visibleCards.includes('province'),
      label: 'Peringkat Y',
      value: data?.totalProvinces ?? 0,
      unit: 'Lokasi',
      icon: MapPin,
      gradient: 'from-blue-500 via-blue-600 to-indigo-700',
    },
    {
      key: 'district',
      show: visibleCards.includes('district'),
      label: 'Peringkat Z',
      value: data?.totalDistricts ?? 0,
      unit: 'Lokasi',
      icon: Building2,
      gradient: 'from-indigo-500 via-violet-600 to-purple-700',
    },
    {
      key: 'subdistrict',
      show: visibleCards.includes('subdistrict'),
      label: 'Peringkat R',
      value: data?.totalSubDistricts ?? 0,
      unit: 'Lokasi',
      icon: MapPin,
      gradient: 'from-amber-500 via-orange-500 to-orange-600',
    },
    {
      key: 'village',
      show: visibleCards.includes('village'),
      label: 'Peringkat KP',
      value: data?.totalVillages ?? 0,
      unit: 'KP',
      icon: Home,
      gradient: 'from-rose-500 via-pink-600 to-rose-700',
    },
    {
      key: 'popGroup',
      show: visibleCards.includes('popGroup') && canGroup,
      label: 'Kelompok Penduduk',
      value: data?.totalPopGroups ?? 0,
      unit: 'Kelompok',
      icon: FolderKanban,
      gradient: 'from-cyan-500 via-sky-600 to-blue-700',
    },
  ].filter((c) => c.show);

  const compLocationHeader = incomeAreaLabel;

  return (
    <main className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* ตัวกรองระดับภูมิภาคสำหรับ Central และ Province */}
      {(currentUser.level === 'Central' || currentUser.level === 'Province') && (
        <section className="bg-white/95 border border-emerald-200/70 rounded-xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Filter className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Tapis Paparan Wilayah</h2>
              <p className="text-xs text-slate-500">Pilih peringkat paparan mengikut Wilayah atau Z</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            {currentUser.level === 'Central' && (
              <select
                value={selectedProv}
                onChange={(e) => {
                  setSelectedProv(e.target.value);
                  setSelectedDist('ALL');
                  setDrillArea(null);
                }}
                className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-emerald-600 outline-none"
              >
                <option value="ALL">Semua Wilayah (Pusat)</option>
                {allProvinces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            {(currentUser.level === 'Province' || selectedProv !== 'ALL') && (
              <select
                value={selectedDist}
                onChange={(e) => {
                  setSelectedDist(e.target.value);
                  setDrillArea(null);
                }}
                className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-emerald-600 outline-none"
              >
                <option value="ALL">Semua Z</option>
                {filteredDistrictOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </section>
      )}

      {/* แถบการ์ดตัวเลขสรุปสีสันสดใสพร้อมลายน้ำ (KPI Strip) */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.key}
              className={`relative overflow-hidden bg-gradient-to-br ${card.gradient} text-white rounded-2xl p-5 shadow-md hover:shadow-lg transition-all flex flex-col justify-between gap-4`}
            >
              {/* ลายน้ำบนการ์ด (Subtle Corner Icon Watermark) */}
              <Icon
                aria-hidden="true"
                className="pointer-events-none absolute -right-4 -bottom-4 w-24 h-24 text-white opacity-15 -rotate-12"
              />
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white/90">{card.label}</span>
                <div className="w-8 h-8 rounded-lg bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-white" />
                </div>
              </div>
              <div className="relative z-10 flex items-baseline gap-1.5">
                <span className="text-2xl font-extrabold text-white font-mono tabular-nums tracking-tight">
                  {card.value.toLocaleString()}
                </span>
                <span className="text-xs font-medium text-white/85">{card.unit}</span>
              </div>
            </div>
          );
        })}
      </section>

      {/* ส่วนสรุปประชากร (Population Summary) */}
      {canPop && data && (data.popSummary.byDistrict.length > 0 || data.popSummary.bySubDistrict.length > 0) && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-5 border-b border-slate-100 bg-gradient-to-r from-blue-50/70 via-white to-indigo-50/60">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
              Ringkasan Pendaftaran Penduduk
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Data pelajar yang terdaftar dalam sistem mengikut pembahagian kawasan
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100">
            {data.popSummary.byDistrict.length > 0 && (
              <div className="p-6 space-y-3">
                <h4 className="text-xs font-bold text-indigo-700 uppercase tracking-wide">
                  Berdasarkan Z
                </h4>
                <div className="divide-y divide-slate-100">
                  {data.popSummary.byDistrict.map((item) => (
                    <div key={item.name} className="py-2.5 flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-800">{item.name}</span>
                      <span className="font-mono tabular-nums font-semibold text-indigo-700">
                        {item.count.toLocaleString()} <span className="text-xs text-slate-500 font-sans font-normal">Orang</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {data.popSummary.bySubDistrict.length > 0 && (
              <div className="p-6 space-y-3">
                <h4 className="text-xs font-bold text-emerald-700 uppercase tracking-wide">
                  Berdasarkan R
                </h4>
                <div className="divide-y divide-slate-100">
                  {data.popSummary.bySubDistrict.map((item) => (
                    <div key={item.name} className="py-2.5 flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-800">{item.name}</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-700">
                        {item.count.toLocaleString()} <span className="text-xs text-slate-500 font-sans font-normal">Orang</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* สรุป Senarai Semak Kakitangan (แยกตามระดับ Y / Z / R) */}
      {canStaff && <StaffChecklistSummary currentUser={currentUser} />}

      {/* สรุป Kelompok Penduduk (แยกเป็นส่วนของตัวเอง) */}
      {canGroup && data && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-5 border-b border-slate-100 bg-gradient-to-r from-cyan-50/70 via-white to-sky-50/60 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FolderKanban className="w-5 h-5 text-cyan-600" />
                Ringkasan Kelompok Penduduk
              </h3>
              <p className="text-xs text-slate-500 mt-1">Bilangan ahli bagi setiap kelompok</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('grouping')}
              className="text-xs font-semibold text-indigo-600 hover:underline whitespace-nowrap shrink-0"
            >
              Kelola Kelompok
            </button>
          </div>
          {data.popGroupsSummary.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Tiada kelompok penduduk</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 p-6 pb-2">
                <div className="rounded-xl bg-cyan-50 p-4">
                  <div className="text-xs font-semibold text-cyan-800">Jumlah Kelompok</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-cyan-900 mt-1">
                    {data.popGroupsSummary.length.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-indigo-50 p-4">
                  <div className="text-xs font-semibold text-indigo-800">Jumlah Ahli</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-indigo-900 mt-1">
                    {data.popGroupsSummary.reduce((s, g) => s + g.count, 0).toLocaleString()}
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto p-6 pt-4">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead>
                    <tr className="text-left text-xs font-semibold text-slate-500 uppercase">
                      <th className="py-2.5 pr-4">Kelompok</th>
                      <th className="py-2.5 px-4">Skop</th>
                      <th className="py-2.5 px-4 w-1/3">Perkadaran</th>
                      <th className="py-2.5 pl-4 text-right">Ahli</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...data.popGroupsSummary]
                      .sort((a, b) => b.count - a.count)
                      .map((g) => {
                        const max = Math.max(...data.popGroupsSummary.map((x) => x.count), 1);
                        return (
                          <tr key={g.id} className="hover:bg-slate-50">
                            <td className="py-2.5 pr-4 font-medium text-slate-900">{g.name}</td>
                            <td className="py-2.5 px-4 text-slate-600">{g.scope || '-'}</td>
                            <td className="py-2.5 px-4">
                              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-cyan-500"
                                  style={{ width: `${(g.count / max) * 100}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-2.5 pl-4 text-right font-mono tabular-nums font-semibold text-indigo-700">
                              {g.count.toLocaleString()}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* ส่วนสรุปการเงิน (Finance Summary) */}
      {canFinance && data && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-emerald-50/70 via-white to-cyan-50/60 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CircleDollarSign className="w-5 h-5 text-emerald-600" />
                  Ringkasan Pendapatan
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Ringkasan pendapatan mengikut jenis kewangan
                </p>
              </div>
            </div>

            {/* การ์ดรวมรายรับ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 p-4 text-white shadow-sm">
                <TrendingUp
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-3 -bottom-3 w-20 h-20 text-white opacity-15 -rotate-12"
                />
                <div className="relative z-10 text-xs font-semibold text-white/85">
                  Total Pendapatan{effectiveYear ? ` (Tahun ${effectiveYear})` : ''}
                </div>
                <div className="relative z-10 text-xl font-extrabold font-mono tabular-nums mt-1">
                  {formatCurrency(incomeByType.hasRows ? incomeByType.grandTotal : data.financeSummary.totalBudget)}
                </div>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-800">Ringkasan Mengikut Jenis Kewangan</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {incomeGroupBy === 'prov'
                    ? 'Setiap jenis dipecahkan mengikut Y di bawah seliaan (klik baris untuk melihat Z)'
                    : incomeGroupBy === 'dist'
                      ? 'Setiap jenis dipecahkan mengikut Z dalam Y anda (klik baris untuk melihat R)'
                      : 'Setiap jenis dipecahkan mengikut R'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={effectiveYear}
                  onChange={(e) => setFinanceYear(e.target.value)}
                  aria-label="Tahun kewangan"
                  className="px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
                >
                  {incomeYears.length === 0 && <option value="">Tiada tahun</option>}
                  {incomeYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <select
                  value={financeMonth}
                  onChange={(e) => setFinanceMonth(e.target.value)}
                  aria-label="Bulan"
                  className="w-full sm:w-48 px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {incomeByType.list.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">Tiada data ringkasan jenis kewangan</p>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {incomeByType.list.map((block) => {
                  const theme = FIN_CARD_THEMES[Math.max(0, incomeTypeOrder.indexOf(block.typeName)) % FIN_CARD_THEMES.length];
                  return (
                    <div key={block.typeName} className={`relative isolate rounded-xl border ${theme.border} overflow-hidden ${theme.body} shadow-sm`}>
                      {/* ลายน้ำมุมการ์ด */}
                      <CircleDollarSign
                        aria-hidden="true"
                        className={`pointer-events-none absolute -z-10 -right-5 -bottom-6 w-32 h-32 ${theme.mark} opacity-15 -rotate-12`}
                      />
                      <div className={`relative overflow-hidden flex items-center justify-between gap-3 px-4 py-3 bg-gradient-to-r ${theme.head} text-white`}>
                        <TrendingUp
                          aria-hidden="true"
                          className="pointer-events-none absolute right-1/3 -bottom-3 w-16 h-16 opacity-20 -rotate-6"
                        />
                        <span className="relative font-bold truncate">{block.typeName}</span>
                        <span className="relative font-mono tabular-nums font-extrabold whitespace-nowrap">
                          {formatCurrency(block.total)}
                        </span>
                      </div>

                      {block.areas.length === 0 ? (
                        <p className="px-4 py-5 text-xs text-slate-600 text-center">
                          Tiada pendapatan bagi jenis ini dalam tempoh dipilih
                        </p>
                      ) : (
                        <table className="min-w-full text-sm">
                          <thead>
                            <tr className="text-left text-[11px] font-semibold text-slate-500 uppercase bg-white/60">
                              <th className="px-4 py-2">{incomeAreaLabel}</th>
                              <th className="px-4 py-2 text-right">Pendapatan</th>
                              <th className="px-4 py-2 text-right w-16">%</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {block.areas.map((area) => {
                              const rowId = `${block.typeName}|${area.key}`;
                              const canExpand = childGroupBy !== null && area.children.length > 0;
                              const open = expandedRows.has(rowId);
                              const pct = block.total > 0 ? (area.total / block.total) * 100 : 0;
                              return (
                                <Fragment key={rowId}>
                                  <tr
                                    className={`hover:bg-white/70 ${canExpand ? 'cursor-pointer' : ''}`}
                                    onClick={canExpand ? () => toggleIncomeRow(rowId) : undefined}
                                  >
                                    <td className="px-4 py-2.5 font-medium text-slate-800">
                                      <span className="inline-flex items-center gap-1.5">
                                        {canExpand &&
                                          (open ? (
                                            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                                          ) : (
                                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                          ))}
                                        {area.name}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                                      {formatCurrency(area.total)}
                                    </td>
                                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                                      {pct.toFixed(1)}
                                    </td>
                                  </tr>
                                  {open &&
                                    area.children.map((child) => (
                                      <tr key={`${rowId}|${child.key}`} className="bg-white/50">
                                        <td className="pl-10 pr-4 py-2 text-xs text-slate-600">{child.name}</td>
                                        <td className="px-4 py-2 text-right font-mono tabular-nums text-xs text-slate-700">
                                          {formatCurrency(child.total)}
                                        </td>
                                        <td className="px-4 py-2 text-right font-mono tabular-nums text-xs text-slate-400">
                                          {area.total > 0 ? ((child.total / area.total) * 100).toFixed(1) : '0.0'}
                                        </td>
                                      </tr>
                                    ))}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ตารางเปรียบเทียบรายเดือน (Monthly Comparison — แก้บั๊กจากไฟล์ต้นฉบับให้แสดงผลจริง) */}
      {canFinance && (
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-indigo-50/70 via-white to-violet-50/50">
          <h3 className="text-base font-bold text-slate-900">Perbandingan Pendapatan Bulanan</h3>
          <p className="text-xs text-slate-500 mt-1">
            Pendapatan setiap bulan mengikut kawasan{effectiveYear ? ` (Tahun ${effectiveYear})` : ''}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th className="px-6 py-3 text-left">{compLocationHeader}</th>
                <th className="px-6 py-3 text-left">Bulan</th>
                <th className="px-6 py-3 text-right">Pendapatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyComparisonRows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-6 py-8 text-center text-slate-500">
                    Tiada data perbandingan bulanan
                  </td>
                </tr>
              ) : (
                monthlyComparisonRows.map((row, idx) => {
                  const mLabel = MONTH_OPTIONS.find((m) => m.value === row.month)?.label || row.month;
                  return (
                    <tr key={`${row.locName}_${row.month}_${idx}`} className="hover:bg-slate-50">
                      <td className="px-6 py-3 font-medium text-slate-900">{row.locName}</td>
                      <td className="px-6 py-3 text-slate-600">{mLabel}</td>
                      <td className="px-6 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {formatCurrency(row.income)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* แถววิดเจ็ตล่าง: กราฟประชากร + กิจกรรมล่าสุด */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        {canPop && (
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {data?.chartData.title || 'Proporsi Penduduk Berdasarkan Wilayah'}
            </h3>
          </div>
          <div className="relative h-64 flex-1">
            <canvas ref={popCanvasRef} />
          </div>
        </div>
        )}

        <div className={`bg-white border border-slate-200 rounded-2xl p-6 flex flex-col shadow-xs ${canPop ? '' : 'lg:col-span-3'}`}>
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <History className="w-4 h-4 text-amber-600" />
              Aktiviti Terkini
            </h3>
            <button
              type="button"
              onClick={() => setActivityModalOpen(true)}
              className="text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap shrink-0"
            >
              Lihat Semua
            </button>
          </div>
          <div className="flex-1 max-h-64 overflow-y-auto divide-y divide-slate-100">
            {!data || data.activities.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">Tiada aktiviti terbaru</p>
            ) : (
              data.activities.slice(0, 8).map((act, idx) => (
                <div key={idx} className="py-2.5 space-y-1">
                  <p className="text-xs font-medium text-slate-900 leading-snug">{act.details}</p>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="font-semibold text-emerald-700">{act.username}</span>
                    <span aria-hidden="true">·</span>
                    <span>{act.level}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{act.timestamp}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* กราฟรายรับแยกตามประเภทการเงิน: Central -> Y, Y -> Z, Z -> R */}
      {canFinance && (
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Graf Pendapatan Mengikut {incomeAreaLabel}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Setiap warna ialah satu jenis kewangan
              {canDrill ? ' · Klik bar atau butang untuk melihat pendapatan bulanan kawasan' : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={effectiveYear}
              onChange={(e) => setFinanceYear(e.target.value)}
              aria-label="Tahun kewangan"
              className="px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white outline-none"
            >
              {incomeYears.length === 0 && <option value="">Tiada tahun</option>}
              {incomeYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              value={financeMonth}
              onChange={(e) => setFinanceMonth(e.target.value)}
              aria-label="Bulan"
              className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white outline-none"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="relative h-72">
          <canvas ref={finCanvasRef} />
          {incomeChart.areas.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-500 bg-white/80">
              Tiada data pendapatan untuk tempoh ini
            </div>
          )}
        </div>

        {incomeChart.areas.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 text-left">{incomeAreaLabel}</th>
                  {incomeChart.typeNames.map((t) => (
                    <th key={t} className="px-4 py-2.5 text-right whitespace-nowrap">
                      <span
                        aria-hidden="true"
                        className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5 align-middle"
                        style={{ backgroundColor: FIN_PALETTE[Math.max(0, incomeTypeOrder.indexOf(t)) % FIN_PALETTE.length] }}
                      />
                      {t}
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-right">Jumlah</th>
                  {canDrill && <th className="px-4 py-2.5 text-center">Bulanan</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incomeChart.areas.map((a) => (
                  <tr key={a.key} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{a.name}</td>
                    {incomeChart.typeNames.map((t) => (
                      <td key={t} className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(a.byType[t] || 0)}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {formatCurrency(a.total)}
                    </td>
                    {canDrill && (
                      <td className="px-4 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => setDrillArea({ key: a.key, name: a.name })}
                          className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap"
                        >
                          Lihat Bulanan
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* Modal รายรับรายเดือนของพื้นที่ที่กดดู (Central / Y / Z) */}
      {canDrill && drillArea && drillData && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[88vh] flex flex-col shadow-xl">
            <div className="flex items-center justify-between gap-3 p-5 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">{drillArea.name}</h3>
                <p className="text-xs text-slate-500">
                  Pendapatan bulanan · Tahun <span className="font-mono">{effectiveYear}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={effectiveYear}
                  onChange={(e) => setFinanceYear(e.target.value)}
                  aria-label="Tahun kewangan"
                  className="px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 outline-none"
                >
                  {incomeYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setDrillArea(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
                  aria-label="Tutup"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-5">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Bulan</th>
                    {drillData.typeNames.map((t) => (
                      <th key={t} className="px-4 py-2.5 text-right whitespace-nowrap">
                        {t}
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-right">Jumlah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drillData.months.map((m) => (
                    <tr key={m.month} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-slate-700">
                        {MONTH_OPTIONS.find((o) => o.value === m.month)?.label || m.month}
                      </td>
                      {drillData.typeNames.map((t) => (
                        <td key={t} className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {m.byType[t] ? formatCurrency(m.byType[t]) : '-'}
                        </td>
                      ))}
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {m.total ? formatCurrency(m.total) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold">
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">Jumlah Setahun</td>
                    {drillData.typeNames.map((t) => (
                      <td key={t} className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                        {formatCurrency(drillData.months.reduce((sum, m) => sum + (m.byType[t] || 0), 0))}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(drillData.grandTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* แดชบอร์ด E-Budget (ย้ายมาจากระบบ GAS เดิม) */}
      {showEBudget && (
        <EBudgetHomeSection onOpen={() => onNavigateTab('ebudget')} onNotify={onNotify} />
      )}

      {/* แดชบอร์ด E-Area */}
      {showEArea && (
        <EAreaHomeSection onOpen={() => onNavigateTab('earea')} onNotify={onNotify} />
      )}

      {/* Modal แสดงประวัติกิจกรรมทั้งหมด 50 รายการ */}
      {activityModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="flex items-center justify-between p-5 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Semua Aktiviti Terkini</h3>
                <p className="text-xs text-slate-500">Riwayat aktiviti sistem (50 rekod terakhir)</p>
              </div>
              <button
                type="button"
                onClick={() => setActivityModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 border-b border-slate-100 bg-slate-50">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder="Cari aktiviti atau nama pengguna..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-600"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 divide-y divide-slate-100">
              {filteredModalActivities.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-10">Tiada riwayat aktiviti dijumpai</p>
              ) : (
                filteredModalActivities.map((act, idx) => (
                  <div key={idx} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900">{act.details}</span>
                      <span className="text-xs font-mono text-slate-500 shrink-0">{act.action}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span>Oleh {act.username}</span>
                      <span aria-hidden="true">·</span>
                      <span>{act.level}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{act.timestamp}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
