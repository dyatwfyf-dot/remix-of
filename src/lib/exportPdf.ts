import { formatReportDate } from "@/lib/reportDate";
import { reportLetterheadHtml } from "@/lib/printTableHtml";
import { printReportHtmlAsync } from "@/lib/nativePrinter";
import { reportArabicFontStack } from "./reportArabicFonts";

const reportLetterheadRow = (columnCount: number) => `
  <tr class="report-letterhead-row">
    <th class="report-letterhead-cell" colspan="${Math.max(1, Math.floor(columnCount))}">
      ${reportLetterheadHtml()}
    </th>
  </tr>`;

const reportLetterheadStyles = `
    thead { display: table-header-group; }
    .report-letterhead-row { break-inside: avoid; page-break-inside: avoid; }
    .report-letterhead-cell {
      border: 0 !important;
      background: #fff !important;
      padding: 0 0 2mm !important;
      height: auto !important;
    }
    tbody tr { break-inside: avoid; page-break-inside: avoid; }
`;

const norm = (s: string) => (s || "").replace(/\s+/g, " ").trim();

export async function exportToPdf(opts: {
  title: string;
  columns: string[];
  rows: (string | number)[][];
  orientation?: "portrait" | "landscape";
  reportDate?: string;
}) {
  const reportDateLabel =
    formatReportDate(opts.reportDate) || new Date().toLocaleDateString("ar-EG-u-nu-latn");
  const orient = opts.orientation || (opts.columns.length > 6 ? "landscape" : "portrait");
  const fontSize = opts.columns.length > 18 ? 20 : opts.columns.length > 8 ? 12 : 14;
  const numericColumnHints = ["رقم", "الباب", "الفصل", "البند", "النوع", "مبلغ", "مدين", "دائن", "الرصيد", "الجملة", "الإجمالي", "المتبقي", "المدفوع", "الأشهر", "الشهر"];
  const dateColumnHints = ["التاريخ", "تاريخ"];
  const isNumericColumn = (column: string) => column.trim() === "م" || numericColumnHints.some((hint) => column.includes(hint));
  const isDateColumn = (column: string) => dateColumnHints.some((hint) => column.includes(hint));

  const head = `<meta charset="utf-8"><title>${opts.title} - ${reportDateLabel}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
${reportLetterheadStyles}
    @page { size: A4 ${orient}; margin: 2mm; padding: 0; }
    @page :first { margin-top: 6mm; }
    html { margin: 0; padding: 0; }
    body { 
      font-family: ${reportArabicFontStack}; 
      direction: rtl; 
      color: #000 !important; 
      margin: 0; 
      padding: 6px; 
      width: 100%; 
      background: white;
      line-height: 1.5;
      font-weight: 700 !important;
    }
    h1 { 
      text-align: center; 
      font-size: 22px; 
      font-weight: 900;
      margin: 0 0 4px; 
      color: #000 !important;
    }
    table { 
      width: 100%;
      min-width: auto;
      border: solid 1px black; 
      font-size: 20px; 
      table-layout: auto;
      margin-top: 6px;
      text-align:center;
      border-collapse: collapse;
    }
    th, td { 
      border: 1px solid #000; 
      padding: 2px 4px !important;
      text-align: center; 
      vertical-align: middle;
      font-size: 20px;
      word-wrap: break-word;
      overflow-wrap: break-word;
      font-weight: 700 !important;
      color: #000 !important;
      line-height: 1.50;
    }
    .num, .numeric-cell, .date-cell {
      font-family: ${reportArabicFontStack} !important;
      font-size: 20px !important;
      color: #000 !important;
      font-weight: 1000 !important;
      direction: ltr;
      unicode-bidi: embed;
      word-break: nowrap !important;
    overflow-wrap: break-word !important;
    vertical-align: middle !important;
    }
    th { 
      background: #1f7fb8 !important;
      color: #fff !important;
      font-weight: 900 !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
word-break: normal !important;

    }
    tr:nth-child(even) td { background: #f8fafc; }
    tr:nth-child(odd) td { background: #ffffff; }
    .meta { 
      font-size: 18px; 
      color: #000 !important; 
      margin: 2px 0;
      text-align: center;
      font-weight: 700 !important;
    }
    .total-row td { background: #1f7fb8 !important; font-weight: 900 !important; }
    .subtotal-row td { background: #43fb5a !important; font-weight: 800 !important; }
    .group-row td { background: #fef3c7 !important; font-weight: 900 !important; }
    @media print { 
      body { padding: 4px; }
      @page { margin: 8mm; }
    }
  </style>`;

  const body = `<h1>${opts.title}</h1>
  <div class="meta">المجلس اليمني للاختصاصات الطبية — تاريخ التقرير: ${reportDateLabel}
  </div>
  <table>
    <thead>${reportLetterheadRow(opts.columns.length)}<tr>${opts.columns.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
    <tbody>${opts.rows
      .map(
        (r) =>
          `<tr>${r
            .map((c, index) => {
              const column = opts.columns[index] || "";
              const classes = [
                typeof c === "number" || isNumericColumn(column) ? "num numeric-cell" : "",
                isDateColumn(column) ? "date-cell" : "",
              ].filter(Boolean).join(" ");
              return `<td${classes ? ` class="${classes}"` : ""}>${c === undefined || c === null ? "" : c}</td>`;
            })
            .join("")}</tr>`,
      )
      .join("")}</tbody>
  </table>
  <script>window.onload=()=>{setTimeout(()=>window.print(),400)}</script>`;

  await printReportHtmlAsync(
    `<!doctype html><html lang="ar" dir="rtl"><head>${head}</head><body>${body}</body></html>`,
    `${opts.title} - ${reportDateLabel}`,
  );
}
