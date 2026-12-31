import React, { useMemo, useState, useEffect } from "react";
import {
  addReportHeader,
  appendRows,
  createExcelWorkbook,
  downloadWorkbook,
  formatWorksheet,
  getExcelPalette,
  loadReportLetterhead,
} from "@/lib/excelExport";
import { toast } from "sonner";
import schemaJson from "@/lib/expensesSchema.json";
import { useReportDate } from "@/lib/reportDate";
import { escapeHtml, reportLetterheadHtml, runningLetterheadCss } from "@/lib/printTableHtml";
import {
  openBrowserPrintPreview,
  reserveBrowserPrintPreviewWindow,
} from "@/lib/browserPrintPreview";
import {
  reportArabicFontFacesCss,
  reportArabicFontStack,
  reportHeadingFontStack,
} from "@/lib/reportArabicFonts";
import WebActionMenu, { type WebActionItem } from "./WebActionMenu";
import { useStore } from "@/lib/store";
import { findExpensePostingRow, parseExpensePostingDate } from "@/lib/expensePosting";

// ====== نوع الصف ======
type Row = {
  n: string;
  b: number | "";
  c: number | "";
  d: number | "";
  e: number | "";
  lv: "header" | "bab" | "fasl" | "band" | "type" | "sub";
};
const schema = schemaJson as { rows: Row[]; totals: string[] };

// ====== أسماء الأشهر ======
const MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "ابريل",
  "مايو",
  "يونيو",
  "يوليو",
  "اغسطس",
  "سبتمبر",
  "اكتوبر",
  "نوفمبر",
  "ديسمبر",
];
const QUARTERS = [
  { key: "p1", label: "المدة الأولى", months: [0, 1, 2] },
  { key: "p2", label: "المدة الثانية", months: [3, 4, 5] },
  { key: "p3", label: "المدة الثالثة", months: [6, 7, 8] },
  { key: "p4", label: "المدة الرابعة", months: [9, 10, 11] },
];

const STORAGE_KEY = "expenses-data-v1";

type Cell = { f: number; r: number };
type Store = Record<string, Cell>;
const emptyCell: Cell = { f: 0, r: 0 };

function loadStore(): Store {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveStore(s: Store) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
}

const isLeaf = (r: Row) => r.lv === "type";

const getExpenseCodes = () => {
  let bab = "";
  let fasl = "";
  let band = "";

  return schema.rows.map((row) => {
    if (row.b !== "") bab = String(row.b);
    if (row.c !== "") fasl = String(row.c);
    if (row.d !== "") band = String(row.d);
    if (!isLeaf(row)) return "";
    return [bab, fasl, band, row.e].filter((part) => part !== "").join(".");
  });
};

const EXPENSE_CODES = getExpenseCodes();

const findExpenseRow = (description: string) =>
  findExpensePostingRow(description, schema.rows, EXPENSE_CODES);

function htmlTableToMatrix(table: HTMLTableElement): string[][] {
  const grid: string[][] = [];

  Array.from(table.rows).forEach((row, rowIndex) => {
    if (!grid[rowIndex]) grid[rowIndex] = [];
    let columnIndex = 0;

    Array.from(row.cells).forEach((cell) => {
      while (grid[rowIndex][columnIndex] !== undefined) columnIndex += 1;

      const rowSpan = Math.max(1, cell.rowSpan || 1);
      const columnSpan = Math.max(1, cell.colSpan || 1);
      const value = cell.textContent?.replace(/\s+/g, " ").trim() || "";

      for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
        const targetRowIndex = rowIndex + rowOffset;
        if (!grid[targetRowIndex]) grid[targetRowIndex] = [];
        for (let columnOffset = 0; columnOffset < columnSpan; columnOffset += 1) {
          const targetColumnIndex = columnIndex + columnOffset;
          grid[targetRowIndex][targetColumnIndex] =
            rowOffset === 0 && columnOffset === 0 ? value : "";
        }
      }

      columnIndex += columnSpan;
    });
  });

  const columnCount = Math.max(1, ...grid.map((row) => row.length));
  return grid.map((row) => Array.from({ length: columnCount }, (_, index) => row[index] ?? ""));
}

function cssColorToArgb(value: string): string | null {
  const rgb = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgb && Number(rgb[4] ?? 1) > 0) {
    return `FF${rgb
      .slice(1, 4)
      .map((part) => Number(part).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()}`;
  }
  const hex = value.match(/^#([\da-f]{6})$/i);
  return hex ? `FF${hex[1].toUpperCase()}` : null;
}

function applyHtmlTableStylesToWorksheet(
  worksheet: any,
  table: HTMLTableElement,
  startRow: number,
) {
  const cells: Array<Array<HTMLTableCellElement | undefined>> = [];
  Array.from(table.rows).forEach((row, rowIndex) => {
    if (!cells[rowIndex]) cells[rowIndex] = [];
    let columnIndex = 0;
    Array.from(row.cells).forEach((cell) => {
      while (cells[rowIndex][columnIndex]) columnIndex += 1;
      const rowSpan = Math.max(1, cell.rowSpan || 1);
      const colSpan = Math.max(1, cell.colSpan || 1);
      for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
        const targetRow = rowIndex + rowOffset;
        if (!cells[targetRow]) cells[targetRow] = [];
        for (let colOffset = 0; colOffset < colSpan; colOffset += 1) {
          cells[targetRow][columnIndex + colOffset] = cell;
        }
      }
      columnIndex += colSpan;
    });
  });

  cells.forEach((row, rowIndex) => {
    let estimatedLines = 1;
    row.forEach((sourceCell, columnIndex) => {
      if (!sourceCell) return;
      const target = worksheet.getCell(startRow + rowIndex, columnIndex + 1);
      const style = window.getComputedStyle(sourceCell);
      const rowBackground = sourceCell.parentElement
        ? window.getComputedStyle(sourceCell.parentElement).backgroundColor
        : "transparent";
      const fill = cssColorToArgb(style.backgroundColor) || cssColorToArgb(rowBackground);
      const fontColor = cssColorToArgb(style.color);
      if (fill) {
        target.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
      }
      target.font = {
        ...(target.font || {}),
        color: fontColor ? { argb: fontColor } : target.font?.color,
        bold: Number.parseInt(style.fontWeight, 10) >= 600 || target.font?.bold,
      };
      target.alignment = {
        ...(target.alignment || {}),
        vertical: "middle",
        wrapText: true,
        shrinkToFit: false,
      };
      const spanWidth = Array.from(
        { length: Math.max(1, sourceCell.colSpan) },
        (_, offset) => worksheet.getColumn(columnIndex + offset + 1).width || 12,
      ).reduce((sum, width) => sum + width, 0);
      const textLines = (sourceCell.textContent || "")
        .split(/\r?\n/)
        .reduce(
          (sum, line) =>
            sum + Math.max(1, Math.ceil(line.trim().length / Math.max(8, spanWidth - 2))),
          0,
        );
      estimatedLines = Math.max(estimatedLines, textLines);
    });
    const targetRow = worksheet.getRow(startRow + rowIndex);
    targetRow.height = Math.max(targetRow.height || 0, Math.min(120, estimatedLines * 18 + 6));
  });
}

// ===== حساب التجميعات =====
function computeAggregates(values: Cell[]): Cell[] {
  const rows = schema.rows;
  const out = values.map((v) => ({ ...v }));
  const rank: Record<string, number> = { header: 0, bab: 1, fasl: 2, band: 3, type: 4, sub: 5 };
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (isLeaf(r) || r.lv === "sub") continue;
    let sf = 0,
      sr = 0;
    const my = rank[r.lv];
    for (let j = i + 1; j < rows.length; j++) {
      if (rank[rows[j].lv] <= my) break;
      if (isLeaf(rows[j])) {
        sf += out[j].f;
        sr += out[j].r;
      }
    }
    sr += Math.floor(sf / 100);
    sf = sf % 100;
    out[i] = { f: sf, r: sr };
  }
  return out;
}

// ===== مجاميع الأبواب =====
interface BabTotal {
  label: string;
  babNum: number | null;
  cur: Cell;
  prev: Cell;
  total: Cell;
}

function addTwo(a: Cell, b: Cell): Cell {
  let f = a.f + b.f,
    r = a.r + b.r;
  r += Math.floor(f / 100);
  f = f % 100;
  return { f, r };
}

