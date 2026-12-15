/**
 * ============================================================================
 * src/components/EAreaView.tsx — Menu E-Area (borang data kawasan fleksibel)
 * ============================================================================
 * Port konsep dari E-AREA MANAGEMENT ke SPO-Smart
 * - Data dipisah jelas mengikut kawasan
 * - Admin pusat boleh tetapkan menu/kategori/soalan
 * - UI bahasa Melayu/Indonesia selaras SPO-Smart
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Eye,
  LayoutDashboard,
  MapPin,
  Pencil,
  Plus,
  Save,
  Send,
  Settings2,
  Trash2,
  Undo2,
  X,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';
import Chart from 'chart.js/auto';
import { ConfirmModal } from './ConfirmModal';
import {
  approveEaRecord,
  deleteEaCategory,
  deleteEaMenu,
  deleteEaQuestion,
  fetchEaMeta,
  fetchEaRecord,
  publishEaForm,
  reopenEaRecord,
  saveEaCategory,
  saveEaMenu,
  saveEaQuestion,
  saveEaRecord,
  submitEaRecord,
} from '../services/api';
import type {
  AreaLevel,
  EaCategory,
  EaFieldType,
  EaMenu,
  EaMeta,
  EaQuestion,
  EaRecord,
  EaRecordStatus,
  UserProfile,
} from '../types';

type Notify = (type: 'success' | 'error' | 'info', title: string, description?: string) => void;

interface Props {
  currentUser: UserProfile;
  onNotify: Notify;
}

type SubTab = 'dashboard' | 'entry' | 'settings';

const FIELD_TYPES: Array<{ value: EaFieldType; label: string }> = [
  { value: 'short_text', label: 'Teks pendek' },
  { value: 'long_text', label: 'Teks panjang' },
  { value: 'number', label: 'Nombor' },
  { value: 'decimal', label: 'Perpuluhan' },
  { value: 'currency', label: 'Wang' },
  { value: 'date', label: 'Tarikh' },
  { value: 'month', label: 'Bulan' },
  { value: 'year', label: 'Tahun' },
  { value: 'time', label: 'Masa' },
  { value: 'select', label: 'Pilih senarai' },
  { value: 'radio', label: 'Pilih satu' },
  { value: 'checkbox', label: 'Pilih banyak' },
  { value: 'yes_no', label: 'Ya / Tidak' },
  { value: 'email', label: 'E-mel' },
  { value: 'phone', label: 'Telefon' },
  { value: 'url', label: 'Laman web' },
];

const STATUS_LABEL: Record<EaRecordStatus, string> = {
  draft: 'Draf',
  submitted: 'Dihantar',
  approved: 'Diluluskan',
  reopened: 'Dibuka semula',
};

const STATUS_CLASS: Record<EaRecordStatus, string> = {
  draft: 'bg-slate-100 text-slate-600',
  submitted: 'bg-amber-100 text-amber-800',
  approved: 'bg-emerald-100 text-emerald-800',
  reopened: 'bg-sky-100 text-sky-800',
};

const INPUT =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 disabled:bg-slate-50';
const LABEL = 'block text-[11px] font-bold text-slate-500 mb-1';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50';
const BTN_GHOST =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50';
const TH = 'px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap';
const TD = 'px-3 py-2.5 text-sm text-slate-700';

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : 'Ralat tidak dijangka';
}

function newLocalId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function EAreaView({ currentUser, onNotify }: Props) {
  const isAdmin = currentUser.role === 'Admin' || currentUser.level === 'Central';
  const [tab, setTab] = useState<SubTab>('dashboard');
  const [meta, setMeta] = useState<EaMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ title: string; message: string; run: () => Promise<void> } | null>(null);

  // Entry state — pilih kawasan + menu
  const [entryAreaLevel, setEntryAreaLevel] = useState<AreaLevel>(
    currentUser.level === 'Central' ? 'SubDistrict' : currentUser.level,
  );
  const [entryAreaId, setEntryAreaId] = useState(currentUser.areaId || '');
  // เลือกตามลำดับชั้น: Z (อำเภอ) → R (ตำบล) → KP (หมู่บ้าน) — รายการลูกจะปรากฏอัตโนมัติตามที่เลือก
  const [entryDistrictId, setEntryDistrictId] = useState(currentUser.level === 'District' ? currentUser.areaId || '' : '');
  const [entrySubId, setEntrySubId] = useState('');
  const [entryMenuId, setEntryMenuId] = useState('');
  const [record, setRecord] = useState<EaRecord | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string | number | string[] | null>>({});
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    try {
      setMeta(await fetchEaMeta());
    } catch (err) {
      onNotify('error', 'E-Area', errMsg(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function run(action: () => Promise<{ success: boolean; message: string }>): Promise<boolean> {
    try {
      const res = await action();
      onNotify('success', 'E-Area', res.message);
      await reload();
      return true;
    } catch (err) {
      onNotify('error', 'E-Area', errMsg(err));
      return false;
    }
  }

  function askDelete(title: string, message: string, action: () => Promise<{ success: boolean; message: string }>) {
    setConfirm({ title, message, run: async () => void (await run(action)) });
  }

  const activeMenus = useMemo(
    () => (meta?.menus || []).filter((m) => m.status === 'active').sort((a, b) => a.sortOrder - b.sortOrder),
    [meta],
  );

  const areaOptions = useMemo(() => {
    if (!meta) return [];
    if (isAdmin) return meta.areas;
    // Pengguna kawasan lihat kawasan sendiri
    return meta.areas.filter((a) => {
      if (a.level === currentUser.level && a.id === currentUser.areaId) return true;
      // Province boleh lihat District/SubDistrict anak (API filter)
      return true;
    });
  }, [meta, isAdmin, currentUser]);

  const needDistrict = entryAreaLevel === 'SubDistrict' || entryAreaLevel === 'Village';
  const needSub = entryAreaLevel === 'Village';

  const districtChoices = useMemo(() => areaOptions.filter((a) => a.level === 'District'), [areaOptions]);
  const subChoices = useMemo(
    () => areaOptions.filter((a) => a.level === 'SubDistrict' && a.parentId === entryDistrictId),
    [areaOptions, entryDistrictId],
  );
  /** รายการพื้นที่ที่เลือกบันทึกได้ — กรองตาม Z (และ R) ที่เลือกไว้ */
  const areaChoices = useMemo(
    () =>
      areaOptions.filter((a) => {
        if (a.level !== entryAreaLevel) return false;
        if (entryAreaLevel === 'SubDistrict') return !!entryDistrictId && a.parentId === entryDistrictId;
        if (entryAreaLevel === 'Village') return !!entrySubId && a.parentId === entrySubId;
        return true;
      }),
    [areaOptions, entryAreaLevel, entryDistrictId, entrySubId],
  );

  // มี Z เดียว (เช่น ผู้ใช้ระดับ Z) → เลือกให้อัตโนมัติ
  useEffect(() => {
    if (needDistrict && !entryDistrictId && districtChoices.length === 1) {
      setEntryDistrictId(districtChoices[0].id);
    }
  }, [needDistrict, entryDistrictId, districtChoices]);

  async function loadRecord(menuId: string, areaLevel: AreaLevel, areaId: string) {
    if (!menuId || !areaId) {
      setRecord(null);
      setFormValues({});
      return;
    }
    try {
      const rec = await fetchEaRecord(menuId, areaLevel, areaId);
      setRecord(rec);
      setFormValues(rec?.values || {});
    } catch (err) {
      onNotify('error', 'E-Area', errMsg(err));
    }
  }

  useEffect(() => {
    if (tab === 'entry' && entryMenuId && entryAreaId) {
      void loadRecord(entryMenuId, entryAreaLevel, entryAreaId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, entryMenuId, entryAreaId, entryAreaLevel]);

  const entryQuestions = useMemo(() => {
    if (!meta || !entryMenuId) return [];
    const cats = meta.categories
      .filter((c) => c.menuId === entryMenuId && c.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const qs: Array<EaQuestion & { categoryName: string }> = [];
    cats.forEach((c) => {
      meta.questions
        .filter((q) => q.categoryId === c.categoryId && q.status === 'active')
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .forEach((q) => qs.push({ ...q, categoryName: c.categoryName }));
    });
    return qs;
  }, [meta, entryMenuId]);

  const canEditRecord =
    !record ||
    record.status === 'draft' ||
    record.status === 'reopened' ||
    (isAdmin && record.status !== 'approved');

  async function handleSaveDraft() {
    if (!entryMenuId || !entryAreaId) {
      onNotify('error', 'E-Area', 'Sila pilih kawasan dan menu');
      return;
    }
    setSaving(true);
    try {
      const res = await saveEaRecord({
        recordId: record?.recordId,
        menuId: entryMenuId,
        areaLevel: entryAreaLevel,
        areaId: entryAreaId,
        values: formValues,
        status: 'draft',
      });
      onNotify('success', 'E-Area', res.message);
      await loadRecord(entryMenuId, entryAreaLevel, entryAreaId);
      await reload();
    } catch (err) {
      onNotify('error', 'E-Area', errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit() {
    if (!entryMenuId || !entryAreaId) return;
    // validate required
    for (const q of entryQuestions) {
      if (!q.isRequired) continue;
      const v = formValues[q.questionId];
      if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) {
        onNotify('error', 'E-Area', `Sila isi "${q.questionLabel}"`);
        return;
      }
    }
    setSaving(true);
    try {
      await saveEaRecord({
        recordId: record?.recordId,
        menuId: entryMenuId,
        areaLevel: entryAreaLevel,
        areaId: entryAreaId,
        values: formValues,
        status: 'draft',
      });
      const res = await submitEaRecord(entryMenuId, entryAreaLevel, entryAreaId);
      onNotify('success', 'E-Area', res.message);
      await loadRecord(entryMenuId, entryAreaLevel, entryAreaId);
      await reload();
    } catch (err) {
      onNotify('error', 'E-Area', errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!record?.recordId) return;
    setSaving(true);
    try {
      const res = await approveEaRecord(record.recordId);
      onNotify('success', 'E-Area', res.message);
      await loadRecord(entryMenuId, entryAreaLevel, entryAreaId);
      await reload();
    } catch (err) {
      onNotify('error', 'E-Area', errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleReopen() {
    if (!record?.recordId) return;
    setSaving(true);
    try {
      const res = await reopenEaRecord(record.recordId);
      onNotify('success', 'E-Area', res.message);
      await loadRecord(entryMenuId, entryAreaLevel, entryAreaId);
      await reload();
    } catch (err) {
      onNotify('error', 'E-Area', errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  const tabs: Array<{ id: SubTab; label: string; icon: typeof LayoutDashboard; visible: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
    { id: 'entry', label: 'Isi Data', icon: ClipboardList, visible: true },
    { id: 'settings', label: 'Tetapan Borang', icon: Settings2, visible: isAdmin },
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
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
      </div>

      {loading && !meta ? (
        <p className="text-xs text-slate-400 text-center py-12">Memuatkan data E-Area...</p>
      ) : !meta ? (
        <p className="text-xs text-rose-600 text-center py-12">Data E-Area tidak dapat dimuatkan.</p>
      ) : (
        <>
          {tab === 'dashboard' && <DashboardPanel meta={meta} />}
          {tab === 'entry' && (
            <div className="space-y-4">
              {/* Pilih kawasan + menu */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <MapPin className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-800">Pilih kawasan dan menu (data dipisah mengikut kawasan)</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className={LABEL}>Peringkat kawasan</label>
                    <select
                      className={INPUT}
                      value={entryAreaLevel}
                      disabled={!isAdmin && currentUser.level !== 'Central'}
                      onChange={(e) => {
                        setEntryAreaLevel(e.target.value as AreaLevel);
                        setEntryAreaId('');
                        setEntrySubId('');
                      }}
                    >
                      {(
                        [
                          { value: 'Province' as AreaLevel, label: 'Y' },
                          { value: 'District' as AreaLevel, label: 'Z' },
                          { value: 'SubDistrict' as AreaLevel, label: 'R' },
                          { value: 'Village' as AreaLevel, label: 'KP' },
                        ] as const
                      ).map((lv) => (
                        <option key={lv.value} value={lv.value}>
                          {lv.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {needDistrict && (
                    <div>
                      <label className={LABEL}>Z</label>
                      <select
                        className={INPUT}
                        value={entryDistrictId}
                        onChange={(e) => {
                          setEntryDistrictId(e.target.value);
                          setEntrySubId('');
                          setEntryAreaId('');
                        }}
                      >
                        <option value="">— Pilih Z —</option>
                        {districtChoices.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {needSub && (
                    <div>
                      <label className={LABEL}>R</label>
                      <select
                        className={INPUT}
                        value={entrySubId}
                        disabled={!entryDistrictId}
                        onChange={(e) => {
                          setEntrySubId(e.target.value);
                          setEntryAreaId('');
                        }}
                      >
                        <option value="">{entryDistrictId ? '— Pilih R —' : 'Pilih Z dahulu'}</option>
                        {subChoices.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className={LABEL}>{entryAreaLevel === 'Village' ? 'KP' : entryAreaLevel === 'SubDistrict' ? 'R' : 'Kawasan'}</label>
                    <select
                      className={INPUT}
                      value={entryAreaId}
                      disabled={(needDistrict && !entryDistrictId) || (needSub && !entrySubId)}
                      onChange={(e) => setEntryAreaId(e.target.value)}
                    >
                      <option value="">
                        {needDistrict && !entryDistrictId
                          ? 'Pilih Z dahulu'
                          : needSub && !entrySubId
                            ? 'Pilih R dahulu'
                            : '— Pilih kawasan —'}
                      </option>
                      {areaChoices.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL}>Menu borang</label>
                    <select
                      className={INPUT}
                      value={entryMenuId}
                      onChange={(e) => setEntryMenuId(e.target.value)}
                    >
                      <option value="">— Pilih menu —</option>
                      {activeMenus.map((m) => (
                        <option key={m.menuId} value={m.menuId}>
                          {m.menuName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {record && (
                  <div className="mt-3 flex items-center gap-2 text-xs">
                    <span className="text-slate-500">Status:</span>
                    <span className={`px-2 py-0.5 rounded-full font-semibold ${STATUS_CLASS[record.status]}`}>
                      {STATUS_LABEL[record.status]}
                    </span>
                    {record.updatedAt && (
                      <span className="text-slate-400">Dikemas kini {new Date(record.updatedAt).toLocaleString('th-TH')}</span>
                    )}
                  </div>
                )}
              </div>

              {/* Borang isi */}
              {entryMenuId && entryAreaId ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-5">
                  {entryQuestions.length === 0 ? (
                    <p className="text-sm text-slate-400 text-center py-8">
                      Belum ada soalan dalam menu ini — Admin pusat boleh tetapkan di tab &quot;Tetapan Borang&quot;
                    </p>
                  ) : (
                    groupByCategory(entryQuestions).map((group) => (
                      <div key={group.name}>
                        <h4 className="text-xs font-bold text-emerald-800 uppercase tracking-wide mb-3 border-b border-emerald-100 pb-1">
                          {group.name}
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {group.items.map((q) => (
                            <FieldInput
                              key={q.questionId}
                              question={q}
                              value={formValues[q.questionId]}
                              disabled={!canEditRecord || saving}
                              onChange={(v) => setFormValues((prev) => ({ ...prev, [q.questionId]: v }))}
                            />
                          ))}
                        </div>
                      </div>
                    ))
                  )}

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    {canEditRecord && (
                      <>
                        <button type="button" className={BTN_GHOST} disabled={saving} onClick={() => void handleSaveDraft()}>
                          <Save className="w-3.5 h-3.5" /> Simpan draf
                        </button>
                        <button type="button" className={BTN_PRIMARY} disabled={saving} onClick={() => void handleSubmit()}>
                          <Send className="w-3.5 h-3.5" /> Hantar data
                        </button>
                      </>
                    )}
                    {isAdmin && record?.status === 'submitted' && (
                      <button type="button" className={BTN_PRIMARY} disabled={saving} onClick={() => void handleApprove()}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Luluskan
                      </button>
                    )}
                    {isAdmin && (record?.status === 'submitted' || record?.status === 'approved') && (
                      <button type="button" className={BTN_GHOST} disabled={saving} onClick={() => void handleReopen()}>
                        <Undo2 className="w-3.5 h-3.5" /> Buka semula
                      </button>
                    )}
                    {!canEditRecord && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Eye className="w-3.5 h-3.5" /> Mod baca sahaja (Status: {STATUS_LABEL[record?.status || 'draft']})
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-400 text-center py-10">Pilih kawasan dan menu untuk mula isi data</p>
              )}
            </div>
          )}
          {tab === 'settings' && isAdmin && (
            <SettingsPanel
              meta={meta}
              run={run}
              askDelete={askDelete}
              onNotify={onNotify}
            />
          )}
        </>
      )}

      <ConfirmModal
        open={confirm !== null}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        confirmLabel="Sahkan"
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
// Dashboard + Charts (Chart.js)
// ============================================================================

const CHART_PALETTE = [
  '#10b981', '#f59e0b', '#3b82f6', '#ef4444', '#8b5cf6', '#06b6d4',
  '#f43f5e', '#84cc16', '#6366f1', '#14b8a6', '#eab308', '#64748b',
];

const STATUS_COLORS = ['#94a3b8', '#f59e0b', '#10b981', '#0ea5e9']; // draft, submitted, approved, reopened

function DashboardPanel({ meta }: { meta: EaMeta }) {
  const s = meta.summary;
  const statusCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const menuCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const areaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusChartRef = useRef<Chart | null>(null);
  const menuChartRef = useRef<Chart | null>(null);
  const areaChartRef = useRef<Chart | null>(null);

  const byStatus = s.byStatus || { labels: [], values: [] };
  const byMenu = s.byMenu || { labels: [], values: [] };
  const byArea = s.byArea || { labels: [], values: [] };

  const hasStatusData = byStatus.values.some((v) => v > 0);
  const hasMenuData = byMenu.values.some((v) => v > 0);
  const hasAreaData = byArea.values.some((v) => v > 0);

  // Pie: Status data
  useEffect(() => {
    if (!statusCanvasRef.current) return;
    statusChartRef.current?.destroy();
    if (!hasStatusData) return;
    statusChartRef.current = new Chart(statusCanvasRef.current, {
      type: 'doughnut',
      data: {
        labels: byStatus.labels,
        datasets: [
          {
            data: byStatus.values,
            backgroundColor: STATUS_COLORS,
            borderWidth: 2,
            borderColor: '#fff',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { usePointStyle: true, font: { size: 11, weight: 600 }, padding: 12 },
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const total = byStatus.values.reduce((a, b) => a + b, 0) || 1;
                const v = Number(ctx.parsed) || 0;
                return ` ${ctx.label}: ${v} (${Math.round((v / total) * 100)}%)`;
              },
            },
          },
        },
        cutout: '58%',
      },
    });
    return () => {
      statusChartRef.current?.destroy();
      statusChartRef.current = null;
    };
  }, [byStatus, hasStatusData]);

  // Bar: mengikut menu
  useEffect(() => {
    if (!menuCanvasRef.current) return;
    menuChartRef.current?.destroy();
    if (!hasMenuData) return;
    menuChartRef.current = new Chart(menuCanvasRef.current, {
      type: 'bar',
      data: {
        labels: byMenu.labels,
        datasets: [
          {
            label: 'Jumlah rekod',
            data: byMenu.values,
            backgroundColor: byMenu.labels.map((_, i) => CHART_PALETTE[i % CHART_PALETTE.length]),
            borderRadius: 6,
            barThickness: 22,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.parsed.y} rekod`,
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { stepSize: 1, font: { size: 10 } },
            grid: { color: '#f1f5f9' },
          },
          x: {
            grid: { display: false },
            ticks: { font: { size: 10 }, maxRotation: 40, minRotation: 0 },
          },
        },
      },
    });
    return () => {
      menuChartRef.current?.destroy();
      menuChartRef.current = null;
    };
  }, [byMenu, hasMenuData]);

  // Bar horizontal: Kawasan Top 10
  useEffect(() => {
    if (!areaCanvasRef.current) return;
    areaChartRef.current?.destroy();
    if (!hasAreaData) return;
    areaChartRef.current = new Chart(areaCanvasRef.current, {
      type: 'bar',
      data: {
        labels: byArea.labels,
        datasets: [
          {
            label: 'Bilangan menu diisi',
            data: byArea.values,
            backgroundColor: '#10b981',
            borderRadius: 6,
            barThickness: 16,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.parsed.x} menu`,
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            ticks: { stepSize: 1, font: { size: 10 } },
            grid: { color: '#f1f5f9' },
          },
          y: {
            grid: { display: false },
            ticks: { font: { size: 10 } },
          },
        },
      },
    });
    return () => {
      areaChartRef.current?.destroy();
      areaChartRef.current = null;
    };
  }, [byArea, hasAreaData]);

  const stats: Array<{ label: string; value: string | number; tone: string; Icon: typeof MapPin }> = [
    { label: 'Menu borang', value: s.menus, tone: 'from-emerald-500 to-teal-600', Icon: ClipboardList },
    { label: 'Soalan', value: s.questions, tone: 'from-violet-500 to-purple-600', Icon: Settings2 },
    { label: 'Kawasan berdata', value: s.areasWithData, tone: 'from-sky-500 to-blue-600', Icon: MapPin },
    { label: 'Kawasan belum isi', value: s.areasWithoutData, tone: 'from-slate-400 to-slate-600', Icon: MapPin },
    { label: 'Menunggu semakan', value: s.pending, tone: 'from-amber-500 to-orange-600', Icon: Send },
    { label: 'Diluluskan', value: s.approved, tone: 'from-green-500 to-emerald-700', Icon: CheckCircle2 },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {stats.map((st) => {
          const Icon = st.Icon;
          return (
            <div
              key={st.label}
              className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${st.tone} text-white p-3.5 shadow-md`}
            >
              <Icon className="absolute -right-1 -bottom-1 w-14 h-14 opacity-[0.18] pointer-events-none" aria-hidden />
              <div className="relative z-10 text-[11px] font-medium opacity-90 leading-tight">{st.label}</div>
              <div className="relative z-10 mt-1 text-2xl font-extrabold tabular-nums tracking-tight">{st.value}</div>
            </div>
          );
        })}
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50 via-white to-teal-50 p-4 shadow-sm">
        <MapPin className="absolute -right-2 -bottom-3 w-20 h-20 text-emerald-600 opacity-[0.08] pointer-events-none" aria-hidden />
        <div className="relative z-10 flex items-center justify-between mb-2">
          <span className="text-sm font-semibold text-emerald-900">Kelengkapan data</span>
          <span className="text-sm font-extrabold text-emerald-700 tabular-nums">{s.completeness}%</span>
        </div>
        <div className="relative z-10 h-2.5 rounded-full bg-emerald-100/80 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all"
            style={{ width: `${Math.min(100, Math.max(0, s.completeness))}%` }}
          />
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2"><span className="w-1.5 h-4 rounded-full bg-gradient-to-b from-emerald-400 to-teal-600" />Status data</h3>
          <div className="relative h-56 w-full">
            {hasStatusData ? (
              <canvas ref={statusCanvasRef} />
            ) : (
              <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                Belum ada data rekod
              </p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
          <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2"><span className="w-1.5 h-4 rounded-full bg-gradient-to-b from-violet-400 to-purple-600" />Jumlah data mengikut menu</h3>
          <div className="relative h-56 w-full">
            {hasMenuData ? (
              <canvas ref={menuCanvasRef} />
            ) : (
              <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                Belum ada data mengikut menu
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-bold text-slate-800 mb-3">Kawasan paling banyak data (Top 10)</h3>
        <div className="relative h-64 w-full">
          {hasAreaData ? (
            <canvas ref={areaCanvasRef} />
          ) : (
            <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
              Belum ada data mengikut kawasan
            </p>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-800">Senarai menu</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50">
              <tr>
                <th className={TH}>Nama menu</th>
                <th className={TH}>Kategori</th>
                <th className={TH}>Soalan</th>
                <th className={TH}>Versi</th>
                <th className={TH}>Status</th>
              </tr>
            </thead>
            <tbody>
              {meta.menus
                .filter((m) => m.status !== 'deleted')
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((m) => (
                  <tr key={m.menuId} className="border-t border-slate-100">
                    <td className={TD}>
                      <span className="font-medium">{m.menuName}</span>
                      {m.description && <p className="text-[11px] text-slate-400 mt-0.5">{m.description}</p>}
                    </td>
                    <td className={TD}>{m.catCount ?? 0}</td>
                    <td className={TD}>{m.qCount ?? 0}</td>
                    <td className={TD}>{m.publishedVersion ? `v${m.publishedVersion}` : '—'}</td>
                    <td className={TD}>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          m.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {m.status === 'active' ? 'Aktif' : 'Tutup'}
                      </span>
                    </td>
                  </tr>
                ))}
              {meta.menus.filter((m) => m.status !== 'deleted').length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-400">
                    Belum ada menu — Admin pusat boleh cipta di tab Tetapan Borang
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Field input
// ============================================================================

function FieldInput({
  question,
  value,
  disabled,
  onChange,
}: {
  question: EaQuestion & { categoryName?: string };
  value: string | number | string[] | null | undefined;
  disabled?: boolean;
  onChange: (v: string | number | string[] | null) => void;
}) {
  const q = question;
  const common = { className: INPUT, disabled, id: q.questionId };
  const opts = q.options || [];

  let control: ReactNode;
  switch (q.fieldType) {
    case 'long_text':
      control = (
        <textarea
          {...common}
          rows={3}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    case 'number':
    case 'decimal':
    case 'currency':
    case 'year':
      control = (
        <input
          {...common}
          type="number"
          step={q.fieldType === 'number' || q.fieldType === 'year' ? 1 : 'any'}
          value={value === null || value === undefined ? '' : String(value)}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
      break;
    case 'date':
      control = (
        <input
          {...common}
          type="date"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
      break;
    case 'month':
      control = (
        <input
          {...common}
          type="month"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
      break;
    case 'time':
      control = (
        <input
          {...common}
          type="time"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
      break;
    case 'select':
      control = (
        <select
          {...common}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">— Pilih —</option>
          {opts.map((o) => (
            <option key={o.optionId} value={o.optionValue}>
              {o.optionLabel}
            </option>
          ))}
        </select>
      );
      break;
    case 'radio':
      control = (
        <div className="flex flex-wrap gap-3 pt-1">
          {opts.map((o) => (
            <label key={o.optionId} className="inline-flex items-center gap-1.5 text-sm text-slate-700">
              <input
                type="radio"
                name={q.questionId}
                disabled={disabled}
                checked={String(value) === o.optionValue}
                onChange={() => onChange(o.optionValue)}
                className="text-emerald-600 focus:ring-emerald-500"
              />
              {o.optionLabel}
            </label>
          ))}
        </div>
      );
      break;
    case 'checkbox':
      control = (
        <div className="flex flex-wrap gap-3 pt-1">
          {opts.map((o) => {
            const arr = Array.isArray(value) ? value : [];
            const checked = arr.includes(o.optionValue);
            return (
              <label key={o.optionId} className="inline-flex items-center gap-1.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={checked}
                  onChange={() => {
                    if (checked) onChange(arr.filter((x) => x !== o.optionValue));
                    else onChange([...arr, o.optionValue]);
                  }}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                {o.optionLabel}
              </label>
            );
          })}
        </div>
      );
      break;
    case 'yes_no':
      control = (
        <div className="flex gap-4 pt-1">
          {[
            { v: 'yes', l: 'Ya' },
            { v: 'no', l: 'Tidak' },
          ].map((o) => (
            <label key={o.v} className="inline-flex items-center gap-1.5 text-sm text-slate-700">
              <input
                type="radio"
                name={q.questionId}
                disabled={disabled}
                checked={String(value) === o.v}
                onChange={() => onChange(o.v)}
                className="text-emerald-600 focus:ring-emerald-500"
              />
              {o.l}
            </label>
          ))}
        </div>
      );
      break;
    case 'email':
      control = (
        <input
          {...common}
          type="email"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    case 'phone':
      control = (
        <input
          {...common}
          type="tel"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    case 'url':
      control = (
        <input
          {...common}
          type="url"
          placeholder="https://"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    default:
      control = (
        <input
          {...common}
          type="text"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }

  return (
    <div className={q.fieldType === 'long_text' || q.fieldType === 'checkbox' ? 'sm:col-span-2' : ''}>
      <label className={LABEL} htmlFor={q.questionId}>
        {q.questionLabel}
        {q.isRequired && <span className="text-rose-500 ml-0.5">*</span>}
        {q.unit && <span className="text-slate-400 font-normal ml-1">({q.unit})</span>}
      </label>
      {control}
      {q.description && <p className="text-[11px] text-slate-400 mt-0.5">{q.description}</p>}
    </div>
  );
}

function groupByCategory(qs: Array<EaQuestion & { categoryName: string }>) {
  const map = new Map<string, Array<EaQuestion & { categoryName: string }>>();
  qs.forEach((q) => {
    const k = q.categoryName || 'Umum';
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(q);
  });
  return Array.from(map.entries()).map(([name, items]) => ({ name, items }));
}

// ============================================================================
// Settings (Admin / Central only)
// ============================================================================

function SettingsPanel({
  meta,
  run,
  askDelete,
  onNotify,
}: {
  meta: EaMeta;
  run: (action: () => Promise<{ success: boolean; message: string }>) => Promise<boolean>;
  askDelete: (title: string, message: string, action: () => Promise<{ success: boolean; message: string }>) => void;
  onNotify: Notify;
}) {
  const [selectedMenuId, setSelectedMenuId] = useState(meta.menus[0]?.menuId || '');
  const [menuForm, setMenuForm] = useState({ menuId: '', menuName: '', description: '', icon: 'folder', status: 'active' as const });
  const [catForm, setCatForm] = useState({ categoryId: '', categoryName: '', description: '' });
  const [qForm, setQForm] = useState({
    questionId: '',
    categoryId: '',
    questionLabel: '',
    fieldType: 'short_text' as EaFieldType,
    description: '',
    unit: '',
    isRequired: false,
    showDashboard: false,
    optionsText: '',
  });
  const [showMenuForm, setShowMenuForm] = useState(false);
  const [showCatForm, setShowCatForm] = useState(false);
  const [showQForm, setShowQForm] = useState(false);

  const menus = meta.menus.filter((m) => m.status !== 'deleted').sort((a, b) => a.sortOrder - b.sortOrder);
  const cats = meta.categories
    .filter((c) => c.menuId === selectedMenuId && c.status !== 'deleted')
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const questions = meta.questions
    .filter((q) => cats.some((c) => c.categoryId === q.categoryId) && q.status !== 'deleted')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  function openNewMenu() {
    setMenuForm({ menuId: '', menuName: '', description: '', icon: 'folder', status: 'active' });
    setShowMenuForm(true);
  }
  function openEditMenu(m: EaMenu) {
    setMenuForm({
      menuId: m.menuId,
      menuName: m.menuName,
      description: m.description,
      icon: m.icon,
      status: m.status === 'inactive' ? 'inactive' : 'active',
    } as typeof menuForm);
    setShowMenuForm(true);
  }

  async function submitMenu(e: FormEvent) {
    e.preventDefault();
    if (!menuForm.menuName.trim()) {
      onNotify('error', 'E-Area', 'Sila isiNama menu');
      return;
    }
    const ok = await run(() =>
      saveEaMenu({
        menuId: menuForm.menuId || undefined,
        menuName: menuForm.menuName.trim(),
        description: menuForm.description,
        icon: menuForm.icon,
        status: menuForm.status,
      }),
    );
    if (ok) setShowMenuForm(false);
  }

  function openNewCat() {
    if (!selectedMenuId) {
      onNotify('error', 'E-Area', 'Pilih menu dahulu');
      return;
    }
    setCatForm({ categoryId: '', categoryName: '', description: '' });
    setShowCatForm(true);
  }

  async function submitCat(e: FormEvent) {
    e.preventDefault();
    if (!catForm.categoryName.trim()) {
      onNotify('error', 'E-Area', 'Sila isi nama kategori');
      return;
    }
    const ok = await run(() =>
      saveEaCategory({
        categoryId: catForm.categoryId || undefined,
        menuId: selectedMenuId,
        categoryName: catForm.categoryName.trim(),
        description: catForm.description,
      }),
    );
    if (ok) setShowCatForm(false);
  }

  function openNewQ(categoryId: string) {
    setQForm({
      questionId: '',
      categoryId,
      questionLabel: '',
      fieldType: 'short_text',
      description: '',
      unit: '',
      isRequired: false,
      showDashboard: false,
      optionsText: '',
    });
    setShowQForm(true);
  }

  function openEditQ(q: EaQuestion) {
    setQForm({
      questionId: q.questionId,
      categoryId: q.categoryId,
      questionLabel: q.questionLabel,
      fieldType: q.fieldType,
      description: q.description,
      unit: q.unit,
      isRequired: q.isRequired,
      showDashboard: q.showDashboard,
      optionsText: (q.options || []).map((o) => o.optionLabel).join('\n'),
    });
    setShowQForm(true);
  }

  async function submitQ(e: FormEvent) {
    e.preventDefault();
    if (!qForm.questionLabel.trim()) {
      onNotify('error', 'E-Area', 'Sila isiNamaSoalan');
      return;
    }
    const needOpts = ['select', 'radio', 'checkbox'].includes(qForm.fieldType);
    const options = needOpts
      ? qForm.optionsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((label, i) => ({ optionLabel: label, optionValue: label, sortOrder: i + 1 }))
      : [];
    if (needOpts && !options.length) {
      onNotify('error', 'E-Area', 'Sila masukkan sekurang-kurangnya 1 pilihan (satu baris satu)');
      return;
    }
    const ok = await run(() =>
      saveEaQuestion({
        questionId: qForm.questionId || undefined,
        categoryId: qForm.categoryId,
        questionLabel: qForm.questionLabel.trim(),
        fieldType: qForm.fieldType,
        description: qForm.description,
        unit: qForm.unit,
        isRequired: qForm.isRequired,
        showDashboard: qForm.showDashboard,
        options,
      }),
    );
    if (ok) setShowQForm(false);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3 text-xs text-emerald-900">
        <strong>Admin pusat</strong> boleh cipta/edit/padam menu, kategori dan soalan sepenuhnya.
        Data dipisah jelas mengikut kawasan (satu kawasan + satu menu = satu set data).
      </div>

      {/* Menus */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800">Menu borang</h3>
          <button type="button" className={BTN_PRIMARY} onClick={openNewMenu}>
            <Plus className="w-3.5 h-3.5" /> Tambah menu
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className={TH}>Nama</th>
                <th className={TH}>Slug</th>
                <th className={TH}>Status</th>
                <th className={TH}></th>
              </tr>
            </thead>
            <tbody>
              {menus.map((m) => (
                <tr
                  key={m.menuId}
                  className={`border-t border-slate-100 cursor-pointer ${selectedMenuId === m.menuId ? 'bg-emerald-50/60' : 'hover:bg-slate-50'}`}
                  onClick={() => setSelectedMenuId(m.menuId)}
                >
                  <td className={TD}>
                    <span className="font-medium">{m.menuName}</span>
                  </td>
                  <td className={`${TD} text-slate-400`}>{m.menuSlug}</td>
                  <td className={TD}>{m.status === 'active' ? 'Aktif' : 'Tutup'}</td>
                  <td className={TD}>
                    <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="p-1.5 rounded-lg hover:bg-slate-100" onClick={() => openEditMenu(m)}>
                        <Pencil className="w-3.5 h-3.5 text-slate-500" />
                      </button>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg hover:bg-rose-50"
                        onClick={() =>
                          askDelete('Padam menu', `Padam menu "${m.menuName}" dan data berkaitan?`, () => deleteEaMenu(m.menuId))
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      </button>
                      <button
                        type="button"
                        className={BTN_GHOST}
                        onClick={() => void run(() => publishEaForm(m.menuId))}
                      >
                        Publish
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Categories + Questions for selected menu */}
      {selectedMenuId && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">Kategori</h3>
              <button type="button" className={BTN_PRIMARY} onClick={openNewCat}>
                <Plus className="w-3.5 h-3.5" /> Tambah kategori
              </button>
            </div>
            <ul className="divide-y divide-slate-100">
              {cats.map((c) => (
                <li key={c.categoryId} className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-slate-800">{c.categoryName}</div>
                    {c.description && <div className="text-[11px] text-slate-400">{c.description}</div>}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button
                      type="button"
                      className="p-1.5 rounded-lg hover:bg-slate-100 text-xs font-semibold text-emerald-700"
                      onClick={() => openNewQ(c.categoryId)}
                    >
                      + Soalan
                    </button>
                    <button
                      type="button"
                      className="p-1.5 rounded-lg hover:bg-rose-50"
                      onClick={() =>
                        askDelete('Padam kategori', `Padam kategori "${c.categoryName}"?`, () => deleteEaCategory(c.categoryId))
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    </button>
                  </div>
                </li>
              ))}
              {cats.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">Belum ada kategori</li>}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800">Soalan / medan isi</h3>
            </div>
            <ul className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {questions.map((q) => {
                const cat = cats.find((c) => c.categoryId === q.categoryId);
                return (
                  <li key={q.questionId} className="px-4 py-2.5 flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-800">
                        {q.questionLabel}
                        {q.isRequired && <span className="text-rose-500 ml-0.5">*</span>}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {cat?.categoryName} · {FIELD_TYPES.find((f) => f.value === q.fieldType)?.label || q.fieldType}
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button type="button" className="p-1.5 rounded-lg hover:bg-slate-100" onClick={() => openEditQ(q)}>
                        <Pencil className="w-3.5 h-3.5 text-slate-500" />
                      </button>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg hover:bg-rose-50"
                        onClick={() =>
                          askDelete('Padam soalan', `Padam soalan "${q.questionLabel}"?`, () => deleteEaQuestion(q.questionId))
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      </button>
                    </div>
                  </li>
                );
              })}
              {questions.length === 0 && (
                <li className="px-4 py-6 text-center text-sm text-slate-400">Belum ada soalan</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Modal: Menu */}
      {showMenuForm && (
        <Modal title={menuForm.menuId ? 'Edit menu' : 'Tambah menu'} onClose={() => setShowMenuForm(false)}>
          <form onSubmit={(e) => void submitMenu(e)} className="space-y-3">
            <div>
              <label className={LABEL}>Nama menu *</label>
              <input className={INPUT} value={menuForm.menuName} onChange={(e) => setMenuForm({ ...menuForm, menuName: e.target.value })} />
            </div>
            <div>
              <label className={LABEL}>Penerangan</label>
              <input className={INPUT} value={menuForm.description} onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })} />
            </div>
            <div>
              <label className={LABEL}>Status</label>
              <select
                className={INPUT}
                value={menuForm.status}
                onChange={(e) => setMenuForm({ ...menuForm, status: e.target.value as 'active' })}
              >
                <option value="active">Aktif</option>
                <option value="inactive">Tutup</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_GHOST} onClick={() => setShowMenuForm(false)}>
                <X className="w-3.5 h-3.5" /> Batal
              </button>
              <button type="submit" className={BTN_PRIMARY}>
                <Save className="w-3.5 h-3.5" /> Simpan
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Category */}
      {showCatForm && (
        <Modal title="Tambah kategori" onClose={() => setShowCatForm(false)}>
          <form onSubmit={(e) => void submitCat(e)} className="space-y-3">
            <div>
              <label className={LABEL}>Nama kategori *</label>
              <input className={INPUT} value={catForm.categoryName} onChange={(e) => setCatForm({ ...catForm, categoryName: e.target.value })} />
            </div>
            <div>
              <label className={LABEL}>Penerangan</label>
              <input className={INPUT} value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_GHOST} onClick={() => setShowCatForm(false)}>Batal</button>
              <button type="submit" className={BTN_PRIMARY}>Simpan</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Question */}
      {showQForm && (
        <Modal title={qForm.questionId ? 'Edit soalan' : 'Tambah soalan'} onClose={() => setShowQForm(false)}>
          <form onSubmit={(e) => void submitQ(e)} className="space-y-3">
            <div>
              <label className={LABEL}>NamaSoalan *</label>
              <input className={INPUT} value={qForm.questionLabel} onChange={(e) => setQForm({ ...qForm, questionLabel: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL}>Jenis medan</label>
                <select
                  className={INPUT}
                  value={qForm.fieldType}
                  onChange={(e) => setQForm({ ...qForm, fieldType: e.target.value as EaFieldType })}
                >
                  {FIELD_TYPES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL}>Unit</label>
                <input className={INPUT} value={qForm.unit} onChange={(e) => setQForm({ ...qForm, unit: e.target.value })} placeholder="cth. orang, Rp" />
              </div>
            </div>
            <div>
              <label className={LABEL}>Penerangan</label>
              <input className={INPUT} value={qForm.description} onChange={(e) => setQForm({ ...qForm, description: e.target.value })} />
            </div>
            {['select', 'radio', 'checkbox'].includes(qForm.fieldType) && (
              <div>
                <label className={LABEL}>Pilihan (satu baris satu)</label>
                <textarea
                  className={INPUT}
                  rows={4}
                  value={qForm.optionsText}
                  onChange={(e) => setQForm({ ...qForm, optionsText: e.target.value })}
                  placeholder={'Pilihan 1\nPilihan 2'}
                />
              </div>
            )}
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={qForm.isRequired}
                  onChange={(e) => setQForm({ ...qForm, isRequired: e.target.checked })}
                  className="rounded text-emerald-600"
                />
                Wajib isi
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={qForm.showDashboard}
                  onChange={(e) => setQForm({ ...qForm, showDashboard: e.target.checked })}
                  className="rounded text-emerald-600"
                />
                Papar di Dashboard
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_GHOST} onClick={() => setShowQForm(false)}>Batal</button>
              <button type="submit" className={BTN_PRIMARY}>Simpan</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
          <h3 className="text-sm font-bold text-slate-800">{title}</h3>
          <button type="button" className="p-1 rounded-lg hover:bg-slate-100" onClick={onClose}>
            <X className="w-4 h-4 text-slate-500" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}



// ============================================================================
// E-Area di halaman utama (Dashboard)
// ============================================================================

interface HomeSectionProps {
  onOpen: () => void;
  onNotify: Notify;
}

/** Bahagian E-Area di Dashboard utama: muat data sendiri + pautan ke menu E-Area */
export function EAreaHomeSection({ onOpen, onNotify }: HomeSectionProps) {
  const [meta, setMeta] = useState<EaMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setMeta(await fetchEaMeta());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuatkan data E-Area';
      setError(msg);
      onNotify('error', 'E-Area', msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="space-y-4" aria-label="Dashboard E-Area">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-green-600 to-emerald-500 text-white flex items-center justify-center shadow-sm">
            <MapPin className="w-4 h-4" />
          </span>
          E-Area
        </h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat semula
          </button>
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-green-600 to-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:opacity-95"
          >
            Buka menu
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading && !meta && (
        <p className="text-xs text-slate-400 text-center py-8">Memuatkan dashboard E-Area...</p>
      )}
      {error && !meta && (
        <p className="text-xs text-rose-600 text-center py-6">{error}</p>
      )}
      {meta && <DashboardPanel meta={meta} />}
    </section>
  );
}

// silence unused
void newLocalId;
