/**
 * ============================================================================
 * src/components/StaffChecklistPanel.tsx — เช็กลิสต์ความครบถ้วนของพนักงานในแต่ละ Y / Z / R
 * ============================================================================
 * 1. ทุกระดับ (ยกเว้น Viewer) ติ๊กได้ว่าแต่ละพื้นที่ในขอบเขตของตัวเองมีพนักงานแต่ละประเภทครบหรือไม่
 *    - Central เห็นทุก Y/Z/R, Y เห็นตัวเอง + Z/R ใต้สังกัด, Z เห็นตัวเอง + R ใต้สังกัด, R เห็นเฉพาะตัวเอง
 * 2. เฉพาะแอดมินส่วนกลาง (Central) เพิ่ม / แก้ไข / ลบ "ประเภท" ที่ให้ติ๊กได้
 * 3. บันทึกทันทีที่ติ๊ก (Optimistic Update) และย้อนค่าเมื่อบันทึกไม่สำเร็จ
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, ClipboardCheck, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  fetchSettingsData,
  fetchStaffChecklist,
  saveStaffChecklistType,
  setStaffChecklistStatus,
} from '../services/api';
import type {
  SettingsData,
  StaffChecklistLevel,
  StaffChecklistStatus,
  StaffChecklistType,
  UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

type ChecklistLevel = StaffChecklistLevel;

interface AreaRow {
  id: string;
  name: string;
  parent: string;
}

interface StaffChecklistPanelProps {
  currentUser: UserProfile;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const LEVEL_TABS: Array<{ key: ChecklistLevel; label: string }> = [
  { key: 'Province', label: 'Wilayah (Y)' },
  { key: 'District', label: 'Daerah (Z)' },
  { key: 'SubDistrict', label: 'Mukim (R)' },
];

const ALL_LEVELS: ChecklistLevel[] = ['Province', 'District', 'SubDistrict'];
const LEVEL_SHORT: Record<ChecklistLevel, string> = { Province: 'Y', District: 'Z', SubDistrict: 'R' };

/** ปุ่มเลือกระดับ Y / Z / R (เลือกได้หลายระดับ) */
function LevelPicker({
  value,
  onChange,
}: {
  value: ChecklistLevel[];
  onChange: (next: ChecklistLevel[]) => void;
}) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Peringkat paparan">
      {ALL_LEVELS.map((l) => {
        const on = value.includes(l);
        return (
          <button
            key={l}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== l) : [...value, l])}
            className={`w-9 h-9 rounded-lg text-xs font-bold border transition-colors ${
              on
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
            }`}
          >
            {LEVEL_SHORT[l]}
          </button>
        );
      })}
    </div>
  );
}

function statusKey(level: ChecklistLevel, areaId: string, typeId: string): string {
  return `${level}|${areaId}|${typeId}`;
}

