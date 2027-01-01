import { useEffect, useState } from 'react';
import { sbClient } from '../services/supabaseClient';
import { fetchSettingsData } from '../services/api';
import type { SettingsData } from '../types';

type V = { status: string; posLevel: string; posAreaId: string };
const cls = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50';

export function PositionPicker({ value, onChange }: { value: V; onChange: (v: V) => void }) {
  const [areas, setAreas] = useState<SettingsData | null>(null);
  const [types, setTypes] = useState<{ name: string; levels: string[] }[]>([]);
  useEffect(() => {
    void fetchSettingsData().then(setAreas);
    void sbClient().from('staff_checklist_types').select('name, levels').order('sort_order')
      .then(({ data }) => setTypes(data || []));
  }, []);
  const list = value.posLevel === 'Province' ? areas?.provinces
    : value.posLevel === 'District' ? areas?.districts
    : value.posLevel === 'SubDistrict' ? areas?.subDistricts : [];
  return (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-slate-700">Peringkat, kawasan dan jawatan</span>
      <select className={cls} value={value.posLevel} onChange={(e) => onChange({ posLevel: e.target.value, posAreaId: '', status: 'Ahli Biasa' })}>
        <option value="">Pilih Y / Z / R</option>
        <option value="Province">Y</option>
        <option value="District">Z</option>
        <option value="SubDistrict">R</option>
      </select>
      {value.posLevel && (
        <>
          <select required className={cls} value={value.posAreaId} onChange={(e) => onChange({ ...value, posAreaId: e.target.value })}>
            <option value="">Pilih kawasan</option>
            {list?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select className={cls} value={value.status} onChange={(e) => onChange({ ...value, status: e.target.value })}>
            <option value="Ahli Biasa">Ahli Biasa</option>
            {types.filter((t) => t.levels?.includes(value.posLevel)).map((t) => <option key={t.name}>{t.name}</option>)}
          </select>
        </>
      )}
    </div>
  );
}
