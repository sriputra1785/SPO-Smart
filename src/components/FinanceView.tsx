/**
 * src/components/FinanceView.tsx — เมนู Kewangan (บันทึกรายรับรายคน)
 *
 * Y = Province · Z = District · R = SubDistrict
 *  - Central / Y : บันทึกของ Y, Z, R ในขอบเขต · Z : ของ Z ตนเองและ R ใน Z · R : ของตนเอง
 *  - Kakitangan : ทุกตำแหน่งใน Senarai Semak Kakitangan ของระดับนั้น (พร้อมสถานะติ๊ก)
 *  - Kelompok   : สมาชิกของแต่ละ G ของพื้นที่ (คนเดียวกันใช้ยอดเดียว ตามเลขบัตรประชาชน)
 *  - ยอดระดับ R ถูกรวมเข้ายอดของ R อัตโนมัติ
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CircleDollarSign, Loader2, Pencil, RotateCcw, Save, Undo2, UserRound } from 'lucide-react';
import {
  fetchFinanceRoster,
  fetchFinanceTypes,
  fetchFinanceYears,
  fetchStaffChecklist,
  saveFinanceMembers,
} from '../services/api';
import { useAreaHierarchy } from './AreaScopePicker';
import type { FinanceLevel, FinanceMember, FinancePeriod, FinanceRoster } from '../utils/financeMembers';
import type { FinanceType, FinanceYear, UserProfile } from '../types';

type Notify = (type: 'success' | 'error' | 'info', title: string, description?: string) => void;

interface Props {
  currentUser: UserProfile;
  onNotify: Notify;
}

const MONTHS = [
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

const SELECT =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 disabled:bg-slate-50 disabled:text-slate-500';
const LABEL = 'block text-[11px] font-bold text-slate-500 mb-1';
const CELL_INPUT =
  'w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-right font-mono tabular-nums text-sm text-slate-900 placeholder:text-slate-300 shadow-xs transition focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 hover:border-slate-300';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed';
const BTN_GHOST =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed';

interface RowValue {
  v1: string;
  v2: string;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : 'Ralat tidak dijangka';
}

function formatMoney(val: number): string {
  return `Rp ${val.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** แปลงข้อความที่กรอกเป็นตัวเลข ('' = 0) — คืน NaN เมื่อไม่ถูกต้อง */
function parseAmount(text: string): number {
  const clean = text.replace(/,/g, '').trim();
  if (clean === '') return 0;
  if (!/^\d*\.?\d+$|^\d+\.$/.test(clean)) return Number.NaN;
  return Number(clean);
}

function numToText(n: number): string {
  return n ? String(n) : '';
}

const LEVEL_LABEL: Record<FinanceLevel, string> = { Province: 'Y', District: 'Z', SubDistrict: 'R' };
const EMPTY_ROSTER: FinanceRoster = { groups: [], members: [], legacyTotal: 0 };
const TH = 'sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-4 py-3';

