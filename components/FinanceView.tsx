/**
 * เมนู Kewangan — เลือกพื้นที่ แล้วบันทึกระดับลึกสุดที่เลือก (Y → Z → R)
 *  ตำแหน่ง = Senarai Semak Kakitangan ของระดับนั้น (1 ช่องต่อ 1 ตำแหน่ง)
 *  R เพิ่มสมาชิกของแต่ละ Kelompok Penduduk (1 เลขบัตร = 1 แถว)
 */
import { useEffect, useState } from 'react';
import { CircleDollarSign, Loader2, Save } from 'lucide-react';
import {
  fetchFinancePeople, fetchFinancePersonRecords, fetchFinanceRecords, fetchFinanceTypes,
  fetchFinanceYears, fetchStaffChecklist, saveFinancePersonRecords,
} from '../services/api';
import { useAreaHierarchy } from './AreaScopePicker';
import type { FinanceLevel, FinanceType, FinanceYear, StaffChecklistType, UserProfile } from '../types';

interface Props {
  currentUser: UserProfile;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}
interface Row { position: string; v1: string; v2: string }

const MONTHS = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
const FIELD = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50';
const num = (t: string) => Number(t.replace(/,/g, '') || 0);
const money = (n: number) => `Rp ${n.toLocaleString('id-ID', { minimumFractionDigits: 2 })}`;
const fail = (e: unknown) => (e instanceof Error ? e.message : 'Ralat tidak dijangka');

interface Item { key: string; name: string; idCard: string; group: string; position: string; v1: string; v2: string }
interface FormProps {
  level: FinanceLevel;
  areaId: string;
  areaName: string;
  year: string;
  month: string;
  type: FinanceType;
  tugas: StaffChecklistType[];
  onNotify: Props['onNotify'];
}

