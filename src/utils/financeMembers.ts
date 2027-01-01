/** Kewangan รายคน — ชนิดข้อมูลและการจัดรายชื่อ (ใช้ร่วมกันทั้งโหมด Supabase และ Express) */
import type { PopGroup } from '../types';

export type FinanceLevel = 'Province' | 'District' | 'SubDistrict';

export interface FinancePeriod {
  year: string;
  month: string;
  type: string;
  level: FinanceLevel;
  areaId: string;
}

export interface FinanceMember {
  personKey: string;
  name: string;
  idCard: string;
  position: string;
  groupIds: string[];
  val1: number;
  val2: number;
}

export interface FinanceRoster {
  groups: Array<{ id: string; name: string }>;
  members: FinanceMember[];
  /** ยอดรวมต่อ R ที่บันทึกแบบเดิม และยังไม่มีรายการรายคน */
  legacyTotal: number;
}

export interface SavedMemberRow {
  person_key: string;
  full_name: string;
  id_card: string;
  position: string;
  val1: number | string;
  val2: number | string;
}

/** G ของพื้นที่นั้นโดยตรง: ระดับของ G คือช่องพื้นที่ที่ลึกที่สุดที่ระบุไว้ */
export function groupsOfArea(groups: PopGroup[], level: FinanceLevel, areaId: string): PopGroup[] {
  return groups.filter((g) => {
    if (level === 'SubDistrict') return g.subdistrict === areaId;
    if (level === 'District') return !g.subdistrict && g.district === areaId;
    return !g.subdistrict && !g.district && g.province === areaId;
  });
}

/** รวมสมาชิกโดยยึดเลขบัตรประชาชน (คนเดียวอยู่หลาย G นับครั้งเดียว) */
export function buildRoster(
  groups: PopGroup[],
  links: Array<{ groupId: string; uuid: string }>,
  people: Array<{ uuid: string; name: string; idCard: string; position: string }>,
  saved: SavedMemberRow[],
  legacyTotal: number,
): FinanceRoster {
  const byUuid = new Map(people.map((p) => [p.uuid, p]));
  const members = new Map<string, FinanceMember>();
  for (const link of links) {
    const p = byUuid.get(link.uuid);
    if (!p) continue;
    const personKey = p.idCard.trim() || p.uuid;
    const m = members.get(personKey) ?? {
      personKey, name: p.name, idCard: p.idCard, position: p.position, groupIds: [], val1: 0, val2: 0,
    };
    if (!m.groupIds.includes(link.groupId)) m.groupIds.push(link.groupId);
    members.set(personKey, m);
  }
  // คนที่เคยบันทึกเงินแล้วแต่ถูกนำออกจาก G ยังต้องแสดง เพราะยอดยังนับอยู่
  for (const r of saved) {
    const m = members.get(r.person_key) ?? {
      personKey: r.person_key, name: r.full_name, idCard: r.id_card, position: r.position, groupIds: [], val1: 0, val2: 0,
    };
    m.val1 = Number(r.val1) || 0;
    m.val2 = Number(r.val2) || 0;
    members.set(r.person_key, m);
  }
  return {
    groups: groups.map((g) => ({ id: g.id, name: g.name })),
    members: [...members.values()].sort((a, b) => a.name.localeCompare(b.name)),
    legacyTotal: saved.length > 0 ? 0 : legacyTotal,
  };
}

/**
 * ยอดของระดับ Y / Z เก็บอยู่ใน finance_member_records เท่านั้น (finance_records มีแค่ระดับ R)
 * แปลงเป็นรูปแบบเดียวกับ finance_records เพื่อให้ Dashboard นับรวมได้
 */
export function ownLevelFinanceRecords(
  rows: Array<Record<string, unknown>>,
  districts: Array<{ id: string; provId: string }>,
) {
  return rows
    .filter((r) => r.area_level === 'Province' || r.area_level === 'District')
    .map((r) => {
      const isProv = r.area_level === 'Province';
      const areaId = String(r.area_id);
      const label = isProv ? 'Peringkat Y (sendiri)' : 'Peringkat Z (sendiri)';
      return {
        year: String(r.year || ''),
        month: String(r.month || ''),
        type: String(r.type || ''),
        val1: Number(r.val1) || 0,
        val2: Number(r.val2) || 0,
        subdistrict: label,
        own: {
          distId: isProv ? label : areaId,
          provId: isProv ? areaId : districts.find((d) => d.id === areaId)?.provId || '',
        },
      };
    });
}