export function FinanceView({ currentUser, onNotify }: Props) {
  const userLevel = currentUser.level;
  const own = currentUser.areaId;
  const levels: FinanceLevel[] =
    userLevel === 'Central' || userLevel === 'Province'
      ? ['Province', 'District', 'SubDistrict']
      : userLevel === 'District'
        ? ['District', 'SubDistrict']
        : ['SubDistrict'];

  // ---------- master data ----------
  const [years, setYears] = useState<FinanceYear[]>([]);
  const [types, setTypes] = useState<FinanceType[]>([]);
  const [booting, setBooting] = useState(true);

  const [year, setYear] = useState('');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [typeId, setTypeId] = useState('');

  // ---------- เลือกระดับและพื้นที่ ----------
  const { data: hierarchy } = useAreaHierarchy();
  const [level, setLevel] = useState<FinanceLevel>(levels[0]);
  const [provSel, setProvSel] = useState(userLevel === 'Province' ? own : '');
  const [distSel, setDistSel] = useState(userLevel === 'District' ? own : '');
  const [subSel, setSubSel] = useState(userLevel === 'SubDistrict' ? own : '');
  const [groupId, setGroupId] = useState('');
  const areaId = level === 'Province' ? provSel : level === 'District' ? distSel : subSel;

  const districtOptions = (hierarchy?.districts ?? []).filter((d) => !provSel || d.provId === provSel);
  const subOptions = (hierarchy?.subDistricts ?? []).filter((s) => userLevel === 'SubDistrict' || s.distId === distSel);
  const areaName =
    (level === 'Province' ? hierarchy?.provinces : level === 'District' ? hierarchy?.districts : hierarchy?.subDistricts)?.find(
      (a) => a.id === areaId,
    )?.name || '';

  // ---------- รายชื่อและค่าที่กรอก ----------
  const [roster, setRoster] = useState<FinanceRoster>(EMPTY_ROSTER);
  const [values, setValues] = useState<Record<string, RowValue>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  /** ตำแหน่ง Senarai Semak ของระดับที่เลือก และว่าพื้นที่นี้ติ๊กว่ามีแล้วหรือไม่ */
  const [staff, setStaff] = useState<Array<{ key: string; ticked: boolean }>>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [saving, setSaving] = useState(false);
  /** แถวที่กำลังบันทึกรายคน และแถวที่เปิดแก้ไขยอดเดิม */
  const [savingKey, setSavingKey] = useState('');
  const [editing, setEditing] = useState<Set<string>>(new Set());

  const selectedType = useMemo(() => types.find((t) => t.id === typeId) || null, [types, typeId]);
  const twoCols = (selectedType?.colsCount ?? 1) === 2;
  const ready = !!year && !!month && !!selectedType && !!areaId;

  // ---------- โหลดปีและประเภท ----------
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [ys, ts] = await Promise.all([fetchFinanceYears(), fetchFinanceTypes()]);
        if (!alive) return;
        setYears(ys);
        setTypes(ts);
        const active = ys.find((y) => y.isActive) || ys[0];
        if (active) setYear(String(active.year));
        if (ts[0]) setTypeId(ts[0].id);
      } catch (err) {
        if (alive) onNotify('error', 'Kewangan', errMsg(err));
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [onNotify]);

  // ---------- โหลดรายชื่อ เมื่อปี/เดือน/ประเภท/พื้นที่เปลี่ยน ----------
  const period = useMemo<FinancePeriod>(
    () => ({ year, month, type: typeId, level, areaId }),
    [year, month, typeId, level, areaId],
  );

  const loadRoster = useCallback(
    async (isAlive: () => boolean) => {
      setRoster(EMPTY_ROSTER);
      setStaff([]);
      setValues({});
      setDirty(new Set());
      setEditing(new Set());
      if (!ready) return;
      setLoadingRecords(true);
      try {
        const [base, checklist] = await Promise.all([fetchFinanceRoster(period), fetchStaffChecklist()]);
        if (!isAlive()) return;
        const positions = checklist.types.filter(
          (t) =>
            t.levels.includes(period.level) &&
            !checklist.statuses.some(
              (c) => c.typeId === t.id && c.areaLevel === period.level && c.areaId === period.areaId && c.notRequired,
            ),
        );
        const saved = new Map(base.members.map((m) => [m.personKey, m]));
        const staffRows: FinanceMember[] = positions.map((t) => ({
          personKey: `SC:${t.id}`,
          name: t.name,
          idCard: '',
          position: t.name,
          groupIds: [],
          val1: saved.get(`SC:${t.id}`)?.val1 ?? 0,
          val2: saved.get(`SC:${t.id}`)?.val2 ?? 0,
        }));
        const staffKeys = new Set(staffRows.map((m) => m.personKey));
        const data = { ...base, members: [...staffRows, ...base.members.filter((m) => !staffKeys.has(m.personKey))] };
        setStaff(
          positions.map((t) => ({
            key: `SC:${t.id}`,
            ticked: checklist.statuses.some(
              (c) => c.typeId === t.id && c.areaLevel === period.level && c.areaId === period.areaId && c.isComplete,
            ),
          })),
        );
        setRoster(data);
        setValues(
          Object.fromEntries(data.members.map((m) => [m.personKey, { v1: numToText(m.val1), v2: numToText(m.val2) }])),
        );
      } catch (err) {
        if (isAlive()) onNotify('error', 'Kewangan', errMsg(err));
      } finally {
        if (isAlive()) setLoadingRecords(false);
      }
    },
    [ready, period, onNotify],
  );

  useEffect(() => {
    let alive = true;
    void loadRoster(() => alive);
    return () => {
      alive = false;
    };
  }, [loadRoster]);

  useEffect(() => setGroupId(''), [level, areaId]);

  function setCell(key: string, field: 'v1' | 'v2', text: string) {
    if (!/^[\d.,]*$/.test(text)) return;
    setValues((prev) => ({ ...prev, [key]: { ...(prev[key] || { v1: '', v2: '' }), [field]: text } }));
    setDirty((prev) => new Set(prev).add(key));
  }

  function resetChanges() {
    setValues(
      Object.fromEntries(roster.members.map((m) => [m.personKey, { v1: numToText(m.val1), v2: numToText(m.val2) }])),
    );
    setDirty(new Set());
    setEditing(new Set());
  }

  const without = (set: Set<string>, key: string) => new Set([...set].filter((k) => k !== key));
  const periodRef = useRef(period);
  periodRef.current = period;

  /** ยกเลิกการแก้ไขของคนเดียว */
  function cancelRow(m: FinanceMember) {
    setValues((prev) => ({ ...prev, [m.personKey]: { v1: numToText(m.val1), v2: numToText(m.val2) } }));
    setDirty((prev) => without(prev, m.personKey));
    setEditing((prev) => without(prev, m.personKey));
  }

  /** บันทึกเฉพาะคนเดียว โดยไม่โหลดใหม่ เพื่อไม่ให้ค่าที่กรอกค้างในแถวอื่นหาย */
  async function saveRow(m: FinanceMember) {
    if (!ready || saving || savingKey || !dirty.has(m.personKey)) return;
    const v = values[m.personKey] || { v1: '', v2: '' };
    const val1 = parseAmount(v.v1);
    const val2 = twoCols ? parseAmount(v.v2) : 0;
    if (Number.isNaN(val1) || Number.isNaN(val2)) {
      onNotify('error', 'Kewangan', `Nilai tidak sah: ${m.name}`);
      return;
    }
    const sentPeriod = period;
    setSavingKey(m.personKey);
    try {
      await saveFinanceMembers(sentPeriod, [{ ...m, val1, val2 }]);
      onNotify('success', 'Kewangan', `Berjaya menyimpan: ${m.name}`);
      // ผู้ใช้เปลี่ยนพื้นที่/เดือนระหว่างบันทึก ไม่ต้องอัปเดตตารางชุดใหม่
      if (periodRef.current !== sentPeriod) return;
      setRoster((prev) => ({
        ...prev,
        legacyTotal: 0,
        members: prev.members.map((x) => (x.personKey === m.personKey ? { ...x, val1, val2 } : x)),
      }));
      setDirty((prev) => without(prev, m.personKey));
      setEditing((prev) => without(prev, m.personKey));
    } catch (err) {
      onNotify('error', 'Kewangan', errMsg(err));
    } finally {
      setSavingKey('');
    }
  }

  const rowSum = (m: FinanceMember) => {
    const v = values[m.personKey];
    return v ? (parseAmount(v.v1) || 0) + (twoCols ? parseAmount(v.v2) || 0 : 0) : 0;
  };
  const sumOf = (list: FinanceMember[]) => list.reduce((n, m) => n + rowSum(m), 0);

  const byKey = new Map(roster.members.map((m) => [m.personKey, m]));
  const staffList = staff.flatMap((t) => byKey.get(t.key) ?? []);
  const tickedKeys = new Set(staff.filter((t) => t.ticked).map((t) => t.key));
  const groupSections = roster.groups
    .filter((g) => !groupId || g.id === groupId)
    .map((g) => ({ id: g.id, name: `Kelompok: ${g.name}`, list: roster.members.filter((m) => m.groupIds.includes(g.id)) }));
  /** เคยบันทึกไว้ แต่ไม่อยู่ใน Kelompok หรือ Senarai Semak แล้ว — ยอดยังนับอยู่ */
  const others = roster.members.filter((m) => m.groupIds.length === 0 && !staff.some((t) => t.key === m.personKey));
  const sections = [
    { id: 'staff', name: 'Senarai Semak Kakitangan', list: staffList },
    ...groupSections,
    ...(others.length > 0 ? [{ id: 'others', name: 'Tiada lagi dalam senarai', list: others }] : []),
  ];
  const peopleCount = new Set(groupSections.flatMap((s) => s.list.map((m) => m.personKey))).size;

  // ---------- บันทึก (บันทึกทุกคนที่แก้ไข แม้ถูกซ่อนด้วยตัวกรอง G) ----------
  async function handleSave() {
    if (!ready) return;
    const items: FinanceMember[] = [];
    for (const m of roster.members) {
      if (!dirty.has(m.personKey)) continue;
      const v = values[m.personKey] || { v1: '', v2: '' };
      const val1 = parseAmount(v.v1);
      const val2 = twoCols ? parseAmount(v.v2) : 0;
      if (Number.isNaN(val1) || Number.isNaN(val2)) {
        onNotify('error', 'Kewangan', `Nilai tidak sah: ${m.name}`);
        return;
      }
      items.push({ ...m, val1, val2 });
    }
    if (items.length === 0) {
      onNotify('info', 'Kewangan', 'Tiada perubahan untuk disimpan');
      return;
    }
    setSaving(true);
    try {
      const res = await saveFinanceMembers(period, items);
      await loadRoster(() => true);
      onNotify('success', 'Kewangan', res.message);
    } catch (err) {
      onNotify('error', 'Kewangan', errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  // ---------- Render ----------
  if (booting) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Memuatkan…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {(saving || !!savingKey) && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4" role="alertdialog" aria-modal="true" aria-label="Sedang menyimpan">
          <div className="flex w-64 flex-col items-center gap-3 rounded-2xl bg-white p-6 text-center shadow-xl">
            <Loader2 className="w-10 h-10 animate-spin text-emerald-600" />
            <p className="text-sm font-bold text-slate-900">Sedang menyimpan…</p>
            <p className="text-xs text-slate-500">Sila tunggu sebentar</p>
          </div>
        </div>
      )}
      <div>
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <CircleDollarSign className="w-5 h-5 text-lime-600" />
          Simpan Data Pendapatan
        </h2>
        <p className="text-xs text-slate-500 mt-1">Pilih peringkat dan kawasan — Senarai Semak Kakitangan dan ahli Kelompok Penduduk akan dipaparkan.</p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex gap-2">
          {levels.map((l) => (
            <button key={l} type="button" className={level === l ? BTN_PRIMARY : BTN_GHOST} onClick={() => setLevel(l)}>
              {LEVEL_LABEL[l]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          {userLevel === 'Central' && (
            <div>
              <label className={LABEL}>Y</label>
              <select className={SELECT} value={provSel} onChange={(e) => { setProvSel(e.target.value); setDistSel(''); setSubSel(''); }}>
                <option value="">— Pilih Y —</option>
                {hierarchy?.provinces.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          {level !== 'Province' && userLevel !== 'SubDistrict' && (
            <div>
              <label className={LABEL}>Z</label>
              <select
                className={SELECT}
                value={distSel}
                disabled={userLevel === 'District' || (userLevel === 'Central' && !provSel)}
                onChange={(e) => { setDistSel(e.target.value); setSubSel(''); }}
              >
                <option value="">— Pilih Z —</option>
                {districtOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          )}
          {level === 'SubDistrict' && (
            <div>
              <label className={LABEL}>R</label>
              <select className={SELECT} value={subSel} disabled={userLevel === 'SubDistrict'} onChange={(e) => setSubSel(e.target.value)}>
                <option value="">— Pilih R —</option>
                {subOptions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className={LABEL}>Kelompok Penduduk</label>
            <select className={SELECT} value={groupId} disabled={!areaId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Semua Kelompok</option>
              {roster.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={LABEL}>Tahun</label>
            <select className={SELECT} value={year} onChange={(e) => setYear(e.target.value)}>
              {years.length === 0 && <option value="">Tiada tahun kewangan</option>}
              {years.map((y) => (
                <option key={y.year} value={String(y.year)}>
                  {y.year}
                  {y.isActive ? '' : ' (Ditutup)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Bulan</label>
            <select className={SELECT} value={month} onChange={(e) => setMonth(e.target.value)}>
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Jenis Kewangan</label>
            <select className={SELECT} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              {types.length === 0 && <option value="">Tiada jenis kewangan</option>}
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-100">
          <div className="text-sm font-bold text-slate-900">
            {LEVEL_LABEL[level]}: {areaName || '—'} · {staffList.length} jawatan · {peopleCount} ahli
          </div>
          <div className="text-sm text-slate-600">
            Jumlah {LEVEL_LABEL[level]}: <span className="font-mono font-bold text-emerald-700">{formatMoney(sumOf(roster.members))}</span>
          </div>
        </div>

        {roster.legacyTotal > 0 && (
          <p className="px-5 py-2 text-xs text-amber-700 bg-amber-50">
            R ini mempunyai jumlah lama {formatMoney(roster.legacyTotal)}. Jumlah itu akan digantikan dengan jumlah individu apabila disimpan.
          </p>
        )}

        {!areaId || !ready ? (
          <p className="px-4 py-14 text-center text-sm text-slate-500">Sila pilih kawasan, tahun dan jenis kewangan.</p>
        ) : loadingRecords ? (
          <div className="py-14 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-emerald-600" /></div>
        ) : roster.members.length === 0 ? (
          <p className="px-4 py-14 text-center text-sm text-slate-500">
            Tiada jawatan dalam Senarai Semak dan tiada ahli Kelompok bagi {LEVEL_LABEL[level]} ini.
          </p>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <table className="min-w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-[11px] font-bold uppercase text-slate-500">
                  <th className={`${TH} text-left`}>Jawatan / Nama</th>
                  <th className={`${TH} text-right min-w-[10rem]`}>{twoCols ? 'Lajur 1' : 'Pendapatan'}</th>
                  {twoCols && <th className={`${TH} text-right min-w-[10rem]`}>Lajur 2</th>}
                  <th className={`${TH} text-center w-24`}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {sections.map((sec) => (
                  <Fragment key={sec.id}>
                    <tr>
                      <td colSpan={twoCols ? 4 : 3} className="bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 border-b border-emerald-100">
                        {sec.name} · {sec.list.length} · {formatMoney(sumOf(sec.list))}
                      </td>
                    </tr>
                    {sec.list.map((m) => {
                      const hasSaved = m.val1 > 0 || m.val2 > 0;
                      const changed = dirty.has(m.personKey);
                      const locked = hasSaved && !editing.has(m.personKey) && !changed;
                      const busy = savingKey === m.personKey;
                      return (
                      <tr key={m.personKey} className={dirty.has(m.personKey) ? 'bg-amber-50' : ''}>
                        <td className="border-b border-slate-100 px-4 py-2">
                          <div className="flex items-center gap-3">
                          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${hasSaved ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                            <UserRound className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <div>
                          <div className="font-semibold text-slate-800">{m.name}</div>
                          <div className="text-xs text-slate-400">
                            {sec.id === 'staff'
                              ? tickedKeys.has(m.personKey) ? '✓ Ada' : '✗ Belum ditanda'
                              : `${m.idCard || '—'}${m.groupIds.length > 1 ? ' · juga dalam Kelompok lain (satu jumlah)' : ''}`}
                          </div>
                          </div>
                          </div>
                        </td>
                        {(twoCols ? (['v1', 'v2'] as const) : (['v1'] as const)).map((f, n) => (
                          <td key={f} className="border-b border-slate-100 px-4 py-2">
                            <div className="relative">
                              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">Rp</span>
                              <input
                                inputMode="decimal"
                                className={`${CELL_INPUT}${locked ? ' !bg-slate-50 text-slate-500' : ''}`}
                                readOnly={locked || busy}
                                onKeyDown={(e) => { if (e.key === 'Enter') void saveRow(m); }}
                                value={values[m.personKey]?.[f] ?? ''}
                                placeholder="0"
                                aria-label={`${m.name} lajur ${n + 1}`}
                                onChange={(e) => setCell(m.personKey, f, e.target.value)}
                              />
                            </div>
                          </td>
                        ))}
                        <td className="border-b border-slate-100 px-4 py-2">
                          <div className="flex items-center justify-center gap-1.5">
                            {locked ? (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-label="Sudah disimpan" />
                                <button type="button" title="Edit" aria-label={`Edit ${m.name}`}
                                  className="rounded-lg bg-amber-100 p-2 text-amber-700 hover:bg-amber-200"
                                  onClick={() => setEditing((prev) => new Set(prev).add(m.personKey))}>
                                  <Pencil className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button type="button" title="Simpan" aria-label={`Simpan ${m.name}`}
                                  className="rounded-lg bg-emerald-600 p-2 text-white hover:bg-emerald-700 disabled:opacity-40"
                                  disabled={!changed || saving || !!savingKey}
                                  onClick={() => void saveRow(m)}>
                                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                                </button>
                                {(changed || editing.has(m.personKey)) && (
                                  <button type="button" title="Batal" aria-label={`Batal ${m.name}`}
                                    className="rounded-lg bg-slate-100 p-2 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
                                    disabled={busy}
                                    onClick={() => cancelRow(m)}>
                                    <Undo2 className="w-4 h-4" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-100">
          <button type="button" className={BTN_GHOST} disabled={dirty.size === 0 || saving || !!savingKey} onClick={resetChanges}>
            <RotateCcw className="w-4 h-4" /> Batal
          </button>
          <button type="button" className={BTN_PRIMARY} disabled={dirty.size === 0 || saving || !!savingKey} onClick={() => void handleSave()}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Simpan ({dirty.size})
          </button>
        </div>
      </div>
    </div>
  );
}
