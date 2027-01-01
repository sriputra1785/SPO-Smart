/**
 * src/components/StaffChecklistSummary.tsx — สรุป Senarai Semak Kakitangan บนหน้า Dashboard
 * แยกแสดงเป็นการ์ดตามระดับ Y / Z / R (เฉพาะระดับที่อยู่ในขอบเขตสิทธิ์ผู้ใช้)
 */

import { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { fetchSettingsData, fetchStaffChecklist } from '../services/api';
import type {
  SettingsData,
  StaffChecklistData,
  StaffChecklistLevel,
  UserProfile,
} from '../types';

interface Props {
  currentUser: UserProfile;
  onOpen?: () => void;
}

const LEVELS: Array<{ key: StaffChecklistLevel; label: string; short: string; accent: string; bar: string }> = [
  { key: 'Province', label: 'Wilayah (Y)', short: 'Y', accent: 'text-blue-700 bg-blue-50', bar: 'bg-blue-500' },
  { key: 'District', label: 'Z', short: 'Z', accent: 'text-indigo-700 bg-indigo-50', bar: 'bg-indigo-500' },
  { key: 'SubDistrict', label: 'R', short: 'R', accent: 'text-emerald-700 bg-emerald-50', bar: 'bg-emerald-500' },
];

function pct(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}

export function StaffChecklistSummary({ currentUser, onOpen }: Props) {
  const [geo, setGeo] = useState<SettingsData | null>(null);
  const [checklist, setChecklist] = useState<StaffChecklistData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([fetchSettingsData(), fetchStaffChecklist()])
      .then(([g, c]) => {
        if (!active) return;
        setGeo(g);
        setChecklist(c);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, []);

  /** รหัสพื้นที่ในขอบเขตสิทธิ์ของผู้ใช้ แยกตามระดับ (ตรรกะเดียวกับหน้า Senarai Semak) */
  const areaIds = useMemo<Record<StaffChecklistLevel, string[]>>(() => {
    const out: Record<StaffChecklistLevel, string[]> = { Province: [], District: [], SubDistrict: [] };
    if (!geo) return out;
    const lvl = currentUser.level;
    const aid = currentUser.areaId;
    const distById = new Map(geo.districts.map((d) => [d.id, d]));
    out.Province = geo.provinces
      .filter((p) => lvl === 'Central' || (lvl === 'Province' && p.id === aid))
      .map((p) => p.id);
    out.District = geo.districts
      .filter((d) => lvl === 'Central' || (lvl === 'Province' && d.provId === aid) || (lvl === 'District' && d.id === aid))
      .map((d) => d.id);
    out.SubDistrict = geo.subDistricts
      .filter((s) => {
        const dist = distById.get(s.distId);
        return (
          lvl === 'Central' ||
          (lvl === 'Province' && dist?.provId === aid) ||
          (lvl === 'District' && s.distId === aid) ||
          (lvl === 'SubDistrict' && s.id === aid)
        );
      })
      .map((s) => s.id);
    return out;
  }, [geo, currentUser.level, currentUser.areaId]);

  const summary = useMemo(() => {
    if (!checklist) return [];
    const done = new Set(
      checklist.statuses.filter((s) => s.isComplete).map((s) => `${s.areaLevel}|${s.areaId}|${s.typeId}`),
    );
    const na = new Set(
      checklist.statuses.filter((s) => s.notRequired).map((s) => `${s.areaLevel}|${s.areaId}|${s.typeId}`),
    );
    return LEVELS.map((lv) => {
      const ids = areaIds[lv.key];
      const types = checklist.types.filter((t) => t.levels.includes(lv.key));
      const rows = types.map((t) => {
        const need = ids.filter((id) => !na.has(`${lv.key}|${id}|${t.id}`));
        const complete = need.filter((id) => done.has(`${lv.key}|${id}|${t.id}`)).length;
        return { id: t.id, name: t.name, complete, total: need.length };
      });
      const fullAreas =
        ids.filter((id) => {
          const need = types.filter((t) => !na.has(`${lv.key}|${id}|${t.id}`));
          return need.length > 0 && need.every((t) => done.has(`${lv.key}|${id}|${t.id}`));
        }).length;
      return { ...lv, areas: ids.length, typeCount: types.length, fullAreas, rows };
    }).filter((s) => s.areas > 0 && s.typeCount > 0);
  }, [checklist, areaIds]);

  if (failed || !checklist || summary.length === 0) return null;

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
      <div className="px-6 py-5 border-b border-slate-100 bg-gradient-to-r from-emerald-50/70 via-white to-teal-50/60 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-emerald-600" />
            Ringkasan Senarai Semak Kakitangan
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Kelengkapan kakitangan mengikut peringkat dan jenis jawatan
          </p>
        </div>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0"
          >
            Kemas Kini
          </button>
        )}
      </div>

      <div
        className={`grid grid-cols-1 ${
          summary.length >= 3 ? 'lg:grid-cols-3' : summary.length === 2 ? 'md:grid-cols-2' : ''
        } divide-y lg:divide-y-0 lg:divide-x divide-slate-100`}
      >
        {summary.map((lv) => (
          <div key={lv.key} className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span className={`w-7 h-7 rounded-lg text-xs font-extrabold flex items-center justify-center ${lv.accent}`}>
                  {lv.short}
                </span>
                Peringkat {lv.label}
              </h4>
              <span className="text-xs text-slate-500">
                Lengkap semua:{' '}
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  {lv.fullAreas}/{lv.areas}
                </span>
              </span>
            </div>

            <div className="space-y-3">
              {lv.rows.map((r) => {
                const p = pct(r.complete, r.total);
                return (
                  <div key={r.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium text-slate-800 truncate">{r.name}</span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 shrink-0">
                        {r.complete}/{r.total} · {p}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className={`h-full rounded-full ${lv.bar}`} style={{ width: `${p}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
