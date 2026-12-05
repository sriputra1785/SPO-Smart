/**
 * ============================================================================
 * src/components/PopGroupView.tsx — ระบบจัดกลุ่มเป้าหมายและสมาชิก (Pengelompokan)
 * ============================================================================
 * แปลงมาจาก PopGroup.html โดยแก้ไขบั๊กสำคัญจากโค้ด GAS เดิม:
 * 1. แก้บั๊ก editGroup ที่อ่าน input ผิด ID (#g-name แทน #edit-g-name) และไม่ได้ส่ง groupId ไปอัปเดต
 * 2. ใช้ React Modal ที่ควบคุม Dropdown พื้นที่แบบ Cascading (Y -> Z -> R -> KP) ได้สมบูรณ์
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FolderPlus, Pencil, Plus, Search, Trash2, UserMinus, UserPlus, Users, X } from 'lucide-react';
import {
  addGroupMember,
  fetchGroupMembers,
  fetchPopGroups,
  fetchPopulationList,
  fetchSettingsData,
  managePopGroup,
  removeGroupMember,
} from '../services/api';
import type {
  PopGroup,
  PopGroupMember,
  PopulationRecord,
  SettingsData,
  UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface PopGroupViewProps {
  currentUser: UserProfile;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

/**
 * หน้าจอจัดการกลุ่มประชากรและสมาชิกภายในกลุ่ม
 */
