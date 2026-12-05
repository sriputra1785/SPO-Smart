/**
 * ============================================================================
 * src/components/DashboardView.tsx — หน้าหลัก Dashboard สรุปข้อมูลระดับองค์กร
 * ============================================================================
 * แปลงมาจาก Dashboard.html โดยแก้ไขปัญหาสำคัญ:
 * 1. แก้บั๊กตารางเปรียบเทียบรายเดือน (`financeComparisonSection`) ที่โค้ดเดิมอ้าง ID ผิดและซ่อนไว้ตลอด
 * 2. ใช้ Chart.js ผ่าน React Refs และทำลาย Instance เก่าอย่างถูกต้องเมื่ออัปเดตตัวกรอง
 * 3. ปฏิบัติตามหลัก Zero-Pill และ Tabular Numerals เพื่อความชัดเจนในการอ่านตัวเลข
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  CircleDollarSign,
  Filter,
  FolderKanban,
  History,
  Home,
  MapPin,
  Search,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Chart from 'chart.js/auto';
import { fetchDashboardData, fetchSettingsData } from '../services/api';
import type {
  AreaLevel,
  DashboardData,
  DashboardTab,
  DistrictItem,
  ProvinceItem,
  UserProfile,
} from '../types';

interface DashboardViewProps {
  currentUser: UserProfile;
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

export function DashboardView({
  currentUser,
  onNavigateTab,
  onDataLoaded,
  onNotify,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  // ตัวกรองระดับภูมิภาคสำหรับ Central และ Province
  const [allProvinces, setAllProvinces] = useState<ProvinceItem[]>([]);
  const [allDistricts, setAllDistricts] = useState<DistrictItem[]>([]);
  const [selectedProv, setSelectedProv] = useState('ALL');
  const [selectedDist, setSelectedDist] = useState('ALL');
  const [financeMonth, setFinanceMonth] = useState('');
  const [financeRegionFilter, setFinanceRegionFilter] = useState('ALL');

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
   * รายการพื้นที่สำหรับตัวกรองกราฟเปรียบเทียบการเงิน
   */
  const financeRegions = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    const uLevel = simulatedScope.level;
    data.financeSummary.comparisonData.forEach((d) => {
      if (uLevel === 'Central' && d.provId) set.add(d.provId);
      else if (uLevel === 'Province' && d.distId) set.add(d.distId);
      else if (uLevel === 'District' && d.subdist) set.add(d.subdist);
    });
    return Array.from(set)
      .sort()
      .map((id) => {
        let name = id;
        if (uLevel === 'Central') name = data.financeSummary.areaDict.provNames[id] || id;
        else if (uLevel === 'Province') name = data.financeSummary.areaDict.distNames[id] || id;
        return { id, name };
      });
  }, [data, simulatedScope.level]);

  /**
   * วาดกราฟเปรียบเทียบงบประมาณและรายจ่ายรายเดือน
   */
  useEffect(() => {
    if (!data || !finCanvasRef.current) return;
    if (finChartRef.current) {
      finChartRef.current.destroy();
    }
    const ctx = finCanvasRef.current.getContext('2d');
    if (!ctx) return;

    const uLevel = simulatedScope.level;
    const filteredComp =
      financeRegionFilter === 'ALL'
        ? data.financeSummary.comparisonData
        : data.financeSummary.comparisonData.filter((d) => {
            if (uLevel === 'Central') return d.provId === financeRegionFilter;
            if (uLevel === 'Province') return d.distId === financeRegionFilter;
            if (uLevel === 'District') return d.subdist === financeRegionFilter;
            return true;
          });

    const monthlyAgg: Record<string, { budget: number; expense: number }> = {};
    filteredComp.forEach((d) => {
      if (!d.month) return;
      if (!monthlyAgg[d.month]) monthlyAgg[d.month] = { budget: 0, expense: 0 };
      monthlyAgg[d.month].budget += d.budget;
      monthlyAgg[d.month].expense += d.expense;
    });

    const monthKeys = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
    const budgets = monthKeys.map((m) => monthlyAgg[m]?.budget || 0);
    const expenses = monthKeys.map((m) => monthlyAgg[m]?.expense || 0);

    finChartRef.current = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: SHORT_MONTHS,
        datasets: [
          {
            label: 'Anggaran Belanjawan',
            data: budgets,
            backgroundColor: 'rgba(22, 163, 74, 0.85)',
            borderRadius: 4,
          },
          {
            label: 'Perbelanjaan',
            data: expenses,
            backgroundColor: 'rgba(220, 38, 38, 0.8)',
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top' },
        },
        scales: {
          y: { beginAtZero: true, grid: { color: '#f1f5f9' } },
          x: { grid: { display: false } },
        },
      },
    });

    return () => {
      finChartRef.current?.destroy();
    };
  }, [data, simulatedScope.level, financeRegionFilter]);

  /**
   * ข้อมูลตารางเปรียบเทียบการเงินรายเดือน (แก้ไขบั๊กที่ตารางนี้ไม่เคยแสดงผลในเวอร์ชัน GAS)
   */
  const monthlyComparisonRows = useMemo(() => {
    if (!data) return [];
    const uLevel = simulatedScope.level;
    const aggMap: Record<string, { locName: string; month: string; budget: number; expense: number }> = {};

    data.financeSummary.comparisonData.forEach((item) => {
      let locName = 'Lain-lain';
      if (uLevel === 'Central') {
        locName = data.financeSummary.areaDict.provNames[item.provId] || item.provId || 'Lain-lain';
      } else if (uLevel === 'Province') {
        locName = data.financeSummary.areaDict.distNames[item.distId] || item.distId || 'Lain-lain';
      } else {
        locName = item.subdist || 'Lain-lain';
      }
      const key = `${locName}_${item.month}`;
      if (!aggMap[key]) aggMap[key] = { locName, month: item.month, budget: 0, expense: 0 };
      aggMap[key].budget += item.budget;
      aggMap[key].expense += item.expense;
    });

    return Object.values(aggMap).sort((a, b) =>
      a.month !== b.month ? a.month.localeCompare(b.month) : a.locName.localeCompare(b.locName),
    );
  }, [data, simulatedScope.level]);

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
      show: true,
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
      show: visibleCards.includes('popGroup'),
      label: 'Kelompok Penduduk',
      value: data?.totalPopGroups ?? 0,
      unit: 'Kelompok',
      icon: FolderKanban,
      gradient: 'from-cyan-500 via-sky-600 to-blue-700',
    },
  ].filter((c) => c.show);

  const compLocationHeader =
    simulatedScope.level === 'Central'
      ? 'Wilayah (Y)'
      : simulatedScope.level === 'Province'
        ? 'Daerah (Z)'
        : 'Mukim (R)';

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
              <p className="text-xs text-slate-500">Pilih peringkat paparan mengikut Wilayah atau Daerah</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            {currentUser.level === 'Central' && (
              <select
                value={selectedProv}
                onChange={(e) => {
                  setSelectedProv(e.target.value);
                  setSelectedDist('ALL');
                  setFinanceRegionFilter('ALL');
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
                  setFinanceRegionFilter('ALL');
                }}
                className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-emerald-600 outline-none"
              >
                <option value="ALL">Semua Daerah</option>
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
      {data && (data.popSummary.byDistrict.length > 0 || data.popSummary.bySubDistrict.length > 0) && (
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
                  Berdasarkan Z (Daerah)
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
                  Berdasarkan R (Mukim)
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

      {/* ส่วนสรุปการเงิน (Finance Summary) */}
      {data && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-emerald-50/70 via-white to-cyan-50/60 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CircleDollarSign className="w-5 h-5 text-emerald-600" />
                  Ringkasan Kewangan dan Belanjawan
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Ringkasan pendapatan, perbelanjaan, dan saldo bersih mengikut kategori anggaran
                </p>
              </div>
            </div>

            {/* การ์ดการเงิน 3 ใบสีสันสดใสพร้อมลายน้ำ */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 p-4 text-white shadow-sm">
                <TrendingUp
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-3 -bottom-3 w-20 h-20 text-white opacity-15 -rotate-12"
                />
                <div className="relative z-10 text-xs font-semibold text-white/85">Total Belanjawan</div>
                <div className="relative z-10 text-xl font-extrabold font-mono tabular-nums mt-1">
                  {formatCurrency(data.financeSummary.totalBudget)}
                </div>
              </div>

              <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-rose-500 to-red-700 p-4 text-white shadow-sm">
                <TrendingDown
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-3 -bottom-3 w-20 h-20 text-white opacity-15 -rotate-12"
                />
                <div className="relative z-10 text-xs font-semibold text-white/85">Total Pengeluaran</div>
                <div className="relative z-10 text-xl font-extrabold font-mono tabular-nums mt-1">
                  {formatCurrency(data.financeSummary.totalExpense)}
                </div>
              </div>

              <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-4 text-white shadow-sm">
                <Wallet
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-3 -bottom-3 w-20 h-20 text-white opacity-15 -rotate-12"
                />
                <div className="relative z-10 text-xs font-semibold text-white/85">Saldo Bersih</div>
                <div className="relative z-10 text-xl font-extrabold font-mono tabular-nums mt-1">
                  {formatCurrency(data.financeSummary.netBalance)}
                </div>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h4 className="text-sm font-semibold text-slate-800">Ringkasan Mengikut Jenis Anggaran</h4>
              <select
                value={financeMonth}
                onChange={(e) => setFinanceMonth(e.target.value)}
                className="w-full sm:w-48 px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            {data.financeSummary.byType.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">Tiada data ringkasan jenis anggaran</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead>
                    <tr className="text-left text-xs font-semibold text-slate-500 uppercase">
                      <th className="py-2.5 pr-4">Jenis Anggaran</th>
                      <th className="py-2.5 px-4 text-right">Pendapatan</th>
                      <th className="py-2.5 px-4 text-right">Pengeluaran</th>
                      <th className="py-2.5 pl-4 text-right">Saldo Bersih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.financeSummary.byType.map((item) => (
                      <tr key={item.typeName} className="hover:bg-slate-50">
                        <td className="py-3 pr-4 font-medium text-slate-900">{item.typeName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrency(item.budget)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrency(item.expense)}
                        </td>
                        <td
                          className={`py-3 pl-4 text-right font-mono tabular-nums font-semibold ${
                            item.balance >= 0 ? 'text-emerald-600' : 'text-red-600'
                          }`}
                        >
                          {formatCurrency(item.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ตารางเปรียบเทียบรายเดือน (Monthly Comparison — แก้บั๊กจากไฟล์ต้นฉบับให้แสดงผลจริง) */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-indigo-50/70 via-white to-violet-50/50">
          <h3 className="text-base font-bold text-slate-900">Perbandingan Bulanan Mengikut Wilayah</h3>
          <p className="text-xs text-slate-500 mt-1">Perbandingan anggaran, pengeluaran, dan baki bersih antara kawasan</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th className="px-6 py-3 text-left">{compLocationHeader}</th>
                <th className="px-6 py-3 text-left">Bulan</th>
                <th className="px-6 py-3 text-right">Belanjawan</th>
                <th className="px-6 py-3 text-right">Pengeluaran</th>
                <th className="px-6 py-3 text-right">Baki Bersih</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyComparisonRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-slate-500">
                    Tiada data perbandingan bulanan
                  </td>
                </tr>
              ) : (
                monthlyComparisonRows.map((row, idx) => {
                  const bal = row.budget - row.expense;
                  const mLabel = MONTH_OPTIONS.find((m) => m.value === row.month)?.label || row.month;
                  return (
                    <tr key={`${row.locName}_${row.month}_${idx}`} className="hover:bg-slate-50">
                      <td className="px-6 py-3 font-medium text-slate-900">{row.locName}</td>
                      <td className="px-6 py-3 text-slate-600">{mLabel}</td>
                      <td className="px-6 py-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.budget)}
                      </td>
                      <td className="px-6 py-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.expense)}
                      </td>
                      <td
                        className={`px-6 py-3 text-right font-mono tabular-nums font-semibold ${
                          bal >= 0 ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {formatCurrency(bal)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* แถววิดเจ็ตล่าง: กราฟประชากร + สรุปกลุ่มเป้าหมาย + กิจกรรมล่าสุด */}
      <section className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-stretch">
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

        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-bold text-slate-900">Kelompok Penduduk</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('grouping')}
              className="text-xs font-semibold text-indigo-600 hover:underline whitespace-nowrap shrink-0"
            >
              Kelola Kelompok
            </button>
          </div>
          <div className="flex-1 max-h-64 overflow-y-auto divide-y divide-slate-100">
            {!data || data.popGroupsSummary.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">Tiada kelompok penduduk</p>
            ) : (
              data.popGroupsSummary.map((g) => (
                <div key={g.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-slate-800 truncate">{g.name}</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-indigo-600 shrink-0">
                    {g.count} ahli
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col shadow-xs">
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

      {/* กราฟเปรียบเทียบการเงินรายเดือน */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">Ringkasan Perbandingan Kewangan (Graf)</h3>
          {financeRegions.length > 0 && (
            <select
              value={financeRegionFilter}
              onChange={(e) => setFinanceRegionFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white outline-none"
            >
              <option value="ALL">Semua Kawasan</option>
              {financeRegions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="relative h-72">
          <canvas ref={finCanvasRef} />
        </div>
      </section>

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
