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

  const menus = meta.menus.filter((m) => m.status === 'active');
  const questionsOf = (menuId: string) => {
    const cats = meta.categories.filter((c) => c.menuId === menuId).map((c) => c.categoryId);
    return meta.questions.filter((q) => cats.includes(q.categoryId) && q.status === 'active');
  };
  const rData = (menuId: string) => recs.filter((r) => r.menu_id === menuId && r.area_level === 'SubDistrict'
    && subs.some((x) => x.id === r.area_id));
  const card = (q: EaMeta['questions'][number], list: Rec[], i: number) => {
    const Icon = ICONS[i % ICONS.length];
    const has = list.some((r) => r.ea_record_values.some((v) => v.question_id === q.questionId));
    return (
      <div key={q.questionId} className={`relative overflow-hidden rounded-2xl p-4 text-white shadow-sm bg-gradient-to-br ${TONES[i % TONES.length]}`}>
        <Icon aria-hidden className="pointer-events-none absolute -right-4 -bottom-4 w-24 h-24 opacity-20" />
        <div className="relative space-y-1">
          <p className="text-xs font-semibold">{q.questionLabel}</p>
          <div className="text-xl font-extrabold">{has ? cell(q, list) : `0 ${q.unit || ''}`}</div>
        </div>
      </div>
    );
  };
  const grid = 'grid grid-cols-2 lg:grid-cols-4 gap-3';

  // แดชบอร์ดหลัก: ยอดรวมแยกตามหัวข้อแบบสอบถาม ไม่แยกพื้นที่
  if (summaryOnly) {
    return (
      <div className="space-y-6">
        {menus.map((m, i) => (
          <section key={m.menuId} className="space-y-3">
            <h3 className="border-l-4 border-emerald-600 pl-3 text-sm font-extrabold text-slate-900">{m.menuName}</h3>
            <div className={grid}>{questionsOf(m.menuId).map((q, j) => card(q, rData(m.menuId), i + j))}</div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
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
              <div className={grid}>{questions.map((q, j) => card(q, mine, j))}</div>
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
