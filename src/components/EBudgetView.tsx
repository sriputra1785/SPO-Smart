/**
 * ============================================================================
 * src/components/EBudgetView.tsx — เมนู E-Budget (ระบบงบประมาณ)
 * ============================================================================
 * แปลงจากระบบ E-Budget (GAS: Dashboard / Income / Expense / Report / Settings)
 * แท็บย่อย:
 *  - Dashboard    : สรุปภาพรวม (ทุกคนที่มีสิทธิ์เมนู)
 *  - Peruntukan   : งบที่ได้รับจัดสรร (Admin/Central เท่านั้น)
 *  - Perbelanjaan : บันทึก/แก้ไข/ลบรายการเบิกจ่าย
 *  - Laporan      : รายงานรายไตรมาส + ส่งออก Excel
 *  - Tetapan      : จัดการหมวดงบและรายการย่อย (Admin/Central เท่านั้น)
 * บัญชีผู้ใช้/รหัสผ่าน/ประวัติการใช้งานของ GAS เดิม ใช้ระบบผู้ใช้ของ SPO-Smart แทน
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  BarChart3,
  Check,
  Download,
  LayoutDashboard,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Wallet,
  Receipt,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ConfirmModal } from './ConfirmModal';
import { EBudgetDashboardPanel } from './EBudgetDashboard';
import {
  deleteEBudgetExpense,
  deleteEBudgetIncome,
  fetchEBudgetData,
  saveEBudgetCategory,
  saveEBudgetExpense,
  saveEBudgetIncome,
  saveEBudgetType,
} from '../services/api';
import { QUARTER_OPTIONS, buildEBudgetReport, formatBaht } from '../utils/ebudgetCalc';
import type { EBudgetData, EBudgetQuarter, UserProfile } from '../types';

type Notify = (type: 'success' | 'error' | 'info', title: string, description?: string) => void;

interface Props {
  currentUser: UserProfile;
  onNotify: Notify;
}

type SubTab = 'dashboard' | 'income' | 'expense' | 'report' | 'settings';

const INPUT =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500 disabled:bg-slate-50';
const LABEL = 'block text-[11px] font-bold text-slate-500 mb-1';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-sky-500 px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50';
const BTN_GHOST =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50';
const ICON_BTN = 'p-1.5 rounded-lg transition-colors';
const TH = 'px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap';
const TD = 'px-3 py-2.5 text-sm text-slate-700';

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : 'Ralat tidak dijangka';
}

function fmtDate(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
}

export function EBudgetView({ currentUser, onNotify }: Props) {
  const isAdmin = currentUser.role === 'Admin' || currentUser.level === 'Central';
  const [tab, setTab] = useState<SubTab>('dashboard');
  const [data, setData] = useState<EBudgetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ title: string; message: string; run: () => Promise<void> } | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await fetchEBudgetData());
    } catch (err) {
      onNotify('error', 'E-Budget', errMsg(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** เรียก API แล้วแจ้งผล + โหลดข้อมูลใหม่ */
  async function run(action: () => Promise<{ success: boolean; message: string }>): Promise<boolean> {
    try {
      const res = await action();
      onNotify('success', 'E-Budget', res.message);
      await reload();
      return true;
    } catch (err) {
      onNotify('error', 'E-Budget', errMsg(err));
      return false;
    }
  }

  function askDelete(title: string, message: string, action: () => Promise<{ success: boolean; message: string }>) {
    setConfirm({ title, message, run: async () => void (await run(action)) });
  }

  const tabs: Array<{ id: SubTab; label: string; icon: typeof LayoutDashboard; visible: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
    { id: 'income', label: 'Peruntukan', icon: Wallet, visible: isAdmin },
    { id: 'expense', label: 'Perbelanjaan', icon: Receipt, visible: true },
    { id: 'report', label: 'Laporan', icon: BarChart3, visible: true },
    { id: 'settings', label: 'Tetapan', icon: Settings2, visible: isAdmin },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {tabs
          .filter((t) => t.visible)
          .map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-cyan-500 to-sky-500 text-white shadow-sm'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
      </div>

      {loading && !data ? (
        <p className="text-xs text-slate-400 text-center py-12">Memuatkan data E-Budget...</p>
      ) : !data ? (
        <p className="text-xs text-rose-600 text-center py-12">Data E-Budget tidak dapat dimuatkan.</p>
      ) : (
        <>
          {tab === 'dashboard' && <EBudgetDashboardPanel data={data} />}
          {tab === 'income' && isAdmin && <IncomeSection data={data} run={run} askDelete={askDelete} />}
          {tab === 'expense' && <ExpenseSection data={data} run={run} askDelete={askDelete} onNotify={onNotify} />}
          {tab === 'report' && <ReportSection data={data} />}
          {tab === 'settings' && isAdmin && <SettingsSection data={data} run={run} askDelete={askDelete} />}
        </>
      )}

      <ConfirmModal
        open={confirm !== null}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        confirmLabel="Ya, Padam"
        danger
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          if (c) void c.run();
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

// ============================================================================
// ส่วนย่อยที่ใช้ร่วมกัน
// ============================================================================

type RunFn = (action: () => Promise<{ success: boolean; message: string }>) => Promise<boolean>;
type AskDeleteFn = (
  title: string,
  message: string,
  action: () => Promise<{ success: boolean; message: string }>,
) => void;

function Card({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-xs">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="min-w-full divide-y divide-slate-200">{children}</table>
    </div>
  );
}

function itemsOf(data: EBudgetData, type: string): string[] {
  return data.categories.filter((c) => c.budgetType === type).map((c) => c.item);
}

// ============================================================================
// Peruntukan (รายรับ = งบที่ได้รับจัดสรร)
// ============================================================================

function IncomeSection({ data, run, askDelete }: { data: EBudgetData; run: RunFn; askDelete: AskDeleteFn }) {
  const [editId, setEditId] = useState<string | null>(null);
  const [type, setType] = useState(data.types[0] || '');
  const [item, setItem] = useState('');
  const [allocated, setAllocated] = useState('');
  const [saving, setSaving] = useState(false);

  const items = useMemo(() => itemsOf(data, type), [data, type]);

  useEffect(() => {
    if (!items.includes(item)) setItem(items[0] || '');
  }, [items, item]);

  function reset() {
    setEditId(null);
    setAllocated('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await run(() =>
      saveEBudgetIncome({ id: editId || undefined, budgetType: type, item, allocated: Number(allocated) }),
    );
    setSaving(false);
    if (ok) reset();
  }

  function startEdit(r: EBudgetData['income'][number]) {
    setEditId(r.id);
    setType(r.budgetType);
    setItem(r.item);
    setAllocated(String(r.allocated));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="space-y-5">
      <Card title={editId ? 'Kemas kini peruntukan' : 'Tambah peruntukan bajet'}>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className={LABEL}>Kategori bajet</label>
            <select className={INPUT} value={type} onChange={(e) => setType(e.target.value)} required>
              {data.types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Item bajet</label>
            <select className={INPUT} value={item} onChange={(e) => setItem(e.target.value)} required>
              {items.length === 0 && <option value="">-- Tambah item di Tetapan --</option>}
              {items.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Peruntukan (฿)</label>
            <input
              className={`${INPUT} text-right font-bold tabular-nums`}
              type="number"
              min="0"
              step="0.01"
              value={allocated}
              onChange={(e) => setAllocated(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className={BTN_PRIMARY} disabled={saving || !item}>
              <Check className="w-4 h-4" /> {editId ? 'Kemas kini' : 'Simpan'}
            </button>
            {editId && (
              <button type="button" className={BTN_GHOST} onClick={reset}>
                <X className="w-4 h-4" /> Batal
              </button>
            )}
          </div>
        </form>
      </Card>

      <Card title={`Senarai peruntukan (${data.income.length})`}>
        <TableWrap>
          <thead className="bg-slate-50">
            <tr>
              <th className={TH}>#</th>
              <th className={TH}>Kategori</th>
              <th className={TH}>Item</th>
              <th className={`${TH} text-right`}>Peruntukan</th>
              <th className={TH}>Dikemas kini</th>
              <th className={`${TH} text-center`}>Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.income.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-xs text-slate-400">
                  Belum ada peruntukan
                </td>
              </tr>
            )}
            {data.income.map((r, i) => (
              <tr key={r.id} className={editId === r.id ? 'bg-cyan-50/60' : ''}>
                <td className={TD}>{i + 1}</td>
                <td className={`${TD} text-xs text-slate-500`}>{r.budgetType}</td>
                <td className={`${TD} font-semibold`}>{r.item}</td>
                <td className={`${TD} text-right font-bold tabular-nums`}>{formatBaht(r.allocated)}</td>
                <td className={`${TD} text-xs text-slate-500`}>
                  {fmtDate(r.updatedAt)}
                  <br />
                  <span className="text-[10px]">{r.user}</span>
                </td>
                <td className={`${TD} text-center whitespace-nowrap`}>
                  <button type="button" className={`${ICON_BTN} text-blue-600 hover:bg-blue-50`} onClick={() => startEdit(r)} aria-label="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    className={`${ICON_BTN} text-rose-600 hover:bg-rose-50`}
                    onClick={() =>
                      askDelete('Padam peruntukan?', `${r.budgetType} / ${r.item}`, () => deleteEBudgetIncome(r.id))
                    }
                    aria-label="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </div>
  );
}

// ============================================================================
// Perbelanjaan (รายจ่าย)
// ============================================================================

function ExpenseSection({
  data,
  run,
  askDelete,
  onNotify,
}: {
  data: EBudgetData;
  run: RunFn;
  askDelete: AskDeleteFn;
  onNotify: Notify;
}) {
  const [editId, setEditId] = useState<string | null>(null);
  const [type, setType] = useState(data.types[0] || '');
  const [item, setItem] = useState('');
  const [amount, setAmount] = useState('');
  const [quarter, setQuarter] = useState<EBudgetQuarter>(1);
  const [saving, setSaving] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const items = useMemo(() => itemsOf(data, type), [data, type]);

  useEffect(() => {
    if (!items.includes(item)) setItem(items[0] || '');
  }, [items, item]);

  function reset() {
    setEditId(null);
    setAmount('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!item) {
      onNotify('info', 'Data tidak lengkap', 'Sila pilih item bajet');
      return;
    }
    setSaving(true);
    const ok = await run(() =>
      saveEBudgetExpense({ id: editId || undefined, budgetType: type, item, amount: Number(amount), quarter }),
    );
    setSaving(false);
    if (ok) reset();
  }

  function startEdit(r: EBudgetData['expenses'][number]) {
    setEditId(r.id);
    setType(r.budgetType);
    setItem(r.item);
    setAmount(String(r.amount));
    setQuarter(r.quarter);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const LIMIT = 100;
  const rows = showAll ? data.expenses : data.expenses.slice(0, LIMIT);

  return (
    <div className="space-y-5">
      <Card title={editId ? 'Kemas kini perbelanjaan' : 'Rekod perbelanjaan'}>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className={LABEL}>Kategori bajet</label>
            <select className={INPUT} value={type} onChange={(e) => setType(e.target.value)} required>
              {data.types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Item bajet</label>
            <select className={INPUT} value={item} onChange={(e) => setItem(e.target.value)} required>
              {items.length === 0 && <option value="">Tiada item dalam kategori ini</option>}
              {items.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Jumlah perbelanjaan (฿)</label>
            <input
              className={`${INPUT} font-bold tabular-nums`}
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
          <div>
            <label className={LABEL}>Suku tahun</label>
            <select
              className={INPUT}
              value={quarter}
              onChange={(e) => setQuarter(Number(e.target.value) as EBudgetQuarter)}
            >
              {QUARTER_OPTIONS.map((q) => (
                <option key={q.value} value={q.value}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 flex gap-2">
            <button type="submit" className={BTN_PRIMARY} disabled={saving}>
              {editId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {editId ? 'Kemas kini' : 'Simpan'}
            </button>
            {editId && (
              <button type="button" className={BTN_GHOST} onClick={reset}>
                <X className="w-4 h-4" /> Batal
              </button>
            )}
          </div>
        </form>
      </Card>

      <Card title={`Sejarah perbelanjaan (${data.expenses.length})`}>
        <TableWrap>
          <thead className="bg-slate-50">
            <tr>
              <th className={TH}>#</th>
              <th className={TH}>Item</th>
              <th className={`${TH} text-right`}>Jumlah</th>
              <th className={TH}>Kategori</th>
              <th className={`${TH} text-center`}>Suku</th>
              <th className={TH}>Perekod / Tarikh</th>
              <th className={`${TH} text-center`}>Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-xs text-slate-400">
                  Tiada rekod
                </td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={r.id} className={editId === r.id ? 'bg-cyan-50/60' : ''}>
                <td className={TD}>{i + 1}</td>
                <td className={`${TD} font-semibold`}>{r.item}</td>
                <td className={`${TD} text-right font-bold tabular-nums text-rose-600`}>{formatBaht(r.amount)}</td>
                <td className={`${TD} text-xs text-slate-500`}>{r.budgetType}</td>
                <td className={`${TD} text-center`}>S{r.quarter}</td>
                <td className={`${TD} text-xs text-slate-500`}>
                  {r.user}
                  <br />
                  <span className="text-[10px]">{fmtDate(r.updatedAt)}</span>
                </td>
                <td className={`${TD} text-center whitespace-nowrap`}>
                  <button type="button" className={`${ICON_BTN} text-blue-600 hover:bg-blue-50`} onClick={() => startEdit(r)} aria-label="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    className={`${ICON_BTN} text-rose-600 hover:bg-rose-50`}
                    onClick={() =>
                      askDelete('Padam perbelanjaan?', `${r.item} — ${formatBaht(r.amount)}`, () =>
                        deleteEBudgetExpense(r.id),
                      )
                    }
                    aria-label="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
        {data.expenses.length > LIMIT && (
          <button type="button" className={`${BTN_GHOST} mt-3`} onClick={() => setShowAll((v) => !v)}>
            {showAll ? `Papar ${LIMIT} terkini sahaja` : `Papar semua (${data.expenses.length})`}
          </button>
        )}
      </Card>
    </div>
  );
}

// ============================================================================
// Laporan
// ============================================================================

function ReportSection({ data }: { data: EBudgetData }) {
  const [filter, setFilter] = useState<'all' | EBudgetQuarter>('all');
  const report = useMemo(() => buildEBudgetReport(data), [data]);

  const rows = useMemo(
    () =>
      report.map((r) => {
        const spent = filter === 'all' ? r.totalSpent : [r.q1, r.q2, r.q3, r.q4][filter - 1];
        return { ...r, shownSpent: spent, shownRemaining: r.allocated - spent };
      }),
    [report, filter],
  );

  const totals = useMemo(
    () =>
      rows.reduce(
        (a, r) => ({
          allocated: a.allocated + r.allocated,
          q1: a.q1 + r.q1,
          q2: a.q2 + r.q2,
          q3: a.q3 + r.q3,
          q4: a.q4 + r.q4,
          spent: a.spent + r.shownSpent,
          remaining: a.remaining + r.shownRemaining,
        }),
        { allocated: 0, q1: 0, q2: 0, q3: 0, q4: 0, spent: 0, remaining: 0 },
      ),
    [rows],
  );

  function exportExcel() {
    const label = filter === 'all' ? 'Semua suku' : `Suku ${filter}`;
    const aoa: Array<Array<string | number>> = [
      [`Laporan Perbelanjaan Bajet (${label})`],
      ['#', 'Kategori', 'Item', 'Peruntukan', 'Suku 1', 'Suku 2', 'Suku 3', 'Suku 4', 'Jumlah belanja', 'Baki'],
      ...rows.map((r, i) => [i + 1, r.budgetType, r.item, r.allocated, r.q1, r.q2, r.q3, r.q4, r.shownSpent, r.shownRemaining]),
      ['', 'Jumlah keseluruhan', '', totals.allocated, totals.q1, totals.q2, totals.q3, totals.q4, totals.spent, totals.remaining],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
    XLSX.writeFile(wb, `E-Budget_Laporan_${filter === 'all' ? 'semua' : `suku${filter}`}.xlsx`);
  }

  const num = (n: number) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Card
      title="Laporan ringkasan perbelanjaan tahunan"
      action={
        <div className="flex items-center gap-2">
          <select
            className={`${INPUT} !w-auto`}
            value={filter}
            onChange={(e) => setFilter(e.target.value === 'all' ? 'all' : (Number(e.target.value) as EBudgetQuarter))}
          >
            <option value="all">Semua (4 suku)</option>
            {QUARTER_OPTIONS.map((q) => (
              <option key={q.value} value={q.value}>
                {q.label}
              </option>
            ))}
          </select>
          <button type="button" className={BTN_PRIMARY} onClick={exportExcel} disabled={rows.length === 0}>
            <Download className="w-4 h-4" /> Excel
          </button>
        </div>
      }
    >
      <TableWrap>
        <thead className="bg-slate-50">
          <tr>
            <th className={TH}>#</th>
            <th className={TH}>Kategori</th>
            <th className={TH}>Item</th>
            <th className={`${TH} text-right`}>Peruntukan</th>
            {[1, 2, 3, 4].map((q) => (
              <th key={q} className={`${TH} text-right ${filter === q ? 'bg-cyan-50 text-cyan-700' : ''}`}>
                Suku {q}
              </th>
            ))}
            <th className={`${TH} text-right`}>Jumlah belanja</th>
            <th className={`${TH} text-right`}>Baki</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && (
            <tr>
              <td colSpan={10} className="px-3 py-8 text-center text-xs text-slate-400">
                Tiada data laporan
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={`${r.budgetType}|${r.item}`}>
              <td className={TD}>{i + 1}</td>
              <td className={`${TD} text-xs text-slate-500`}>{r.budgetType}</td>
              <td className={`${TD} font-semibold`}>{r.item}</td>
              <td className={`${TD} text-right tabular-nums`}>{num(r.allocated)}</td>
              {[r.q1, r.q2, r.q3, r.q4].map((v, k) => (
                <td key={k} className={`${TD} text-right tabular-nums ${filter === k + 1 ? 'bg-cyan-50/70' : ''}`}>
                  {num(v)}
                </td>
              ))}
              <td className={`${TD} text-right font-bold tabular-nums text-rose-600`}>{num(r.shownSpent)}</td>
              <td className={`${TD} text-right font-bold tabular-nums ${r.shownRemaining < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                {num(r.shownRemaining)}
              </td>
            </tr>
          ))}
        </tbody>
        {rows.length > 0 && (
          <tfoot className="bg-slate-50 font-extrabold text-sm text-slate-800">
            <tr>
              <td colSpan={3} className="px-3 py-3 text-right">
                Jumlah keseluruhan
              </td>
              <td className="px-3 py-3 text-right tabular-nums">{num(totals.allocated)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{num(totals.q1)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{num(totals.q2)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{num(totals.q3)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{num(totals.q4)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-rose-600">{num(totals.spent)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-emerald-600">{num(totals.remaining)}</td>
            </tr>
          </tfoot>
        )}
      </TableWrap>
    </Card>
  );
}

// ============================================================================
// Tetapan (หมวดงบและรายการย่อย)
// ============================================================================

function SettingsSection({ data, run, askDelete }: { data: EBudgetData; run: RunFn; askDelete: AskDeleteFn }) {
  // --- หมวดงบหลัก ---
  const [typeName, setTypeName] = useState('');
  const [typeEditing, setTypeEditing] = useState<string | null>(null);

  async function submitType(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() =>
      typeEditing
        ? saveEBudgetType({ action: 'rename', name: typeEditing, newName: typeName })
        : saveEBudgetType({ action: 'add', name: typeName }),
    );
    if (ok) {
      setTypeName('');
      setTypeEditing(null);
    }
  }

  // --- รายการย่อย ---
  const [catType, setCatType] = useState(data.types[0] || '');
  const [catItem, setCatItem] = useState('');
  const [catEditing, setCatEditing] = useState<string | null>(null);

  useEffect(() => {
    if (!data.types.includes(catType)) setCatType(data.types[0] || '');
  }, [data.types, catType]);

  async function submitCat(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() =>
      saveEBudgetCategory({
        action: catEditing ? 'edit' : 'add',
        id: catEditing || undefined,
        budgetType: catType,
        item: catItem,
      }),
    );
    if (ok) {
      setCatItem('');
      setCatEditing(null);
    }
  }

  return (
    <div className="space-y-5">
      <Card title={`Kategori bajet utama (${data.types.length})`}>
        <form onSubmit={submitType} className="flex flex-col sm:flex-row gap-2 mb-4">
          <input
            className={INPUT}
            value={typeName}
            onChange={(e) => setTypeName(e.target.value)}
            placeholder="Nama kategori bajet..."
            required
          />
          <button type="submit" className={BTN_PRIMARY}>
            {typeEditing ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {typeEditing ? 'Simpan' : 'Tambah'}
          </button>
          {typeEditing && (
            <button
              type="button"
              className={BTN_GHOST}
              onClick={() => {
                setTypeEditing(null);
                setTypeName('');
              }}
            >
              Batal
            </button>
          )}
        </form>
        <TableWrap>
          <thead className="bg-slate-50">
            <tr>
              <th className={TH}>Nama kategori</th>
              <th className={`${TH} text-center`}>Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.types.map((t) => (
              <tr key={t}>
                <td className={`${TD} font-semibold`}>{t}</td>
                <td className={`${TD} text-center whitespace-nowrap`}>
                  <button
                    type="button"
                    className={`${ICON_BTN} text-blue-600 hover:bg-blue-50`}
                    onClick={() => {
                      setTypeEditing(t);
                      setTypeName(t);
                    }}
                    aria-label="Edit"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    className={`${ICON_BTN} text-rose-600 hover:bg-rose-50`}
                    onClick={() =>
                      askDelete('Padam kategori?', `"${t}" beserta item di dalamnya akan dipadam.`, () =>
                        saveEBudgetType({ action: 'delete', name: t }),
                      )
                    }
                    aria-label="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>

      <Card title={`Item bajet mengikut kategori (${data.categories.length})`}>
        <form onSubmit={submitCat} className="grid grid-cols-1 sm:grid-cols-[1fr_1.5fr_auto] gap-2 mb-4 items-end">
          <div>
            <label className={LABEL}>Kategori utama</label>
            <select className={INPUT} value={catType} onChange={(e) => setCatType(e.target.value)} required>
              {data.types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Nama item bajet</label>
            <input
              className={INPUT}
              value={catItem}
              onChange={(e) => setCatItem(e.target.value)}
              placeholder="Nama item..."
              required
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className={BTN_PRIMARY}>
              {catEditing ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {catEditing ? 'Simpan' : 'Tambah'}
            </button>
            {catEditing && (
              <button
                type="button"
                className={BTN_GHOST}
                onClick={() => {
                  setCatEditing(null);
                  setCatItem('');
                }}
              >
                Batal
              </button>
            )}
          </div>
        </form>
        <TableWrap>
          <thead className="bg-slate-50">
            <tr>
              <th className={TH}>Kategori</th>
              <th className={TH}>Item</th>
              <th className={`${TH} text-center`}>Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.categories.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-8 text-center text-xs text-slate-400">
                  Belum ada item. Tambah item sebelum merekod peruntukan.
                </td>
              </tr>
            )}
            {data.categories.map((c) => (
              <tr key={c.id}>
                <td className={`${TD} text-xs text-slate-500`}>{c.budgetType}</td>
                <td className={`${TD} font-semibold`}>{c.item}</td>
                <td className={`${TD} text-center whitespace-nowrap`}>
                  <button
                    type="button"
                    className={`${ICON_BTN} text-blue-600 hover:bg-blue-50`}
                    onClick={() => {
                      setCatEditing(c.id);
                      setCatType(c.budgetType);
                      setCatItem(c.item);
                    }}
                    aria-label="Edit"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    className={`${ICON_BTN} text-rose-600 hover:bg-rose-50`}
                    onClick={() =>
                      askDelete('Padam item?', `${c.budgetType} / ${c.item}`, () =>
                        saveEBudgetCategory({ action: 'delete', id: c.id }),
                      )
                    }
                    aria-label="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </div>
  );
}
