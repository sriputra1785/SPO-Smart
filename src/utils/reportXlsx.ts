/**
 * ตัวเขียนไฟล์ .xlsx แบบจัดรูปแบบได้ (สี เส้นขอบ ตั้งค่าหน้ากระดาษ) โดยไม่ต้องเพิ่ม package
 * (`xlsx` รุ่นฟรีใส่สไตล์ไม่ได้)
 */
export type Cell = { v: string | number | null; s?: number };
export interface Sheet {
  name: string;
  widths: number[];
  rows: Cell[][];
  merges?: string[];
  landscape?: boolean;
  /** แถว (เริ่มที่ 1) ที่ต้องพิมพ์ซ้ำทุกหน้า และใช้ตรึงหัวตาราง */
  header?: [number, number];
}

/** รหัสสไตล์ (ตรงกับลำดับใน cellXfs) */
export const S = { plain: 0, title: 1, sub: 2, head: 3, text: 4, num: 5, center: 6, totalText: 7, totalNum: 8 };

const esc = (v: string) =>
  v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const colName = (i: number): string =>
  (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const xf = (font: number, fill: number, border: number, h: string, numFmt = 0) =>
  `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center" wrapText="${font === 1 || font === 2 ? 0 : 1}"/></xf>`;

const font = (size: number, color: string, bold = false) =>
  `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;

const fill = (rgb: string) =>
  `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/></patternFill></fill>`;

const side = (n: string) => `<${n} style="thin"><color rgb="FF94A3B8"/></${n}>`;

const STYLES =
  `<styleSheet ${NS}>` +
  `<fonts count="5">${font(11, '0F172A')}${font(16, '1E1B4B', true)}${font(10, '475569')}${font(11, 'FFFFFF', true)}${font(11, '0F172A', true)}</fonts>` +
  `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('312E81')}${fill('E0E7FF')}</fills>` +
  `<borders count="2"><border/><border>${side('left')}${side('right')}${side('top')}${side('bottom')}</border></borders>` +
  `<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="9">` +
  xf(0, 0, 0, 'general') + xf(1, 0, 0, 'left') + xf(2, 0, 0, 'left') + xf(3, 2, 1, 'center') +
  xf(0, 0, 1, 'left') + xf(0, 0, 1, 'right', 3) + xf(0, 0, 1, 'center') +
  xf(4, 3, 1, 'left') + xf(4, 3, 1, 'right', 3) +
  `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function sheetXml(sh: Sheet): string {
  const rows = sh.rows
    .map((row, r) => {
      const cells = row
        .map((c, i) => {
          const ref = `r="${colName(i)}${r + 1}" s="${c.s ?? 0}"`;
          if (c.v === null || c.v === '') return `<c ${ref}/>`;
          // เลขทศนิยมแสดงทศนิยมตามจริง ไม่ปัดด้วยรูปแบบจำนวนเต็ม
          if (typeof c.v === 'number') return `<c ${ref}><v>${c.v}</v></c>`;
          return `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  const pane = sh.header
    ? `<pane ySplit="${sh.header[1]}" topLeftCell="A${sh.header[1] + 1}" state="frozen"/>`
    : '';
  const merges = sh.merges?.length
    ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
    : '';
  return (
    `<worksheet ${NS}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>` +
    `<sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="18"/><cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${rows}</sheetData>${merges}` +
    `<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>` +
    `<pageSetup paperSize="9" orientation="${sh.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    `<headerFooter><oddFooter>&amp;LSPO-Smart&amp;RHalaman &amp;P / &amp;N</oddFooter></headerFooter></worksheet>`
  );
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** รวมไฟล์เป็น ZIP แบบไม่บีบอัด */
function zip(files: Array<[string, string]>): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const local: number[] = [];
  const central: number[] = [];
  const u16 = (a: number[], n: number) => a.push(n & 255, (n >>> 8) & 255);
  const u32 = (a: number[], n: number) => (u16(a, n & 0xffff), u16(a, n >>> 16));
  const add = (a: number[], b: Uint8Array) => b.forEach((x) => a.push(x));
  for (const [path, text] of files) {
    const name = enc.encode(path);
    const data = enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${text}`);
    let crc = 0xffffffff;
    for (const b of data) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    const meta = (a: number[]) => {
      u16(a, 20); u16(a, 0x800); u16(a, 0); u16(a, 0); u16(a, 33);
      u32(a, crc); u32(a, data.length); u32(a, data.length);
      u16(a, name.length); u16(a, 0);
    };
    const offset = local.length;
    u32(local, 0x04034b50); meta(local); add(local, name); add(local, data);
    u32(central, 0x02014b50); u16(central, 20); meta(central);
    u16(central, 0); u16(central, 0); u16(central, 0); u32(central, 0); u32(central, offset);
    add(central, name);
  }
  const end: number[] = [];
  u32(end, 0x06054b50); u32(end, 0); u16(end, files.length); u16(end, files.length);
  u32(end, central.length); u32(end, local.length); u16(end, 0);
  const out = new Uint8Array(local.length + central.length + end.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(end, local.length + central.length);
  return out;
}

export function buildXlsx(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const rels = (items: string) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
  const rel = (id: number, type: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${REL}/${type}" Target="${target}"/>`;
  const titles = sheets
    .map((s, i) =>
      s.header
        ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${esc(s.name)}'!$${s.header[0]}:$${s.header[1]}</definedName>`
        : '')
    .join('');
  return zip([
    ['[Content_Types].xml',
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', rels(rel(1, 'officeDocument', 'xl/workbook.xml'))],
    ['xl/workbook.xml',
      `<workbook ${NS} xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${titles ? `<definedNames>${titles}</definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels',
      rels(sheets.map((_, i) => rel(i + 1, 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('') + rel(sheets.length + 1, 'styles', 'styles.xml'))],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}

export function downloadXlsx(sheets: Sheet[], filename: string): void {
  const url = URL.createObjectURL(
    new Blob([buildXlsx(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
