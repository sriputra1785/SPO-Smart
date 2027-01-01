import { useEffect, useState } from 'react';
import { sbClient } from '../services/supabaseClient';
import type { EaMeta } from '../types';
import { ClipboardList, HeartPulse, House, Leaf, MapPin, Users } from 'lucide-react';

const ICONS = [ClipboardList, Users, House, Leaf, HeartPulse, MapPin];
const TONES = ['from-emerald-500 to-teal-600', 'from-blue-500 to-indigo-600', 'from-amber-500 to-orange-600',
  'from-violet-500 to-fuchsia-600', 'from-rose-500 to-pink-600', 'from-cyan-500 to-sky-600'];
const LEVELS = [
  ['Province', 'Peringkat Y', 'border-blue-600'], ['District', 'Peringkat Z', 'border-indigo-600'],
  ['SubDistrict', 'Peringkat R', 'border-purple-600'], ['Village', 'Peringkat KP', 'border-emerald-600'],
];
const BARS = ['bg-emerald-500', 'bg-blue-500', 'bg-amber-500', 'bg-violet-500', 'bg-rose-500', 'bg-cyan-500'];

type Rec = { area_level: string; menu_id: string; area_id: string; ea_record_values: { question_id: string; text_value: string | null; number_value: number | null; json_value: unknown }[] };

export function EaSurveyCards({ meta }: { meta: EaMeta }) {
  const [recs, setRecs] = useState<Rec[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    void sbClient().from('ea_records')
      .select('area_level, menu_id, area_id, ea_record_values(question_id, text_value, number_value, json_value)')
      .in('status', ['submitted', 'approved'])
      .in('area_id', meta.areas.map((a) => a.id))
      .then(({ data, error: e }) => (e ? setError(e.message) : setRecs((data || []) as Rec[])));
  }, [meta]);

  if (error) return <p className="text-xs text-rose-600">{error}</p>;
  return (
    <div className="space-y-8">
      {LEVELS.filter(([level]) => meta.areas.some((a) => a.level === level)).map(([level, title, border]) => (
      <section key={level} className="space-y-3">
      <h3 className={`border-l-4 ${border} pl-3 text-sm font-extrabold text-slate-900`}>
        {title} <span className="font-medium text-slate-500">({meta.areas.filter((a) => a.level === level).length} kawasan)</span>
      </h3>
      <div className="grid md:grid-cols-2 gap-4">
      {meta.menus.filter((m) => m.status === 'active').map((m, i) => {
        const Icon = ICONS[i % ICONS.length];
        const mine = recs.filter((r) => r.menu_id === m.menuId && r.area_level === level);
        const values = mine.flatMap((r) => r.ea_record_values);
        const cats = meta.categories.filter((c) => c.menuId === m.menuId).map((c) => c.categoryId);
        return (
          <article key={m.menuId} className="relative overflow-hidden bg-white border border-slate-200 rounded-2xl shadow-sm">
            <Icon aria-hidden className="pointer-events-none absolute -right-6 -bottom-6 w-40 h-40 text-slate-900 opacity-[0.05]" />
            <header className={`flex items-center gap-3 p-4 text-white bg-gradient-to-r ${TONES[i % TONES.length]}`}>
              <span className="p-2.5 rounded-xl bg-white/20"><Icon className="w-6 h-6" /></span>
              <h3 className="flex-1 text-sm font-bold">{m.menuName}</h3>
              <div className="text-right">
                <div className="text-2xl font-extrabold leading-none">{mine.length}</div>
                <div className="text-[10px]">kawasan dihantar</div>
              </div>
            </header>
            <div className="relative p-4 space-y-3">
            {meta.questions.filter((q) => cats.includes(q.categoryId) && q.status === 'active').map((q) => {
              const ans = values.filter((v) => v.question_id === q.questionId);
              const nums = ans.filter((v) => v.number_value !== null);
              const count: Record<string, number> = {};
              ans.forEach((v) => [v.json_value ?? v.text_value].flat().forEach((x) => {
                if (x !== null && x !== '') count[String(x)] = (count[String(x)] || 0) + 1;
              }));
              const entries = Object.entries(count);
              return (
                <div key={q.questionId} className="text-xs space-y-1 rounded-xl bg-slate-50/70 border border-slate-100 p-3">
                  <p className="font-semibold">{q.questionLabel}</p>
                  {nums.length > 0 ? (
                    <p className="text-lg font-extrabold text-slate-900">Jumlah: {nums.reduce((t, v) => t + Number(v.number_value), 0).toLocaleString()} {q.unit}</p>
                  ) : entries.length > 0 && entries.length <= 10 ? (
                    entries.map(([label, n], j) => (
                      <div key={label}>
                        <div className="flex justify-between"><span>{label}</span><span>{n}</span></div>
                        <div className={`h-2 rounded-full ${BARS[j % BARS.length]}`} style={{ width: `${Math.min(100, (n / ans.length) * 100)}%` }} />
                      </div>
                    ))
                  ) : <p className="text-slate-500">{ans.length} jawapan</p>}
                </div>
              );
            })}
            </div>
          </article>
        );
      })}
      </div>
      </section>
      ))}
    </div>
  );
}
