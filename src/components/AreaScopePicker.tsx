/**
 * ============================================================================
 * src/components/AreaScopePicker.tsx — ตัวเลือก "บันทึกของ Z ไหน" (ใช้ร่วมกันทุกเมนูบันทึกข้อมูล)
 * ============================================================================
 * Y = Province (จังหวัด) · Z = District (อำเภอ) · R = SubDistrict (ตำบล)
 *
 * พฤติกรรมตามระดับผู้ใช้
 *  - Central      : เลือก Y ก่อน แล้วเลือก Z ในนั้น
 *  - Y (Province) : เลือก Z ในจังหวัดตนเอง (ถ้ามี Z เดียวจะเลือกให้อัตโนมัติ)
 *  - Z (District) : ล็อกที่ Z ของตนเอง (เลือกให้อัตโนมัติ)
 *  - R / KP       : ไม่แสดงตัวเลือก (ใช้ขอบเขตของตนเองตามเดิม)
 *
 * เมื่อเลือก Z แล้ว R ที่อยู่ใน Z นั้นจะปรากฏขึ้นอัตโนมัติ และส่งกลับผ่าน onChange
 * เพื่อให้แต่ละเมนู (Kewangan, Penduduk, Kelompok, E-MS, E-Area ...) ใช้แสดงแถวบันทึกได้ทันที
 * แต่ละเมนูเก็บค่า `value` ของตนเองแยกกัน จึงเลือก Z คนละตัวในแต่ละเมนูได้
 */

import { useEffect, useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { fetchSettingsData } from '../services/api';
import type { DistrictItem, ProvinceItem, SubDistrictItem, UserProfile } from '../types';

export interface AreaHierarchy {
  provinces: ProvinceItem[];
  districts: DistrictItem[];
  subDistricts: SubDistrictItem[];
}

// ----------------------------------------------------------------------------
// โหลดลำดับชั้นพื้นที่ (เซิร์ฟเวอร์กรองตามสิทธิ์ผู้ใช้ให้แล้ว) — แคชสั้น ๆ ลดการเรียกซ้ำระหว่างเมนู
// ----------------------------------------------------------------------------
const CACHE_MS = 30_000;
let cache: { at: number; promise: Promise<AreaHierarchy> } | null = null;

function loadHierarchy(): Promise<AreaHierarchy> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.promise;
  const promise = fetchSettingsData().then((d) => ({
    provinces: d.provinces,
    districts: d.districts,
    subDistricts: d.subDistricts,
  }));
  cache = { at: Date.now(), promise };
  promise.catch(() => {
    cache = null;
  });
  return promise;
}

/** เรียกหลังแก้ไขข้อมูลพื้นที่ใน Settings เพื่อให้ตัวเลือกโหลดใหม่ */
export function invalidateAreaHierarchyCache(): void {
  cache = null;
}

