import { useEffect, useState } from 'react';
import { sbClient } from '../services/supabaseClient';
import type { EaMeta } from '../types';
import { ClipboardList, HeartPulse, House, Leaf, MapPin, Users } from 'lucide-react';

const ICONS = [ClipboardList, Users, House, Leaf, HeartPulse, MapPin];
const TONES = ['from-emerald-500 to-teal-600', 'from-blue-500 to-indigo-600', 'from-amber-500 to-orange-600',
  'from-violet-500 to-fuchsia-600', 'from-rose-500 to-pink-600', 'from-cyan-500 to-sky-600'];

type Rec = { area_level: string; menu_id: string; area_id: string; ea_record_values: { question_id: string; text_value: string | null; number_value: number | null; json_value: unknown }[] };

export function EaSurveyCards({ meta, summaryOnly = false }: { meta: EaMeta; summaryOnly?: boolean }) {
  const [recs, setRecs] = useState<Rec[]>([]);
  const [error, setError] = useState('');
  const [showR, setShowR] = useState(false);
  useEffect(() => {
    void sbClient().from('ea_records')
      .select('area_level, menu_id, area_id, ea_record_values(question_id, text_value, number_value, json_value)')
      .in('status', ['submitted', 'approved'])
      .in('area_id', meta.areas.map((a) => a.id))
      .then(({ data, error: e }) => (e ? setError(e.message) : setRecs((data || []) as Rec[])));
  }, [meta]);

  if (error) return <p className="text-xs text-rose-600">{error}</p>;

  // ข้อมูลทั้งหมดมาจาก R แล้วรวมยอดขึ้นเป็น Z และ Y
  const of = (level: string) => meta.areas.filter((a) => a.level === level);
  const subs = of('SubDistrict');
  const dists = of('District');
  const provs = of('Province');
  const row = (key: string, label: string, ids: string[], style: string) => ({ key, label, ids, style });
  const zRows = (list: typeof dists) => list.flatMap((z) => {
    const kids = subs.filter((r) => r.parentId === z.id);
    return [
      row('z' + z.id, 'Z ' + z.name, kids.map((r) => r.id), 'pl-6 font-semibold bg-white'),
      ...(showR ? kids.map((r) => row('r' + r.id, 'R ' + r.name, [r.id], 'pl-10 text-slate-600 bg-white')) : []),
    ];
  });
  const rows = [
    row('all', 'Keseluruhan', subs.map((r) => r.id), 'font-extrabold bg-emerald-100'),
    ...provs.flatMap((y) => {
      const zs = dists.filter((z) => z.parentId === y.id);
      const ids = subs.filter((r) => zs.some((z) => z.id === r.parentId)).map((r) => r.id);
      return [row('y' + y.id, 'Y ' + y.name, ids, 'font-bold bg-blue-50'), ...zRows(zs)];
    }),
    ...zRows(dists.filter((z) => !provs.some((y) => y.id === z.parentId))),
  ];

  const cell = (q: EaMeta['questions'][number], list: Rec[]) => {
    const ans = list.flatMap((r) => r.ea_record_values).filter((v) => v.question_id === q.questionId);
    const nums = ans.filter((v) => v.number_value !== null);
    if (nums.length) return <b>{nums.reduce((t, v) => t + Number(v.number_value), 0).toLocaleString()} {q.unit}</b>;
    const count: Record<string, number> = {};
    ans.forEach((v) => [v.json_value ?? v.text_value].flat().forEach((x) => {
      if (x !== null && x !== '') count[String(x)] = (count[String(x)] || 0) + 1;
    }));
    const entries = Object.entries(count);
    if (!entries.length) return <span className="text-slate-300">-</span>;
    if (entries.length > 10) return <span>{ans.length} jawapan</span>;
    return entries.map(([label, n]) => <div key={label}>{label}: <b>{n}</b></div>);
  };

  // ภาพรวมรวมทุกแบบสอบถาม ไม่แยกพื้นที่
  const menus = meta.menus.filter((m) => m.status === 'active');
  const sent = recs.filter((r) => r.area_level === 'SubDistrict' && menus.some((m) => m.menuId === r.menu_id)
    && subs.some((x) => x.id === r.area_id));
  const total = menus.length * subs.length;
  const stats = [
    ['Soal selidik', menus.length, 'from-blue-500 to-indigo-600'],
    ['Jumlah telah dihantar', sent.length, 'from-emerald-500 to-teal-600'],
    ['Belum dihantar', total - sent.length, 'from-amber-500 to-orange-600'],
    ['Peratus siap', (total ? Math.round((sent.length / total) * 100) : 0) + '%', 'from-violet-500 to-fuchsia-600'],
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map(([label, value, tone]) => (
          <div key={label} className={`rounded-2xl p-4 text-white bg-gradient-to-br ${tone}`}>
            <div className="text-2xl font-extrabold">{value}</div>
            <div className="text-xs font-semibold">{label}</div>
          </div>
        ))}
      </div>
      {!summaryOnly && (
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input type="checkbox" checked={showR} onChange={(e) => setShowR(e.target.checked)} />
        Tunjukkan pecahan R
      </label>
      )}
      {meta.menus.filter((m) => m.status === 'active').map((m, i) => {
        const Icon = ICONS[i % ICONS.length];
        const mine = recs.filter((r) => r.menu_id === m.menuId && r.area_level === 'SubDistrict');
        const cats = meta.categories.filter((c) => c.menuId === m.menuId).map((c) => c.categoryId);
        const questions = meta.questions.filter((q) => cats.includes(q.categoryId) && q.status === 'active');
        return (
          <article key={m.menuId} className="relative overflow-hidden bg-white border border-slate-200 rounded-2xl shadow-sm">
            <header className={`flex items-center gap-3 p-4 text-white bg-gradient-to-r ${TONES[i % TONES.length]}`}>
              <Icon className="w-6 h-6" />
              <h3 className="flex-1 text-sm font-bold">{m.menuName}</h3>
              <span className="text-xs font-bold">{mine.length} / {subs.length} R dihantar</span>
            </header>
            <div className="p-4 space-y-2">
              <h4 className="text-xs font-extrabold text-slate-900">Ringkasan keseluruhan</h4>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {questions.map((q) => (
                  <div key={q.questionId} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-1">
                    <p className="font-semibold text-slate-600">{q.questionLabel}</p>
                    <div className="text-sm text-slate-900">{cell(q, mine)}</div>
                  </div>
                ))}
              </div>
            </div>
            {!summaryOnly && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left align-bottom">
                  <tr>
                    <th className="sticky left-0 bg-slate-50 p-2.5">Kawasan</th>
                    <th className="p-2.5">R dihantar</th>
                    {questions.map((q) => <th key={q.questionId} className="p-2.5 min-w-[130px]">{q.questionLabel}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((g) => {
                    const list = mine.filter((r) => g.ids.includes(r.area_id));
                    return (
                      <tr key={g.key} className={`border-t border-slate-100 align-top ${g.style.replace(/pl-\d+ /, '')}`}>
                        <td className={`sticky left-0 p-2.5 whitespace-nowrap ${g.style}`}>{g.label}</td>
                        <td className="p-2.5">{list.length} / {g.ids.length}</td>
                        {questions.map((q) => <td key={q.questionId} className="p-2.5">{cell(q, list)}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
            <Icon aria-hidden className="pointer-events-none absolute right-2 bottom-2 w-32 h-32 text-slate-900 opacity-[0.05]" />
          </article>
        );
      })}
    </div>
  );
}