export function StaffChecklistPanel({ currentUser, onNotify }: StaffChecklistPanelProps) {
  const isCentral = currentUser.level === 'Central';
  const canEdit = currentUser.role !== 'Viewer';

  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [types, setTypes] = useState<StaffChecklistType[]>([]);
  const [statusMap, setStatusMap] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [levelTab, setLevelTab] = useState<ChecklistLevel | null>(null);

  // จัดการประเภท (Central เท่านั้น)
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeLevels, setNewTypeLevels] = useState<ChecklistLevel[]>(ALL_LEVELS);
  const [editingTypeLevels, setEditingTypeLevels] = useState<ChecklistLevel[]>(ALL_LEVELS);
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [editingTypeName, setEditingTypeName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<StaffChecklistType | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    try {
      const [geo, checklist] = await Promise.all([fetchSettingsData(), fetchStaffChecklist()]);
      setSettings(geo);
      setTypes(checklist.types);
      const next: Record<string, boolean> = {};
      for (const s of checklist.statuses) {
        next[statusKey(s.areaLevel, s.areaId, s.typeId)] = s.isComplete;
      }
      setStatusMap(next);
    } catch (err) {
      onNotify('error', 'Gagal Memuatkan Senarai Semak', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  /** รายชื่อพื้นที่ในขอบเขตสิทธิ์ของผู้ใช้ แยกตามระดับ Y / Z / R */
  const areaRows = useMemo<Record<ChecklistLevel, AreaRow[]>>(() => {
    const empty: Record<ChecklistLevel, AreaRow[]> = { Province: [], District: [], SubDistrict: [] };
    if (!settings) return empty;
    const lvl = currentUser.level;
    const aid = currentUser.areaId;
    const provName = new Map(settings.provinces.map((p) => [p.id, p.name]));
    const distById = new Map(settings.districts.map((d) => [d.id, d]));

    empty.Province = settings.provinces
      .filter((p) => lvl === 'Central' || (lvl === 'Province' && p.id === aid))
      .map((p) => ({ id: p.id, name: p.name, parent: '' }));

    empty.District = settings.districts
      .filter(
        (d) =>
          lvl === 'Central' ||
          (lvl === 'Province' && d.provId === aid) ||
          (lvl === 'District' && d.id === aid),
      )
      .map((d) => ({ id: d.id, name: d.name, parent: provName.get(d.provId) || d.provId }));

    empty.SubDistrict = settings.subDistricts
      .filter((s) => {
        const dist = distById.get(s.distId);
        return (
          lvl === 'Central' ||
          (lvl === 'Province' && dist?.provId === aid) ||
          (lvl === 'District' && s.distId === aid) ||
          (lvl === 'SubDistrict' && s.id === aid)
        );
      })
      .map((s) => ({ id: s.id, name: s.name, parent: distById.get(s.distId)?.name || s.distId }));

    return empty;
  }, [settings, currentUser.level, currentUser.areaId]);

  const visibleTabs = LEVEL_TABS.filter((t) => areaRows[t.key].length > 0);
  const activeLevel: ChecklistLevel | null =
    levelTab && visibleTabs.some((t) => t.key === levelTab) ? levelTab : visibleTabs[0]?.key || null;
  const rows = activeLevel ? areaRows[activeLevel] : [];
  // แสดงเฉพาะประเภทที่กำหนดให้ใช้กับระดับที่เลือกอยู่
  const activeTypes = useMemo(
    () => (activeLevel ? types.filter((t) => t.levels.includes(activeLevel)) : []),
    [types, activeLevel],
  );

  /** จำนวนพื้นที่ที่ติ๊กครบทุกประเภทในระดับที่เลือก */
  const completeCount = useMemo(() => {
    if (!activeLevel || activeTypes.length === 0) return 0;
    return rows.filter((r) => activeTypes.every((t) => statusMap[statusKey(activeLevel, r.id, t.id)])).length;
  }, [rows, activeTypes, statusMap, activeLevel]);

  async function handleToggle(level: ChecklistLevel, areaId: string, typeId: string, next: boolean) {
    const key = statusKey(level, areaId, typeId);
    setStatusMap((prev) => ({ ...prev, [key]: next }));
    try {
      await setStaffChecklistStatus({ areaLevel: level, areaId, typeId, isComplete: next });
    } catch (err) {
      setStatusMap((prev) => ({ ...prev, [key]: !next }));
      onNotify('error', 'Gagal Menyimpan', err instanceof Error ? err.message : 'Ralat pelayan');
    }
  }

  async function handleAddType(e: FormEvent) {
    e.preventDefault();
    if (!newTypeName.trim()) return;
    if (newTypeLevels.length === 0) {
      onNotify('error', 'Peringkat Diperlukan', 'Sila pilih sekurang-kurangnya satu peringkat (Y / Z / R)');
      return;
    }
    setBusy(true);
    try {
      const res = await saveStaffChecklistType({
        action: 'add',
        name: newTypeName.trim(),
        levels: newTypeLevels,
      });
      onNotify('success', 'Berjaya', res.message);
      setNewTypeName('');
      setNewTypeLevels(ALL_LEVELS);
      await loadAll();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat menambah jenis');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEditType(id: string) {
    if (!editingTypeName.trim()) return;
    if (editingTypeLevels.length === 0) {
      onNotify('error', 'Peringkat Diperlukan', 'Sila pilih sekurang-kurangnya satu peringkat (Y / Z / R)');
      return;
    }
    setBusy(true);
    try {
      const res = await saveStaffChecklistType({
        action: 'edit',
        id,
        name: editingTypeName.trim(),
        levels: editingTypeLevels,
      });
      onNotify('success', 'Berjaya', res.message);
      setEditingTypeId(null);
      await loadAll();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat mengemas kini jenis');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await saveStaffChecklistType({ action: 'delete', id: deleteTarget.id });
      onNotify('success', 'Dipadam', res.message);
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : 'Tidak dapat memadam jenis');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
        <div className="p-2.5 bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-xl shrink-0">
          <ClipboardCheck className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900">Senarai Semak Kakitangan</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Tandakan jika kakitangan setiap jenis sudah lengkap di setiap kawasan Y / Z / R
          </p>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500 py-10 text-center">Sedang memuatkan senarai semak...</p>
      ) : (
        <>
          {/* เลือกระดับ Y / Z / R */}
          {visibleTabs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                {visibleTabs.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setLevelTab(t.key)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      activeLevel === t.key
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <p className="text-xs font-semibold text-slate-600">
                Lengkap:{' '}
                <span className="font-mono tabular-nums text-emerald-700">
                  {completeCount} / {rows.length}
                </span>{' '}
                kawasan
              </p>
            </div>
          )}

          {activeTypes.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
              {isCentral
                ? 'Belum ada jenis kakitangan untuk peringkat ini. Tambah jenis di bahagian bawah.'
                : 'Belum ada jenis kakitangan ditetapkan untuk peringkat ini oleh Pentadbir Pusat.'}
            </p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
              Tiada kawasan dalam skop anda.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Kawasan</th>
                    {activeTypes.map((t) => (
                      <th key={t.id} className="px-3 py-3 text-center whitespace-nowrap">
                        {t.name}
                      </th>
                    ))}
                    <th className="px-4 py-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => {
                    const done = activeLevel
                      ? activeTypes.filter((t) => statusMap[statusKey(activeLevel, r.id, t.id)]).length
                      : 0;
                    const allDone = done === activeTypes.length;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{r.name}</div>
                          {r.parent && <div className="text-[11px] text-slate-400">{r.parent}</div>}
                        </td>
                        {activeTypes.map((t) => {
                          const checked = Boolean(
                            activeLevel && statusMap[statusKey(activeLevel, r.id, t.id)],
                          );
                          return (
                            <td key={t.id} className="px-3 py-3 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!canEdit}
                                onChange={(e) =>
                                  activeLevel && void handleToggle(activeLevel, r.id, t.id, e.target.checked)
                                }
                                aria-label={`${r.name} — ${t.name}`}
                                className="w-5 h-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:cursor-not-allowed"
                              />
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold font-mono tabular-nums ${
                              allDone ? 'text-emerald-700' : 'text-amber-600'
                            }`}
                          >
                            {allDone ? 'Lengkap' : `${done}/${activeTypes.length}`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* จัดการประเภท (เฉพาะส่วนกลาง) */}
          {isCentral && (
            <div className="border border-slate-200 rounded-xl p-4 space-y-4">
              <h4 className="text-sm font-bold text-slate-900">Urus Jenis Kakitangan</h4>

              <form onSubmit={handleAddType} className="flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="text"
                  value={newTypeName}
                  onChange={(e) => setNewTypeName(e.target.value)}
                  placeholder="Nama jenis baharu, cth. Pengerusi"
                  className="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                />
                <LevelPicker value={newTypeLevels} onChange={setNewTypeLevels} />
                <button
                  type="submit"
                  disabled={busy || !newTypeName.trim() || newTypeLevels.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 rounded-lg transition-all"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Jenis
                </button>
              </form>

              <ul className="divide-y divide-slate-100">
                {types.map((t) => (
                  <li key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                    {editingTypeId === t.id ? (
                      <>
                        <input
                          type="text"
                          value={editingTypeName}
                          onChange={(e) => setEditingTypeName(e.target.value)}
                          className="flex-1 min-w-0 px-3 py-1.5 text-sm bg-white border border-blue-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                        <LevelPicker value={editingTypeLevels} onChange={setEditingTypeLevels} />
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSaveEditType(t.id)}
                            title="Simpan"
                            className="p-2 text-emerald-700 hover:bg-emerald-50 rounded-lg"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTypeId(null)}
                            title="Batal"
                            className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-medium text-slate-800 truncate">{t.name}</span>
                          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1.5 py-0.5 shrink-0">
                            {ALL_LEVELS.filter((l) => t.levels.includes(l))
                              .map((l) => LEVEL_SHORT[l])
                              .join(' · ')}
                          </span>
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTypeId(t.id);
                              setEditingTypeName(t.name);
                              setEditingTypeLevels(t.levels);
                            }}
                            title="Sunting"
                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(t)}
                            title="Padam"
                            className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="Padam Jenis Kakitangan?"
        message={`Jenis "${deleteTarget?.name || ''}" dan semua tanda semak berkaitan di setiap kawasan akan dipadam.`}
        confirmLabel="Ya, Padam"
        danger
        loading={busy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
