/**
 * ============================================================================
 * src/components/IDCardView.tsx — ระบบค้นหาและพิมพ์บัตรประจำตัวนักเรียน/ประชากร
 * ============================================================================
 * แปลงมาจาก IDCard.html โดยใช้ React State และ Print Stylesheet (@media print)
 * เพื่อพิมพ์เฉพาะบัตรประจำตัวได้อย่างคมชัดโดยไม่เปิดหน้าต่าง Popup ใหม่
 */

import { useEffect, useMemo, useState } from 'react';
import { Building2, ChevronRight, CreditCard, Printer, Search, User } from 'lucide-react';
import { fetchPopulationList } from '../services/api';
import type { PopulationRecord } from '../types';

interface IDCardViewProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

/**
 * หน้าจอค้นหาและพรีวิวบัตร ID Card ดิจิทัล
 */
export function IDCardView({ onNotify }: IDCardViewProps) {
  const [profiles, setProfiles] = useState<PopulationRecord[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<PopulationRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchPopulationList()
      .then((list) => setProfiles(list || []))
      .catch((err) =>
        onNotify('error', 'Tidak dapat memuat data', err instanceof Error ? err.message : 'Sila cuba lagi'),
      )
      .finally(() => setLoading(false));
  }, [onNotify]);

  /**
   * ค้นหารายชื่อเมื่อพิมพ์อย่างน้อย 2 ตัวอักษร (ตรงตามพฤติกรรม IDCard.html เดิม)
   */
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return profiles
      .filter(
        (p) =>
          (p.fullName || '').toLowerCase().includes(q) ||
          (p.idCard || '').toLowerCase().includes(q),
      )
      .slice(0, 10);
  }, [profiles, query]);

  return (
    <main className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      <div className="no-print bg-white border border-blue-200/70 rounded-2xl p-5 shadow-sm flex items-center gap-3.5">
        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20 flex items-center justify-center shrink-0">
          <CreditCard className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900">Sistem Pembuatan ID Card</h2>
          <p className="text-xs text-slate-600">Cari penduduk dan cetak kad pengenalan digital</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* ช่องค้นหารายชื่อ (ซ่อนเวลาสั่งพิมพ์) */}
        <section className="no-print lg:col-span-5 bg-white border border-blue-200/70 rounded-2xl shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-blue-100 bg-gradient-to-r from-blue-50 via-indigo-50/60 to-white">
            <label htmlFor="id-search-input" className="block text-xs font-semibold text-slate-700 mb-2">
              Cari Nama atau NIK
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="id-search-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ketik minimal 2 karakter..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:border-blue-600 outline-none"
              />
            </div>
          </div>

          <div className="flex-1 max-h-[460px] overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <p className="p-8 text-center text-sm text-slate-500">Mempersiapkan pangkalan data...</p>
            ) : query.trim().length < 2 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                Ketik minimal 2 aksara untuk mencari
              </p>
            ) : searchResults.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Nama tidak dijumpai dalam sistem</p>
            ) : (
              searchResults.map((p) => {
                const active = selected?.uuid === p.uuid;
                return (
                  <button
                    key={p.uuid}
                    type="button"
                    onClick={() => setSelected(p)}
                    className={`w-full text-left p-4 flex items-center justify-between transition-colors ${
                      active ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{p.fullName || '-'}</div>
                      <div className="text-xs font-mono text-slate-500 mt-0.5">{p.idCard || '-'}</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* พื้นที่แสดงบัตร ID Card และปุ่มพิมพ์ */}
        <section className="lg:col-span-7 bg-white border border-slate-200/80 rounded-2xl shadow-sm p-6 flex flex-col items-center justify-center min-h-[380px]">
          {!selected ? (
            <div className="no-print text-center text-slate-400 space-y-2">
              <CreditCard className="w-12 h-12 mx-auto text-indigo-300" />
              <p className="text-sm text-slate-500">Sila pilih nama untuk pratonton ID Card</p>
            </div>
          ) : (
            <div className="space-y-6 flex flex-col items-center">
              <div className="w-full max-w-[440px] rounded-2xl border border-blue-200 bg-gradient-to-br from-white via-blue-50/40 to-indigo-50/70 p-5 shadow-md text-slate-900">
                <div className="flex items-center justify-between border-b-2 border-blue-600 pb-2 mb-4">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <span className="text-xs font-bold uppercase tracking-wide text-blue-900">
                      SM-Smart Digital ID Card
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-indigo-700 font-semibold">
                    {selected.status || 'Pelajar'}
                  </span>
                </div>

                <div className="flex gap-4">
                  <div className="w-24 h-28 rounded-lg bg-gradient-to-br from-blue-100 to-indigo-100 border border-white flex items-center justify-center shrink-0">
                    <User className="w-10 h-10 text-indigo-400" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="w-9 h-6 rounded bg-gradient-to-br from-amber-300 to-amber-500" />
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-slate-500">
                        Identification No.
                      </div>
                      <div className="text-base font-bold font-mono tracking-wider text-blue-700 truncate">
                        {selected.idCard || '-'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-slate-500">
                        Name - Surname
                      </div>
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {selected.fullName || '-'}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <div>
                        <div className="text-[10px] font-semibold uppercase text-slate-500">
                          Birth Date
                        </div>
                        <div className="text-xs font-mono text-slate-700">
                          {selected.dob ? new Date(selected.dob).toLocaleDateString('ms-MY') : '-'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold uppercase text-slate-500">
                          Mukim (R)
                        </div>
                        <div className="text-xs text-slate-700 truncate">
                          {selected.subdistrict || '-'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm shadow-blue-600/20 transition-all"
              >
                <Printer className="w-4 h-4" />
                Cetak ID Card
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
