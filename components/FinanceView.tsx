/**
 * เมนู Kewangan — Y, Z, R ไล่ตามลำดับในหน้าเดียว (เปิดทีละส่วน)
 *  Y / Z : 1 ช่องต่อ 1 ตำแหน่ง (จาก Urus Tugas)
 *  R     : สมาชิกของแต่ละ Kelompok Penduduk (1 เลขบัตร = 1 แถว) + สรุปตามตำแหน่ง
 */
import { useEffect, useState, type ReactNode } from 'react';
import { CircleDollarSign, Loader2, Save } from 'lucide-react';
import {
  fetchFinancePeople, fetchFinancePersonRecords, fetchFinanceRecords, fetchFinanceTypes,
  fetchFinanceYears, fetchSettingsData, saveFinancePersonRecords,
} from '../services/api';
import { useAreaHierarchy } from './AreaScopePicker';
import type { FinanceLevel, FinanceType, FinanceYear, TugasItem, UserProfile } from '../types';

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
  tugas: TugasItem[];
  onNotify: Props['onNotify'];
}

/** เปิดครั้งแรกจึงโหลด และคงค่าที่กรอกไว้เมื่อพับ */
function Section({ title, open: initial = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  const [mounted, setMounted] = useState(initial);
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <button type="button" aria-expanded={open} className="w-full px-4 py-3 text-left text-sm font-bold text-slate-800"
        onClick={() => { setOpen(!open); setMounted(true); }}>
        {open ? '▾' : '▸'} {title}
      </button>
      {mounted && <div className={open ? 'space-y-3 border-t border-slate-100 p-3' : 'hidden'}>{children}</div>}
    </div>
  );
}

