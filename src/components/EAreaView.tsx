/**
 * ============================================================================
 * src/components/EAreaView.tsx — เมนู E-Area (ระบบบันทึกข้อมูลแบบฟอร์มยืดหยุ่น)
 * ============================================================================
 * พอร์ตแนวคิดจาก E-AREA MANAGEMENT (Google Apps Script) เข้า SPO-Smart
 * - แยกข้อมูลชัดเจนตามพื้นที่ (จังหวัด / อำเภอ / ตำบล / หมู่บ้าน)
 * - แอดมินส่วนกลาง (Admin / Central) ตั้งค่าเมนู หมวดหมู่ คำถาม ได้ทั้งหมด
 * - ผู้ใช้ระดับพื้นที่กรอก/ส่ง/ดูสถานะเฉพาะพื้นที่ของตน
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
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
  { value: 'short_text', label: 'ข้อความสั้น' },
  { value: 'long_text', label: 'ข้อความยาว' },
  { value: 'number', label: 'ตัวเลข' },
  { value: 'decimal', label: 'ทศนิยม' },
  { value: 'currency', label: 'จำนวนเงิน' },
  { value: 'date', label: 'วันที่' },
  { value: 'month', label: 'เดือน' },
  { value: 'year', label: 'ปี' },
  { value: 'time', label: 'เวลา' },
  { value: 'select', label: 'เลือกจากรายการ' },
  { value: 'radio', label: 'เลือกหนึ่งตัวเลือก' },
  { value: 'checkbox', label: 'เลือกได้หลายตัวเลือก' },
  { value: 'yes_no', label: 'ใช่ / ไม่ใช่' },
  { value: 'email', label: 'อีเมล' },
  { value: 'phone', label: 'เบอร์โทร' },
  { value: 'url', label: 'เว็บไซต์' },
];

const STATUS_LABEL: Record<EaRecordStatus, string> = {
  draft: 'ฉบับร่าง',
  submitted: 'ส่งแล้ว',
  approved: 'อนุมัติแล้ว',
  reopened: 'เปิดให้แก้ไข',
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
  return err instanceof Error ? err.message : 'เกิดข้อผิดพลาดที่ไม่คาดคิด';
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

  // Entry state — เลือกพื้นที่ + เมนู แล้วกรอก
  const [entryAreaLevel, setEntryAreaLevel] = useState<AreaLevel>(
    currentUser.level === 'Central' ? 'SubDistrict' : currentUser.level,
  );
  const [entryAreaId, setEntryAreaId] = useState(currentUser.areaId || '');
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
    // ผู้ใช้ระดับพื้นที่เห็นเฉพาะพื้นที่ของตนและลูก
    return meta.areas.filter((a) => {
      if (a.level === currentUser.level && a.id === currentUser.areaId) return true;
      // ถ้าเป็น Province ให้เห็น District/SubDistrict ลูกได้ (ฝั่ง API กรองหลัก)
      return true;
    });
  }, [meta, isAdmin, currentUser]);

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
      onNotify('error', 'E-Area', 'กรุณาเลือกพื้นที่และเมนู');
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
    // ตรวจ required
    for (const q of entryQuestions) {
      if (!q.isRequired) continue;
      const v = formValues[q.questionId];
      if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) {
        onNotify('error', 'E-Area', `กรุณากรอก "${q.questionLabel}"`);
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
    { id: 'dashboard', label: 'ภาพรวม', icon: LayoutDashboard, visible: true },
    { id: 'entry', label: 'บันทึกข้อมูล', icon: ClipboardList, visible: true },
    { id: 'settings', label: 'ตั้งค่าแบบฟอร์ม', icon: Settings2, visible: isAdmin },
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
        <p className="text-xs text-slate-400 text-center py-12">กำลังโหลดข้อมูล E-Area...</p>
      ) : !meta ? (
        <p className="text-xs text-rose-600 text-center py-12">ไม่สามารถโหลดข้อมูล E-Area ได้</p>
      ) : (
        <>
          {tab === 'dashboard' && <DashboardPanel meta={meta} />}
          {tab === 'entry' && (
            <div className="space-y-4">
              {/* เลือกพื้นที่ + เมนู */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <MapPin className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-800">เลือกพื้นที่และเมนู (แยกข้อมูลตามพื้นที่ชัดเจน)</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={LABEL}>ระดับพื้นที่</label>
                    <select
                      className={INPUT}
                      value={entryAreaLevel}
                      disabled={!isAdmin && currentUser.level !== 'Central'}
                      onChange={(e) => {
                        setEntryAreaLevel(e.target.value as AreaLevel);
                        setEntryAreaId('');
                      }}
                    >
                      {(['Province', 'District', 'SubDistrict', 'Village'] as AreaLevel[]).map((lv) => (
                        <option key={lv} value={lv}>
                          {lv === 'Province'
                            ? 'จังหวัด'
                            : lv === 'District'
                              ? 'อำเภอ'
                              : lv === 'SubDistrict'
                                ? 'ตำบล'
                                : 'หมู่บ้าน'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL}>พื้นที่</label>
                    <select
                      className={INPUT}
                      value={entryAreaId}
                      onChange={(e) => setEntryAreaId(e.target.value)}
                    >
                      <option value="">— เลือกพื้นที่ —</option>
                      {areaOptions
                        .filter((a) => a.level === entryAreaLevel)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL}>เมนูแบบฟอร์ม</label>
                    <select
                      className={INPUT}
                      value={entryMenuId}
                      onChange={(e) => setEntryMenuId(e.target.value)}
                    >
                      <option value="">— เลือกเมนู —</option>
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
                    <span className="text-slate-500">สถานะ:</span>
                    <span className={`px-2 py-0.5 rounded-full font-semibold ${STATUS_CLASS[record.status]}`}>
                      {STATUS_LABEL[record.status]}
                    </span>
                    {record.updatedAt && (
                      <span className="text-slate-400">อัปเดตล่าสุด {new Date(record.updatedAt).toLocaleString('th-TH')}</span>
                    )}
                  </div>
                )}
              </div>

              {/* ฟอร์มกรอก */}
              {entryMenuId && entryAreaId ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-5">
                  {entryQuestions.length === 0 ? (
                    <p className="text-sm text-slate-400 text-center py-8">
                      ยังไม่มีคำถามในเมนูนี้ — แอดมินส่วนกลางไปตั้งค่าที่แท็บ &quot;ตั้งค่าแบบฟอร์ม&quot;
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
                          <Save className="w-3.5 h-3.5" /> บันทึกร่าง
                        </button>
                        <button type="button" className={BTN_PRIMARY} disabled={saving} onClick={() => void handleSubmit()}>
                          <Send className="w-3.5 h-3.5" /> ส่งข้อมูล
                        </button>
                      </>
                    )}
                    {isAdmin && record?.status === 'submitted' && (
                      <button type="button" className={BTN_PRIMARY} disabled={saving} onClick={() => void handleApprove()}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> อนุมัติ
                      </button>
                    )}
                    {isAdmin && (record?.status === 'submitted' || record?.status === 'approved') && (
                      <button type="button" className={BTN_GHOST} disabled={saving} onClick={() => void handleReopen()}>
                        <Undo2 className="w-3.5 h-3.5" /> เปิดให้แก้ไข
                      </button>
                    )}
                    {!canEditRecord && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Eye className="w-3.5 h-3.5" /> โหมดดูอย่างเดียว (สถานะ: {STATUS_LABEL[record?.status || 'draft']})
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-400 text-center py-10">เลือกพื้นที่และเมนูเพื่อเริ่มบันทึกข้อมูล</p>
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
        confirmLabel="ยืนยัน"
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
// Dashboard
// ============================================================================

function DashboardPanel({ meta }: { meta: EaMeta }) {
  const s = meta.summary;
  const stats: Array<{ label: string; value: string | number; tone?: string }> = [
    { label: 'เมนูแบบฟอร์ม', value: s.menus },
    { label: 'หัวข้อคำถาม', value: s.questions },
    { label: 'พื้นที่ที่มีข้อมูล', value: s.areasWithData },
    { label: 'พื้นที่ยังไม่บันทึก', value: s.areasWithoutData, tone: 'text-slate-500' },
    { label: 'รอตรวจสอบ', value: s.pending, tone: 'text-amber-600' },
    { label: 'อนุมัติแล้ว', value: s.approved, tone: 'text-emerald-600' },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {stats.map((st) => (
          <div key={st.label} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className={`text-xl font-bold ${st.tone || 'text-slate-800'}`}>{st.value}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{st.label}</div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-semibold text-slate-700">ความครบถ้วนของข้อมูล</span>
          <span className="text-sm font-bold text-emerald-700">{s.completeness}%</span>
        </div>
        <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all"
            style={{ width: `${Math.min(100, Math.max(0, s.completeness))}%` }}
          />
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-800">รายการเมนู</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50">
              <tr>
                <th className={TH}>ชื่อเมนู</th>
                <th className={TH}>หมวด</th>
                <th className={TH}>คำถาม</th>
                <th className={TH}>เวอร์ชัน</th>
                <th className={TH}>สถานะ</th>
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
                        {m.status === 'active' ? 'ใช้งาน' : 'ปิด'}
                      </span>
                    </td>
                  </tr>
                ))}
              {meta.menus.filter((m) => m.status !== 'deleted').length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-400">
                    ยังไม่มีเมนู — แอดมินส่วนกลางสร้างได้ที่แท็บตั้งค่าแบบฟอร์ม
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
          <option value="">— เลือก —</option>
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
            { v: 'yes', l: 'ใช่' },
            { v: 'no', l: 'ไม่ใช่' },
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
    const k = q.categoryName || 'ทั่วไป';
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
      onNotify('error', 'E-Area', 'กรุณากรอกชื่อเมนู');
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
      onNotify('error', 'E-Area', 'เลือกเมนูก่อน');
      return;
    }
    setCatForm({ categoryId: '', categoryName: '', description: '' });
    setShowCatForm(true);
  }

  async function submitCat(e: FormEvent) {
    e.preventDefault();
    if (!catForm.categoryName.trim()) {
      onNotify('error', 'E-Area', 'กรุณากรอกชื่อหมวดหมู่');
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
      onNotify('error', 'E-Area', 'กรุณากรอกชื่อคำถาม');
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
      onNotify('error', 'E-Area', 'กรุณาระบุตัวเลือกอย่างน้อย 1 รายการ (บรรทัดละ 1)');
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
        <strong>แอดมินส่วนกลาง</strong> สามารถสร้าง/แก้ไข/ลบเมนู หมวดหมู่ และคำถามได้ทั้งหมด
        ข้อมูลที่ผู้ใช้กรอกจะถูกแยกตามพื้นที่อย่างชัดเจน (หนึ่งพื้นที่ + หนึ่งเมนู = หนึ่งชุดข้อมูล)
      </div>

      {/* Menus */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800">เมนูแบบฟอร์ม</h3>
          <button type="button" className={BTN_PRIMARY} onClick={openNewMenu}>
            <Plus className="w-3.5 h-3.5" /> เพิ่มเมนู
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className={TH}>ชื่อ</th>
                <th className={TH}>Slug</th>
                <th className={TH}>สถานะ</th>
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
                  <td className={TD}>{m.status === 'active' ? 'ใช้งาน' : 'ปิด'}</td>
                  <td className={TD}>
                    <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="p-1.5 rounded-lg hover:bg-slate-100" onClick={() => openEditMenu(m)}>
                        <Pencil className="w-3.5 h-3.5 text-slate-500" />
                      </button>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg hover:bg-rose-50"
                        onClick={() =>
                          askDelete('ลบเมนู', `ลบเมนู "${m.menuName}" และข้อมูลที่เกี่ยวข้อง?`, () => deleteEaMenu(m.menuId))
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
              <h3 className="text-sm font-bold text-slate-800">หมวดหมู่</h3>
              <button type="button" className={BTN_PRIMARY} onClick={openNewCat}>
                <Plus className="w-3.5 h-3.5" /> เพิ่มหมวด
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
                      + คำถาม
                    </button>
                    <button
                      type="button"
                      className="p-1.5 rounded-lg hover:bg-rose-50"
                      onClick={() =>
                        askDelete('ลบหมวดหมู่', `ลบหมวด "${c.categoryName}"?`, () => deleteEaCategory(c.categoryId))
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    </button>
                  </div>
                </li>
              ))}
              {cats.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">ยังไม่มีหมวดหมู่</li>}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800">คำถาม / ช่องกรอก</h3>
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
                          askDelete('ลบคำถาม', `ลบคำถาม "${q.questionLabel}"?`, () => deleteEaQuestion(q.questionId))
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      </button>
                    </div>
                  </li>
                );
              })}
              {questions.length === 0 && (
                <li className="px-4 py-6 text-center text-sm text-slate-400">ยังไม่มีคำถาม</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Modal: Menu */}
      {showMenuForm && (
        <Modal title={menuForm.menuId ? 'แก้ไขเมนู' : 'เพิ่มเมนู'} onClose={() => setShowMenuForm(false)}>
          <form onSubmit={(e) => void submitMenu(e)} className="space-y-3">
            <div>
              <label className={LABEL}>ชื่อเมนู *</label>
              <input className={INPUT} value={menuForm.menuName} onChange={(e) => setMenuForm({ ...menuForm, menuName: e.target.value })} />
            </div>
            <div>
              <label className={LABEL}>คำอธิบาย</label>
              <input className={INPUT} value={menuForm.description} onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })} />
            </div>
            <div>
              <label className={LABEL}>สถานะ</label>
              <select
                className={INPUT}
                value={menuForm.status}
                onChange={(e) => setMenuForm({ ...menuForm, status: e.target.value as 'active' })}
              >
                <option value="active">ใช้งาน</option>
                <option value="inactive">ปิด</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_GHOST} onClick={() => setShowMenuForm(false)}>
                <X className="w-3.5 h-3.5" /> ยกเลิก
              </button>
              <button type="submit" className={BTN_PRIMARY}>
                <Save className="w-3.5 h-3.5" /> บันทึก
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Category */}
      {showCatForm && (
        <Modal title="เพิ่มหมวดหมู่" onClose={() => setShowCatForm(false)}>
          <form onSubmit={(e) => void submitCat(e)} className="space-y-3">
            <div>
              <label className={LABEL}>ชื่อหมวดหมู่ *</label>
              <input className={INPUT} value={catForm.categoryName} onChange={(e) => setCatForm({ ...catForm, categoryName: e.target.value })} />
            </div>
            <div>
              <label className={LABEL}>คำอธิบาย</label>
              <input className={INPUT} value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_GHOST} onClick={() => setShowCatForm(false)}>ยกเลิก</button>
              <button type="submit" className={BTN_PRIMARY}>บันทึก</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Question */}
      {showQForm && (
        <Modal title={qForm.questionId ? 'แก้ไขคำถาม' : 'เพิ่มคำถาม'} onClose={() => setShowQForm(false)}>
          <form onSubmit={(e) => void submitQ(e)} className="space-y-3">
            <div>
              <label className={LABEL}>ชื่อคำถาม *</label>
              <input className={INPUT} value={qForm.questionLabel} onChange={(e) => setQForm({ ...qForm, questionLabel: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL}>ประเภทช่องกรอก</label>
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
                <label className={LABEL}>หน่วย</label>
                <input className={INPUT} value={qForm.unit} onChange={(e) => setQForm({ ...qForm, unit: e.target.value })} placeholder="เช่น คน, บาท" />
              </div>
            </div>
            <div>
              <label className={LABEL}>คำอธิบาย</label>
              <input className={INPUT} value={qForm.description} onChange={(e) => setQForm({ ...qForm, description: e.target.value })} />
            </div>
            {['select', 'radio', 'checkbox'].includes(qForm.fieldType) && (
              <div>
                <label className={LABEL}>ตัวเลือก (บรรทัดละ 1)</label>
                <textarea
                  className={INPUT}
                  rows={4}
                  value={qForm.optionsText}
                  onChange={(e) => setQForm({ ...qForm, optionsText: e.target.value })}
                  placeholder={'ตัวเลือกที่ 1\nตัวเลือกที่ 2'}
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
                บังคับกรอก
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={qForm.showDashboard}
                  onChange={(e) => setQForm({ ...qForm, showDashboard: e.target.checked })}
                  className="rounded text-emerald-600"
                />
                แสดงบน Dashboard
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_GHOST} onClick={() => setShowQForm(false)}>ยกเลิก</button>
              <button type="submit" className={BTN_PRIMARY}>บันทึก</button>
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

// silence unused
void newLocalId;