/** Hook โหลดลำดับชั้นพื้นที่ — ถ้าส่ง `preloaded` มาจะไม่เรียก API ซ้ำ */
export function useAreaHierarchy(preloaded?: AreaHierarchy) {
  const [data, setData] = useState<AreaHierarchy | null>(preloaded ?? null);
  const [loading, setLoading] = useState(!preloaded);
  const [error, setError] = useState('');

  useEffect(() => {
    if (preloaded) {
      setData(preloaded);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    loadHierarchy()
      .then((d) => {
        if (alive) {
          setData(d);
          setError('');
        }
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : 'Gagal memuatkan kawasan');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [preloaded]);

  return { data, loading, error };
}

// ----------------------------------------------------------------------------
// Component
// ----------------------------------------------------------------------------
const SELECT =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 disabled:bg-slate-50 disabled:text-slate-500';
const LABEL = 'block text-[11px] font-bold text-slate-500 mb-1';

interface Props {
  currentUser: Pick<UserProfile, 'level' | 'areaId'>;
  /** id ของ Z ที่เลือกอยู่ ('' = ยังไม่ได้เลือก) — แต่ละเมนูเก็บค่านี้ของตนเอง */
  value: string;
  /** เรียกเมื่อเลือก Z เปลี่ยน พร้อมรายการ R ที่อยู่ใน Z นั้น */
  onChange: (districtId: string, subDistricts: SubDistrictItem[]) => void;
  /** ข้อความกำกับเมนู เช่น "Kewangan" */
  menuLabel?: string;
  /** แสดงรายการ R ของ Z ที่เลือกเป็นชิป (ค่าเริ่มต้น: แสดง) */
  showSubDistricts?: boolean;
  /** ส่งข้อมูลพื้นที่ที่โหลดไว้แล้วมาเพื่อไม่ต้องเรียก API ซ้ำ */
  hierarchy?: AreaHierarchy;
  className?: string;
}

export function AreaScopePicker({
  currentUser,
  value,
  onChange,
  menuLabel,
  showSubDistricts = true,
  hierarchy,
  className = '',
}: Props) {
  const { data, loading, error } = useAreaHierarchy(hierarchy);
  const level = currentUser.level;
  const canChoose = level === 'Central' || level === 'Province';
  const isLocked = level === 'District';

  // Y ที่เลือก (เฉพาะ Central) — คำนวณจาก Z ที่เลือกอยู่ เพื่อให้ค่ากลับมาตรงเมื่อสลับเมนู
  const [provId, setProvId] = useState('');

  const districts = data?.districts ?? [];
  const provinces = data?.provinces ?? [];

  const selectedDistrict = useMemo(() => districts.find((d) => d.id === value), [districts, value]);

  // ซิงก์ Y ตาม Z ที่เลือกอยู่
  useEffect(() => {
    if (selectedDistrict) setProvId(selectedDistrict.provId);
  }, [selectedDistrict]);

  const districtOptions = useMemo(() => {
    if (level === 'Central') return districts.filter((d) => d.provId === provId);
    return districts; // เซิร์ฟเวอร์กรองเหลือเฉพาะ Z ของ Y/Z นั้นแล้ว
  }, [districts, level, provId]);

  const subDistricts = useMemo(
    () => (data?.subDistricts ?? []).filter((s) => s.distId === value),
    [data, value],
  );

  // เลือกอัตโนมัติ: Z ล็อก หรือ Y ที่มี Z เดียว
  useEffect(() => {
    if (!data || value) return;
    const auto = isLocked ? districts[0] : level === 'Province' && districts.length === 1 ? districts[0] : undefined;
    if (auto) {
      onChange(
        auto.id,
        data.subDistricts.filter((s) => s.distId === auto.id),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, value, isLocked, level]);

  // ระดับ R / KP ไม่ต้องเลือก Z
  if (!canChoose && !isLocked) return null;

  function pickDistrict(id: string) {
    onChange(
      id,
      (data?.subDistricts ?? []).filter((s) => s.distId === id),
    );
  }

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex items-center gap-2 mb-3">
        <MapPin className="w-4 h-4 text-emerald-600" />
        <h3 className="text-sm font-bold text-slate-800">
          {menuLabel ? `${menuLabel} — ` : ''}Pilih Z untuk rekod
        </h3>
      </div>

      {error && <p className="text-xs text-rose-600 mb-2">{error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {level === 'Central' && (
          <div>
            <label className={LABEL}>Y</label>
            <select
              className={SELECT}
              value={provId}
              disabled={loading}
              onChange={(e) => {
                setProvId(e.target.value);
                if (value) onChange('', []); // ล้าง Z เมื่อเปลี่ยน Y
              }}
            >
              <option value="">— Pilih Y —</option>
              {provinces.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className={LABEL}>Z</label>
          <select
            className={SELECT}
            value={value}
            disabled={loading || isLocked || (level === 'Central' && !provId)}
            onChange={(e) => pickDistrict(e.target.value)}
          >
            <option value="">{loading ? 'Memuatkan…' : '— Pilih Z —'}</option>
            {districtOptions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {showSubDistricts && (
        <div className="mt-3">
          <p className={LABEL}>
            R dalam Z ini {value ? `(${subDistricts.length})` : ''}
          </p>
          {!value ? (
            <p className="text-xs text-slate-400">Pilih Z dahulu — senarai R akan dipaparkan secara automatik.</p>
          ) : subDistricts.length === 0 ? (
            <p className="text-xs text-slate-400">Tiada R di bawah Z ini.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {subDistricts.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200"
                >
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
