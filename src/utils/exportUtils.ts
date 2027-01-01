/**
 * ============================================================================
 * src/utils/exportUtils.ts — เครื่องมือส่งออกรายงาน (Excel, Kader Excel, JPG)
 * ============================================================================
 * แปลงมาจากฟังก์ชัน Export ใน Report.html โดยย้ายจาก CDN Global มาใช้ NPM Packages
 * (`xlsx` และ `html-to-image`) เพื่อความเสถียรและปลอดภัยในระบบ GitHub / Vite Build
 */

import { toJpeg } from 'html-to-image';
import * as XLSX from 'xlsx';
import { S, downloadXlsx, type Cell, type Sheet } from './reportXlsx';
import type {
  AreaLevel,
  FinanceReportRow,
  PopGroup,
  PopulationRecord,
  TugasItem,
} from '../types';

export interface ReportSection {
  title: string;
  sheet: string;
  columns: Array<{ h: string; w: number }>;
  rows: Array<Array<string | number>>;
  total?: Array<string | number>;
}

export interface ReportData {
  scope: string;
  meta: Array<[string, string]>;
  summary: Array<[string, number]>;
  sections: ReportSection[];
}

/** ส่งออกรายงานสรุปเป็น Excel: ชีทสรุป + ชีทละหนึ่งหมวด */
export function exportSummaryToExcel(data: ReportData): void {
  const head = (title: string): Cell[][] => [
    [{ v: title, s: S.title }],
    [{ v: `SPO-Smart · ${data.scope}`, s: S.sub }],
    [{ v: data.meta.map(([k, v]) => `${k}: ${v}`).join('  |  '), s: S.sub }],
    [],
  ];
  const cell = (v: string | number, total = false): Cell => ({
    v,
    s: typeof v === 'number' ? (total ? S.totalNum : S.num) : total ? S.totalText : S.text,
  });
  const sheets: Sheet[] = [
    {
      name: 'Ringkasan',
      widths: [44, 24],
      rows: [
        ...head('Ringkasan Eksekutif'),
        [{ v: 'Perkara', s: S.head }, { v: 'Nilai', s: S.head }],
        ...data.summary.map(([k, v]) => [cell(k), cell(v)]),
      ],
    },
    ...data.sections.map((s): Sheet => ({
      name: s.sheet,
      widths: s.columns.map((c) => c.w),
      landscape: s.columns.length > 4,
      header: [5, 5],
      rows: [
        ...head(s.title),
        s.columns.map((c) => ({ v: c.h, s: S.head })),
        ...s.rows.map((r) => r.map((v) => cell(v))),
        ...(s.total && s.rows.length ? [s.total.map((v) => cell(v, true))] : []),
      ],
    })),
  ];
  downloadXlsx(sheets, `Laporan_SPO_Smart_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * ส่งออกแบบฟอร์ม "BORANG PENDAFTARAN MAKLUMAT KADER ORGANISASI" เป็นไฟล์ Excel
 * พร้อม Merge Cells เส้นขอบ และตั้งค่าหน้า A4 แนวนอน
 */
export function exportKaderToExcel(params: {
  data: PopulationRecord[];
  level: AreaLevel;
  periodValue: string;
  tugasList: TugasItem[];
}): void {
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

  const styled: Cell[][] = wsData.map((row, r) =>
    Array.from({ length: 14 }, (_, c): Cell => {
      const v = row[c] ?? null;
      if (r < 3) return { v, s: r === 1 && c === 3 ? S.title : c >= 12 && v ? S.center : S.plain };
      if (r < 5) return { v, s: S.head };
      return { v, s: c === 1 || c === 7 || c === 8 ? S.text : S.center };
    }),
  );
  downloadXlsx(
    [{
      name: 'Borang Kader',
      widths: [6, 32, 8, 13, 7, 9, 9, 18, 18, 10, 10, 13, 7, 7],
      rows: styled,
      merges: ['D2:I2', 'A4:A5', 'B4:B5', 'C4:C5', 'D4:D5', 'E4:E5', 'F4:G4', 'H4:H5', 'I4:I5', 'J4:N4',
        ...(params.data.length ? [] : ['A6:N6'])],
      landscape: true,
      header: [4, 5],
    }],
    `Borang_Kader_${params.periodValue}.xlsx`,
  );
}

/**
 * แปลง DOM Element ของรายงานให้เป็นไฟล์ภาพ JPG และดาวน์โหลดอัตโนมัติ
 * (ใช้ html-to-image แทน html2canvas เพื่อรองรับ Tailwind v4 CSS Variables อย่างสมบูรณ์)
 * @param element DOM Node ที่ต้องการบันทึกเป็นภาพ
 * @param filename ชื่อไฟล์ปลายทาง
 */
export async function exportReportToJPG(element: HTMLElement, filename?: string): Promise<void> {
  const dataUrl = await toJpeg(element, {
    quality: 0.95,
    backgroundColor: '#ffffff',
    // รายงานยาวมากต้องลดความละเอียด ไม่ให้เกินขนาด canvas ของเบราว์เซอร์
    pixelRatio: Math.min(2, 15000 / element.scrollHeight),
  });
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.download = filename || `Laporan_SM_Smart_${dateTag}.jpg`;
  link.href = dataUrl;
  link.click();
}

/**
 * ส่งออกข้อมูลสำรองทั้งหมดหรือเฉพาะจังหวัด/อำเภอที่เลือก เป็นไฟล์ Excel หลายชีท (.xlsx)
 * พร้อมระบุอีเมลปลายทางและขอบเขตข้อมูลในชีท Info_Sandaran เพื่อนำไปอัปโหลดเข้า Google Sheets หรือส่งต่อได้ทันที
 */
export function exportBackupWorkbook(bundle: {
  generatedAt: string;
  scopeLabel: string;
  targetEmail: string;
  provinces: Array<{ id: string; name: string }>;
  districts: Array<{ id: string; provId: string; name: string }>;
  subDistricts: Array<{ id: string; distId: string; name: string }>;
  villages: Array<{ id: string; subDistId: string; no: string; name: string }>;
  population: PopulationRecord[];
  groups: PopGroup[];
  groupMembers: Array<{
    groupId: string;
    groupName: string;
    memberUuid: string;
    memberName: string;
    idCard: string;
    subdistrict: string;
  }>;
  financeRecords: Array<{
    recordId: string;
    year: string;
    month: string;
    type: string;
    subdistrict: string;
    val1: number;
    val2: number;
    updatedBy: string;
  }>;
  activities: Array<{ timestamp: string; username: string; action: string; level: string; details: string }>;
}): string {
  const wb = XLSX.utils.book_new();

  const infoRows: Array<Array<string | number>> = [
    ['SPO-Smart — Sandaran Data Sistem (Backup Sheet)'],
    ['Tarikh Sandaran', bundle.generatedAt],
    ['Skop Wilayah', bundle.scopeLabel],
    ['E-mel Penerima / Akaun Google Sheets', bundle.targetEmail || '-'],
    [],
    ['Ringkasan Bilangan Rekod'],
    ['Penduduk', bundle.population.length],
    ['Kelompok', bundle.groups.length],
    ['Ahli Kelompok', bundle.groupMembers.length],
    ['Rekod Kewangan', bundle.financeRecords.length],
    ['Wilayah (Y)', bundle.provinces.length],
    ['Daerah (Z)', bundle.districts.length],
    ['Mukim (R)', bundle.subDistricts.length],
    ['Kampung (KP)', bundle.villages.length],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(infoRows), 'Info_Sandaran');

  const popRows: Array<Array<string | number>> = [
    ['UUID', 'NIK / No. KP', 'Nama Penuh', 'Tarikh Lahir', 'Mukim (R)', 'Jantina', 'Tahap Pengajian', 'Status Perkahwinan', 'Alamat', 'Pekerjaan', 'Anak', 'Tugas', 'Perekod', 'Peringkat', 'Tarikh Cipta'],
    ...bundle.population.map((p) => [
      p.uuid,
      p.idCard,
      p.fullName,
      p.dob,
      p.subdistrict,
      p.gender,
      p.nationality,
      p.marital,
      p.address,
      p.job,
      p.children,
      p.status,
      p.recorder,
      p.level,
      p.createdAt,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(popRows), 'Penduduk');

  const grpRows: Array<Array<string | number>> = [
    ['ID Kelompok', 'Nama Kelompok', 'Perincian', 'Wilayah (Y)', 'Daerah (Z)', 'Mukim (R)', 'Kampung (KP)', 'Pencipta', 'Tarikh Cipta'],
    ...bundle.groups.map((g) => [
      g.id,
      g.name,
      g.description,
      g.province,
      g.district,
      g.subdistrict,
      g.village,
      g.createdBy,
      g.createdAt,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(grpRows), 'Kelompok');

  const memberRows: Array<Array<string | number>> = [
    ['ID Kelompok', 'Nama Kelompok', 'UUID Ahli', 'Nama Ahli', 'NIK', 'Mukim (R)'],
    ...bundle.groupMembers.map((m) => [
      m.groupId,
      m.groupName,
      m.memberUuid,
      m.memberName,
      m.idCard,
      m.subdistrict,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(memberRows), 'Ahli_Kelompok');

  const finRows: Array<Array<string | number>> = [
    ['ID Rekod', 'Tahun', 'Bulan', 'Jenis Belanjawan', 'Mukim (R)', 'Lajur 1 (Belanjawan)', 'Lajur 2 (Perbelanjaan)', 'Dikemas Kini Oleh'],
    ...bundle.financeRecords.map((f) => [
      f.recordId,
      f.year,
      f.month,
      f.type,
      f.subdistrict,
      f.val1,
      f.val2,
      f.updatedBy,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(finRows), 'Kewangan');

  const areaRows: Array<Array<string | number>> = [
    ['Peringkat', 'Kod', 'Kod Induk', 'No. KP', 'Nama Kawasan'],
    ...bundle.provinces.map((p) => ['Y (Province)', p.id, '-', '-', p.name]),
    ...bundle.districts.map((d) => ['Z (District)', d.id, d.provId, '-', d.name]),
    ...bundle.subDistricts.map((s) => ['R (SubDistrict)', s.id, s.distId, '-', s.name]),
    ...bundle.villages.map((v) => ['KP (Village)', v.id, v.subDistId, v.no, v.name]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(areaRows), 'Kawasan');

  const actRows: Array<Array<string | number>> = [
    ['Masa', 'Pengguna', 'Tindakan', 'Peringkat', 'Perincian'],
    ...bundle.activities.map((a) => [a.timestamp, a.username, a.action, a.level, a.details]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(actRows), 'Aktiviti');

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeScope = bundle.scopeLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Semua';
  const filename = `SPO-Smart_Backup_${safeScope}_${dateTag}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

/**
 * สร้างข้อมูลรูปแบบ TSV (Tab-Separated Values) สำหรับวางลง Google Sheets ได้ทันที
 */
export function buildGoogleSheetsTsv(bundle: {
  generatedAt: string;
  scopeLabel: string;
  targetEmail: string;
  population: PopulationRecord[];
  groups: PopGroup[];
  financeRecords: Array<{
    recordId: string;
    year: string;
    month: string;
    type: string;
    subdistrict: string;
    val1: number;
    val2: number;
  }>;
}): string {
  const esc = (v: unknown) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const lines: string[] = [
    ['SPO-Smart Backup', bundle.scopeLabel, bundle.generatedAt, bundle.targetEmail || '-'].join('\t'),
    '',
    ['[PENDUDUK]', 'NIK', 'Nama Penuh', 'Tarikh Lahir', 'Mukim (R)', 'Jantina', 'Tahap Pengajian', 'Status', 'Kerja', 'Tugas'].join('\t'),
    ...bundle.population.map((p, i) =>
      [i + 1, esc(p.idCard), esc(p.fullName), esc(p.dob), esc(p.subdistrict), esc(p.gender), esc(p.nationality), esc(p.marital), esc(p.job), esc(p.status)].join('\t'),
    ),
    '',
    ['[KEWANGAN]', 'Tahun', 'Bulan', 'Jenis', 'Mukim (R)', 'Belanjawan (Val1)', 'Perbelanjaan (Val2)'].join('\t'),
    ...bundle.financeRecords.map((f) =>
      [esc(f.recordId), esc(f.year), esc(f.month), esc(f.type), esc(f.subdistrict), f.val1, f.val2].join('\t'),
    ),
    '',
    ['[KELOMPOK]', 'Nama Kelompok', 'Mukim (R)', 'Perincian'].join('\t'),
    ...bundle.groups.map((g) => [esc(g.id), esc(g.name), esc(g.subdistrict), esc(g.description)].join('\t')),
  ];
  return lines.join('\n');
}



/**
 * สร้างตาราง HTML (มีสี) สำหรับวางลงในอีเมลโดยตรง — Gmail / Outlook แสดงเป็นตารางชีต
 * จำกัดแถวต่อชีตเพื่อไม่ให้อีเมลใหญ่เกินไป (ข้อมูลครบอยู่ในไฟล์ .xlsx)
 */
export function buildBackupEmailHtml(
  bundle: {
    generatedAt: string;
    scopeLabel: string;
    population: PopulationRecord[];
    groups: PopGroup[];
    financeRecords: Array<{
      year: string;
      month: string;
      type: string;
      subdistrict: string;
      val1: number;
      val2: number;
    }>;
  },
  maxRows = 300,
): string {
  const esc = (v: unknown) =>
    String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const th = (c: string, bg: string) =>
    `<th style="background:${bg};color:#fff;padding:6px 10px;border:1px solid #cbd5e1;text-align:left;font-size:12px">${esc(c)}</th>`;
  const td = (c: unknown) =>
    `<td style="padding:5px 10px;border:1px solid #e2e8f0;font-size:12px">${esc(c)}</td>`;
  const table = (title: string, bg: string, head: string[], rows: unknown[][], total: number) => {
    const shown = rows.slice(0, maxRows);
    const note =
      total > shown.length
        ? `<p style="font-size:11px;color:#b45309">Dipaparkan ${shown.length} daripada ${total} rekod — data penuh ada dalam fail .xlsx.</p>`
        : '';
    return (
      `<h3 style="font-family:Arial,sans-serif;color:${bg};margin:18px 0 6px">${esc(title)} (${total})</h3>` +
      `<table style="border-collapse:collapse;font-family:Arial,sans-serif"><thead><tr>${head.map((h) => th(h, bg)).join('')}</tr></thead>` +
      `<tbody>${shown.map((r, i) => `<tr style="background:${i % 2 ? '#f8fafc' : '#fff'}">${r.map(td).join('')}</tr>`).join('')}</tbody></table>${note}`
    );
  };

  return (
    `<div style="font-family:Arial,sans-serif">` +
    `<h2 style="color:#047857;margin:0">SPO-Smart — Sandaran Data</h2>` +
    `<p style="font-size:13px;color:#475569;margin:4px 0">Skop: <b>${esc(bundle.scopeLabel)}</b> · Dijana: ${esc(bundle.generatedAt)}</p>` +
    table(
      'Penduduk',
      '#2563eb',
      ['Bil', 'NIK', 'Nama Penuh', 'Tarikh Lahir', 'Mukim (R)', 'Jantina', 'Status', 'Pekerjaan'],
      bundle.population.map((p, i) => [i + 1, p.idCard, p.fullName, p.dob, p.subdistrict, p.gender, p.status, p.job]),
      bundle.population.length,
    ) +
    table(
      'Kelompok Penduduk',
      '#0891b2',
      ['ID', 'Nama Kelompok', 'Perincian', 'Mukim (R)'],
      bundle.groups.map((g) => [g.id, g.name, g.description, g.subdistrict]),
      bundle.groups.length,
    ) +
    table(
      'Kewangan',
      '#7c3aed',
      ['Tahun', 'Bulan', 'Jenis', 'Mukim (R)', 'Belanjawan', 'Perbelanjaan'],
      bundle.financeRecords.map((f) => [f.year, f.month, f.type, f.subdistrict, f.val1, f.val2]),
      bundle.financeRecords.length,
    ) +
    `</div>`
  );
}
