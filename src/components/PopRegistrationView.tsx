/**
 * ============================================================================
 * src/components/PopRegistrationView.tsx — ทะเบียนราษฎร์รายบุคคล (Pendaftaran Pelajar/Penduduk)
 * ============================================================================
 * แปลงมาจาก PopRegistration.html โดยแก้ไขปัญหาสำคัญ:
 * 1. แก้บั๊กผู้ใช้ระดับ Central (ซึ่งมี areaId เป็นค่าว่าง "") ไม่สามารถโหลดรายชื่อ R ได้
 * 2. แก้ปัญหา Duplicate DOM ID จากการ include ไฟล์ซ้ำใน Index.html และ Dashboard.html
 * 3. ใช้ Controlled Form State ของ React พร้อมตารางค้นหา แก้ไข และลบข้อมูล
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Pencil, Search, Trash2, UserPlus } from 'lucide-react';
import {
  deletePopulationProfile,
  fetchPopulationList,
  fetchSettingsData,
  savePopulationProfile,
} from '../services/api';
import type { PopulationRecord, SubDistrictItem, TugasItem } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface PopRegistrationViewProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const INITIAL_FORM = {
  uuid: '',
  idCard: '',
  fullName: '',
  dob: '',
  subdistrict: '',
  gender: 'Lelaki',
  nationality: 'Tidak sk.',
  marital: 'Belum',
  address: '',
  job: '',
  children: 0,
  status: '',
};

/**
 * หน้าจอจัดการข้อมูลทะเบียนประชากร/นักเรียนรายบุคคล
 */