function AreaForm({ level, areaId, areaName, year, month, type, tugas, onNotify }: FormProps) {
  const perPerson = level === 'SubDistrict';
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
        perPerson ? fetchFinancePeople(level, areaId) : Promise.resolve([]),
        fetchFinancePersonRecords(year, month, type.id, level, areaId),
      ]);
      const map = new Map(saved.map((s) => [s.personKey, s]));
      const allowed = tugas.filter((t) => t.levels?.includes(level));
      const make = (key: string, name: string, idCard: string, group: string, position: string): Item => {
        const s = map.get(key);
        return { key, name, idCard, group, position: s ? s.position : position, v1: s?.val1 ? String(s.val1) : '', v2: s?.val2 ? String(s.val2) : '' };
      };
      const list = perPerson
        ? people.map((p) => make(p.key, p.name, p.idCard, p.groups, allowed.some((t) => t.name === p.status) ? p.status : ''))
        : allowed.map((t) => ({ ...make(`POS:${t.id}`, t.name, '', '', t.name), position: t.name }));
      // รายการที่เคยบันทึกแต่ไม่อยู่ในรายการปัจจุบัน ยังต้องแสดงเพื่อให้ยอดรวมตรง
      const known = new Set(list.map((i) => i.key));
      for (const s of saved) {
        if (!known.has(s.personKey) && (s.val1 || s.val2)) {
          list.push(make(s.personKey, s.fullName, s.personKey.startsWith('POS:') ? '' : s.personKey, '(tidak lagi dalam senarai)', s.position));
        }
      }
      list.sort((a, b) => a.group.localeCompare(b.group));
      let legacy = 0;
      if (perPerson && !saved.some((s) => s.val1 || s.val2)) {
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
  }, [level, areaId, areaName, year, month, type, tugas, perPerson, version, onNotify]);

  const amount = (i: Item) => (num(i.v1) || 0) + (twoCols ? num(i.v2) || 0 : 0);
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
        {perPerson ? 'Tiada ahli dalam Kelompok Penduduk di R ini' : 'Tiada jawatan untuk peringkat ini. Tandakan di Urus Tugas (Kader).'}
      </p>
    );
  }

  return (
    <>
      {oldTotal > 0 && (
        <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800">
          Jumlah lama R ini: {money(oldTotal)}. Apabila disimpan, ia akan diganti dengan jumlah rekod setiap orang.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              {[...(perPerson ? ['No. KP', 'Nama'] : []), 'Jawatan', twoCols ? 'Lajur 1' : 'Pendapatan', ...(twoCols ? ['Lajur 2'] : [])].map((t) => (
                <th key={t} className="px-2 py-2 text-left">{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((i, n) => [
              perPerson && i.group !== items[n - 1]?.group && (
                <tr key={`g-${i.group}`} className="bg-emerald-50">
                  <td colSpan={5} className="px-2 py-1.5 font-bold text-emerald-800">Kelompok: {i.group}</td>
                </tr>
              ),
              <tr key={i.key} className={`border-b border-slate-100 ${dirty.has(i.key) ? 'bg-amber-50' : ''}`}>
                {perPerson && <td className="px-2 py-1.5 font-mono">{i.idCard || '—'}</td>}
                {perPerson && <td className="px-2 py-1.5 font-semibold">{i.name}</td>}
                <td className="px-2 py-1.5 min-w-[9rem]">
                  {perPerson ? (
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
      {perPerson && (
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
  const seeZ = own === 'District';
  const { data: h } = useAreaHierarchy();
  const [years, setYears] = useState<FinanceYear[]>([]);
  const [types, setTypes] = useState<FinanceType[]>([]);
  const [tugas, setTugas] = useState<TugasItem[]>([]);
  const [year, setYear] = useState('');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [typeId, setTypeId] = useState('');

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

  const type = types.find((t) => t.id === typeId);
  const byName = <T extends { name: string }>(a: T[]) => [...a].sort((x, y) => x.name.localeCompare(y.name));

  const form = (level: FinanceLevel, areaId: string, areaName: string) =>
    type && year && (
      <AreaForm key={`${areaId}-${year}-${month}-${typeId}`} level={level} areaId={areaId} areaName={areaName}
        year={year} month={month} type={type} tugas={tugas} onNotify={onNotify} />
    );

  const rSections = (distId: string, open: boolean) =>
    byName((h?.subDistricts ?? []).filter((s) => s.distId === distId)).map((s) => (
      <Section key={s.id} title={`R: ${s.name}`} open={open}>{form('SubDistrict', s.id, s.name)}</Section>
    ));

  const zSections = (provId: string) =>
    byName((h?.districts ?? []).filter((d) => d.provId === provId)).map((d) => (
      <Section key={d.id} title={`Z: ${d.name}`} >
        {form('District', d.id, d.name)}
        {rSections(d.id, false)}
      </Section>
    ));

  const select = (label: string, value: string, set: (v: string) => void, options: Array<[string, string]>) => (
    <label className="text-[11px] font-bold text-slate-500">
      {label}
      <select className={FIELD} value={value} onChange={(e) => set(e.target.value)}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );

  // ขอบเขตของผู้ใช้ Z / R
  const ownDistricts = (h?.districts ?? []).filter((d) => own !== 'District' || d.id === currentUser.areaId);
  const provinces = byName(h?.provinces ?? []);

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
        <CircleDollarSign className="w-5 h-5 text-lime-600" /> Simpan Data Pendapatan
      </h2>
      <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {select('Tahun', year, setYear, years.map((y) => [String(y.year), String(y.year)]))}
        {select('Bulan', month, setMonth, MONTHS.map((m, i) => [String(i + 1).padStart(2, '0'), m]))}
        {select('Jenis Kewangan', typeId, setTypeId, types.map((t) => [t.id, t.name]))}
      </div>

      {!h || !type ? (
        <p className="text-center text-sm text-slate-500 py-10">Memuatkan…</p>
      ) : seeY ? (
        provinces.map((p) => (
          <Section key={p.id} title={`Y: ${p.name}`} open={provinces.length === 1}>
            {form('Province', p.id, p.name)}
            {zSections(p.id)}
          </Section>
        ))
      ) : seeZ ? (
        ownDistricts.map((d) => (
          <Section key={d.id} title={`Z: ${d.name}`} open>
            {form('District', d.id, d.name)}
            {rSections(d.id, false)}
          </Section>
        ))
      ) : (
        byName(h.subDistricts).map((s) => (
          <Section key={s.id} title={`R: ${s.name}`} open={h.subDistricts.length === 1}>{form('SubDistrict', s.id, s.name)}</Section>
        ))
      )}
    </div>
  );
}
