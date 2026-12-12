/**
 * ============================================================================
 * src/components/MeetingView.tsx — E-MS (Rekod Mesyuarat)
 * ============================================================================
 * 1. Central urus jenis mesyuarat + jawatan wajib hadir (dari Senarai Semak Kakitangan)
 * 2. Setiap peringkat (Y/Z/R) rekod mesyuarat: tarikh, kod auto MS#, jenis, kehadiran, butiran
 * 3. Dashboard ringkasan bilangan mesyuarat mengikut jenis dalam skop pengguna
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  CheckSquare,
  ClipboardList,
  Loader2,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  deleteMeeting,
  fetchMeetingMeta,
  fetchMeetings,
  fetchSettingsData,
  saveMeeting,
  saveMeetingType,
} from '../services/api';
import type {
  MeetingRecord,
  MeetingType,
  MeetingTypeRole,
  SettingsData,
  StaffChecklistLevel,
  StaffChecklistType,
  UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface MeetingViewProps {
  currentUser: UserProfile;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const LEVELS: StaffChecklistLevel[] = ['Province', 'District', 'SubDistrict'];
const LEVEL_LABEL: Record<StaffChecklistLevel, string> = {
  Province: 'Y',
  District: 'Z',
  SubDistrict: 'R',
};

type TabKey = 'dashboard' | 'records' | 'types';

export function MeetingView({ currentUser, onNotify }: MeetingViewProps) {
  const isCentral = currentUser.level === 'Central';
  const canEdit = currentUser.role !== 'Viewer';

  const [tab, setTab] = useState<TabKey>('dashboard');
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [types, setTypes] = useState<MeetingType[]>([]);
  const [typeRoles, setTypeRoles] = useState<MeetingTypeRole[]>([]);
  const [staffTypes, setStaffTypes] = useState<StaffChecklistType[]>([]);
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);

  // Form rekod
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formLevel, setFormLevel] = useState<StaffChecklistLevel>(
    currentUser.level === 'Central' || currentUser.level === 'Village'
      ? 'Province'
      : (currentUser.level as StaffChecklistLevel),
  );
  const [formAreaId, setFormAreaId] = useState(currentUser.areaId || '');
  const [formTypeId, setFormTypeId] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formDetails, setFormDetails] = useState('');
  const [formAttended, setFormAttended] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  // Jenis mesyuarat form (Central)
  const [typeName, setTypeName] = useState('');
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [rolesByLevel, setRolesByLevel] = useState<Record<StaffChecklistLevel, string[]>>({
    Province: [],
    District: [],
    SubDistrict: [],
  });
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'meeting' | 'type'; id: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [meta, list, sData] = await Promise.all([
        fetchMeetingMeta(),
        fetchMeetings(),
        fetchSettingsData(),
      ]);
      setTypes(meta.types);
      setTypeRoles(meta.typeRoles);
      setStaffTypes(meta.staffTypes);
      setMeetings(list);
      setSettings(sData);
    } catch (err) {
      onNotify('error', 'Gagal memuatkan E-MS', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  /** Kawasan yang pengguna boleh pilih mengikut skop */
  const areaOptions = useMemo(() => {
    if (!settings) return [] as Array<{ id: string; name: string; level: StaffChecklistLevel }>;
    const uLevel = currentUser.level;
    const uArea = currentUser.areaId;
    const out: Array<{ id: string; name: string; level: StaffChecklistLevel }> = [];

    const provs =
      uLevel === 'Central'
        ? settings.provinces
        : settings.provinces.filter((p) => p.id === uArea || uLevel !== 'Province');
    // Province list
    if (uLevel === 'Central') {
      for (const p of settings.provinces) out.push({ id: p.id, name: p.name, level: 'Province' });
      for (const d of settings.districts) out.push({ id: d.id, name: d.name, level: 'District' });
      for (const s of settings.subDistricts) out.push({ id: s.id, name: s.name, level: 'SubDistrict' });
    } else if (uLevel === 'Province') {
      out.push(...settings.provinces.filter((p) => p.id === uArea).map((p) => ({ id: p.id, name: p.name, level: 'Province' as const })));
      const distIds = new Set(settings.districts.filter((d) => d.provId === uArea).map((d) => d.id));
      for (const d of settings.districts.filter((d) => d.provId === uArea)) {
        out.push({ id: d.id, name: d.name, level: 'District' });
      }
      for (const s of settings.subDistricts.filter((s) => distIds.has(s.distId))) {
        out.push({ id: s.id, name: s.name, level: 'SubDistrict' });
      }
    } else if (uLevel === 'District') {
      out.push(...settings.districts.filter((d) => d.id === uArea).map((d) => ({ id: d.id, name: d.name, level: 'District' as const })));
      for (const s of settings.subDistricts.filter((s) => s.distId === uArea)) {
        out.push({ id: s.id, name: s.name, level: 'SubDistrict' });
      }
    } else if (uLevel === 'SubDistrict') {
      out.push(...settings.subDistricts.filter((s) => s.id === uArea).map((s) => ({ id: s.id, name: s.name, level: 'SubDistrict' as const })));
    }
    return out;
  }, [settings, currentUser]);

  const areasForLevel = useMemo(
    () => areaOptions.filter((a) => a.level === formLevel),
    [areaOptions, formLevel],
  );

  const requiredRoles = useMemo(() => {
    if (!formTypeId) return [] as StaffChecklistType[];
    const ids = typeRoles
      .filter((r) => r.meetingTypeId === formTypeId && r.areaLevel === formLevel)
      .map((r) => r.staffTypeId);
    return staffTypes.filter((t) => ids.includes(t.id));
  }, [formTypeId, formLevel, typeRoles, staffTypes]);

  const summary = useMemo(() => {
    const byType = types.map((t) => ({
      typeId: t.id,
      typeName: t.name,
      count: meetings.filter((m) => m.meetingTypeId === t.id).length,
    }));
    return { total: meetings.length, byType };
  }, [meetings, types]);

  function openCreate() {
    setEditingId(null);
    const defaultLevel =
      currentUser.level === 'Central' || currentUser.level === 'Village'
        ? 'Province'
        : (currentUser.level as StaffChecklistLevel);
    setFormLevel(defaultLevel);
    const firstArea = areaOptions.find((a) => a.level === defaultLevel);
    setFormAreaId(firstArea?.id || currentUser.areaId || '');
    setFormTypeId(types[0]?.id || '');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormDetails('');
    setFormAttended({});
    setShowForm(true);
  }

  function openEdit(m: MeetingRecord) {
    setEditingId(m.id);
    setFormLevel(m.areaLevel);
    setFormAreaId(m.areaId);
    setFormTypeId(m.meetingTypeId);
    setFormDate(m.meetingDate.slice(0, 10));
    setFormDetails(m.details || '');
    const att: Record<string, boolean> = {};
    for (const a of m.attendees || []) att[a.staffTypeId] = a.attended;
    setFormAttended(att);
    setShowForm(true);
  }

  async function handleSaveMeeting(e: FormEvent) {
    e.preventDefault();
    if (!formAreaId || !formTypeId || !formDate) {
      onNotify('error', 'Data tidak lengkap', 'Sila lengkapkan kawasan, jenis dan tarikh');
      return;
    }
    setSaving(true);
    try {
      const attendees = requiredRoles.map((r) => ({
        staffTypeId: r.id,
        attended: Boolean(formAttended[r.id]),
      }));
      const res = await saveMeeting({
        id: editingId || undefined,
        areaLevel: formLevel,
        areaId: formAreaId,
        meetingTypeId: formTypeId,
        meetingDate: formDate,
        details: formDetails,
        attendees,
      });
      if (!res.success) {
        onNotify('error', 'Gagal menyimpan', res.message);
        return;
      }
      onNotify('success', 'Berjaya', res.message + (res.code ? ` (${res.code})` : ''));
      setShowForm(false);
      await loadAll();
    } catch (err) {
      onNotify('error', 'Gagal menyimpan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  function startEditType(t: MeetingType) {
    setEditingTypeId(t.id);
    setTypeName(t.name);
    const next: Record<StaffChecklistLevel, string[]> = {
      Province: [],
      District: [],
      SubDistrict: [],
    };
    for (const r of typeRoles.filter((x) => x.meetingTypeId === t.id)) {
      next[r.areaLevel] = [...(next[r.areaLevel] || []), r.staffTypeId];
    }
    setRolesByLevel(next);
  }

  function resetTypeForm() {
    setEditingTypeId(null);
    setTypeName('');
    setRolesByLevel({ Province: [], District: [], SubDistrict: [] });
  }

  async function handleSaveType(e: FormEvent) {
    e.preventDefault();
    if (!typeName.trim()) {
      onNotify('error', 'Nama diperlukan');
      return;
    }
    setSaving(true);
    try {
      const res = await saveMeetingType({
        action: editingTypeId ? 'update' : 'create',
        id: editingTypeId || undefined,
        name: typeName.trim(),
        rolesByLevel,
      });
      if (!res.success) {
        onNotify('error', 'Gagal', res.message);
        return;
      }
      onNotify('success', 'Berjaya', res.message);
      resetTypeForm();
      await loadAll();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      if (deleteTarget.kind === 'meeting') {
        const res = await deleteMeeting(deleteTarget.id);
        if (!res.success) onNotify('error', 'Gagal', res.message);
        else onNotify('success', 'Berjaya', res.message);
      } else {
        const res = await saveMeetingType({ action: 'delete', id: deleteTarget.id });
        if (!res.success) onNotify('error', 'Gagal', res.message);
        else onNotify('success', 'Berjaya', res.message);
      }
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      onNotify('error', 'Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  function areaName(level: StaffChecklistLevel, id: string): string {
    if (!settings) return id;
    if (level === 'Province') return settings.provinces.find((p) => p.id === id)?.name || id;
    if (level === 'District') return settings.districts.find((d) => d.id === id)?.name || id;
    return settings.subDistricts.find((s) => s.id === id)?.name || id;
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500 gap-2">
        <Loader2 className="w-5 h-5 animate-spin" />
        Memuatkan E-MS...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-indigo-600" />
            E-MS — Rekod Mesyuarat
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Rekod, urus jenis mesyuarat dan pantau kehadiran mengikut peringkat Y / Z / R
          </p>
        </div>
        {canEdit && tab === 'records' && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Rekod Baharu
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { key: 'dashboard' as const, label: 'Dashboard', icon: CalendarDays },
            { key: 'records' as const, label: 'Rekod Mesyuarat', icon: CheckSquare },
            ...(isCentral
              ? [{ key: 'types' as const, label: 'Jenis Mesyuarat', icon: Settings2 }]
              : []),
          ] as Array<{ key: TabKey; label: string; icon: typeof CalendarDays }>
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                active
                  ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-sm border border-transparent'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Dashboard */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white p-4 shadow-md">
              <CalendarDays className="absolute -right-1 -bottom-1 w-16 h-16 opacity-[0.18] pointer-events-none" aria-hidden />
              <p className="relative z-10 text-[11px] font-medium opacity-90">Jumlah Mesyuarat</p>
              <p className="relative z-10 text-2xl font-extrabold mt-1 font-mono tabular-nums tracking-tight">
                {summary.total}
              </p>
            </div>
            {summary.byType.slice(0, 3).map((t, i) => {
              const tones = [
                'from-sky-500 to-blue-600',
                'from-emerald-500 to-teal-600',
                'from-amber-500 to-orange-600',
              ];
              const icons = [ClipboardList, Users, CheckSquare];
              const Icon = icons[i % icons.length];
              return (
                <div
                  key={t.typeId}
                  className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${tones[i % tones.length]} text-white p-4 shadow-md`}
                >
                  <Icon className="absolute -right-1 -bottom-1 w-16 h-16 opacity-[0.18] pointer-events-none" aria-hidden />
                  <p className="relative z-10 text-[11px] font-medium opacity-90 truncate" title={t.typeName}>
                    {t.typeName}
                  </p>
                  <p className="relative z-10 text-2xl font-extrabold mt-1 font-mono tabular-nums tracking-tight">
                    {t.count}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 via-white to-violet-50 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-indigo-100/80 flex items-center gap-2">
              <span className="w-1.5 h-4 rounded-full bg-gradient-to-b from-indigo-400 to-violet-600" />
              <h3 className="text-sm font-bold text-slate-800">Ringkasan mengikut Jenis</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Jenis Mesyuarat</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Bilangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.byType.length === 0 && (
                    <tr>
                      <td colSpan={2} className="px-4 py-6 text-center text-slate-400">
                        Tiada jenis mesyuarat lagi. {isCentral ? 'Sila tambah di tab Jenis Mesyuarat.' : ''}
                      </td>
                    </tr>
                  )}
                  {summary.byType.map((t) => (
                    <tr key={t.typeId} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-medium text-slate-800">{t.typeName}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                        {t.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
              <span className="w-1.5 h-4 rounded-full bg-gradient-to-b from-sky-400 to-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Mesyuarat Terkini</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Kod</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Tarikh</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Jenis</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Kawasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {meetings.slice(0, 10).map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{m.code}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">{m.meetingDate.slice(0, 10)}</td>
                      <td className="px-4 py-2.5">{m.meetingTypeName || m.meetingTypeId}</td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1">
                          <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                            {LEVEL_LABEL[m.areaLevel]}
                          </span>
                          {areaName(m.areaLevel, m.areaId)}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {meetings.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        Tiada rekod mesyuarat
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Records list */}
      {tab === 'records' && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">Kod</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Tarikh</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Jenis</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Kawasan</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Kehadiran</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {meetings.map((m) => {
                  const attended = (m.attendees || []).filter((a) => a.attended).length;
                  const total = (m.attendees || []).length;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{m.code}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">{m.meetingDate.slice(0, 10)}</td>
                      <td className="px-4 py-2.5">{m.meetingTypeName || m.meetingTypeId}</td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1">
                          <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                            {LEVEL_LABEL[m.areaLevel]}
                          </span>
                          {areaName(m.areaLevel, m.areaId)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        {total ? `${attended}/${total}` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canEdit && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(m)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                              title="Edit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'meeting', id: m.id })}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                              title="Padam"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {meetings.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      Tiada rekod. {canEdit ? 'Klik "Rekod Baharu" untuk mula.' : ''}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Types management (Central) */}
      {tab === 'types' && isCentral && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <form
            onSubmit={handleSaveType}
            className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {editingTypeId ? 'Edit Jenis Mesyuarat' : 'Tambah Jenis Mesyuarat'}
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Nama Jenis</label>
              <input
                value={typeName}
                onChange={(e) => setTypeName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Contoh: Mesyuarat Bulanan"
              />
            </div>
            {LEVELS.map((level) => (
              <div key={level}>
                <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
                  Jawatan wajib hadir — Peringkat {LEVEL_LABEL[level]}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {staffTypes
                    .filter((st) => st.levels.includes(level))
                    .map((st) => {
                      const on = (rolesByLevel[level] || []).includes(st.id);
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            setRolesByLevel((prev) => {
                              const cur = new Set(prev[level] || []);
                              if (cur.has(st.id)) cur.delete(st.id);
                              else cur.add(st.id);
                              return { ...prev, [level]: Array.from(cur) };
                            });
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                            on
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {st.name}
                        </button>
                      );
                    })}
                  {staffTypes.filter((st) => st.levels.includes(level)).length === 0 && (
                    <span className="text-[11px] text-slate-400">Tiada jawatan dalam Senarai Semak</span>
                  )}
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : editingTypeId ? 'Kemas Kini' : 'Tambah'}
              </button>
              {editingTypeId && (
                <button
                  type="button"
                  onClick={resetTypeForm}
                  className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Senarai Jenis</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Nama</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Jawatan Wajib</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {types.map((t) => {
                    const roles = typeRoles.filter((r) => r.meetingTypeId === t.id);
                    const label = LEVELS.map((lv) => {
                      const names = roles
                        .filter((r) => r.areaLevel === lv)
                        .map((r) => staffTypes.find((s) => s.id === r.staffTypeId)?.name || r.staffTypeId);
                      if (!names.length) return null;
                      return `${LEVEL_LABEL[lv]}: ${names.join(', ')}`;
                    }).filter(Boolean);
                    return (
                      <tr key={t.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 font-medium text-slate-800">{t.name}</td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {label.length ? label.join(' · ') : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEditType(t)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'type', id: t.id })}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {types.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                        Tiada jenis mesyuarat. Tambah di panel kiri.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal form rekod */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/40">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-4 py-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingId ? 'Edit Rekod Mesyuarat' : 'Rekod Mesyuarat Baharu'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMeeting} className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Peringkat</label>
                  <select
                    value={formLevel}
                    onChange={(e) => {
                      const lv = e.target.value as StaffChecklistLevel;
                      setFormLevel(lv);
                      const first = areaOptions.find((a) => a.level === lv);
                      setFormAreaId(first?.id || '');
                      setFormAttended({});
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {LEVELS.filter((lv) => areaOptions.some((a) => a.level === lv)).map((lv) => (
                      <option key={lv} value={lv}>
                        {LEVEL_LABEL[lv]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Kawasan</label>
                  <select
                    value={formAreaId}
                    onChange={(e) => setFormAreaId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {areasForLevel.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Tarikh</label>
                <input
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Jenis Mesyuarat</label>
                <select
                  value={formTypeId}
                  onChange={(e) => {
                    setFormTypeId(e.target.value);
                    setFormAttended({});
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                >
                  <option value="">— Pilih —</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {types.length === 0 && (
                  <p className="text-[11px] text-amber-600 mt-1">
                    Tiada jenis mesyuarat. Minta admin Pusat menambah jenis dahulu.
                  </p>
                )}
              </div>

              {requiredRoles.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                    Kehadiran (tandakan yang hadir)
                  </label>
                  <div className="space-y-1.5">
                    {requiredRoles.map((r) => (
                      <label
                        key={r.id}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-100 hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(formAttended[r.id])}
                          onChange={(e) =>
                            setFormAttended((prev) => ({ ...prev, [r.id]: e.target.checked }))
                          }
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-sm text-slate-800">{r.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Butiran Mesyuarat</label>
                <textarea
                  value={formDetails}
                  onChange={(e) => setFormDetails(e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                  placeholder="Agenda / keputusan / catatan..."
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || !formTypeId}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : editingId ? 'Kemas Kini' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'type' ? 'Padam Jenis Mesyuarat?' : 'Padam Rekod Mesyuarat?'}
        message={
          deleteTarget?.kind === 'type'
            ? 'Jenis ini akan dipadam. Pastikan tiada rekod mesyuarat yang menggunakannya.'
            : 'Rekod mesyuarat ini akan dipadam secara kekal.'
        }
        confirmLabel="Padam"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