export function PopGroupView({ currentUser, onNotify }: PopGroupViewProps) {
  const [groups, setGroups] = useState<PopGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<PopGroup | null>(null);
  const [members, setMembers] = useState<PopGroupMember[]>([]);
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // State สำหรับ Modal สร้าง/แก้ไขกลุ่ม
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [gName, setGName] = useState('');
  const [gDesc, setGDesc] = useState('');
  const [gProv, setGProv] = useState('');
  const [gDist, setGDist] = useState('');
  const [gSub, setGSub] = useState('');
  const [gVil, setGVil] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);

  // State สำหรับ Modal เพิ่มสมาชิกเข้ากลุ่ม
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [registryPeople, setRegistryPeople] = useState<PopulationRecord[]>([]);
  const [memberSearch, setMemberSearch] = useState('');

  // Confirm Dialogs
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<PopGroup | null>(null);
  const [removeMemberTarget, setRemoveMemberTarget] = useState<PopGroupMember | null>(null);
  const [processingDelete, setProcessingDelete] = useState(false);

  async function loadInitial() {
    setLoadingGroups(true);
    try {
      const [sData, gList] = await Promise.all([fetchSettingsData(), fetchPopGroups()]);
      setSettings(sData);
      setGroups(gList || []);
    } catch (err) {
      onNotify('error', 'Ralat Memuatkan Kelompok', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setLoadingGroups(false);
    }
  }

  useEffect(() => {
    void loadInitial();
  }, []);

  /**
   * โหลดรายชื่อสมาชิกเมื่อเลือกกลุ่ม
   */
  async function handleSelectGroup(group: PopGroup) {
    setSelectedGroup(group);
    setLoadingMembers(true);
    try {
      const list = await fetchGroupMembers(group.id);
      setMembers(list || []);
    } catch (err) {
      onNotify('error', 'Ralat Memuatkan Ahli', err instanceof Error ? err.message : 'Sila cuba lagi');
    } finally {
      setLoadingMembers(false);
    }
  }

  /**
   * เติมค่าพื้นที่เริ่มต้นอัตโนมัติตามระดับสิทธิ์ของผู้ใช้เมื่อเปิด Modal สร้าง/แก้ไขกลุ่ม
   */
  function openGroupModal(group?: PopGroup) {
    if (group) {
      setEditingGroupId(group.id);
      setGName(group.name);
      setGDesc(group.description || '');
      setGProv(group.province || '');
      setGDist(group.district || '');
      setGSub(group.subdistrict || '');
      setGVil(group.village || '');
    } else {
      setEditingGroupId(null);
      setGName('');
      setGDesc('');
      let initProv = '';
      let initDist = '';
      let initSub = '';
      if (currentUser.level === 'Province') {
        initProv = currentUser.areaId;
      } else if (currentUser.level === 'District') {
        initDist = currentUser.areaId;
        initProv = settings?.districts.find((d) => d.id === currentUser.areaId)?.provId || '';
      } else if (currentUser.level === 'SubDistrict') {
        initSub = currentUser.areaId;
        const sd = settings?.subDistricts.find((s) => s.id === currentUser.areaId);
        if (sd) {
          initDist = sd.distId;
          initProv = settings?.districts.find((d) => d.id === sd.distId)?.provId || '';
        }
      }
      setGProv(initProv);
      setGDist(initDist);
      setGSub(initSub);
      setGVil('');
    }
    setGroupModalOpen(true);
  }

  /**
   * บันทึกการสร้างหรือแก้ไขกลุ่ม (แก้ไขบั๊กที่ต้นฉบับลืมส่ง id ในโหมด edit)
   */
  async function handleSaveGroup(e: FormEvent) {
    e.preventDefault();
    if (!gName.trim()) return;
    setSavingGroup(true);
    try {
      const payload = {
        id: editingGroupId || undefined,
        name: gName.trim(),
        description: gDesc.trim(),
        province: gProv,
        district: gDist,
        subdistrict: gSub,
        village: gVil,
      };
      const res = await managePopGroup(editingGroupId ? 'edit' : 'add', payload);
      onNotify('success', 'Berjaya', res.message);
      setGroupModalOpen(false);
      const refreshed = await fetchPopGroups();
      setGroups(refreshed);
      if (editingGroupId && selectedGroup?.id === editingGroupId) {
        const updatedSel = refreshed.find((g) => g.id === editingGroupId) || null;
        setSelectedGroup(updatedSel);
      }
    } catch (err) {
      onNotify('error', 'Kesalahan', err instanceof Error ? err.message : 'Gagal menyimpan kelompok');
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleConfirmDeleteGroup() {
    if (!deleteGroupTarget) return;
    setProcessingDelete(true);
    try {
      const res = await managePopGroup('delete', { id: deleteGroupTarget.id });
      onNotify('success', 'Berjaya', res.message);
      if (selectedGroup?.id === deleteGroupTarget.id) {
        setSelectedGroup(null);
        setMembers([]);
      }
      setDeleteGroupTarget(null);
      setGroups(await fetchPopGroups());
    } catch (err) {
      onNotify('error', 'Kesalahan', err instanceof Error ? err.message : 'Gagal memadam kelompok');
    } finally {
      setProcessingDelete(false);
    }
  }

  async function openAddMemberModal() {
    setMemberSearch('');
    setAddMemberOpen(true);
    if (registryPeople.length === 0) {
      try {
        const list = await fetchPopulationList();
        setRegistryPeople(list || []);
      } catch (err) {
        onNotify('error', 'Ralat', err instanceof Error ? err.message : 'Gagal menarik data penduduk');
      }
    }
  }

  async function handleAddMember(person: PopulationRecord) {
    if (!selectedGroup) return;
    try {
      const res = await addGroupMember(selectedGroup.id, person.uuid);
      onNotify('success', 'Berjaya', res.message);
      const updated = await fetchGroupMembers(selectedGroup.id);
      setMembers(updated);
    } catch (err) {
      onNotify('error', 'Kesalahan', err instanceof Error ? err.message : 'Gagal menambah ahli');
    }
  }

  async function handleConfirmRemoveMember() {
    if (!selectedGroup || !removeMemberTarget) return;
    setProcessingDelete(true);
    try {
      const res = await removeGroupMember(selectedGroup.id, removeMemberTarget.uuid);
      onNotify('success', 'Berjaya', res.message);
      setRemoveMemberTarget(null);
      setMembers(await fetchGroupMembers(selectedGroup.id));
    } catch (err) {
      onNotify('error', 'Kesalahan', err instanceof Error ? err.message : 'Gagal mengeluarkan ahli');
    } finally {
      setProcessingDelete(false);
    }
  }

  const filteredRegistry = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    return registryPeople
      .filter(
        (p) =>
          (p.fullName || '').toLowerCase().includes(q) ||
          (p.idCard || '').toLowerCase().includes(q),
      )
      .slice(0, 10);
  }, [registryPeople, memberSearch]);

  const provDisabled = ['Province', 'District', 'SubDistrict'].includes(currentUser.level);
  const distDisabled = ['District', 'SubDistrict'].includes(currentUser.level);
  const subDisabled = currentUser.level === 'SubDistrict';

  return (
    <main className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* คอลัมน์ซ้าย: รายการกลุ่ม */}
        <section className="lg:col-span-4 bg-white border border-indigo-200/70 rounded-2xl shadow-sm overflow-hidden flex flex-col min-h-[520px]">
          <div className="p-4 border-b border-indigo-100 bg-gradient-to-r from-indigo-50 via-blue-50/70 to-white flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-xs">
                <Users className="w-3.5 h-3.5" />
              </span>
              Kelompok Penduduk
            </h2>
            <button
              type="button"
              onClick={() => openGroupModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-semibold rounded-lg shadow-xs transition-all whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Buat Kelompok
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loadingGroups ? (
              <p className="p-8 text-center text-sm text-slate-500">Memuat kelompok...</p>
            ) : groups.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Belum ada kelompok yang dicipta</p>
            ) : (
              groups.map((g) => {
                const active = selectedGroup?.id === g.id;
                return (
                  <div
                    key={g.id}
                    onClick={() => handleSelectGroup(g)}
                    className={`p-4 cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                      active
                        ? 'bg-gradient-to-r from-blue-50 to-indigo-50/70 border-l-4 border-l-indigo-600'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-semibold truncate ${
                          active ? 'text-indigo-700' : 'text-slate-900'
                        }`}
                      >
                        {g.name}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {g.description || 'Tiada perincian'}
                      </div>
                    </div>
                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openGroupModal(g)}
                        className="p-1.5 text-blue-600 hover:bg-blue-100 rounded-md"
                        title="Sunting Kelompok"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteGroupTarget(g)}
                        className="p-1.5 text-red-600 hover:bg-red-100 rounded-md"
                        title="Padam Kelompok"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* คอลัมน์ขวา: รายละเอียดสมาชิกในกลุ่ม */}
        <section className="lg:col-span-8 bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden flex flex-col min-h-[520px]">
          {!selectedGroup ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-400 space-y-2 bg-gradient-to-br from-slate-50/50 to-indigo-50/30">
              <Users className="w-12 h-12 text-indigo-300" />
              <p className="text-sm font-medium text-slate-500">
                Sila pilih kelompok untuk mengurus anggota
              </p>
            </div>
          ) : (
            <>
              <div className="p-5 border-b border-indigo-100 bg-gradient-to-r from-indigo-50/70 via-blue-50/50 to-emerald-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{selectedGroup.name}</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {selectedGroup.description || 'Tiada perincian'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddMemberModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition-all whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  Tambah Anggota dari Registri
                </button>
              </div>

              <div className="flex-1 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-gradient-to-r from-indigo-900 via-blue-900 to-slate-900 text-xs font-semibold text-white uppercase">
                    <tr>
                      <th className="px-5 py-3 text-left">Nama Penuh</th>
                      <th className="px-5 py-3 text-left">NIK</th>
                      <th className="px-5 py-3 text-left">R</th>
                      <th className="px-5 py-3 text-center w-24">Kelola</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingMembers ? (
                      <tr>
                        <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                          Memuat anggota...
                        </td>
                      </tr>
                    ) : members.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-5 py-10 text-center text-slate-500">
                          Belum ada anggota di kelompok ini
                        </td>
                      </tr>
                    ) : (
                      members.map((m) => (
                        <tr key={m.uuid} className="hover:bg-slate-50">
                          <td className="px-5 py-3 font-medium text-slate-900">{m.name}</td>
                          <td className="px-5 py-3 font-mono text-xs text-slate-600">{m.idCard}</td>
                          <td className="px-5 py-3 text-slate-700">{m.subdistrict}</td>
                          <td className="px-5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => setRemoveMemberTarget(m)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                              title="Keluarkan"
                            >
                              <UserMinus className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modal สร้าง/แก้ไขกลุ่ม */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-blue-600" />
                {editingGroupId ? 'Sunting Informasi Kelompok' : 'Buat Kelompok Penduduk Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGroup} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Kelompok
                </label>
                <input
                  type="text"
                  required
                  value={gName}
                  onChange={(e) => setGName(e.target.value)}
                  placeholder="Sebutkan nama kelompok"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Perincian</label>
                <input
                  type="text"
                  value={gDesc}
                  onChange={(e) => setGDesc(e.target.value)}
                  placeholder="Perincian ringkas kelompok"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">Wilayah</label>
                <select
                  value={gProv}
                  disabled={provDisabled}
                  onChange={(e) => {
                    setGProv(e.target.value);
                    setGDist('');
                    setGSub('');
                    setGVil('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 disabled:opacity-60 outline-none"
                >
                  <option value="">-- Pilih Y --</option>
                  {(settings?.provinces || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>

                <select
                  value={gDist}
                  disabled={distDisabled}
                  onChange={(e) => {
                    setGDist(e.target.value);
                    setGSub('');
                    setGVil('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 disabled:opacity-60 outline-none"
                >
                  <option value="">-- Pilih Z --</option>
                  {(settings?.districts || [])
                    .filter((d) => !gProv || d.provId === gProv)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>

                <select
                  value={gSub}
                  disabled={subDisabled}
                  onChange={(e) => {
                    setGSub(e.target.value);
                    setGVil('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 disabled:opacity-60 outline-none"
                >
                  <option value="">-- Pilih R --</option>
                  {(settings?.subDistricts || [])
                    .filter((s) => !gDist || s.distId === gDist)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>

                <select
                  value={gVil}
                  onChange={(e) => setGVil(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 outline-none"
                >
                  <option value="">-- Pilih KP --</option>
                  {(settings?.villages || [])
                    .filter((v) => !gSub || v.subDistId === gSub)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setGroupModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingGroup}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg"
                >
                  {savingGroup ? 'Menyimpan...' : 'Simpan Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal เพิ่มสมาชิกจาก Registri */}
      {addMemberOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Tambah Anggota dari Registri</h3>
              <button
                type="button"
                onClick={() => setAddMemberOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Ketik nama atau NIK (min 2 aksara)..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
              />
            </div>

            <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {memberSearch.trim().length < 2 ? (
                <p className="p-6 text-center text-xs text-slate-500">Ketik minimal 2 aksara</p>
              ) : filteredRegistry.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">Data tidak dijumpai</p>
              ) : (
                filteredRegistry.map((person) => (
                  <div
                    key={person.uuid}
                    className="p-3 flex items-center justify-between hover:bg-slate-50"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{person.fullName}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {person.idCard} · {person.subdistrict}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddMember(person)}
                      className="p-1.5 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg"
                      title="Tambah"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteGroupTarget)}
        danger
        loading={processingDelete}
        title="Padam Kelompok?"
        message={`Adakah anda pasti ingin memadam kelompok "${deleteGroupTarget?.name || ''}"? Data individu tidak akan dipadam.`}
        confirmLabel="Ya, Padam"
        onConfirm={handleConfirmDeleteGroup}
        onCancel={() => setDeleteGroupTarget(null)}
      />

      <ConfirmModal
        open={Boolean(removeMemberTarget)}
        danger
        loading={processingDelete}
        title="Keluarkan Anggota?"
        message={`Keluarkan "${removeMemberTarget?.name || ''}" daripada kelompok ini?`}
        confirmLabel="Ya, Keluarkan"
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => setRemoveMemberTarget(null)}
      />
    </main>
  );
}