function computeBabTotals(cur: Cell[], prev: Cell[]): BabTotal[] {
  const rows = schema.rows;
  const babMap = new Map<number, { label: string; indices: number[] }>();
  let cb: number | null = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.lv === "bab" && typeof r.b === "number") {
      cb = r.b;
      if (!babMap.has(cb)) babMap.set(cb, { label: r.n, indices: [] });
    }
    if (r.lv === "type" && cb !== null) babMap.get(cb)!.indices.push(i);
  }
  const sum = (idxs: number[], vals: Cell[]): Cell => {
    let f = 0,
      r = 0;
    idxs.forEach((i) => {
      f += vals[i].f;
      r += vals[i].r;
    });
    r += Math.floor(f / 100);
    f = f % 100;
    return { f, r };
  };
  const labels: Record<number, string> = {
    1: "جملة الباب الأول : أجور وتعويضات العاملين",
    2: "جملة الباب الثاني : نفقات على السلع والخدمات والممتلكات",
    3: "جملة الباب الثالث : الإعانات والمنح والمنافع الاجتماعية",
    4: "جملة الباب الرابع : اكتساب الأصول غير المالية",
  };
  const result: BabTotal[] = [];
  let gc: Cell = emptyCell,
    gp: Cell = emptyCell,
    operatingCur: Cell = emptyCell,
    operatingPrev: Cell = emptyCell;
  babMap.forEach((val, bn) => {
    const c = sum(val.indices, cur);
    const p = sum(val.indices, prev);
    gc = addTwo(gc, c);
    gp = addTwo(gp, p);
    result.push({
      label: labels[bn] || val.label,
      babNum: bn,
      cur: c,
      prev: p,
      total: addTwo(c, p),
    });

    // يطابق سطر الاستخدامات التشغيلية في النموذج المرجعي: مجموع الأبواب 1 إلى 3.
    if (bn <= 3) {
      operatingCur = addTwo(operatingCur, c);
      operatingPrev = addTwo(operatingPrev, p);
    }
    if (bn === 3) {
      result.push({
        label: "جملة الباب الأول والثاني والثالث (الاستخدامات التشغيلية)",
        babNum: -1,
        cur: operatingCur,
        prev: operatingPrev,
        total: addTwo(operatingCur, operatingPrev),
      });
    }
  });
  result.push({
    label: "الاجمالي العام للاستخدامات",
    babNum: null,
    cur: gc,
    prev: gp,
    total: addTwo(gc, gp),
  });
  return result;
}

// ===== ألوان الصفوف (محدثة لدعم ألوان مختلفة لكل باب) =====
const rowClass = (r: Row) => {
  if (r.lv === "bab") {
    // إعطاء كل باب لوناً مميزاً بناءً على رقم الباب
    switch (r.b) {
      case 1:
        return "bg-emerald-200 text-emerald-900 font-bold bab-1";
      case 2:
        return "bg-blue-200 text-blue-900 font-bold bab-2";
      case 3:
        return "bg-fuchsia-200 text-fuchsia-900 font-bold bab-3";
      case 4:
        return "bg-orange-200 text-orange-900 font-bold bab-4";
      case 5:
        return "bg-rose-200 text-rose-900 font-bold bab-5";
      default:
        return "bg-emerald-100 text-emerald-900 font-bold bab-default";
    }
  }

  switch (r.lv) {
    case "header":
      return "bg-sky-700 text-white font-bold";
    case "fasl":
      return "bg-sky-100 text-amber-900 font-semibold";
    case "band":
      return "bg-sky-50 text-slate-800 font-medium";
    case "type":
      return "bg-white text-slate-700";
    default:
      return "bg-slate-50 text-slate-600 italic";
  }
};

// الدالة المساعدة لملخصات الأبواب لتطبيق نفس الألوان
const getBabSummaryColor = (bn: number | null) => {
  if (bn === null) return "bg-sky-700 text-white font-bold";
  switch (bn) {
    case -1:
      return "bg-slate-200 text-slate-900 font-semibold bab-operating-total";
    case 1:
      return "bg-emerald-200 text-emerald-900 font-semibold bab-1";
    case 2:
      return "bg-blue-200 text-blue-900 font-semibold bab-2";
    case 3:
      return "bg-fuchsia-200 text-fuchsia-900 font-semibold bab-3";
    case 4:
      return "bg-orange-200 text-orange-900 font-semibold bab-4";
    case 5:
      return "bg-rose-200 text-rose-900 font-semibold bab-5";
    default:
      return "bg-emerald-100 text-emerald-900 font-semibold bab-default";
  }
};

const fmt = (n: number) =>
  Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    useGrouping: true,
  });

// ===== ثوابت ألوان الأعمدة =====
const CUR_H = "bg-amber-300 text-amber-900";
const CUR_C = "bg-sky-50";
const PREV_H = "bg-sky-300 text-sky-900";
const PREV_C = "bg-sky-50";
const TOT_H = "bg-emerald-200 text-black-900";
const TOT_C = "bg-emerald-50";

// تنسيق موحّد لعرض جداول المصروفات على كامل عرض الشاشة مع الحفاظ على لوحة الألوان الحالية.
const EXPENSES_TABLE_CSS = `
.mizan-expenses-tab .expenses-horizontal-scroll { display:block; max-width:100%; min-width:0; overflow-x:auto !important; overscroll-behavior-x:contain; -webkit-overflow-scrolling:touch; touch-action:pan-x pan-y pinch-zoom; }
.mizan-expenses-tab .expenses-fit-table { width:100% !important; min-width:0 !important; table-layout:fixed !important; border-collapse:collapse; }
.mizan-expenses-tab .expenses-fit-table th,.mizan-expenses-tab .expenses-fit-table td { box-sizing:border-box; padding:5px 3px !important; font-size:clamp(12px,1.05vw,15px) !important; line-height:1.35; white-space:normal !important; overflow-wrap:anywhere; word-break:normal; }
.mizan-expenses-tab .expenses-fit-table .numeric-cell { font-size:clamp(12px,1vw,14px) !important; white-space:nowrap !important; overflow-wrap:normal; }
.mizan-expenses-tab .expenses-fit-table thead th:not(.text-white) { font-family:${reportHeadingFontStack} !important; font-weight:900 !important; color:#000 !important; }
.mizan-expenses-tab .expenses-fit-table thead th * { font-family:inherit !important; font-weight:900 !important; }
.mizan-expenses-tab .expenses-fit-table tbody td { font-family:${reportArabicFontStack} !important; font-weight:800 !important; }
.mizan-expenses-tab .expenses-fit-table tbody td:not(.text-white) { color:#000 !important; }
.mizan-expenses-tab .expenses-fit-table tbody td:not(.text-white) * { color:inherit !important; font-family:inherit !important; font-weight:inherit !important; }
.mizan-expenses-tab .expenses-fit-table tbody td.text-white,.mizan-expenses-tab .expenses-fit-table tbody td.text-white * { color:#fff !important; }
.mizan-expenses-tab .expenses-fit-table input { font-family:${reportArabicFontStack} !important; font-weight:800 !important; }
.mizan-expenses-tab .expenses-main-table col.expense-name { width:31%; }
.mizan-expenses-tab .expenses-main-table col.expense-code { width:5%; }
.mizan-expenses-tab .expenses-main-table col.expense-value { width:8.166%; }
.mizan-expenses-tab .expenses-summary-table col.summary-name { width:30%; }
.mizan-expenses-tab .expenses-summary-table col.summary-value { width:11.666%; }
.mizan-expenses-tab .expenses-month-table col.month-name { width:26%; }
.mizan-expenses-tab .expenses-month-table col.month-value { width:5%; }
.mizan-expenses-tab .expenses-month-table col.month-total { width:14%; }
.mizan-expenses-tab .expenses-year-table { min-width:900px !important; }
.mizan-expenses-tab .expenses-subtabs button { min-height:38px; padding:8px 12px; font-size:13px; }
@media (max-width:640px) {
 .mizan-expenses-tab .expenses-main-table { min-width:1050px !important; }
 .mizan-expenses-tab .expenses-summary-table { min-width:760px !important; }
 .mizan-expenses-tab .expenses-year-table { min-width:1250px !important; }
 .mizan-expenses-tab .expenses-fit-table th,.mizan-expenses-tab .expenses-fit-table td { padding:4px 1px !important; font-size:12px !important; line-height:1.3; }
 .mizan-expenses-tab .expenses-fit-table .numeric-cell { font-size:12px !important; }
 .mizan-expenses-tab .expenses-main-table col.expense-name { width:28%; }
 .mizan-expenses-tab .expenses-main-table col.expense-code { width:5.5%; }
 .mizan-expenses-tab .expenses-main-table col.expense-value { width:8%; }
 .mizan-expenses-tab .expenses-month-table th,.mizan-expenses-tab .expenses-month-table td { font-size:10.5px !important; padding:3px 0 !important; }
 .mizan-expenses-tab .expenses-month-table td:first-child { font-size:11px !important; }
 .mizan-expenses-tab .expenses-year-table .numeric-cell { font-size:10px !important; white-space:nowrap !important; }
 .mizan-expenses-tab .expenses-subtabs button { min-height:40px; padding:8px 11px; font-size:13px; }
}
/* تثبيت شريط الفترات والإجراءات معاً أسفل شريط التنقل الرئيسي */
.mizan-expenses-tab .expenses-sticky-controls {
  position: -webkit-sticky;
  position: sticky;
  top: 64px;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 7px;
  margin: 0 -7px;
  border: 1px solid rgba(148, 163, 184, 0.38);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 5px 14px rgba(15, 23, 42, 0.12);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}
.mizan-expenses-tab .expenses-sticky-controls > .flex {
  min-width: 0;
}
.mizan-expenses-tab .expenses-sticky-controls .expenses-subtabs {
  scrollbar-width: thin;
  overscroll-behavior-x: contain;
}
@media (max-width: 640px) {
  .mizan-expenses-tab .expenses-sticky-controls {
    top: 60px;
    gap: 6px;
    padding: 5px;
    margin-right: -5px;
    margin-left: -5px;
    border-radius: 11px;
  }
  .mizan-expenses-tab .expenses-sticky-controls .apk-only-actions {
    flex-wrap: wrap;
  }
}

`;

