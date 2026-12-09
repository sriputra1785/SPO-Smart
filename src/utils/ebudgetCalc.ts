/**
 * ============================================================================
 * src/utils/ebudgetCalc.ts — คำนวณสรุปแดชบอร์ดและรายงาน E-Budget
 * ============================================================================
 * ย้ายตรรกะจาก getDashboardData() / getReportData() ใน GAS (code.gs) มาคำนวณฝั่ง Client
 * ทำให้ Backend (Supabase) ต้องเก็บแค่ข้อมูลดิบ และใช้ซ้ำได้ทั้งหน้าแรกและเมนู E-Budget
 */

import type {
  EBudgetData,
  EBudgetQuarter,
  EBudgetReportRow,
  EBudgetSummary,
} from '../types';

export const QUARTER_OPTIONS: Array<{ value: EBudgetQuarter; label: string }> = [
  { value: 1, label: 'Suku 1 (Jan–Mac)' },
  { value: 2, label: 'Suku 2 (Apr–Jun)' },
  { value: 3, label: 'Suku 3 (Jul–Sep)' },
  { value: 4, label: 'Suku 4 (Okt–Dis)' },
];

/** แสดงสกุลเงินบาท (ระบบ E-Budget เดิมใช้บาท) */
export function formatBaht(value: number, decimals = 2): string {
  return `฿${(Number(value) || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/** สรุปยอดรับ/จ่ายรวม และรายหมวด (เรียงตามลำดับหมวดที่กำหนดไว้ในตั้งค่า) */
export function buildEBudgetSummary(data: EBudgetData): EBudgetSummary {
  const map = new Map<string, { received: number; spent: number }>();
  data.types.forEach((t) => map.set(t, { received: 0, spent: 0 }));

  let totalReceived = 0;
  let totalSpent = 0;
  for (const r of data.income) {
    totalReceived += r.allocated;
    const row = map.get(r.budgetType);
    if (row) row.received += r.allocated;
  }
  for (const e of data.expenses) {
    totalSpent += e.amount;
    const row = map.get(e.budgetType);
    if (row) row.spent += e.amount;
  }

  return {
    totalReceived,
    totalSpent,
    byType: Array.from(map.entries()).map(([type, v]) => ({ type, ...v })),
  };
}

/** รายงานรายรายการ: งบที่ได้รับ, เบิกจ่ายรายไตรมาส, รวมเบิก, คงเหลือ */
export function buildEBudgetReport(data: EBudgetData): EBudgetReportRow[] {
  const typeOrder = new Map(data.types.map((t, i) => [t, i]));
  const spentMap = new Map<string, [number, number, number, number]>();
  for (const e of data.expenses) {
    const key = `${e.budgetType}\u0000${e.item}`;
    const arr = spentMap.get(key) || [0, 0, 0, 0];
    arr[e.quarter - 1] += e.amount;
    spentMap.set(key, arr);
  }

  return data.income
    .map((r) => {
      const [q1, q2, q3, q4] = spentMap.get(`${r.budgetType}\u0000${r.item}`) || [0, 0, 0, 0];
      const totalSpent = q1 + q2 + q3 + q4;
      return {
        budgetType: r.budgetType,
        item: r.item,
        allocated: r.allocated,
        q1,
        q2,
        q3,
        q4,
        totalSpent,
        remaining: r.allocated - totalSpent,
      };
    })
    .sort(
      (a, b) =>
        (typeOrder.get(a.budgetType) ?? 999) - (typeOrder.get(b.budgetType) ?? 999) ||
        a.item.localeCompare(b.item),
    );
}
