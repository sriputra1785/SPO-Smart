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
import { CircleDollarSign, Loader2, Save, RotateCcw } from 'lucide-react';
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
  'w-full min-w-[8rem] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500';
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

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 bg-slate-50/70">
          <div className="text-sm font-semibold text-slate-800">
            {selectedType?.name || '—'}
            {districtName ? <span className="text-slate-500 font-normal"> · Z: {districtName}</span> : null}
            <span className="text-slate-400 font-normal"> · {rows.length} R</span>
          </div>
          {dirty.size > 0 && (
            <span className="text-xs font-semibold text-amber-600">{dirty.size} baris belum disimpan</span>
          )}
        </div>

        {needsZ && !districtId ? (
          <p className="px-4 py-10 text-center text-sm text-slate-500">
            Pilih Z dahulu — senarai R akan dipaparkan secara automatik.
          </p>
        ) : !selectedType || !year ? (
          <p className="px-4 py-10 text-center text-sm text-slate-500">
            Sila tetapkan tahun dan jenis kewangan di menu Tetapan terlebih dahulu.
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-slate-500">Tiada R dalam kawasan ini.</p>
        ) : (
          <div className="overflow-x-auto relative">
            {loadingRecords && (
              <div className="absolute inset-0 z-10 bg-white/60 flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
              </div>
            )}
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left w-12">#</th>
                  <th className="px-4 py-2.5 text-left">R</th>
                  <th className="px-4 py-2.5 text-right">{twoCols ? 'Lajur 1' : 'Pendapatan'}</th>
                  {twoCols && <th className="px-4 py-2.5 text-right">Lajur 2</th>}
                  {twoCols && <th className="px-4 py-2.5 text-right">Jumlah</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, idx) => {
                  const v = values[r.name] || { v1: '', v2: '' };
                  const rowTotal = (parseAmount(v.v1) || 0) + (twoCols ? parseAmount(v.v2) || 0 : 0);
                  const isDirty = dirty.has(r.name);
                  return (
                    <tr key={r.id} className={isDirty ? 'bg-amber-50/60' : 'hover:bg-slate-50'}>
                      <td className="px-4 py-2 text-slate-400 tabular-nums">{idx + 1}</td>
                      <td className="px-4 py-2 font-medium text-slate-800">{r.name}</td>
                      <td className="px-4 py-2">
                        <input
                          inputMode="decimal"
                          className={CELL_INPUT}
                          value={v.v1}
                          placeholder="0"
                          aria-label={`${r.name} lajur 1`}
                          onChange={(e) => setCell(r.name, 'v1', e.target.value)}
                        />
                      </td>
                      {twoCols && (
                        <td className="px-4 py-2">
                          <input
                            inputMode="decimal"
                            className={CELL_INPUT}
                            value={v.v2}
                            placeholder="0"
                            aria-label={`${r.name} lajur 2`}
                            onChange={(e) => setCell(r.name, 'v2', e.target.value)}
                          />
                        </td>
                      )}
                      {twoCols && (
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(rowTotal)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-50 font-bold text-slate-900">
                <tr>
                  <td className="px-4 py-3" colSpan={2}>
                    Jumlah
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{formatMoney(totals.t1)}</td>
                  {twoCols && <td className="px-4 py-3 text-right font-mono tabular-nums">{formatMoney(totals.t2)}</td>}
                  {twoCols && (
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatMoney(totals.all)}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-slate-100">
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
            Simpan
          </button>
        </div>
      </div>
    </div>
  );
}