function AreaForm({ level, areaId, areaName, year, month, type, tugas, onNotify }: FormProps) {
  const withMembers = level === 'SubDistrict';
  const twoCols = type.colsCount === 2;
  const positions = tugas.filter((t) => t.levels?.includes(level));
  const [items, setItems] = useState<Item[]>([]);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [oldTotal, setOldTotal] = useState(0);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    (async () => {
      const [people, saved] = await Promise.all([
        withMembers ? fetchFinancePeople(level, areaId) : Promise.resolve([]),
        fetchFinancePersonRecords(year, month, type.id, level, areaId),
      ]);
      const map = new Map(saved.map((s) => [s.personKey, s]));
      const allowed = tugas.filter((t) => t.levels?.includes(level));
      const make = (key: string, name: string, idCard: string, group: string, position: string): Item => {
        const s = map.get(key);
        return { key, name, idCard, group, position: s ? s.position : position, v1: s?.val1 ? String(s.val1) : '', v2: s?.val2 ? String(s.val2) : '' };
      };
      const list = [
        ...allowed.map((t) => ({ ...make(`POS:${t.id}`, t.name, '', '', t.name), position: t.name })),
        ...people.map((p) => make(p.key, p.name, p.idCard, p.groups, allowed.some((t) => t.name === p.status) ? p.status : '')),
      ];
      // รายการที่เคยบันทึกแต่ไม่อยู่ในรายการปัจจุบัน ยังต้องแสดงเพื่อให้ยอดรวมตรง
      const known = new Set(list.map((i) => i.key));
      for (const s of saved) {
        if (!known.has(s.personKey) && (s.val1 || s.val2)) {
          list.push(make(s.personKey, s.fullName, s.personKey.startsWith('POS:') ? '' : s.personKey, '(tidak lagi dalam senarai)', s.position));
        }
      }
      list.sort((a, b) => a.group.localeCompare(b.group));  // ตำแหน่ง (group ว่าง) อยู่บนสุด
      let legacy = 0;
      if (withMembers && !saved.some((s) => s.val1 || s.val2)) {
        for (const key of new Set([type.id, type.name])) {
          const v = (await fetchFinanceRecords(year, month, key))[areaName];
          if (v) legacy += v.val1 + v.val2;
        }
      }
      if (!alive) return;
      setItems(list);
      setDirty(new Set());
      setOldTotal(legacy);
    })()
      .catch((e) => alive && onNotify('error', 'Kewangan', fail(e)))
      .finally(() => alive && setBusy(false));
    return () => { alive = false; };
  }, [level, areaId, areaName, year, month, type, tugas, withMembers, version, onNotify]);

  const amount = (i: Item) => (num(i.v1) || 0) + (twoCols ? num(i.v2) || 0 : 0);
  const isMember = (i: Item) => !i.key.startsWith('POS:');
  const summary = new Map<string, number>();
  for (const i of items) summary.set(i.position || 'Tiada jawatan', (summary.get(i.position || 'Tiada jawatan') || 0) + amount(i));

  function edit(key: string, field: 'position' | 'v1' | 'v2', value: string) {
    if (field !== 'position' && !/^[\d.,]*$/.test(value)) return;
    setItems((p) => p.map((i) => (i.key === key ? { ...i, [field]: value } : i)));
    setDirty((p) => new Set(p).add(key));
  }

  async function save() {
    const rows = items.filter((i) => dirty.has(i.key)).map((i) => ({
      personKey: i.key, fullName: i.name, position: i.position, val1: num(i.v1), val2: twoCols ? num(i.v2) : 0,
    }));
    if (rows.some((r) => Number.isNaN(r.val1) || Number.isNaN(r.val2))) {
      onNotify('error', 'Kewangan', 'Terdapat nilai tidak sah');
      return;
    }
    setBusy(true);
    try {
      const res = await saveFinancePersonRecords(year, month, type.id, level, areaId, rows);
      onNotify('success', 'Kewangan', res.message);
      setVersion((v) => v + 1);
    } catch (e) {
      onNotify('error', 'Kewangan', fail(e));
      setBusy(false);
    }
  }

  if (busy) return <Loader2 className="w-5 h-5 animate-spin text-emerald-600 mx-auto" />;
  if (!items.length) {
    return (
      <p className="text-sm text-slate-500">
        Tiada jawatan untuk peringkat ini dalam Senarai Semak Kakitangan{withMembers ? ', dan tiada ahli Kelompok Penduduk' : ''}.
      </p>
    );
  }

  return (
    <>
      {oldTotal > 0 && (
        <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800">
          Jumlah lama R ini: {money(oldTotal)}. Apabila disimpan, ia akan diganti dengan jumlah rekod baharu.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              {[...(withMembers ? ['No. KP', 'Nama'] : []), 'Jawatan', twoCols ? 'Lajur 1' : 'Pendapatan', ...(twoCols ? ['Lajur 2'] : [])].map((t) => (
                <th key={t} className="px-2 py-2 text-left">{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((i, n) => [
              isMember(i) && (!items[n - 1] || !isMember(items[n - 1]) || i.group !== items[n - 1].group) && (
                <tr key={`g-${i.group}`} className="bg-emerald-50">
                  <td colSpan={5} className="px-2 py-1.5 font-bold text-emerald-800">Kelompok: {i.group}</td>
                </tr>
              ),
              <tr key={i.key} className={`border-b border-slate-100 ${dirty.has(i.key) ? 'bg-amber-50' : ''}`}>
                {withMembers && <td className="px-2 py-1.5 font-mono">{isMember(i) ? i.idCard || '—' : ''}</td>}
                {withMembers && <td className="px-2 py-1.5 font-semibold">{isMember(i) ? i.name : ''}</td>}
                <td className="px-2 py-1.5 min-w-[9rem]">
                  {isMember(i) ? (
                    <select className={FIELD} aria-label={`Jawatan ${i.name}`} value={i.position} onChange={(e) => edit(i.key, 'position', e.target.value)}>
                      <option value="">—</option>
                      {[...new Set([...positions.map((t) => t.name), i.position])].filter(Boolean).map((p) => <option key={p}>{p}</option>)}
                    </select>
                  ) : (
                    <span className="font-semibold">{i.name}</span>
                  )}
                </td>
                {(twoCols ? (['v1', 'v2'] as const) : (['v1'] as const)).map((f) => (
                  <td key={f} className="px-2 py-1.5 min-w-[9rem]">
                    <input className={`${FIELD} text-right font-mono`} inputMode="decimal" placeholder="0"
                      aria-label={`${i.name} ${f}`} value={i[f]} onChange={(e) => edit(i.key, f, e.target.value)} />
                  </td>
                ))}
              </tr>,
            ])}
          </tbody>
        </table>
      </div>
      {withMembers && (
        <p className="text-xs text-slate-600">
          {[...summary].map(([name, total]) => `${name}: ${money(total)}`).join(' · ')}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold">Jumlah: {money(items.reduce((a, i) => a + amount(i), 0))}</span>
        <button type="button" onClick={() => void save()} disabled={!dirty.size}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          <Save className="w-4 h-4" /> Simpan{dirty.size ? ` (${dirty.size})` : ''}
        </button>
      </div>
    </>
  );
}

export function FinanceView({ currentUser, onNotify }: Props) {
  const own = currentUser.level;
  const seeY = own === 'Central' || own === 'Province';
  const seeZ = seeY || own === 'District';
  const { data: h } = useAreaHierarchy();
  const [years, setYears] = useState<FinanceYear[]>([]);
  const [types, setTypes] = useState<FinanceType[]>([]);
  const [positions, setPositions] = useState<StaffChecklistType[]>([]);
  const [year, setYear] = useState('');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [typeId, setTypeId] = useState('');
  const [prov, setProv] = useState('');
  const [dist, setDist] = useState('');
  const [sub, setSub] = useState('');

  useEffect(() => {
    Promise.all([fetchFinanceYears(), fetchFinanceTypes(), fetchStaffChecklist()])
      .then(([ys, ts, staff]) => {
        setYears(ys);
        setTypes(ts);
        setPositions(staff.types);
        setYear(String((ys.find((y) => y.isActive) || ys[0])?.year ?? ''));
        setTypeId(ts[0]?.id ?? '');
      })
      .catch((e) => onNotify('error', 'Kewangan', fail(e)));
  }, [onNotify]);

  const provs = h?.provinces ?? [];
  const provId = seeY ? prov || (provs.length === 1 ? provs[0].id : '') : '';
  const dists = (h?.districts ?? []).filter((d) => (seeY ? d.provId === provId : d.id === currentUser.areaId));
  const distId = seeY ? dist : own === 'District' ? currentUser.areaId : '';
  const subs = (h?.subDistricts ?? []).filter((s) => !seeZ || s.distId === distId);
  const subId = sub || (!seeZ && subs.length === 1 ? subs[0].id : '');

  // ระดับที่บันทึก = ระดับลึกสุดที่เลือก
  const level: FinanceLevel = subId || !seeZ ? 'SubDistrict' : distId || !seeY ? 'District' : 'Province';
  const areaId = level === 'SubDistrict' ? subId : level === 'District' ? distId : provId;
  const areas = level === 'SubDistrict' ? subs : level === 'District' ? dists : provs;
  const areaName = areas.find((a) => a.id === areaId)?.name ?? '';
  const type = types.find((t) => t.id === typeId);

  const select = (label: string, value: string, set: (v: string) => void, options: Array<[string, string]>, blank?: string) => (
    <label className="text-[11px] font-bold text-slate-500">
      {label}
      <select className={FIELD} value={value} onChange={(e) => set(e.target.value)}>
        {blank && <option value="">{blank}</option>}
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
  const opts = (a: Array<{ id: string; name: string }>) =>
    [...a].sort((x, y) => x.name.localeCompare(y.name)).map((x): [string, string] => [x.id, x.name]);

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
        <CircleDollarSign className="w-5 h-5 text-lime-600" /> Simpan Data Pendapatan
      </h2>
      <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {select('Tahun', year, setYear, years.map((y) => [String(y.year), String(y.year)]))}
        {select('Bulan', month, setMonth, MONTHS.map((m, i) => [String(i + 1).padStart(2, '0'), m]))}
        {select('Jenis Kewangan', typeId, setTypeId, types.map((t) => [t.id, t.name]))}
        {seeY && select('Y', provId, (v) => { setProv(v); setDist(''); setSub(''); }, opts(provs), '— Pilih Y —')}
        {seeY && select('Z', distId, (v) => { setDist(v); setSub(''); }, opts(dists), '— Rekod peringkat Y —')}
        {select('R', subId, setSub, opts(subs), seeZ ? '— Rekod peringkat Z —' : '— Pilih R —')}
      </div>

      {areaId && type && year ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
          <h3 className="text-sm font-bold text-slate-800">
            {{ Province: 'Y', District: 'Z', SubDistrict: 'R' }[level]}: {areaName}
          </h3>
          <AreaForm key={`${areaId}-${year}-${month}-${typeId}`} level={level} areaId={areaId} areaName={areaName}
            year={year} month={month} type={type} tugas={positions} onNotify={onNotify} />
        </div>
      ) : (
        <p className="text-center text-sm text-slate-500 py-10">Pilih kawasan dahulu</p>
      )}
    </div>
  );
}