export function PopRegistrationView({ onNotify }: PopRegistrationViewProps) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [profiles, setProfiles] = useState<PopulationRecord[]>([]);
  const [subDistricts, setSubDistricts] = useState<SubDistrictItem[]>([]);
  const [tugasList, setTugasList] = useState<TugasItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PopulationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  /**
   * โหลดรายชื่อ R, รายการ Tugas และรายชื่อประชากรทั้งหมดตามสิทธิ์พื้นที่
   */
  async function loadAllData() {
    setLoading(true);
    try {
      const [settings, list] = await Promise.all([fetchSettingsData(), fetchPopulationList()]);
      setSubDistricts(settings.subDistricts || []);
      setTugasList(settings.tugasList || []);
      setProfiles(list || []);
      setForm((prev) => ({
        ...prev,
        status: prev.status || settings.tugasList?.[0]?.name || 'AJK',
      }));
    } catch (err) {
      onNotify('error', 'Ralat Memuatkan Data', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAllData();
  }, []);

  /**
   * กรองรายชื่อในตารางตามคำค้นหา (ชื่อหรือเลขประจำตัว)
   */
  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        (p.fullName || '').toLowerCase().includes(q) ||
        (p.idCard || '').toLowerCase().includes(q) ||
        (p.subdistrict || '').toLowerCase().includes(q),
    );
  }, [profiles, searchQuery]);

  /**
   * บันทึกหรืออัปเดตข้อมูลประชากรรายบุคคล (แทน onsubmit ของ popProfileForm)
   */
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await savePopulationProfile(form);
      onNotify('success', 'Berjaya Disimpan', res.message);
      setForm({
        ...INITIAL_FORM,
        status: tugasList[0]?.name || 'AJK',
      });
      const updated = await fetchPopulationList();
      setProfiles(updated);
    } catch (err) {
      onNotify('error', 'Terjadi Kesalahan', err instanceof Error ? err.message : 'Gagal menyimpan');
    } finally {
      setSaving(false);
    }
  }

  /**
   * นำข้อมูลจากแถวที่เลือกมาใส่ในฟอร์มเพื่อแก้ไข (แทน editPopProfile)
   */
  function handleEditSelect(p: PopulationRecord) {
    setForm({
      uuid: p.uuid,
      idCard: p.idCard || '',
      fullName: p.fullName || '',
      dob: p.dob ? p.dob.slice(0, 10) : '',
      subdistrict: p.subdistrict || '',
      gender: p.gender || 'Lelaki',
      nationality: p.nationality || 'Tidak sk.',
      marital: p.marital || 'Belum',
      address: p.address || '',
      job: p.job || '',
      children: p.children || 0,
      status: p.status || tugasList[0]?.name || 'AJK',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /**
   * ยืนยันการลบข้อมูลประชากรรายบุคคล (แทน deletePopProfile)
   */
  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deletePopulationProfile(deleteTarget.uuid);
      onNotify('success', 'Berjaya Dihapus', res.message);
      setDeleteTarget(null);
      const updated = await fetchPopulationList();
      setProfiles(updated);
    } catch (err) {
      onNotify('error', 'Gagal Memadam', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setDeleting(false);
    }
  }

  const isEditing = Boolean(form.uuid);

  return (
    <main className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* ฟอร์มเพิ่ม / แก้ไขข้อมูลประชากร */}
      <section className="bg-white border border-emerald-200/70 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-6 sm:px-8 sm:py-5 bg-gradient-to-r from-emerald-50 via-teal-50/70 to-blue-50/60 border-b border-emerald-100 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/20 flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isEditing ? 'Sunting Data Individu' : 'Pendaftaran Penduduk Individu'}
            </h2>
            <p className="text-xs text-slate-600">
              Simpan data profil individu ke dalam pangkalan data sistem
            </p>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-6">

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                No. Kad Pengenalan
              </label>
              <input
                type="text"
                required
                maxLength={13}
                value={form.idCard}
                onChange={(e) => setForm({ ...form, idCard: e.target.value })}
                placeholder="Contohnya 1234567890123"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama-Bin</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Nama penuh"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tarikh Lahir</label>
              <input
                type="date"
                required
                value={form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                R Tempat Tinggal
              </label>
              <select
                required
                value={form.subdistrict}
                onChange={(e) => setForm({ ...form, subdistrict: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              >
                <option value="">-- Pilih R --</option>
                {subDistricts.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jantina</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              >
                <option value="Lelaki">Lelaki</option>
                <option value="Perempuan">Perempuan</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Lulusan Belajar
              </label>
              <select
                value={form.nationality}
                onChange={(e) => setForm({ ...form, nationality: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              >
                <option value="Tidak sk.">Tidak sk.</option>
                <option value="sk.Rendah">sk.Rendah</option>
                <option value="sk.Menengah">sk.Menengah</option>
                <option value="BA.">BA.</option>
                <option value="pdk.">pdk.</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Status Perkahwinan
              </label>
              <select
                value={form.marital}
                onChange={(e) => setForm({ ...form, marital: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              >
                <option value="Belum">Belum</option>
                <option value="Kahwin">Kahwin</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Alamat Semasa</label>
            <textarea
              rows={2}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Nombor rumah, kampung, jalan..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Kerja</label>
              <input
                type="text"
                value={form.job}
                onChange={(e) => setForm({ ...form, job: e.target.value })}
                placeholder="Sebutkan pekerjaan"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jumlah Anak</label>
              <input
                type="number"
                min={0}
                value={form.children}
                onChange={(e) => setForm({ ...form, children: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tugas</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              >
                {tugasList.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-end gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() =>
                setForm({
                  ...INITIAL_FORM,
                  status: tugasList[0]?.name || 'AJK',
                })
              }
              className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
            >
              Batal / Bersihkan
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-600/20 disabled:opacity-60 rounded-lg transition-all"
            >
              {saving ? 'Menyimpan...' : isEditing ? 'Perbarui Data' : 'Simpan Data Individu'}
            </button>
          </div>
        </form>
        </div>
      </section>

      {/* ตารางรายชื่อประชากรที่ลงทะเบียนแล้ว */}
      <section className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-blue-50/40 to-emerald-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h3 className="text-base font-bold text-slate-900">
            Daftar Penduduk Terdaftar ({filteredProfiles.length})
          </h3>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-teal-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama / NIK / R..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:border-teal-600 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-gradient-to-r from-slate-800 via-teal-900 to-emerald-900 text-xs font-semibold text-white uppercase">
              <tr>
                <th className="px-4 py-3 text-center w-12">#</th>
                <th className="px-4 py-3 text-left">Nama Penuh</th>
                <th className="px-4 py-3 text-left">NIK</th>
                <th className="px-4 py-3 text-left">R</th>
                <th className="px-4 py-3 text-left">Tugas</th>
                <th className="px-4 py-3 text-center w-24">Kelola</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Sedang menarik data...
                  </td>
                </tr>
              ) : filteredProfiles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Tiada data penduduk dijumpai
                  </td>
                </tr>
              ) : (
                filteredProfiles.map((p, idx) => (
                  <tr key={p.uuid} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-center font-mono tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{p.fullName || '-'}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-600">
                      {p.idCard || '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{p.subdistrict || '-'}</td>
                    <td className="px-4 py-3 text-slate-600">{p.status || '-'}</td>
                    <td className="px-4 py-3 text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleEditSelect(p)}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-md"
                          title="Sunting"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                          title="Padam"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        danger
        loading={deleting}
        title="Konfirmasi Padam Data?"
        message={`Adakah anda pasti ingin memadam data "${deleteTarget?.fullName || ''}"? Tindakan ini tidak boleh dibatalkan.`}
        confirmLabel="Ya, Padam"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </main>
  );
}