// تنسيق صفحة غلاف المصروفات: نفس القواعد تُستخدم على الشاشة وفي نسخة الطباعة.
const EXPENSES_COVER_CSS = `
.expenses-cover-page {
  box-sizing: border-box;
  width: calc(100% - 2rem);
  max-width: 178mm;
  margin: 24px auto;
  padding: clamp(28px, 5vw, 46px) clamp(20px, 5vw, 44px);
  border: 3px solid #0369a1;
  border-radius: 30px;
  background: #ffffff;
  color: #0f2f44;
  box-shadow: 0 2px 8px rgba(15, 47, 68, 0.08);
  direction: rtl;
  text-align: center;
  font-family: "Cairo", Tahoma, Arial, sans-serif;
}
.expenses-cover-government {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.expenses-cover-government-name {
  margin: 0;
  color: #075985;
  font-family: "Cairo", Tahoma, Arial, sans-serif;
  font-size: clamp(24px, 3.2vw, 28px);
  font-weight: 900;
  line-height: 1.4;
  letter-spacing: 0.2px;
}
.expenses-cover-ministry {
  margin: 0;
  color: #0369a1;
  font-family: "Cairo", Tahoma, Arial, sans-serif;
  font-size: clamp(18px, 2.5vw, 21px);
  font-weight: 800;
  line-height: 1.5;
}
.expenses-cover-rule {
  display: block;
  height: 0;
  margin: 28px auto;
  border: 0;
  border-top: 2px solid #0369a1;
  opacity: 0.9;
}
.expenses-cover-rule-wide { width: 100%; }
.expenses-cover-rule-short { width: 88%; }
.expenses-cover-main {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  margin: 34px 0;
}
.expenses-cover-title {
  margin: 0;
  color: #075985;
  font-family: "Cairo", Tahoma, Arial, sans-serif;
  font-size: clamp(34px, 5vw, 48px);
  font-weight: 950;
  line-height: 1.35;
  letter-spacing: 0;
  text-align: center;
}
.expenses-cover-year {
  margin: 0;
  color: #334155;
  font-family: "Cairo", Tahoma, Arial, sans-serif;
  font-size: clamp(18px, 2.6vw, 22px);
  font-weight: 700;
  line-height: 1.6;
}
.expenses-cover-year strong {
  color: #0369a1;
  font-weight: 900;
}
.expenses-cover-details {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  width: 100%;
  max-width: 440px;
  margin: 0 auto;
  color: #334155;
  font-family: "Cairo", Tahoma, Arial, sans-serif;
  font-size: clamp(17px, 2.3vw, 20px);
  font-weight: 700;
  line-height: 1.7;
  text-align: right;
}
.expenses-cover-detail-row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  margin: 0;
}
.expenses-cover-detail-label {
  color: #475569;
  font-weight: 700;
  white-space: nowrap;
}
.expenses-cover-detail-value {
  color: #0f172a;
  font-weight: 900;
}
@media (max-width: 480px) {
  .expenses-cover-page {
    margin: 16px auto;
    padding: 28px 18px;
    border-radius: 22px;
  }
  .expenses-cover-rule { margin: 22px auto; }
  .expenses-cover-main { margin: 26px 0; gap: 12px; }
  .expenses-cover-title { font-size: 34px; line-height: 1.4; }
  .expenses-cover-details { gap: 12px; font-size: 17px; }
  .expenses-cover-detail-row { grid-template-columns: 78px minmax(0, 1fr); gap: 8px; }
}
`;

// ===== خلية رأس موحدة =====
const TH = ({
  children,
  cls = "",
  rowSpan = 1,
  colSpan = 1,
}: {
  children: React.ReactNode;
  cls?: string;
  rowSpan?: number;
  colSpan?: number;
}) => (
  <th
    rowSpan={rowSpan}
    colSpan={colSpan}
    className={`border border-black px-1 sm:px-2 py-1 whitespace-normal break-words text-center align-middle text-sm sm:text-base font-bold ${cls}`}
  >
    {children}
  </th>
);

// ===== خلية بيانات موحدة =====
const TD = ({
  children,
  cls = "",
  right = false,
}: {
  children: React.ReactNode;
  cls?: string;
  right?: boolean;
}) => (
  <td
    className={`border border-black px-1 sm:px-2 py-1 whitespace-nowrap align-middle numeric-cell font-mono text-sm sm:text-base ${right ? "text-center " : "text-center"} ${cls}`}
  >
    {children}
  </td>
);

