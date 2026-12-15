/**
 * ============================================================================
 * src/components/FinanceView.tsx — เมนู Kewangan (Simpan Data Pendapatan)
 * ============================================================================
 * บันทึกรายรับรายเดือนแยกตามประเภทการเงินและ R (ตำบล)
 *
 * Y = Province (จังหวัด) · Z = District (อำเภอ) · R = SubDistrict (ตำบล)
 *
 *  - แอดมินส่วนกลาง : เลือก Y → เลือก Z → แถว R ใน Z นั้นปรากฏขึ้นอัตโนมัติ
 *  - แอดมิน Y       : เลือก Z ในจังหวัดตนเอง → แถว R ใน Z นั้นปรากฏขึ้นอัตโนมัติ
 *  - ผู้ใช้ระดับ Z   : ล็อกที่ Z ของตนเอง แถว R ปรากฏอัตโนมัติ
 *  - ผู้ใช้ระดับ R   : บันทึกเฉพาะ R ของตนเอง
 *
 * ฝั่งเซิร์ฟเวอร์ตรวจซ้ำว่า R ทุกแถวที่บันทึกอยู่ใน Z ที่เลือกจริง
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CircleDollarSign, Loader2, MapPin, RotateCcw, Save } from 'lucide-react';
import {
  fetchFinanceRecords,
  fetchFinanceTypes,
  fetchFinanceYears,
  saveFinanceRecords,
} from '../services/api';
import { AreaScopePicker, useAreaHierarchy } from './AreaScopePicker';
import type { FinanceType, FinanceYear, SubDistrictItem, UserProfile } from '../types';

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

export function FinanceView({ currentUser, onNotify }: Props) {
  const level = currentUser.level;
  /** Central / Y ต้องเลือก Z ก่อนบันทึก, Z ล็อกอัตโนมัติ, R/KP ใช้ขอบเขตตนเอง */
  const needsZ = level === 'Central' || level === 'Province';
  const usesZ = needsZ || level === 'District';

  // ---------- master data ----------
  const [years, setYears] = useState<FinanceYear[]>([]);
  const [types, setTypes] = useState<FinanceType[]>([]);
  const [booting, setBooting] = useState(true);

  const [year, setYear] = useState('');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [typeId, setTypeId] = useState('');

  // ---------- เลือก Z และ R ที่อยู่ใน Z ----------
  const { data: hierarchy } = useAreaHierarchy();
  const [districtId, setDistrictId] = useState('');
  const [zSubs, setZSubs] = useState<SubDistrictItem[]>([]);

  /** แถว R ที่แสดง: ผู้ใช้ Central/Y/Z → R ใน Z ที่เลือก, ผู้ใช้ R/KP → R ของตนเอง */
  const rows = useMemo<SubDistrictItem[]>(() => {
    const list = usesZ ? zSubs : hierarchy?.subDistricts ?? [];
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [usesZ, zSubs, hierarchy]);

  // ---------- ค่าที่กรอก ----------
  const [values, setValues] = useState<Record<string, RowValue>>({});
  const [original, setOriginal] = useState<Record<string, RowValue>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  /** ค่า type ที่ใช้บันทึกจริง (id เป็นหลัก แต่ถ้าข้อมูลเดิมบันทึกด้วยชื่อ จะใช้ชื่อต่อเพื่อไม่ให้ซ้ำ) */
  const [typeKey, setTypeKey] = useState('');
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedType = useMemo(() => types.find((t) => t.id === typeId) || null, [types, typeId]);
  const twoCols = (selectedType?.colsCount ?? 1) === 2;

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

  // ---------- โหลดข้อมูลที่เคยบันทึก เมื่อปี/เดือน/ประเภท/Z เปลี่ยน ----------
  const zParam = usesZ ? districtId : '';
  const ready = !!year && !!month && !!selectedType && (!needsZ || !!districtId);

  const loadRecords = useCallback(
    async (isAlive: () => boolean) => {
      if (!ready || !selectedType) {
        setValues({});
        setOriginal({});
        setDirty(new Set());
        return;
      }
      setLoadingRecords(true);
      try {
        const district = zParam || undefined;
        let data = await fetchFinanceRecords(year, month, selectedType.id, district);
        let key = selectedType.id;
        if (Object.keys(data).length === 0 && selectedType.name !== selectedType.id) {
          // ข้อมูลเก่าอาจบันทึก type เป็นชื่อประเภท
          const byName = await fetchFinanceRecords(year, month, selectedType.name, district);
          if (Object.keys(byName).length > 0) {
            data = byName;
            key = selectedType.name;
          }
        }
        if (!isAlive()) return;
        const next: Record<string, RowValue> = {};
        for (const [sub, v] of Object.entries(data)) {
          next[sub] = { v1: numToText(v.val1), v2: numToText(v.val2) };
        }
        setTypeKey(key);
        setValues(next);
        setOriginal(next);
        setDirty(new Set());
      } catch (err) {
        if (isAlive()) {
          setValues({});
          setOriginal({});
          setDirty(new Set());
          onNotify('error', 'Kewangan', errMsg(err));
        }
      } finally {
        if (isAlive()) setLoadingRecords(false);
      }
    },
    [ready, selectedType, year, month, zParam, onNotify],
  );

  useEffect(() => {
    let alive = true;
    void loadRecords(() => alive);
    return () => {
      alive = false;
    };
  }, [loadRecords]);

  // ---------- แก้ไขค่า ----------
  function setCell(subName: string, field: 'v1' | 'v2', text: string) {
    // อนุญาตเฉพาะตัวเลข จุดทศนิยม และจุลภาค
    if (!/^[\d.,]*$/.test(text)) return;
    setValues((prev) => ({ ...prev, [subName]: { ...(prev[subName] || { v1: '', v2: '' }), [field]: text } }));
    setDirty((prev) => new Set(prev).add(subName));
  }

  function resetChanges() {
    setValues(original);
    setDirty(new Set());
  }

  // ---------- ยอดรวม ----------
  const totals = useMemo(() => {
    let t1 = 0;
    let t2 = 0;
    for (const r of rows) {
      const v = values[r.name];
      if (!v) continue;
      const a = parseAmount(v.v1);
      const b = parseAmount(v.v2);
      if (!Number.isNaN(a)) t1 += a;
      if (twoCols && !Number.isNaN(b)) t2 += b;
    }
    return { t1, t2, all: t1 + t2 };
  }, [rows, values, twoCols]);

  /** จำนวน R ที่มีข้อมูลแล้ว (สำหรับแถบความคืบหน้า) */
  const filledCount = useMemo(
    () =>
      rows.filter((r) => {
        const v = values[r.name];
        return !!v && ((parseAmount(v.v1) || 0) > 0 || (parseAmount(v.v2) || 0) > 0);
      }).length,
    [rows, values],
  );
  const progress = rows.length > 0 ? Math.round((filledCount / rows.length) * 100) : 0;

  // ---------- บันทึก ----------
  async function handleSave() {
    if (!ready || !selectedType) return;
    const items: Array<{ year: string; month: string; type: string; subdistrict: string; val1: number; val2: number }> = [];

    for (const r of rows) {
      if (!dirty.has(r.name)) continue;
      const v = values[r.name] || { v1: '', v2: '' };
      const val1 = parseAmount(v.v1);
      const val2 = twoCols ? parseAmount(v.v2) : 0;
      if (Number.isNaN(val1) || Number.isNaN(val2)) {
        onNotify('error', 'Kewangan', `Nilai tidak sah pada R "${r.name}"`);
        return;
      }
      items.push({ year, month, type: typeKey || selectedType.id, subdistrict: r.name, val1, val2 });
    }

    if (items.length === 0) {
      onNotify('info', 'Kewangan', 'Tiada perubahan untuk disimpan');
      return;
    }

    setSaving(true);
    try {
      const res = await saveFinanceRecords(items, zParam || undefined);
      onNotify('success', 'Kewangan', res.message);
      await loadRecords(() => true);
    } catch (err) {
      onNotify('error', 'Kewangan', errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  const districtName = useMemo(
    () => hierarchy?.districts.find((d) => d.id === districtId)?.name || '',
    [hierarchy, districtId],
  );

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
      <div>
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <CircleDollarSign className="w-5 h-5 text-lime-600" />
          Simpan Data Pendapatan
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Pilih tahun, bulan dan jenis kewangan{usesZ ? ', kemudian pilih Z — senarai R dalam Z itu akan dipaparkan secara automatik' : ''}.
        </p>
      </div>

      {/* เลือก Y / Z (Central, Y, Z) — แต่ละเมนูเก็บค่าที่เลือกของตนเอง */}
      {usesZ && (
        <AreaScopePicker
          menuLabel="Kewangan"
          currentUser={currentUser}
          value={districtId}
          showSubDistricts={false}
          hierarchy={hierarchy ?? undefined}
          onChange={(id, subs) => {
            setDistrictId(id);
            setZSubs(subs);
          }}
        />
      )}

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
        {/* หัวการ์ด */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-4 bg-gradient-to-r from-emerald-50 via-white to-teal-50/60 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-bold text-slate-900">{selectedType?.name || '—'}</span>
            {districtName && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <MapPin className="w-3 h-3" /> Z: {districtName}
              </span>
            )}
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
              {rows.length} R
            </span>
          </div>
          {dirty.size > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              {dirty.size} baris belum disimpan
            </span>
          )}
        </div>

        {needsZ && !districtId ? (
          <div className="px-4 py-14 text-center">
            <MapPin className="w-8 h-8 mx-auto text-slate-300 mb-2" />
            <p className="text-sm font-medium text-slate-600">Pilih Z dahulu</p>
            <p className="text-xs text-slate-400 mt-1">Senarai R akan dipaparkan secara automatik.</p>
          </div>
        ) : !selectedType || !year ? (
          <p className="px-4 py-14 text-center text-sm text-slate-500">
            Sila tetapkan tahun dan jenis kewangan di menu Tetapan terlebih dahulu.
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-14 text-center text-sm text-slate-500">Tiada R dalam kawasan ini.</p>
        ) : (
          <>
            {/* แถบสรุป */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 px-5 py-4 border-b border-slate-100">
              <div className="rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 p-3.5 text-white shadow-sm">
                <div className="text-[11px] font-semibold text-white/80">Jumlah Pendapatan</div>
                <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums">
                  {formatMoney(twoCols ? totals.all : totals.t1)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                  <span>R telah diisi</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {filledCount}/{rows.length}
                  </span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{progress}% lengkap</div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5">
                <div className="text-[11px] font-semibold text-slate-500">Tempoh</div>
                <div className="mt-0.5 text-sm font-bold text-slate-800">
                  {MONTHS.find((m) => m.value === month)?.label} {year}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">{twoCols ? '2 lajur' : '1 lajur'}</div>
              </div>
            </div>

            {/* ตาราง */}
            <div className="relative max-h-[60vh] overflow-auto">
              {loadingRecords && (
                <div className="absolute inset-0 z-20 bg-white/60 backdrop-blur-[1px] flex items-center justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                </div>
              )}
              <table className="min-w-full border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-4 py-3 text-center w-14">
                      #
                    </th>
                    <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-4 py-3 text-left">R</th>
                    <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-4 py-3 text-right min-w-[11rem]">
                      {twoCols ? 'Lajur 1' : 'Pendapatan'}
                    </th>
                    {twoCols && (
                      <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-4 py-3 text-right min-w-[11rem]">
                        Lajur 2
                      </th>
                    )}
                    {twoCols && (
                      <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-4 py-3 text-right min-w-[10rem]">
                        Jumlah
                      </th>
                    )}
                    <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-3 py-3 text-center w-12" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, idx) => {
                    const v = values[r.name] || { v1: '', v2: '' };
                    const n1 = parseAmount(v.v1) || 0;
                    const n2 = twoCols ? parseAmount(v.v2) || 0 : 0;
                    const isDirty = dirty.has(r.name);
                    const hasValue = n1 > 0 || n2 > 0;
                    const rowBg = isDirty ? 'bg-amber-50/70' : idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white';
                    const cell = `border-b border-slate-100 ${rowBg}`;
                    return (
                      <tr key={r.id} className="group">
                        <td className={`${cell} px-4 py-2.5 text-center ${isDirty ? 'border-l-4 border-l-amber-400' : 'border-l-4 border-l-transparent'}`}>
                          <span className="inline-flex w-7 h-7 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-500 tabular-nums group-hover:bg-emerald-100 group-hover:text-emerald-700 transition">
                            {idx + 1}
                          </span>
                        </td>
                        <td className={`${cell} px-4 py-2.5 font-semibold text-slate-800`}>{r.name}</td>
                        <td className={`${cell} px-4 py-2`}>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                              Rp
                            </span>
                            <input
                              inputMode="decimal"
                              className={CELL_INPUT}
                              value={v.v1}
                              placeholder="0"
                              aria-label={`${r.name} lajur 1`}
                              onChange={(e) => setCell(r.name, 'v1', e.target.value)}
                            />
                          </div>
                        </td>
                        {twoCols && (
                          <td className={`${cell} px-4 py-2`}>
                            <div className="relative">
                              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                                Rp
                              </span>
                              <input
                                inputMode="decimal"
                                className={CELL_INPUT}
                                value={v.v2}
                                placeholder="0"
                                aria-label={`${r.name} lajur 2`}
                                onChange={(e) => setCell(r.name, 'v2', e.target.value)}
                              />
                            </div>
                          </td>
                        )}
                        {twoCols && (
                          <td className={`${cell} px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${hasValue ? 'text-emerald-700' : 'text-slate-300'}`}>
                            {formatMoney(n1 + n2)}
                          </td>
                        )}
                        <td className={`${cell} px-3 py-2.5 text-center`}>
                          {!isDirty && hasValue ? (
                            <span title="Telah disimpan" className="inline-flex w-5 h-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                              <Check className="w-3 h-3" />
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold text-slate-900">
                    <td className="sticky bottom-0 z-10 bg-emerald-50 border-t-2 border-emerald-200 px-4 py-3.5" colSpan={2}>
                      Jumlah Keseluruhan
                    </td>
                    <td className="sticky bottom-0 z-10 bg-emerald-50 border-t-2 border-emerald-200 px-4 py-3.5 text-right font-mono tabular-nums">
                      {formatMoney(totals.t1)}
                    </td>
                    {twoCols && (
                      <td className="sticky bottom-0 z-10 bg-emerald-50 border-t-2 border-emerald-200 px-4 py-3.5 text-right font-mono tabular-nums">
                        {formatMoney(totals.t2)}
                      </td>
                    )}
                    {twoCols && (
                      <td className="sticky bottom-0 z-10 bg-emerald-50 border-t-2 border-emerald-200 px-4 py-3.5 text-right font-mono tabular-nums text-emerald-700">
                        {formatMoney(totals.all)}
                      </td>
                    )}
                    <td className="sticky bottom-0 z-10 bg-emerald-50 border-t-2 border-emerald-200" />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/60">
          <button type="button" className={BTN_GHOST} disabled={dirty.size === 0 || saving} onClick={resetChanges}>
            <RotateCcw className="w-4 h-4" /> Set semula
          </button>
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={!ready || dirty.size === 0 || saving || loadingRecords}
            onClick={() => void handleSave()}
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Simpan{dirty.size > 0 ? ` (${dirty.size})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
