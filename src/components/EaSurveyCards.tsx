import { useEffect, useState } from 'react';
import { sbClient } from '../services/supabaseClient';
import type { EaMeta } from '../types';

type Rec = { menu_id: string; area_id: string; ea_record_values: { question_id: string; text_value: string | null; number_value: number | null; json_value: unknown }[] };

export function EaSurveyCards({ meta }: { meta: EaMeta }) {
  const [recs, setRecs] = useState<Rec[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    void sbClient().from('ea_records')
      .select('menu_id, area_id, ea_record_values(question_id, text_value, number_value, json_value)')
      .in('status', ['submitted', 'approved'])
      .in('area_id', meta.areas.map((a) => a.id))
      .then(({ data, error: e }) => (e ? setError(e.message) : setRecs((data || []) as Rec[])));
  }, [meta]);

  if (error) return <p className="text-xs text-rose-600">{error}</p>;
  return (
    <div className="grid md:grid-cols-2 gap-4">
      {meta.menus.filter((m) => m.status === 'active').map((m) => {
        const mine = recs.filter((r) => r.menu_id === m.menuId);
        const values = mine.flatMap((r) => r.ea_record_values);
        const cats = meta.categories.filter((c) => c.menuId === m.menuId).map((c) => c.categoryId);
        return (
          <article key={m.menuId} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold">{m.menuName}</h3>
            <p className="text-xs text-slate-500">{mine.length} kawasan telah menghantar</p>
            {meta.questions.filter((q) => cats.includes(q.categoryId) && q.status === 'active').map((q) => {
              const ans = values.filter((v) => v.question_id === q.questionId);
              const nums = ans.filter((v) => v.number_value !== null);
              const count: Record<string, number> = {};
              ans.forEach((v) => [v.json_value ?? v.text_value].flat().forEach((x) => {
                if (x !== null && x !== '') count[String(x)] = (count[String(x)] || 0) + 1;
              }));
              const entries = Object.entries(count);
              return (
                <div key={q.questionId} className="text-xs space-y-1">
                  <p className="font-semibold">{q.questionLabel}</p>
                  {nums.length > 0 ? (
                    <p>Jumlah: {nums.reduce((t, v) => t + Number(v.number_value), 0).toLocaleString()} {q.unit}</p>
                  ) : entries.length > 0 && entries.length <= 10 ? (
                    entries.map(([label, n]) => (
                      <div key={label}>
                        <div className="flex justify-between"><span>{label}</span><span>{n}</span></div>
                        <div className="h-1.5 bg-emerald-500 rounded" style={{ width: `${Math.min(100, (n / ans.length) * 100)}%` }} />
                      </div>
                    ))
                  ) : <p className="text-slate-500">{ans.length} jawapan</p>}
                </div>
              );
            })}
          </article>
        );
      })}
    </div>
  );
}
