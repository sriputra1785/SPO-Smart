/**
 * ============================================================================
 * src/components/EBudgetDashboard.tsx — แดชบอร์ด E-Budget
 * ============================================================================
 * แปลงจาก Dashboard.html ของระบบ E-Budget (GAS) เป็น React/Tailwind
 * - EBudgetDashboardPanel : ส่วนแสดงผลล้วน (รับ data) ใช้ซ้ำในเมนู E-Budget
 * - EBudgetHomeSection    : โหลดข้อมูลเองและแสดงบนหน้าหลัก (Dashboard) ของ SPO-Smart
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Landmark, PiggyBank, Percent, RefreshCw, Wallet } from 'lucide-react';
import Chart from 'chart.js/auto';
import { fetchEBudgetData } from '../services/api';
import { buildEBudgetSummary, formatBaht } from '../utils/ebudgetCalc';
import type { EBudgetData } from '../types';

const CAT_COLORS = [
  '#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4',
  '#f43f5e', '#fb923c', '#2dd4bf', '#6366f1', '#71717a',
];

interface PanelProps {
  data: EBudgetData;
  showChart?: boolean;
}

export function EBudgetDashboardPanel({ data, showChart = true }: PanelProps) {
  const summary = useMemo(() => buildEBudgetSummary(data), [data]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  const remaining = summary.totalReceived - summary.totalSpent;
  const percent = summary.totalReceived > 0 ? (summary.totalSpent / summary.totalReceived) * 100 : 0;

  useEffect(() => {
    if (!canvasRef.current) return;
    chartRef.current?.destroy();
    const labels = summary.byType.map((t) => t.type);
    chartRef.current = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Peruntukan diterima',
            data: summary.byType.map((t) => t.received),
            backgroundColor: '#e2e8f0',
            borderRadius: 6,
            barThickness: 16,
          },
          {
            label: 'Perbelanjaan sebenar',
            data: summary.byType.map((t) => t.spent),
            backgroundColor: '#10b981',
            borderRadius: 6,
            barThickness: 16,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, font: { size: 11, weight: 600 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${formatBaht(Number(ctx.parsed.y))}`,
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: '#f1f5f9' },
            ticks: {
              font: { size: 10 },
              callback: (v) => `฿${(Number(v) / 1000).toLocaleString('en-US')}k`,
            },
          },
          x: { grid: { display: false }, ticks: { font: { size: 9 }, maxRotation: 45, minRotation: 0 } },
        },
      },
    });
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [summary]);

  const stats = [
    { label: 'Jumlah peruntukan diterima', value: formatBaht(summary.totalReceived), icon: Landmark, tone: 'from-blue-500 to-indigo-500' },
    { label: 'Telah dibelanjakan', value: formatBaht(summary.totalSpent), icon: Wallet, tone: 'from-rose-500 to-pink-500' },
    { label: 'Baki bersih', value: formatBaht(remaining), icon: PiggyBank, tone: 'from-emerald-500 to-teal-500' },
    { label: 'Peratus perbelanjaan', value: `${percent.toFixed(2)}%`, icon: Percent, tone: 'from-amber-500 to-orange-500' },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <div
              key={s.label}
              className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${s.tone} text-white p-4 shadow-sm`}
            >
              <Icon className="absolute -right-2 -bottom-2 w-16 h-16 opacity-15" />
              <div className="text-[11px] sm:text-xs font-medium opacity-90">{s.label}</div>
              <div className="mt-1 text-base sm:text-xl font-extrabold tabular-nums break-words">{s.value}</div>
            </div>
          );
        })}
      </div>

      {showChart && (
        <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <h3 className="text-sm font-bold text-slate-800 mb-3">Perbandingan bajet mengikut kategori</h3>
          <div className="relative h-72 sm:h-96 w-full">
            <canvas ref={canvasRef} />
          </div>
        </section>
      )}

      <section>
        <h3 className="text-sm font-bold text-slate-800 mb-3">
          Status bajet mengikut kategori ({summary.byType.length})
        </h3>
        {summary.byType.length === 0 ? (
          <p className="text-xs text-slate-400">Belum ada kategori bajet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {summary.byType.map((t, i) => {
              const color = CAT_COLORS[i % CAT_COLORS.length];
              const pct = t.received > 0 ? Math.min(100, (t.spent / t.received) * 100) : 0;
              const over = t.spent > t.received;
              return (
                <div
                  key={t.type}
                  className="relative overflow-hidden bg-white border border-slate-200 rounded-2xl p-3.5 pl-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition"
                >
                  <span className="absolute left-0 top-0 h-full w-1" style={{ background: color }} />
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-700 truncate" title={t.type}>
                      {t.type}
                    </div>
                    <span
                      className="shrink-0 text-[10px] font-extrabold text-white rounded-md px-1.5 py-0.5"
                      style={{ background: over ? '#dc2626' : color }}
                    >
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] font-semibold text-slate-400">Baki</div>
                  <div
                    className="text-lg font-extrabold tabular-nums leading-tight"
                    style={{ color: over ? '#dc2626' : color }}
                  >
                    {formatBaht(t.received - t.spent, 0)}
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full my-2 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: over ? '#dc2626' : color }} />
                  </div>
                  <div className="flex justify-between text-[10px] font-semibold text-slate-400 border-t border-slate-100 pt-1.5 tabular-nums">
                    <span>Terima: {formatBaht(t.received, 0)}</span>
                    <span>Belanja: {formatBaht(t.spent, 0)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

interface HomeSectionProps {
  onOpen: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

/** ส่วน E-Budget บนหน้าหลัก: โหลดข้อมูลเอง พร้อมปุ่มรีเฟรชและลิงก์ไปเมนู E-Budget */
export function EBudgetHomeSection({ onOpen, onNotify }: HomeSectionProps) {
  const [data, setData] = useState<EBudgetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setData(await fetchEBudgetData());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuatkan data E-Budget';
      setError(msg);
      onNotify('error', 'E-Budget', msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="space-y-4" aria-label="Dashboard E-Budget">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-sky-500 text-white flex items-center justify-center">
            <Landmark className="w-4 h-4" />
          </span>
          E-Budget
        </h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50"
            aria-label="Muat semula E-Budget"
            title="Muat semula"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-cyan-700 hover:bg-cyan-50"
          >
            Buka E-Budget <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading && !data && <p className="text-xs text-slate-400 py-8 text-center">Memuatkan data E-Budget...</p>}
      {error && !data && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs p-3">{error}</div>
      )}
      {data && <EBudgetDashboardPanel data={data} showChart={false} />}
    </section>
  );
}
