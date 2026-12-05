/**
 * ============================================================================
 * src/utils/exportUtils.ts — เครื่องมือส่งออกรายงาน (Excel, Kader Excel, JPG)
 * ============================================================================
 * แปลงมาจากฟังก์ชัน Export ใน Report.html โดยย้ายจาก CDN Global มาใช้ NPM Packages
 * (`xlsx` และ `html-to-image`) เพื่อความเสถียรและปลอดภัยในระบบ GitHub / Vite Build
 */

import { toJpeg } from 'html-to-image';
import * as XLSX from 'xlsx';
import type {
  AreaLevel,
  FinanceReportRow,
  PopGroup,
  PopulationRecord,
  TugasItem,
} from '../types';

/**
 * ส่งออกรายงานสรุป 3 ชีท (ประชากร, กลุ่มเป้าหมาย, การเงิน) เป็นไฟล์ Excel (.xlsx)
 * (แก้ไขบั๊ก parseInt จาก HTML เดิมที่อาจเกิด NaN เมื่อข้อมูลยังไม่โหลด)
 * @param params ข้อมูลสรุปประชากร กลุ่มเป้าหมาย และการเงิน
 */
export function exportSummaryToExcel(params: {
  population: PopulationRecord[];
  groups: PopGroup[];
  financeRows: FinanceReportRow[];
  totalIncome: number;
  totalExpense: number;
}): void {
  const wb = XLSX.utils.book_new();
  const generatedAt = new Date().toLocaleString('ms-MY');

  // Sheet 1: สรุปประชากรแยกตาม R
  const subStats: Record<string, number> = {};
  for (const p of params.population) {
    const key = p.subdistrict || 'Tidak Dinyatakan';
    subStats[key] = (subStats[key] || 0) + 1;
  }
  const popSheetRows: Array<Array<string | number>> = [
    ['Laporan Ringkasan Pendaftaran Penduduk'],
    ['Tarikh Dijana', generatedAt],
    [],
    ['Mukim (R)', 'Jumlah Penduduk (Orang)'],
    ...Object.entries(subStats).map(([sd, count]) => [sd, count]),
    [],
    ['Jumlah Keseluruhan', params.population.length],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(popSheetRows), 'Ringkasan Penduduk');

  // Sheet 2: สรุปกลุ่มเป้าหมาย
  const groupSheetRows: Array<Array<string | number>> = [
    ['Laporan Ringkasan Kelompok Penduduk'],
    ['Tarikh Dijana', generatedAt],
    [],
    ['Nama Kelompok', 'Perincian'],
    ...params.groups.map((g) => [g.name, g.description || '-']),
    [],
    ['Jumlah Kelompok', params.groups.length],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(groupSheetRows), 'Kelompok Penduduk');

  // Sheet 3: สรุปการเงิน
  const finSheetRows: Array<Array<string | number>> = [
    ['Laporan Kewangan & Dana Komuniti'],
    ['Tarikh Dijana', generatedAt],
    [],
    ['Jumlah Pendapatan', params.totalIncome],
    ['Jumlah Perbelanjaan', params.totalExpense],
    ['Baki Bersih', params.totalIncome - params.totalExpense],
    [],
    ['Tarikh', 'Perincian / Tujuan', 'Jenis Akaun', 'Jumlah'],
    ...params.financeRows.map((tx) => [
      tx.date ? new Date(tx.date).toLocaleDateString('ms-MY') : '-',
      tx.description,
      tx.category === 'Pendapatan' ? 'Pendapatan' : 'Perbelanjaan',
      tx.amount,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(finSheetRows), 'Laporan Kewangan');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Laporan_SM_Smart_${dateTag}.xlsx`);
}

/**
 * ส่งออกแบบฟอร์ม "BORANG PENDAFTARAN MAKLUMAT KADER ORGANISASI" เป็นไฟล์ Excel
 * พร้อมโครงสร้าง Merge Cells, ช่องติ๊ก Y/Z, รหัส Tugas, อายุ, สถานะสมรส และระดับการศึกษา
 * (แปลงมาจาก generateKaderExcel ใน Report.html)
 */
export function exportKaderToExcel(params: {
  data: PopulationRecord[];
  level: AreaLevel;
  periodValue: string;
  tugasList: TugasItem[];
}): void {
  const wb = XLSX.utils.book_new();
  const wsData: Array<Array<string | number | null>> = [];

  const row1: Array<string | null> = Array(14).fill(null);
  row1[12] = 'Y';
  row1[13] = params.level === 'Province' ? '☑' : '☐';
  wsData.push(row1);

  const row2: Array<string | null> = Array(14).fill(null);
  row2[3] = 'BORANG PENDAFTARAN MAKLUMAT KADER ORGANISASI';
  row2[12] = 'Z';
  row2[13] = params.level === 'District' ? '☑' : '☐';
  wsData.push(row2);

  wsData.push(Array(14).fill(null));

  wsData.push([
    'No.',
    'Nama-Bin',
    'Tugas',
    'Tarikh Lahir',
    'Umur',
    'Status',
    null,
    'R',
    'Kerja',
    'Lulusan Belajar',
    null,
    null,
    null,
    null,
  ]);
  wsData.push([
    null,
    null,
    null,
    null,
    null,
    'Kahwin',
    'Belum',
    null,
    null,
    'Tidak sk.',
    'sk.Rendah',
    'sk.Menengah',
    'BA.',
    'pdk.',
  ]);

  const getTugasNumber = (tugasName: string): string => {
    if (!tugasName) return '';
    const found = params.tugasList.find((t) => t.name === tugasName);
    if (found) return found.number;
    const fallback: Record<string, string> = {
      AJK: '1',
      'Ahli Biasa': '2',
      Ketua: '3',
      Setiausaha: '4',
      Bendahari: '5',
    };
    return fallback[tugasName] || tugasName;
  };

  const calcAge = (dob: string): number | string => {
    if (!dob) return '';
    const birthYear = new Date(dob).getFullYear();
    if (Number.isNaN(birthYear)) return '';
    return new Date().getFullYear() - birthYear;
  };

  params.data.forEach((row, idx) => {
    const marital = (row.marital || '').toLowerCase();
    const kahwin = marital.includes('kahwin') && !marital.includes('belum') ? '✓' : '';
    const belum = marital.includes('belum') ? '✓' : '';

    const edu = (row.nationality || '').toLowerCase();
    const l1 = edu.includes('tidak') ? '✓' : '';
    const l2 = edu.includes('rendah') ? '✓' : '';
    const l3 = edu.includes('menengah') ? '✓' : '';
    const l4 = edu.includes('ba.') ? '✓' : '';
    const l5 = edu.includes('pdk.') ? '✓' : '';

    wsData.push([
      idx + 1,
      row.fullName || '',
      getTugasNumber(row.status),
      row.dob ? row.dob.slice(0, 10) : '',
      calcAge(row.dob),
      kahwin,
      belum,
      row.subdistrict || '',
      row.job || '',
      l1,
      l2,
      l3,
      l4,
      l5,
    ]);
  });

  if (params.data.length === 0) {
    wsData.push(['Tiada data untuk tempoh ini.']);
  }

  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!merges'] = [
    { s: { r: 1, c: 3 }, e: { r: 1, c: 8 } },
    { s: { r: 3, c: 0 }, e: { r: 4, c: 0 } },
    { s: { r: 3, c: 1 }, e: { r: 4, c: 1 } },
    { s: { r: 3, c: 2 }, e: { r: 4, c: 2 } },
    { s: { r: 3, c: 3 }, e: { r: 4, c: 3 } },
    { s: { r: 3, c: 4 }, e: { r: 4, c: 4 } },
    { s: { r: 3, c: 5 }, e: { r: 3, c: 6 } },
    { s: { r: 3, c: 7 }, e: { r: 4, c: 7 } },
    { s: { r: 3, c: 8 }, e: { r: 4, c: 8 } },
    { s: { r: 3, c: 9 }, e: { r: 3, c: 13 } },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Borang Kader');
  XLSX.writeFile(wb, `Borang_Kader_${params.periodValue}.xlsx`);
}

/**
 * แปลง DOM Element ของรายงานให้เป็นไฟล์ภาพ JPG และดาวน์โหลดอัตโนมัติ
 * (ใช้ html-to-image แทน html2canvas เพื่อรองรับ Tailwind v4 CSS Variables อย่างสมบูรณ์)
 * @param element DOM Node ที่ต้องการบันทึกเป็นภาพ
 * @param filename ชื่อไฟล์ปลายทาง
 */
export async function exportReportToJPG(element: HTMLElement, filename?: string): Promise<void> {
  const dataUrl = await toJpeg(element, {
    quality: 0.92,
    backgroundColor: '#ffffff',
    pixelRatio: 2,
  });
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.download = filename || `Laporan_SM_Smart_${dateTag}.jpg`;
  link.href = dataUrl;
  link.click();
}