// ============================================================
export default function ExpensesTab() {
  const [store, setStore] = useState<Store>(() => loadStore());
  const accounts = useStore((state) => state.accounts);
  const { reportDate, reportDateLabel } = useReportDate();
  const year = useStore((state) => state.selectedYear);
  const [view, setView] = useState<string>("cover");

  useEffect(() => {
    saveStore(store);
  }, [store]);

  const monthlyLeaves: Cell[][] = useMemo(() => {
    const linkedAmounts = new Map<string, number>();

    accounts.forEach((account) => {
      const amount = Number(account.expense);
      if (!Number.isFinite(amount) || amount <= 0) return;

      const postingDate = parseExpensePostingDate(account.date);
      if (!postingDate || postingDate.year !== year) return;
      const rowIndex = findExpenseRow(account.description);
      if (rowIndex < 0) return;

      const key = `${postingDate.monthIndex}-${rowIndex}`;
      linkedAmounts.set(key, (linkedAmounts.get(key) || 0) + amount);
    });

    return MONTHS.map((_, monthIndex) =>
      schema.rows.map((_, rowIndex) => {
        const manual = store[`${year}-${monthIndex}-${rowIndex}`] || emptyCell;
        const amount =
          (Number(manual.r) || 0) +
          (Number(manual.f) || 0) / 100 +
          (linkedAmounts.get(`${monthIndex}-${rowIndex}`) || 0);
        const r = Math.floor(amount);
        return { r, f: Math.round((amount - r) * 100) };
      }),
    );
  }, [store, year, accounts]);

  const unclassifiedAccountExpenses = useMemo(
    () =>
      accounts.filter((account) => {
        const amount = Number(account.expense);
        const postingDate = parseExpensePostingDate(account.date);
        return (
          Number.isFinite(amount) &&
          amount > 0 &&
          postingDate?.year === year &&
          findExpenseRow(account.description) < 0
        );
      }),
    [accounts, year],
  );

  const monthlyComputed: Cell[][] = useMemo(
    () => monthlyLeaves.map((v) => computeAggregates(v)),
    [monthlyLeaves],
  );

  const updateCell = (mi: number, ri: number, field: "f" | "r", val: number) => {
    setStore((prev) => {
      const key = `${year}-${mi}-${ri}`;
      const cur = prev[key] || emptyCell;
      const next = { ...cur, [field]: val };
      if (next.f === 0 && next.r === 0) {
        const { [key]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [key]: next };
    });
  };

  const sumCells = (arrs: Cell[][]): Cell[] => {
    if (!arrs.length) return schema.rows.map(() => emptyCell);
    return schema.rows.map((_, idx) => {
      let f = 0,
        r = 0;
      arrs.forEach((a) => {
        f += a[idx].f;
        r += a[idx].r;
      });
      r += Math.floor(f / 100);
      f = f % 100;
      return { f, r };
    });
  };

  // ========= ملخص الأبواب =========
  const renderBabSummary = (
    curVals: Cell[],
    prevVals: Cell[],
    curLabel: string,
    prevLabel: string,
  ) => {
    const totals = computeBabTotals(curVals, prevVals);
    return (
      <div className="mt-3 rounded-xl overflow-hidden border-2 border-black shadow" dir="rtl">
        <div className="bg-sky-800 text-white text-center py-2 font-bold text-sm tracking-wide">
          إجمالي الاستخدامات — ملخص حسب الأبواب
        </div>
        <div className="expenses-horizontal-scroll max-w-full overflow-x-auto overscroll-x-contain">
          <table className="expenses-fit-table expenses-summary-table w-full border-collapse text-sm sm:text-base">
            <colgroup>
              <col className="summary-name" />
              {Array.from({ length: 6 }, (_, i) => (
                <col key={i} className="summary-value" />
              ))}
            </colgroup>
            <thead className="font-bold text-sm">
              <tr>
                <TH rowSpan={2} cls="bg-slate-200 text-slate-800 text-center w-1/4">
                  البيان
                </TH>
                <TH colSpan={2} cls={CUR_H}>
                  {curLabel}
                </TH>
                <TH colSpan={2} cls={PREV_H}>
                  {prevLabel}
                </TH>
                <TH colSpan={2} cls={TOT_H}>
                  الجملة
                </TH>
              </tr>
              <tr className="text-[11px]">
                <TH cls={CUR_H}>ف</TH> <TH cls={CUR_H}>ريال</TH>
                <TH cls={PREV_H}>ف</TH> <TH cls={PREV_H}>ريال</TH>
                <TH cls={TOT_H}>ف</TH> <TH cls={TOT_H}>ريال</TH>
              </tr>
            </thead>
            <tbody>
              {totals.map((t, i) => {
                const isGrand = t.babNum === null;
                const baseClass = getBabSummaryColor(t.babNum);
                return (
                  <tr key={i} className={baseClass}>
                    {/* تم تعديل التنسيق هنا لاحتواء النص تلقائياً والتوسيط */}
                    <td className="border border-black text-center align-middle whitespace-normal break-words font-bold px-2 py-1 text-lg sm:text-lg">
                      {t.label}
                    </td>
                    <TD cls={isGrand ? "" : CUR_C}>{fmt(t.cur.f)}</TD>
                    <TD cls={isGrand ? "" : CUR_C}>{fmt(t.cur.r)}</TD>
                    <TD cls={isGrand ? "" : PREV_C}>{fmt(t.prev.f)}</TD>
                    <TD cls={isGrand ? "" : PREV_C}>{fmt(t.prev.r)}</TD>
                    <TD cls={isGrand ? "" : TOT_C}>{fmt(t.total.f)}</TD>
                    <TD cls={isGrand ? "" : TOT_C}>{fmt(t.total.r)}</TD>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // ========= الغلاف =========
  const renderCover = () => (
    <section className="expenses-cover-page" dir="rtl" aria-label="غلاف كشف مفردات الاستخدامات">
      <header className="expenses-cover-government">
        <h2 className="expenses-cover-government-name">الجمهورية اليمنية</h2>
        <p className="expenses-cover-ministry">وزارة المالية</p>
      </header>

      <hr className="expenses-cover-rule expenses-cover-rule-wide" />

      <main className="expenses-cover-main">
        <h1 className="expenses-cover-title">
          كشف مفردات الاستخدمات
          <br />
          الشهري
        </h1>
        <p className="expenses-cover-year">
          عن العام المالي <strong>{year}م</strong>
        </p>
      </main>

      <hr className="expenses-cover-rule expenses-cover-rule-short" />

      <div className="expenses-cover-details">
        <p className="expenses-cover-detail-row">
          <span className="expenses-cover-detail-label">المحافظة</span>
          <strong className="expenses-cover-detail-value">: صعـــدة</strong>
        </p>
        <p className="expenses-cover-detail-row">
          <span className="expenses-cover-detail-label">المديرية</span>
          <strong className="expenses-cover-detail-value">: مركز المحافظة</strong>
        </p>
        <p className="expenses-cover-detail-row">
          <span className="expenses-cover-detail-label">المكتب</span>
          <strong className="expenses-cover-detail-value">: المجلس الطبي فرع صعدة</strong>
        </p>
      </div>
    </section>
  );

  // ========= الجدول الرئيسي =========
  const renderSheet = (opts: {
    title: string;
    subtitle: string;
    currentLabel: string;
    previousLabel: string;
    currentValues: Cell[];
    previousValues: Cell[];
    editable: boolean;
    editMonthIdx?: number;
  }) => {
    const totalValues = schema.rows.map((_, idx) => {
      let f = opts.currentValues[idx].f + opts.previousValues[idx].f;
      let r = opts.currentValues[idx].r + opts.previousValues[idx].r;
      r += Math.floor(f / 100);
      f = f % 100;
      return { f, r };
    });

    return (
      <div className="space-y-0" dir="rtl">
        <div className="w-full min-w-auto overflow-hidden rounded-lg border border-black bg-white shadow-sm text-center">
          <div className="expenses-horizontal-scroll max-w-full overflow-x-auto overscroll-x-contain">
            <table className="expenses-fit-table expenses-main-table w-full border-collapse text-sm">
              <colgroup>
                <col className="expense-name" />
                {Array.from({ length: 4 }, (_, i) => (
                  <col key={i} className="expense-code" />
                ))}
                {Array.from({ length: 6 }, (_, i) => (
                  <col key={i} className="expense-value" />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-10 font-bold text-sm">
                <tr>
                  {/* تغيير تنسيق الرأس ليكون متوسط النص بدلاً من المحاذاة لليمين فقط */}
                  <TH rowSpan={2} cls="bg-slate-200 text-slate-800 text-center w-auto min-w-auto">
                    بيان مفردات الاستخدامات
                  </TH>
                  <TH rowSpan={2} cls="bg-slate-200 text-slate-800">
                    الباب
                  </TH>
                  <TH rowSpan={2} cls="bg-slate-200 text-slate-800">
                    الفصل
                  </TH>
                  <TH rowSpan={2} cls="bg-slate-200 text-slate-800">
                    البند
                  </TH>
                  <TH rowSpan={2} cls="bg-slate-200 text-slate-800">
                    النوع
                  </TH>
                  <TH colSpan={2} cls={CUR_H}>
                    {opts.currentLabel}
                  </TH>
                  <TH colSpan={2} cls={PREV_H}>
                    {opts.previousLabel}
                  </TH>
                  <TH colSpan={2} cls={TOT_H}>
                    الجملة
                  </TH>
                </tr>
                <tr className="text-[11px]">
                  <TH cls={CUR_H}>ف</TH> <TH cls={CUR_H}>ريال</TH>
                  <TH cls={PREV_H}>ف</TH> <TH cls={PREV_H}>ريال</TH>
                  <TH cls={TOT_H}>ف</TH> <TH cls={TOT_H}>ريال</TH>
                </tr>
              </thead>
              <tbody>
                {schema.rows.map((r, idx) => {
                  const cur = opts.currentValues[idx];
                  const prev = opts.previousValues[idx];
                  const tot = totalValues[idx];
                  const editable = opts.editable && isLeaf(r) && opts.editMonthIdx !== undefined;
                  return (
                    <tr key={idx} className={rowClass(r)}>
                      {/* تفعيل التفاف النص (break-words whitespace-normal) والتوسيط (text-center align-middle) */}
                      <td className="border border-black text-center align-middle whitespace-normal break-words px-2 py-1 text-sm sm:text-base">
                        {r.n}
                      </td>
                      <TD>{r.b || ""}</TD>
                      <TD>{r.c || ""}</TD>
                      <TD>{r.d || ""}</TD>
                      <TD>{r.e || ""}</TD>
                      {editable ? (
                        <>
                          <td
                            className={`border border-black p-0.5 align-middle text-center numeric-cell whitespace-nowrap ${CUR_C}`}
                          >
                            <input
                              type="number"
                              min={0}
                              value={cur.f || ""}
                              onChange={(e) =>
                                updateCell(
                                  opts.editMonthIdx!,
                                  idx,
                                  "f",
                                  Number(e.target.value) || 0,
                                )
                              }
                              className="w-14 text-center text-sm sm:text-base px-1 py-0.5 outline-none bg-transparent focus:ring-1 focus:ring-amber-500 rounded mx-auto"
                            />
                          </td>
                          <td
                            className={`border border-black p-0.5 align-middle text-center numeric-cell whitespace-nowrap ${CUR_C}`}
                          >
                            <input
                              type="number"
                              min={0}
                              value={cur.r || ""}
                              onChange={(e) =>
                                updateCell(
                                  opts.editMonthIdx!,
                                  idx,
                                  "r",
                                  Number(e.target.value) || 0,
                                )
                              }
                              className="w-24 text-center text-sm sm:text-base px-1 py-0.5 outline-none bg-transparent focus:ring-1 focus:ring-amber-500 rounded mx-auto"
                            />
                          </td>
                        </>
                      ) : (
                        <>
                          <TD cls={CUR_C}>{fmt(cur.f)}</TD>
                          <TD cls={CUR_C}>{fmt(cur.r)}</TD>
                        </>
                      )}
                      <TD cls={PREV_C}>{fmt(prev.f)}</TD>
                      <TD cls={PREV_C}>{fmt(prev.r)}</TD>
                      <TD cls={`${TOT_C} font-semibold`}>{fmt(tot.f)}</TD>
                      <TD cls={`${TOT_C} font-semibold`}>{fmt(tot.r)}</TD>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {renderBabSummary(
          opts.currentValues,
          opts.previousValues,
          opts.currentLabel,
          opts.previousLabel,
        )}
      </div>
    );
  };

  const renderMonth = (m: number) =>
    renderSheet({
      title: "كشف المصروفات الشهري",
      subtitle: `عن شهر ${MONTHS[m]} من العام المالي ${year}م`,
      currentLabel: "الشهر الجاري",
      previousLabel: "الأشهر السابقة",
      currentValues: monthlyComputed[m],
      previousValues: sumCells(monthlyComputed.slice(0, m)),
      editable: true,
      editMonthIdx: m,
    });

  const renderQuarter = (qIdx: number) => {
    const q = QUARTERS[qIdx];
    const prevMonths: number[] = [];
    for (let p = 0; p < qIdx; p++) prevMonths.push(...QUARTERS[p].months);
    return renderSheet({
      title: "كشف حساب المدة",
      subtitle: `${q.label} من العام المالي ${year}م`,
      currentLabel: q.label,
      previousLabel: "المدد السابقة",
      currentValues: sumCells(q.months.map((mi) => monthlyComputed[mi])),
      previousValues: sumCells(prevMonths.map((mi) => monthlyComputed[mi])),
      editable: false,
    });
  };

  const renderFinal = () =>
    renderSheet({
      title: "كشف الحساب النهائي (الأخيرة)",
      subtitle: `إجمالي العام المالي ${year}م`,
      currentLabel: "إجمالي العام",
      previousLabel: "—",
      currentValues: sumCells(monthlyComputed),
      previousValues: schema.rows.map(() => emptyCell),
      editable: false,
    });

  // ========= كشف السنة =========
  const renderYear = () => {
    const cur = sumCells(monthlyComputed);
    const monthBabTotals = MONTHS.map((_, mi) =>
      computeBabTotals(monthlyComputed[mi], sumCells(monthlyComputed.slice(0, mi))),
    );
    const yearTotals = computeBabTotals(
      cur,
      schema.rows.map(() => emptyCell),
    );

    return (
      <div className="space-y-4" dir="rtl">
        <div className="rounded-xl border-2 border-black overflow-hidden shadow-sm">
          <div className="bg-gradient-to-r from-[#123b52] via-[#1f5f7a] to-[#2e6b8a] text-white p-3 text-center">
            <h3 className="text-base sm:text-lg font-bold">كشف حساب السنة</h3>
            <p className="text-xs opacity-90">ملخص جميع الأشهر للعام {year}م</p>
          </div>
          <div className="expenses-horizontal-scroll max-w-full max-h-[65vh] overflow-auto overscroll-x-contain">
            <table className="expenses-fit-table expenses-month-table expenses-year-table w-full border-collapse text-sm">
              <colgroup>
                <col className="month-name" />
                {Array.from({ length: 12 }, (_, i) => (
                  <col key={i} className="month-value" />
                ))}
                <col className="month-total" />
              </colgroup>
              <thead className="font-bold text-xs sticky top-0 z-20">
                <tr>
                  <TH cls="bg-slate-200 text-slate-800 text-center w-1/4">البيان</TH>
                  {MONTHS.map((m) => (
                    <TH key={m} cls="bg-slate-100 text-slate-800">
                      {m}
                    </TH>
                  ))}
                  <TH cls={TOT_H}>المجموع</TH>
                </tr>
              </thead>
              <tbody>
                {schema.rows.map((r, idx) => (
                  <tr key={idx} className={rowClass(r)}>
                    <td className="border border-black text-center align-middle whitespace-normal break-words px-2 py-1 text-[14px] sm:text-xs">
                      {r.n}
                    </td>
                    {MONTHS.map((_, mi) => (
                      <TD key={mi}>{fmt(monthlyComputed[mi][idx].r)}</TD>
                    ))}
                    <TD cls={`${TOT_C} font-bold`}>{fmt(cur[idx].r)}</TD>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border-2 border-black overflow-hidden shadow-sm">
          <div className="bg-sky-800 text-white p-3 text-center">
            <h3 className="text-base font-bold">ملخص إجمالي الاستخدامات حسب الأبواب — شهرياً</h3>
            <p className="text-xs opacity-80">المبالغ بالريال — الشهر الجاري فقط</p>
          </div>
          <div className="expenses-horizontal-scroll max-w-full overflow-auto overscroll-x-contain">
            <table className="expenses-fit-table expenses-month-table expenses-year-table w-full border-collapse text-sm">
              <colgroup>
                <col className="month-name" />
                {Array.from({ length: 12 }, (_, i) => (
                  <col key={i} className="month-value" />
                ))}
                <col className="month-total" />
              </colgroup>
              <thead className="font-bold text-xs sticky top-0 z-10">
                <tr>
                  <TH cls="bg-slate-200 text-slate-800 text-center w-1/4">البيان</TH>
                  {MONTHS.map((m) => (
                    <TH key={m} cls={CUR_H}>
                      {m}
                    </TH>
                  ))}
                  <TH cls={TOT_H}>المجموع</TH>
                </tr>
              </thead>
              <tbody>
                {monthBabTotals[0].map((bt, btIdx) => {
                  const isGrand = bt.babNum === null;
                  const baseClass = getBabSummaryColor(bt.babNum);
                  return (
                    <tr key={btIdx} className={baseClass}>
                      <td className="min-w-auto  border border-black text-center align-middle whitespace-normal break-words px-2 py-1 text-[16px] sm:text-xs">
                        {bt.label}
                      </td>
                      {MONTHS.map((_, mi) => (
                        <TD key={mi} cls={isGrand ? "" : CUR_C}>
                          {fmt(monthBabTotals[mi][btIdx].cur.r)}
                        </TD>
                      ))}
                      <TD cls={isGrand ? "" : TOT_C}>{fmt(yearTotals[btIdx]?.cur.r ?? 0)}</TD>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const subTabs = [
    { key: "cover", label: "الغلاف", group: "intro" },
    ...MONTHS.map((m, i) => ({ key: `m${i}`, label: m, group: "month" })),
    ...QUARTERS.map((q) => ({ key: q.key, label: q.label, group: "period" })),
    { key: "final", label: "الأخيرة", group: "final" },
    { key: "year", label: "كشف السنة", group: "year" },
  ];

  const activeSubTab = subTabs.find((tab) => tab.key === view) ?? subTabs[0];
  const expensesViewDescription =
    view.startsWith("m") && view.length <= 3
      ? `كشف المصروفات لشهر ${MONTHS[Number(view.slice(1))]} — العام المالي ${year}م`
      : view.startsWith("p")
        ? `${QUARTERS[Number(view.slice(1)) - 1]?.label ?? "المدة"} — العام المالي ${year}م`
        : view === "final"
          ? `كشف الحساب النهائي — العام المالي ${year}م`
          : view === "year"
            ? `ملخص المصروفات السنوي — العام المالي ${year}م`
            : `الغلاف — العام المالي ${year}م`;

  const groupCls = (g: string) =>
    g === "intro"
      ? "bg-slate-700"
      : g === "month"
        ? "bg-sky-700"
        : g === "period"
          ? "bg-amber-600"
          : g === "final"
            ? "bg-rose-700"
            : "bg-sky-700";

  const triggerExpenseAction = (id: string) => {
    (document.getElementById(id) as HTMLButtonElement | null)?.click();
  };

  const expenseWebActions: WebActionItem[] = [
    { label: "طباعة التقرير", onSelect: () => triggerExpenseAction("expenses-print-action") },
    { label: "تصدير Excel", onSelect: () => triggerExpenseAction("expenses-excel-action") },
    {
      label: "مسح بيانات المصروفات",
      destructive: true,
      onSelect: () => triggerExpenseAction("expenses-clear-action"),
    },
  ];

  return (
    <div className="mizan-expenses-tab sheet-tabs-ui space-y-3" dir="rtl">
      <style>{`${reportArabicFontFacesCss}\n${EXPENSES_TABLE_CSS}\n${EXPENSES_COVER_CSS}`}</style>
      {/* عنوان رئيسي واضح للتبويب مع سياق الفترة المحددة */}
      <section
        className="overflow-hidden rounded-xl border border-sky-200 bg-gradient-to-l from-sky-950 via-sky-800 to-cyan-700 text-white shadow-md"
        dir="rtl"
        aria-label="عنوان تبويب المصروفات"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/10 text-2xl shadow-inner"
              aria-hidden="true"
            >
              📊
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-sky-100">التقارير المالية</p>
              <h2 className="text-lg font-black leading-tight sm:text-xl">المصروفات</h2>
              <p className="mt-1 text-xs font-semibold text-sky-100 sm:text-sm">
                {expensesViewDescription}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="rounded-lg border border-white/25 bg-white/10 px-3 py-2">
              {activeSubTab.label}
            </span>
            <span className="rounded-lg bg-white px-3 py-2 text-sky-900 shadow-sm">
              {reportDateLabel}
            </span>
          </div>
        </div>
      </section>
      {unclassifiedAccountExpenses.length > 0 && (
        <section
          className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950"
          role="status"
          aria-live="polite"
        >
          <p className="font-bold">
            يوجد {unclassifiedAccountExpenses.length} قيد مصروف في الحساب الجاري للعام {year} لم
            يُرحّل إلى بند في هذا الكشف.
          </p>
          <p className="mt-1">
            راجع بيان كل قيد وأضف رمز بند المصروف الصحيح من دليل المصروفات؛ لم يتم تخمين بند بديل
            حتى لا تُسجّل المبالغ في تصنيف خاطئ.
          </p>
        </section>
      )}
      {/* تثبيت شريط الأشهر والإجراءات معاً أثناء التمرير */}
      <div className="expenses-sticky-controls">
        {/* فصل التنقل بين الفترات عن إجراءات الطباعة والتصدير والمسح */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="expenses-subtabs min-w-0 flex-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1.5">
            <div className="flex gap-1 w-max min-w-full">
              {subTabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setView(t.key)}
                  className={`px-2.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                    view === t.key
                      ? `${groupCls(t.group)} text-white shadow-md`
                      : "bg-white text-slate-700 hover:bg-slate-50 border border-slate-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="web-only-actions sm:w-auto">
            <WebActionMenu label="إجراءات المصروفات" actions={expenseWebActions} />
          </div>
          <div
            className="apk-only-actions w-full min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm lg:w-auto lg:shrink-0"
            role="group"
            aria-label="إجراءات المصروفات"
          >
            <span className="shrink-0 px-1 text-xs font-black text-slate-600">إجراءات</span>
            {/* زر الطباعة المحدّث مع دعم ألوان الأبواب والاحتواء التلقائي */}
            <button
              type="button"
              id="expenses-print-action"
              onClick={() => {
                const el = document.getElementById("expenses-view-content");
                if (!el) return;
                const preopenedWindow = reserveBrowserPrintPreviewWindow();

                // انقل التنسيقات المحسوبة من الواجهة نفسها إلى نسخة مستقلة للطباعة.
                // نافذة المعاينة لا ترث ملفات Tailwind الخاصة بالتطبيق؛ لذلك لا يكفي نقل className.
                const printContent = el.cloneNode(true) as HTMLElement;
                const visualProperties = [
                  "background-color",
                  "background-image",
                  "background-repeat",
                  "background-position",
                  "background-size",
                  "color",
                  "border-top-color",
                  "border-right-color",
                  "border-bottom-color",
                  "border-left-color",
                  "border-top-style",
                  "border-right-style",
                  "border-bottom-style",
                  "border-left-style",
                  "border-top-width",
                  "border-right-width",
                  "border-bottom-width",
                  "border-left-width",
                  "border-radius",
                  "font-variant",
                  "text-align",
                  "text-decoration",
                  "text-transform",
                  "text-shadow",
                  "vertical-align",
                  "padding-top",
                  "padding-right",
                  "padding-bottom",
                  "padding-left",
                  "white-space",
                  "word-break",
                  "overflow-wrap",
                  "letter-spacing",
                  "opacity",
                  "box-shadow",
                ];
                const sourceElements = [el, ...Array.from(el.querySelectorAll<HTMLElement>("*"))];
                const printElements = [
                  printContent,
                  ...Array.from(printContent.querySelectorAll<HTMLElement>("*")),
                ];

                sourceElements.forEach((sourceElement, index) => {
                  const targetElement = printElements[index];
                  if (!targetElement) return;
                  const computed = window.getComputedStyle(sourceElement);
                  // Keep typography controlled by the shared preview toolbar;
                  // inline computed font values would override its live settings.
                  visualProperties.forEach((property) => {
                    const value = computed.getPropertyValue(property);
                    if (property === "color")
                      targetElement.style.setProperty(property, "#000000", "important");
                    else if (value) targetElement.style.setProperty(property, value, "important");
                  });
                  targetElement.style.setProperty(
                    "-webkit-print-color-adjust",
                    "exact",
                    "important",
                  );
                  targetElement.style.setProperty("print-color-adjust", "exact", "important");
                });

                // تثبيت لون الصف على خلاياه عند كون خلفية الخلية شفافة؛ هذا يحافظ على
                // ألوان صفوف الأبواب والفصول والبنود والإجماليات في جميع المتصفحات.
                const sourceRows = Array.from(el.querySelectorAll<HTMLTableRowElement>("tr"));
                const printRows = Array.from(
                  printContent.querySelectorAll<HTMLTableRowElement>("tr"),
                );
                sourceRows.forEach((sourceRow, rowIndex) => {
                  const targetRow = printRows[rowIndex];
                  if (!targetRow) return;
                  const rowStyle = window.getComputedStyle(sourceRow);
                  Array.from(sourceRow.cells).forEach((sourceCell, cellIndex) => {
                    const targetCell = targetRow.cells[cellIndex];
                    if (!targetCell) return;
                    const cellStyle = window.getComputedStyle(sourceCell);
                    if (
                      cellStyle.backgroundColor === "rgba(0, 0, 0, 0)" &&
                      cellStyle.backgroundImage === "none"
                    ) {
                      if (rowStyle.backgroundColor !== "rgba(0, 0, 0, 0)") {
                        targetCell.style.setProperty(
                          "background-color",
                          rowStyle.backgroundColor,
                          "important",
                        );
                      }
                      if (rowStyle.backgroundImage !== "none") {
                        targetCell.style.setProperty(
                          "background-image",
                          rowStyle.backgroundImage,
                          "important",
                        );
                      }
                    }
                    targetCell.style.setProperty("color", "#000000", "important");
                    targetCell.style.setProperty(
                      "-webkit-print-color-adjust",
                      "exact",
                      "important",
                    );
                    targetCell.style.setProperty("print-color-adjust", "exact", "important");
                  });
                });

                const printTitleHtml = `
                <section class="expenses-print-title" dir="rtl" aria-label="عنوان تقرير المصروفات">
                  <div class="expenses-print-heading-line">
                    <p class="expenses-print-kicker">التقارير المالية</p>
                    <h1>المصروفات</h1>
                  </div>
                  <div class="expenses-print-details-line">
                    <div class="expenses-print-description">${escapeHtml(expensesViewDescription)}</div>
                    <div class="expenses-print-meta">
                      <span>${escapeHtml(activeSubTab.label)}</span>
                      <span>${escapeHtml(reportDateLabel)}</span>
                    </div>
                  </div>
                </section>
              `;

                const printPageHtml =
                  view === "cover"
                    ? `<main class="print-page expenses-cover-print-page" dir="rtl">${printContent.innerHTML}</main>`
                    : `<div class="print-page">${reportLetterheadHtml()}<div id="expenses-report">${printTitleHtml}${printContent.innerHTML}</div></div>`;

                const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(`المصروفات - ${view} - ${reportDateLabel}`)}</title>
                <style>
                ${reportArabicFontFacesCss}
                @page { size: A4 ${view === "year" ? "landscape" : "portrait"}; margin: 3mm; }
                * { box-sizing: border-box; }
                html, body { margin: 0; padding: 0; }
                body { direction: rtl; background: #f1f5f9; color: #000; font-family: ${reportArabicFontStack}; font-size:16px; font-weight:800; }
                ${EXPENSES_COVER_CSS}
                .expenses-cover-print-page { display:flex; align-items:flex-start; justify-content:center; width:100%; min-height:0; margin:0; padding:0; background:#fff; }
                .expenses-cover-print-page #expenses-view-content { display:block; width:100%; min-width:0; }
                .print-page { min-height: auto; width: 100%; margin: 0; padding: 0; border: 0; background: #fff; }
                .report-letterhead-block { display:block; width:100%; max-width:100%; height:auto !important; min-height:0 !important; max-height:none !important; align-items:stretch; justify-content:center; margin:0 0 1mm !important; padding:0 !important; page-break-before:avoid; page-break-after:avoid; }
    ${runningLetterheadCss}
 .report-letterhead-block { height:auto !important; min-height:0 !important; max-height:none !important; margin:0 0 1mm !important; padding:0 !important; }
 .expenses-print-title { display:block; width:100%; margin:0 auto 3mm; padding:1.5mm 0; border:0; border-bottom:1.5px solid #334b5e; border-radius:0; background:#fff !important; color:#142b3d !important; direction:rtl; text-align:right; page-break-after:avoid; font-family:${reportHeadingFontStack}; }
 .expenses-print-heading-line { display:flex; align-items:baseline; justify-content:flex-start; flex-wrap:wrap; gap:1mm 3mm; padding-bottom:1mm; border-bottom:1px solid #cbd5e1; text-align:right; }
 .expenses-print-kicker { margin:0; color:#475569 !important; font:800 11px/1.4 ${reportArabicFontStack}; }
 .expenses-print-title h1 { margin:0; color:#142b3d !important; font:900 18px/1.4 ${reportHeadingFontStack}; text-align:right; }
 .expenses-print-details-line { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:1mm 3mm; padding-top:1mm; text-align:right; }
 .expenses-print-description { margin:0; color:#334b5e !important; font:800 12px/1.4 ${reportArabicFontStack}; }
 .expenses-print-meta { display:flex; align-items:center; justify-content:flex-start; flex-wrap:wrap; gap:1mm 3mm; color:#475569 !important; font:800 10px/1.4 ${reportArabicFontStack}; }
 .expenses-print-meta span { display:inline-block; padding:0; border:0; border-radius:0; background:#fff !important; color:#475569 !important; white-space:normal; }
 @media (max-width:520px) { .expenses-print-details-line { justify-content:center; text-align:center; } .expenses-print-meta { width:100%; } }
 #expenses-report { width: 100%; }
 #expenses-report > * { margin-bottom: 4mm; }
 #expenses-report .overflow-x-auto, #expenses-report .overflow-auto { overflow: visible !important; }
                #expenses-report .rounded-xl { border-radius: 9px; }
  #expenses-report .border-2 { border-width: 2px; }
                #expenses-report .border-black, #expenses-report .border { border-color: #000 !important; }
                #expenses-report .shadow, #expenses-report .shadow-sm, #expenses-report .shadow-md { box-shadow: none !important; }
                #expenses-report .bg-gradient-to-r { background:linear-gradient(90deg,#123b52,#1f5f7a,#2e6b8a) !important; color:#fff !important; padding:9px !important; text-align:center; }
                #expenses-report .bg-sky-800 { background:#075985 !important; color:#fff !important; padding:8px !important; text-align:center; }
                #expenses-report .bg-sky-700 { background:#0369a1 !important; color:#fff !important; }
                #expenses-report .bg-sky-100 { background:#e0f2fe !important; color:#78350f !important; }
                #expenses-report .bg-sky-50 { background:#f0f9ff !important; }
                #expenses-report .bg-slate-50 { background:#f8fafc !important; }
                #expenses-report .bg-white { background:#fff !important; }
                #expenses-report .bg-slate-200 { background:#e2e8f0 !important; }
                #expenses-report .bg-slate-100 { background:#f1f5f9 !important; }
                #expenses-report .bg-amber-300 { background:#fcd34d !important; color:#78350f !important; }
                #expenses-report .bg-sky-300 { background:#7dd3fc !important; color:#0c4a6e !important; }
                #expenses-report .bg-emerald-200 { background:#a7f3d0 !important; color:#064e3b !important; }
                #expenses-report .bg-emerald-50 { background:#ecfdf5 !important; }
                #expenses-report .bg-emerald-100 { background:#d1fae5 !important; color:#064e3b !important; }
                #expenses-report .bab-1 { background-color:#a7f3d0 !important; color:#064e3b !important; }
                #expenses-report .bab-2 { background-color:#bfdbfe !important; color:#1e3a8a !important; }
                #expenses-report .bab-3 { background-color:#f5d0fe !important; color:#701a75 !important; }
                #expenses-report .bab-4 { background-color:#fed7aa !important; color:#7c2d12 !important; }
                #expenses-report .bab-5 { background-color:#fecdd3 !important; color:#881337 !important; }
                #expenses-report .bab-default { background-color:#d1fae5 !important; color:#064e3b !important; }
                #expenses-report .text-white { color:#fff !important; }
                #expenses-report .text-amber-900 { color:#78350f !important; }
                #expenses-report .text-sky-900 { color:#0c4a6e !important; }
                #expenses-report .text-emerald-900 { color:#064e3b !important; }
                #expenses-report .text-slate-800 { color:#1e293b !important; }
                #expenses-report .text-slate-700 { color:#334155 !important; }
                #expenses-report .text-slate-600 { color:#475569 !important; }
                #expenses-report table { width:100% !important; min-width:0 !important; table-layout:fixed !important; border-collapse:collapse; font-size:14px; }
                #expenses-report th,#expenses-report td { border:1px solid #000 !important; padding:4px 3px !important; text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow:visible !important; overflow-wrap:anywhere !important; word-break:normal !important; line-height:1.3; font-weight:700 !important; }
                #expenses-report thead th { font-size:14px !important; font-weight:900 !important; }
                #expenses-report tbody td { font-size:14px !important; }
                #expenses-report .numeric-cell,#expenses-report .date-cell,#expenses-report input[type="number"],#expenses-report input[type="date"] { min-width:0 !important; white-space:nowrap !important; overflow:visible !important; overflow-wrap:normal !important; word-break:keep-all !important; font-family:Cairo,sans-serif !important; font-size:13px !important; font-variant-numeric:tabular-nums; direction:ltr; }
                #expenses-report input { width: 100% !important; min-width: 0 !important; border: 0; background: transparent; color: #000; font: inherit; text-align: center; }
                #expenses-report .text-white { color: #fff !important; }
                ${EXPENSES_TABLE_CSS}
                #expenses-report table thead th:not(.text-white) { font-family:${reportHeadingFontStack} !important; font-size:var(--print-header-font-size,16px) !important; font-weight:900 !important; color:#000 !important; line-height:var(--print-cell-line-height,1.45) !important; }
                #expenses-report table thead th:not(.text-white) * { font-family:inherit !important; font-size:inherit !important; font-weight:900 !important; color:inherit !important; }
                #expenses-report table tbody td:not(.text-white) { font-family:${reportArabicFontStack} !important; font-size:var(--print-cell-font-size,16px) !important; font-weight:800 !important; color:#000 !important; line-height:var(--print-cell-line-height,1.45) !important; }
                #expenses-report table tbody td:not(.text-white) * { font-family:inherit !important; font-size:inherit !important; font-weight:800 !important; color:inherit !important; }
                #expenses-report table th.text-white,#expenses-report table td.text-white,#expenses-report table th.text-white * ,#expenses-report table td.text-white * { color:#fff !important; }
                #expenses-report table input { font-family:${reportArabicFontStack} !important; font-weight:800 !important; }
                #expenses-report *, .expenses-print-title * { color:#000000 !important; }
                #expenses-report .expenses-fit-table { width:100% !important; min-width:0 !important; table-layout:fixed !important; }
                #expenses-report .expenses-fit-table th,#expenses-report .expenses-fit-table td { padding:4px 2px !important; font-size:14px !important; }
                #expenses-report .expenses-main-table col.expense-name { width:31%; }
                #expenses-report .expenses-main-table col.expense-code { width:5%; }
                #expenses-report .expenses-main-table col.expense-value { width:8.166%; }
                #expenses-report .expenses-summary-table col.summary-name { width:30%; }
                #expenses-report .expenses-summary-table col.summary-value { width:11.666%; }
                #expenses-report .expenses-month-table col.month-name { width:26%; }
                #expenses-report .expenses-month-table col.month-value { width:5%; }
                #expenses-report .expenses-month-table col.month-total { width:14%; }
                #expenses-report .expenses-year-table { width:100% !important; min-width:0 !important; }
                #expenses-report .expenses-year-table .numeric-cell { font-size:10px !important; }
                @media print {
                  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                  body { background: #fff; }
                  .print-page { min-height: auto; width: 100%;min-width:auto; padding: 0; border: 0; }
                  #expenses-report { page-break-before: avoid; }
                  #expenses-report table { page-break-inside: auto; }
                  #expenses-report thead { display: table-header-group; }
                  #expenses-report tr { page-break-inside: avoid; }
                  #expenses-report th, #expenses-report td { white-space: normal !important; }
                  #expenses-report .numeric-cell, #expenses-report .date-cell { white-space: nowrap !important; }
                }
                </style></head><body>${printPageHtml}
                </body></html>`;
                const parsed = new DOMParser().parseFromString(html, "text/html");
                parsed.querySelectorAll("script").forEach((script) => script.remove());
                const opened = openBrowserPrintPreview({
                  preopenedWindow,
                  title: `المصروفات — ${activeSubTab.label} — العام المالي ${year}م`,
                  reportDateLabel,
                  tableHtml: parsed.body.innerHTML,
                  contentCss: Array.from(parsed.querySelectorAll("style"))
                    .map((style) => style.textContent || "")
                    .join("\n"),
                  defaultOrientation: view === "year" ? "landscape" : "portrait",
                  defaultPageSize: "A4",
                  defaultMarginMm: 3,
                });
                if (!opened) toast.error("تم منع فتح نافذة الطباعة، يرجى السماح بالنوافذ المنبثقة");
              }}
              className="flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-extrabold text-sky-900 shadow-sm transition-colors hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 sm:flex-none"
            >
              🖨️ طباعة
            </button>
            <button
              type="button"
              id="expenses-excel-action"
              onClick={async () => {
                const el = document.getElementById("expenses-view-content");
                if (!el) return;
                const tables = Array.from(el.querySelectorAll("table")) as HTMLTableElement[];
                if (!tables.length) {
                  toast.error("لا يوجد جدول للتصدير");
                  return;
                }

                try {
                  const workbook = await createExcelWorkbook();
                  const imageId = await loadReportLetterhead(workbook);
                  const tableMatrices = tables.map(htmlTableToMatrix);
                  const totalColumns = Math.max(
                    1,
                    ...tableMatrices.map((matrix) => matrix[0]?.length || 1),
                  );
                  const worksheet = workbook.addWorksheet("المصروفات", {
                    views: [{ rightToLeft: true }],
                  });
                  const dataStartRow = addReportHeader(
                    workbook,
                    worksheet,
                    {
                      title: `المصروفات - ${view} - ${year}م`,
                      reportDateLabel,
                      recordCount: tableMatrices.reduce(
                        (count, matrix) => count + Math.max(0, matrix.length - 2),
                        0,
                      ),
                      totalColumns,
                      palette: getExcelPalette("المصروفات"),
                    },
                    imageId,
                  );

                  let nextRow = dataStartRow;
                  let firstHeaderRow = dataStartRow;
                  const styledTableRanges: Array<{ table: HTMLTableElement; startRow: number }> =
                    [];
                  tableMatrices.forEach((matrix, tableIndex) => {
                    if (tableIndex > 0) nextRow += 1;
                    const sectionRow = worksheet.getRow(nextRow);
                    sectionRow.getCell(1).value =
                      tableIndex === 0
                        ? `تفاصيل تقرير ${view}`
                        : "ملخص إجمالي الاستخدامات حسب الأبواب";
                    worksheet.mergeCells(nextRow, 1, nextRow, totalColumns);
                    sectionRow.height = 22;
                    sectionRow.getCell(1).font = {
                      name: "cairo",
                      size: 16,
                      bold: true,
                      color: { argb: "FF000000" },
                    };
                    sectionRow.getCell(1).alignment = {
                      horizontal: "center",
                      vertical: "middle",
                      wrapText: true,
                      shrinkToFit: true,
                    };
                    sectionRow.getCell(1).border = {
                      top: { style: "thin", color: { argb: "FF000000" } },
                      left: { style: "thin", color: { argb: "FF000000" } },
                      bottom: { style: "thin", color: { argb: "FF000000" } },
                      right: { style: "thin", color: { argb: "FF000000" } },
                    };
                    sectionRow.getCell(1).fill = {
                      type: "pattern",
                      pattern: "solid",
                      fgColor: { argb: "FFE7E2D8" },
                    };

                    const headerRow = nextRow + 1;
                    if (tableIndex === 0) firstHeaderRow = headerRow;
                    appendRows(worksheet, matrix, headerRow);
                    styledTableRanges.push({ table: tables[tableIndex], startRow: headerRow });
                    nextRow = headerRow + matrix.length;
                  });

                  formatWorksheet(worksheet, {
                    headerRow: firstHeaderRow,
                    palette: getExcelPalette("المصروفات"),
                    maxColumnWidth: 32,
                  });
                  styledTableRanges.forEach(({ table, startRow }) =>
                    applyHtmlTableStylesToWorksheet(worksheet, table, startRow),
                  );
                  await downloadWorkbook(workbook, `المصروفات-${view}-${year}-${reportDate}.xlsx`);
                  toast.success("تم التصدير");
                } catch (error) {
                  console.error("Expenses Excel export error:", error);
                  toast.error("تعذّر تصدير ملف Excel");
                }
              }}
              className="flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-2 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:flex-none"
            >
              📊 Excel
            </button>
            <button
              type="button"
              id="expenses-clear-action"
              onClick={() => {
                if (!confirm("هل أنت متأكد من مسح جميع بيانات المصروفات؟")) return;
                setStore({});
                localStorage.removeItem(STORAGE_KEY);
                toast.success("تم مسح البيانات");
              }}
              className="flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-extrabold text-rose-800 shadow-sm transition-colors hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 sm:flex-none"
            >
              🗑️ مسح
            </button>
          </div>
        </div>
      </div>

      {/* محتوى التبويب */}
      <div id="expenses-view-content">
        {view === "cover" && renderCover()}
        {view.startsWith("m") && view.length <= 3 && renderMonth(Number(view.slice(1)))}
        {view.startsWith("p") && renderQuarter(Number(view.slice(1)) - 1)}
        {view === "final" && renderFinal()}
        {view === "year" && renderYear()}
      </div>

      {/* مفتاح الألوان */}
      <div
        className="flex flex-wrap gap-3 justify-center text-[10px] bg-slate-50 p-2 rounded-lg border border-slate-200"
        dir="rtl"
      >
        <span className="flex items-center gap-1">
          <span className={`inline-block w-4 h-4 rounded ${CUR_C} border border-black`}></span>{" "}
          الشهر / المدة الجارية
        </span>
        <span className="flex items-center gap-1">
          <span className={`inline-block w-4 h-4 rounded ${PREV_C} border border-black`}></span>{" "}
          الأشهر / المدد السابقة
        </span>
        <span className="flex items-center gap-1">
          <span className={`inline-block w-4 h-4 rounded ${TOT_C} border border-black`}></span>{" "}
          الجملة
        </span>
        <span className="text-slate-400">|</span>
        <span className="text-slate-500">
          الصفوف البيضاء (النوع) قابلة للإدخال — الباقي يُحسب تلقائياً
        </span>
      </div>
    </div>
  );
}
