/**
 * เมนู Kewangan — บันทึกรายคน (ตามเลขบัตร) แยกระดับ Y / Z / R และสรุปตามตำแหน่ง
 *  Central/Y: เลือก Y, Z, R · Z: Z และ R ของตนเอง · R/KP: R ของตนเอง
 *  รายชื่อ = ทุกคนจากทุก G ใต้พื้นที่ที่เลือก · ยอดของแต่ละระดับแยกกัน
 */
import { useEffect, useMemo, useState } from 'react';
import { CircleDollarSign, Loader2, Save } from 'lucide-react';
import {
  fetchFinancePeople, fetchFinancePersonRecords, fetchFinanceRecords, fetchFinanceTypes,
  fetchFinanceYears, fetchSettingsData, saveFinancePersonRecords,
} from '../services/api';
import { useAreaHierarchy } from './AreaScopePicker';
import type { FinanceLevel, FinancePerson, FinanceType, FinanceYear, TugasItem, UserProfile } from '../types';

interface Props {
  currentUser: UserProfile;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}
interface Row { position: string; v1: string; v2: string }

const MONTHS = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
const LEVELS: Array<[FinanceLevel, string]> = [['Province', 'Y'], ['District', 'Z'], ['SubDistrict', 'R']];
const FIELD = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50';
const num = (t: string) => Number(t.replace(/,/g, '') || 0);
const money = (n: number) => `Rp ${n.toLocaleString('id-ID', { minimumFractionDigits: 2 })}`;
const fail = (e: unknown) => (e instanceof Error ? e.message : 'Ralat tidak dijangka');

