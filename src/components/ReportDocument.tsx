/** เอกสารรายงานขนาด A4 ใช้ร่วมกันสำหรับ PDF (พิมพ์) และ JPG */
import type { Ref } from 'react';
import { createPortal } from 'react-dom';
import type { ReportData } from '../utils/exportUtils';

const CSS = `
.rdoc-host{position:fixed;left:-10000px;top:0}
.rdoc{width:794px;box-sizing:border-box;padding:40px;background:#fff;color:#0f172a;font:12px/1.5 'DM Sans',system-ui,sans-serif}
.rdoc header{border-bottom:3px solid #312e81;padding-bottom:10px;text-align:center}
.rdoc h1{margin:0;font-size:19px;color:#1e1b4b;text-transform:uppercase}
.rdoc h2{margin:20px 0 6px;font-size:13px;color:#312e81;break-after:avoid}
.rdoc table{width:100%;border-collapse:collapse;font-size:11px}
.rdoc th,.rdoc td{border:1px solid #cbd5e1;padding:4px 7px;vertical-align:top;overflow-wrap:anywhere}
.rdoc th{background:#312e81;color:#fff;text-align:center}
.rdoc tr{break-inside:avoid}
.rdoc .r{text-align:right;white-space:nowrap}
.rdoc .total td{background:#e0e7ff;font-weight:700}
.rdoc .meta td{border:0;padding:1px 6px}
.rdoc .sign{display:grid;grid-template-columns:repeat(3,1fr);gap:28px;margin-top:48px;break-inside:avoid;text-align:center}
.rdoc .sign div{border-top:1px solid #0f172a;padding-top:4px;margin-top:44px}
@media print{
  @page{size:A4;margin:12mm 10mm 16mm;@bottom-right{content:"Halaman " counter(page) " / " counter(pages);font-size:9px}}
  body>*:not(.rdoc-host){display:none!important}
  .rdoc-host{position:static}
  .rdoc{width:auto;padding:0}
  .rdoc,.rdoc *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}`;

export function ReportDocument({ data, docRef }: { data: ReportData; docRef: Ref<HTMLDivElement> }) {
  return createPortal(
    <div className="rdoc-host" aria-hidden="true">
      <style>{CSS}</style>
      <div className="rdoc" ref={docRef}>
        <header>
          <h1>Laporan Ringkasan &amp; Statistik</h1>
          <div>SPO-Smart · {data.scope}</div>
        </header>
        <table className="meta" style={{ marginTop: 10 }}>
          <tbody>
            {data.meta.map(([k, v]) => (
              <tr key={k}>
                <td style={{ width: 140 }}>{k}</td>
                <td>: {v}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>Ringkasan Eksekutif</h2>
        <table>
          <tbody>
            {data.summary.map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="r">{v.toLocaleString('id-ID')}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {data.sections.map((s, n) => (
          <section key={s.sheet}>
            <h2>{n + 1}. {s.title}</h2>
            <table>
              <thead>
                <tr>{s.columns.map((c) => <th key={c.h}>{c.h}</th>)}</tr>
              </thead>
              <tbody>
                {s.rows.length === 0 && (
                  <tr><td colSpan={s.columns.length} style={{ textAlign: 'center' }}>Tiada rekod</td></tr>
                )}
                {[...s.rows, ...(s.total && s.rows.length ? [s.total] : [])].map((row, i) => (
                  <tr key={i} className={i === s.rows.length ? 'total' : undefined}>
                    {row.map((v, j) => (
                      <td key={j} className={typeof v === 'number' && j > 0 ? 'r' : undefined}>
                        {typeof v === 'number' ? v.toLocaleString('id-ID') : v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}

        <div className="sign">
          {['Disediakan oleh', 'Disemak oleh', 'Disahkan oleh'].map((t) => (
            <div key={t}>{t}<br />Nama:<br />Tarikh:</div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
