/** Kewangan รายคน — ฝั่ง Express (ไฟล์ JSON ในเครื่อง หรือ Supabase service role) */
import { getPopGroups, getSettingsData, readDatabase, writeDatabase, writeLog } from './db.ts';
import { getSupabaseAdmin } from './supabase.ts';
import type { AreaLevel } from './types.ts';
import {
  buildRoster,
  groupsOfArea,
  type FinanceMember,
  type FinancePeriod,
  type FinanceRoster,
  type SavedMemberRow,
} from '../src/utils/financeMembers.ts';

interface User {
  username: string;
  level: AreaLevel;
  areaId: string;
}

/** ตรวจว่าผู้ใช้บันทึกของพื้นที่นี้ได้ แล้วคืนชื่อ R (ถ้าเป็นระดับ R) */
async function checkArea(user: User, q: FinancePeriod) {
  const { provinces, districts, subDistricts } = await getSettingsData('Central', '');
  const sub = q.level === 'SubDistrict' ? subDistricts.find((s) => s.id === q.areaId) : undefined;
  const dist = districts.find((d) => d.id === (q.level === 'District' ? q.areaId : sub?.distId));
  const provId = q.level === 'Province' ? provinces.find((p) => p.id === q.areaId)?.id : dist?.provId;
  const allowed =
    !!provId &&
    (user.level === 'Central' ||
      (user.level === 'Province' && provId === user.areaId) ||
      (user.level === 'District' && dist?.id === user.areaId) ||
      (user.level === 'SubDistrict' && sub?.id === user.areaId));
  if (!allowed) throw new Error('Tiada kebenaran untuk kawasan ini');
  return sub?.name || '';
}

const matches = (r: Record<string, unknown>, q: FinancePeriod) =>
  r.year === q.year && r.month === q.month && r.type === q.type && r.area_level === q.level && r.area_id === q.areaId;

export async function getFinanceRoster(user: User, q: FinancePeriod): Promise<FinanceRoster> {
  const subName = await checkArea(user, q);
  const groups = groupsOfArea(await getPopGroups('Central', ''), q.level, q.areaId);
  const ids = groups.map((g) => g.id);
  const sb = getSupabaseAdmin();

  if (!sb) {
    const db = readDatabase();
    const links = db.popGroupMembers
      .filter((m) => ids.includes(m.groupId))
      .map((m) => ({ groupId: m.groupId, uuid: m.memberUuid }));
    const people = db.population.map((p) => ({ uuid: p.uuid, name: p.fullName, idCard: p.idCard, position: p.status }));
    const saved = (db.financeMemberRecords || []).filter((r) => matches(r, q)) as unknown as SavedMemberRow[];
    const typeName = db.financeTypes.find((t) => t.id === q.type)?.name;
    const legacy = db.financeRecords
      .filter((r) => r.year === q.year && r.month === q.month && r.subdistrict === subName && (r.type === q.type || r.type === typeName))
      .reduce((n, r) => n + r.val1 + r.val2, 0);
    return buildRoster(groups, links, people, saved, legacy);
  }

  const linkRes = await sb.from('pop_group_members').select('group_id, member_uuid').in('group_id', ids);
  if (linkRes.error) throw new Error(linkRes.error.message);
  const links = (linkRes.data || []).map((m) => ({ groupId: String(m.group_id), uuid: String(m.member_uuid) }));
  const popRes = await sb.from('population').select('uuid, full_name, id_card, status').in('uuid', links.map((l) => l.uuid));
  if (popRes.error) throw new Error(popRes.error.message);
  const savedRes = await sb
    .from('finance_member_records')
    .select('*')
    .match({ year: q.year, month: q.month, type: q.type, area_level: q.level, area_id: q.areaId });
  if (savedRes.error) throw new Error(savedRes.error.message);
  const legacyRes = await sb
    .from('finance_records')
    .select('val1, val2')
    .match({ year: q.year, month: q.month, type: q.type, subdistrict: subName });
  if (legacyRes.error) throw new Error(legacyRes.error.message);

  return buildRoster(
    groups,
    links,
    (popRes.data || []).map((p) => ({ uuid: String(p.uuid), name: p.full_name, idCard: p.id_card || '', position: p.status || '' })),
    (savedRes.data || []) as SavedMemberRow[],
    (legacyRes.data || []).reduce((n, r) => n + Number(r.val1) + Number(r.val2), 0),
  );
}

export async function saveFinanceMembers(user: User, q: FinancePeriod, items: FinanceMember[]): Promise<string> {
  const subName = await checkArea(user, q);
  if (!Array.isArray(items) || items.length === 0) throw new Error('Tiada data untuk disimpan');
  const rows = items.map((m) => ({
    year: q.year,
    month: q.month,
    type: q.type,
    area_level: q.level,
    area_id: q.areaId,
    person_key: m.personKey,
    full_name: m.name,
    id_card: m.idCard,
    position: m.position,
    val1: Math.max(0, Number(m.val1) || 0),
    val2: Math.max(0, Number(m.val2) || 0),
    updated_by: user.username,
    updated_at: new Date().toISOString(),
  }));

  const sb = getSupabaseAdmin();
  if (sb) {
    // ยอดรวมต่อ R คำนวณโดย trigger ใน supabase/finance_members.sql
    const { error } = await sb
      .from('finance_member_records')
      .upsert(rows, { onConflict: 'year,month,type,area_level,area_id,person_key' });
    if (error) throw new Error(error.message);
  } else {
    const db = readDatabase();
    const keys = new Set(rows.map((r) => r.person_key));
    db.financeMemberRecords = [
      ...(db.financeMemberRecords || []).filter((r) => !(matches(r, q) && keys.has(String(r.person_key)))),
      ...rows,
    ];
    if (q.level === 'SubDistrict') {
      const mine = db.financeMemberRecords.filter((r) => matches(r, q));
      const val1 = mine.reduce((n, r) => n + Number(r.val1), 0);
      const val2 = mine.reduce((n, r) => n + Number(r.val2), 0);
      const typeName = db.financeTypes.find((t) => t.id === q.type)?.name;
      const total = db.financeRecords.find(
        (r) => r.year === q.year && r.month === q.month && r.subdistrict === subName && (r.type === q.type || r.type === typeName),
      );
      const patch = { val1, val2, updatedBy: user.username, updatedAt: new Date().toISOString() };
      if (total) Object.assign(total, patch);
      else db.financeRecords.push({ recordId: `FR${Date.now()}`, year: q.year, month: q.month, type: q.type, subdistrict: subName, ...patch });
    }
    writeDatabase(db);
  }
  await writeLog(user.username, 'FINANCE_SAVE', user.level, `Simpan ${rows.length} rekod kewangan individu`);
  return `Berjaya menyimpan ${rows.length} orang`;
}