export function FinanceView({ currentUser, onNotify }: Props) {
  const own = currentUser.level;
  const levels = LEVELS.slice(own === 'Central' || own === 'Province' ? 0 : own === 'District' ? 1 : 2);
  const { data: h } = useAreaHierarchy();

  const [years, setYears] = useState<FinanceYear[]>([]);
  const [types, setTypes] = useState<FinanceType[]>([]);
  const [tugas, setTugas] = useState<TugasItem[]>([]);
  const [year, setYear] = useState('');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [typeId, setTypeId] = useState('');
  const [level, setLevel] = useState<FinanceLevel>(levels[0][0]);
  const [prov, setProv] = useState('');
  const [dist, setDist] = useState('');
  const [sub, setSub] = useState('');

  const [people, setPeople] = useState<FinancePerson[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [oldTotal, setOldTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    Promise.all([fetchFinanceYears(), fetchFinanceTypes(), fetchSettingsData()])
      .then(([ys, ts, s]) => {
        setYears(ys);
        setTypes(ts);
        setTugas(s.tugasList || []);
        setYear(String((ys.find((y) => y.isActive) || ys[0])?.year ?? ''));
        setTypeId(ts[0]?.id ?? '');
      })
      .catch((e) => onNotify('error', 'Kewangan', fail(e)));
  }, [onNotify]);

  // ตัวเลือกพื้นที่ (มีตัวเดียว = เลือกให้อัตโนมัติ)
  const provs = h?.provinces ?? [];
  const provId = prov || (provs.length === 1 ? provs[0].id : '');
  const dists = (h?.districts ?? []).filter((d) => d.provId === provId);
  const distId = dist || (dists.length === 1 ? dists[0].id : '');
  const subs = (h?.subDistricts ?? []).filter((s) => s.distId === distId);
  const subId = sub || (subs.length === 1 ? subs[0].id : '');
  const areaId = level === 'Province' ? provId : level === 'District' ? distId : subId;
  const subName = subs.find((s) => s.id === subId)?.name ?? '';
  const type = types.find((t) => t.id === typeId);
  const twoCols = type?.colsCount === 2;
  const positions = tugas.filter((t) => t.levels?.includes(level));

  useEffect(() => {
    let alive = true;
    setPeople([]);
    setRows({});
    setDirty(new Set());
    setOldTotal(0);
    if (!year || !type || !areaId) return;
    setBusy(true);
    (async () => {
      const [list, saved] = await Promise.all([
        fetchFinancePeople(level, areaId),
        fetchFinancePersonRecords(year, month, type.id, level, areaId),
      ]);
      // ยอดเดิมแบบรวมต่อ R ที่ยังไม่มีรายคน
      let legacy = 0;
      if (level === 'SubDistrict' && !saved.some((s) => s.val1 || s.val2)) {
        for (const key of new Set([type.id, type.name])) {
          const v = (await fetchFinanceRecords(year, month, key))[subName];
          if (v) legacy += v.val1 + v.val2;
        }
      }
      if (!alive) return;
      const map = new Map(saved.map((s) => [s.personKey, s]));
      // คนที่เคยบันทึกแต่ออกจาก G แล้ว ยังต้องแสดง เพื่อให้ยอดรวมตรง
      const known = new Set(list.map((p) => p.key));
      const gone = saved.filter((s) => !known.has(s.personKey))
        .map((s) => ({ key: s.personKey, idCard: s.personKey, name: s.fullName, status: s.position, groups: '— (tiada dalam G)' }));
      const all = [...list, ...gone];
      const allowed = new Set(tugas.filter((t) => t.levels?.includes(level)).map((t) => t.name));
      setPeople(all);
      setRows(Object.fromEntries(all.map((p) => {
        const s = map.get(p.key);
        return [p.key, {
          position: s ? s.position : allowed.has(p.status) ? p.status : '',
          v1: s?.val1 ? String(s.val1) : '',
          v2: s?.val2 ? String(s.val2) : '',
        }];
      })));
      setOldTotal(legacy);
    })()
      .catch((e) => alive && onNotify('error', 'Kewangan', fail(e)))
      .finally(() => alive && setBusy(false));
    return () => { alive = false; setBusy(false); };
  }, [year, month, type, level, areaId, subName, tugas, version, onNotify]);

  const summary = useMemo(() => {
    const m = new Map<string, { count: number; total: number }>();
    for (const p of people) {
      const r = rows[p.key];
      if (!r) continue;
      const name = r.position || 'Tiada jawatan';
      const s = m.get(name) || { count: 0, total: 0 };
      s.count += 1;
      s.total += (num(r.v1) || 0) + (twoCols ? num(r.v2) || 0 : 0);
      m.set(name, s);
    }
    return [...m.entries()];
  }, [people, rows, twoCols]);
  const grand = summary.reduce((a, [, s]) => a + s.total, 0);

  function edit(key: string, field: keyof Row, value: string) {
    if (field !== 'position' && !/^[\d.,]*$/.test(value)) return;
    setRows((p) => ({ ...p, [key]: { ...p[key], [field]: value } }));
    setDirty((p) => new Set(p).add(key));
  }

  async function save() {
    const items = people.filter((p) => dirty.has(p.key)).map((p) => ({
      personKey: p.key, fullName: p.name, position: rows[p.key].position,
      val1: num(rows[p.key].v1), val2: num(rows[p.key].v2),
    }));
    if (items.some((i) => Number.isNaN(i.val1) || Number.isNaN(i.val2))) {
      onNotify('error', 'Kewangan', 'Terdapat nilai tidak sah');
      return;
    }
    setBusy(true);
    try {
      const res = await saveFinancePersonRecords(year, month, typeId, level, areaId, items);
      onNotify('success', 'Kewangan', res.message);
      setVersion((v) => v + 1);
    } catch (e) {
      onNotify('error', 'Kewangan', fail(e));
      setBusy(false);
    }
  }

  const select = (label: string, value: string, set: (v: string) => void, options: Array<[string, string]>, blank = true) => (
    <label className="text-[11px] font-bold text-slate-500">
      {label}
      <select className={FIELD} value={value} onChange={(e) => set(e.target.value)}>
        {blank && <option value="">— Pilih —</option>}
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
        <CircleDollarSign className="w-5 h-5 text-lime-600" /> Simpan Data Pendapatan
      </h2>

      <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {select('Tahun', year, setYear, years.map((y) => [String(y.year), String(y.year)]), false)}
        {select('Bulan', month, setMonth, MONTHS.map((m, i) => [String(i + 1).padStart(2, '0'), m]), false)}
        {select('Jenis Kewangan', typeId, setTypeId, types.map((t) => [t.id, t.name]), false)}
        {select('Rekod peringkat', level, (v) => setLevel(v as FinanceLevel), levels, false)}
        {select('Y', provId, (v) => { setProv(v); setDist(''); setSub(''); }, provs.map((p) => [p.id, p.name]))}
        {level !== 'Province' && select('Z', distId, (v) => { setDist(v); setSub(''); }, dists.map((d) => [d.id, d.name]))}
        {level === 'SubDistrict' && select('R', subId, setSub, subs.map((s) => [s.id, s.name]))}
      </div>

      {oldTotal > 0 && (
        <p className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-2 text-sm text-amber-800">
          Jumlah lama R ini: {money(oldTotal)}. Apabila disimpan, ia akan diganti dengan jumlah rekod setiap orang.
        </p>
      )}

      {busy ? (
        <Loader2 className="w-5 h-5 animate-spin text-emerald-600 mx-auto" />
      ) : !areaId ? (
        <p className="text-center text-sm text-slate-500 py-10">Pilih kawasan dahulu</p>
      ) : people.length === 0 ? (
        <p className="text-center text-sm text-slate-500 py-10">Tiada ahli dalam G di kawasan ini</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {summary.map(([name, s]) => (
              <div key={name} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs font-semibold text-slate-500">{name} · {s.count} orang</div>
                <div className="text-sm font-bold font-mono">{money(s.total)}</div>
              </div>
            ))}
            <div className="rounded-xl bg-emerald-600 text-white p-3">
              <div className="text-xs font-semibold">Jumlah · {people.length} orang</div>
              <div className="text-sm font-bold font-mono">{money(grand)}</div>
            </div>
          </div>

          <div className="max-h-[60vh] overflow-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                <tr>
                  {['#', 'No. KP', 'Nama', 'G', 'Jawatan', twoCols ? 'Lajur 1' : 'Pendapatan', ...(twoCols ? ['Lajur 2'] : [])].map((t) => (
                    <th key={t} className="px-3 py-2 text-left">{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {people.map((p, i) => rows[p.key] && (
                  <tr key={p.key} className={dirty.has(p.key) ? 'bg-amber-50' : ''}>
                    <td className="px-3 py-1.5">{i + 1}</td>
                    <td className="px-3 py-1.5 font-mono">{p.idCard || '—'}</td>
                    <td className="px-3 py-1.5 font-semibold">{p.name}</td>
                    <td className="px-3 py-1.5 text-slate-500">{p.groups}</td>
                    <td className="px-3 py-1.5 min-w-[9rem]">
                      <select className={FIELD} value={rows[p.key].position} onChange={(e) => edit(p.key, 'position', e.target.value)}>
                        <option value="">—</option>
                        {[...new Set([...positions.map((t) => t.name), rows[p.key].position])].filter(Boolean)
                          .map((n) => <option key={n}>{n}</option>)}
                      </select>
                    </td>
                    {(twoCols ? (['v1', 'v2'] as const) : (['v1'] as const)).map((f) => (
                      <td key={f} className="px-3 py-1.5 min-w-[9rem]">
                        <input className={`${FIELD} text-right font-mono`} inputMode="decimal" placeholder="0"
                          aria-label={`${p.name} ${f}`} value={rows[p.key][f]} onChange={(e) => edit(p.key, f, e.target.value)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} disabled={busy || dirty.size === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          <Save className="w-4 h-4" /> Simpan{dirty.size > 0 ? ` (${dirty.size})` : ''}
        </button>
      </div>
    </div>
  );
}
