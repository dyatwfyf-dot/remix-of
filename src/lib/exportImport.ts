import type * as XLSXTypes from "xlsx";
import type { Account, Hafiza, Installment, Journal } from "./store";
import { INSTALLMENT_MONTHS } from "./installmentMonths";
import monthlySchema from "@/data/monthlyStatement.json";
import revenueSchema from "@/data/revenueTemplate.json";
import {
  getPeriodRange,
  getReportMovementLabel,
  getReportPeriodLabel,
  type ReportPeriodSelection,
} from "./reportPeriods";
import {
  TEMPLATE,
  DEBIT_FIRST,
  DEBIT_LAST,
  CREDIT_FIRST,
  CREDIT_LAST,
  DEBIT_TOTAL_COL,
  CREDIT_TOTAL_COL,
  colLetterToIndex,
  findColByName,
} from "./journalTemplate";
// UI/export dependencies must not execute when this module is read by a worker.
async function loadExcelExportTools() {
  const [tools, date] = await Promise.all([import("./excelExport"), import("./reportDate")]);
  return { ...tools, formatReportDate: date.formatReportDate };
}

const JOURNAL_SHEET_NAME = "المجلس الطبي يومية";

export const MONTHLY_NAMES = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

type StatementGroup = { title: string; accounts: string[] };
const STATEMENT_GROUPS = (monthlySchema as { groups: StatementGroup[] }).groups;
const STATEMENT_TITLE = (monthlySchema as { title: string }).title;
const STATEMENT_OFFICE = (monthlySchema as { office: string }).office;
const STATEMENT_GOV = (monthlySchema as { governorate: string }).governorate;

type RevType = { no: number; title: string };
type RevItem = { no: number; title: string; types: RevType[] };
type RevSection = { no: number; title: string; items: RevItem[] };
type RevChapter = { no: number; title: string; longTitle?: string; sections: RevSection[] };
const REV = revenueSchema as { title: string; office: string; chapters: RevChapter[] };

/**
 * دالة مساعدة لتحويل أي قيمة إلى رقم صحيح أو عشري بأمان
 */
export const parseNumericValue = (v: unknown): number => {
  if (v === "" || v == null) return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const raw = String(v).trim();
  if (!raw) return 0;
  const negative = /^\(.*\)$/.test(raw);
  const normalized = raw
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٬,]/g, "")
    .replace(/٫/g, ".")
    .replace(/[\s\u00A0]/g, "")
    .replace(/[^0-9.+-]/g, "");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return negative ? -Math.abs(parsed) : parsed;
};

export function normName(s: string) {
  return (s || "").replace(/\s+/g, " ").trim();
}

function parseJournalDateForReport(
  value: string | number | undefined,
): { year: number; month: number } | null {
  if (value == null || value === "") return null;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 30000 && numeric < 60000) {
    const date = new Date((numeric - 25569) * 86400 * 1000);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
  }
  const text = String(value).trim();
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]) };
  const european = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (european) return { year: Number(european[3]), month: Number(european[2]) };
  const date = new Date(text);
  return Number.isNaN(date.getTime())
    ? null
    : { year: date.getFullYear(), month: date.getMonth() + 1 };
}

/**
 * دالة تطبيع النصوص العربية لتسهيل مطابقة العناوين
 */
export const normHeader = (s: unknown): string => {
  const str = String(s ?? "");
  return str
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/[\u0649\u064A]/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/[()[\]./\\،,:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

export const normForMatch = (s: string) => {
  if (!s) return "";
  return s
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/[\u0649\u064A]/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u062D\s*\/\s*/g, "\u062D\u0633\u0627\u0628 ")
    .replace(/[()[\]./\\،,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const STOP_WORDS_FOR_MATCH = new Set(["حساب", "حسابات", "ح"]);

export const tokensForMatch = (s: string) =>
  normForMatch(s)
    .split(" ")
    .filter((w) => w && !STOP_WORDS_FOR_MATCH.has(w));

const ALL_STATEMENT_ACCOUNTS = STATEMENT_GROUPS.flatMap((g) => g.accounts);
const ALL_STATEMENT_NORM = ALL_STATEMENT_ACCOUNTS.map((a) => ({
  name: a,
  norm: normForMatch(a),
  toks: tokensForMatch(a),
}));

export const CHAPTER_TO_STATEMENT_ACCOUNT: Record<string, string> = {
  [normForMatch("الباب الاول")]: "الاستخدامات",
  [normForMatch("الباب الأول")]: "الاستخدامات",
  [normForMatch("باب اول")]: "الاستخدامات",
  [normForMatch("باب أول")]: "الاستخدامات",
  [normForMatch("الباب 1")]: "الاستخدامات",
  [normForMatch("باب 1")]: "الاستخدامات",
  [normForMatch("الباب الاول (الأجور والمرتبات)")]: "الاستخدامات",
  [normForMatch("الباب الأول (الأجور والمرتبات)")]: "الاستخدامات",
  [normForMatch("الأجور والمرتبات")]: "الاستخدامات",
  [normForMatch("الاجور والمرتبات")]: "الاستخدامات",
  [normForMatch("نفقات الباب الاول")]: "الاستخدامات",
  [normForMatch("نفقات الباب الأول")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الاول")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الأول")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الاول")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الأول")]: "الاستخدامات",

  [normForMatch("الباب الثاني")]: "الاستخدامات",
  [normForMatch("باب ثاني")]: "الاستخدامات",
  [normForMatch("الباب 2")]: "الاستخدامات",
  [normForMatch("باب 2")]: "الاستخدامات",
  [normForMatch("الباب الثاني (النفقات التشغيلية)")]: "الاستخدامات",
  [normForMatch("النفقات التشغيلية")]: "الاستخدامات",
  [normForMatch("نفقات تشغيلية")]: "الاستخدامات",
  [normForMatch("نفقات الباب الثاني")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الثاني")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الثاني")]: "الاستخدامات",

  [normForMatch("الباب الاول والباب الثاني")]: "الاستخدامات",
  [normForMatch("الباب الأول والباب الثاني")]: "الاستخدامات",
  [normForMatch("الباب الاول والثاني")]: "الاستخدامات",
  [normForMatch("الباب الأول والثاني")]: "الاستخدامات",

  [normForMatch("الباب الثالث")]: "الموارد",
  [normForMatch("باب ثالث")]: "الموارد",
  [normForMatch("الباب 3")]: "الموارد",
  [normForMatch("باب 3")]: "الموارد",
  [normForMatch("الباب الثالث (الدعم والموارد)")]: "الموارد",
  [normForMatch("الدعم والموارد")]: "الموارد",
  [normForMatch("دعم وموارد")]: "الموارد",
  [normForMatch("الموارد")]: "الموارد",
  [normForMatch("موارد الباب الثالث")]: "الموارد",

  [normForMatch("الباب الرابع")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("باب رابع")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("الباب 4")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("باب 4")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("الباب الرابع (اكتساب الأصول غير المالية)")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("اكتساب الأصول غير المالية")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("اكتساب الاصول غير الماليه")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("شراء أصول")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("شراء اصول")]: "حساب اكتساب الأصول غير المالية",

  [normForMatch("ح/ النقدية")]: "حساب النقدية",
  [normForMatch("ح/ النقدية للصندوق")]: "حساب النقدية",
  [normForMatch("النقدية")]: "حساب النقدية",
  [normForMatch("البنك موارد")]: "حساب البنك موارد",
  [normForMatch("بنك موارد")]: "حساب البنك موارد",
  [normForMatch("البنك موارد محلية")]: "حساب البنك موارد محلية",
  [normForMatch("بنك موارد محلية")]: "حساب البنك موارد محلية",
  [normForMatch("البنك استخدامات")]: "حساب البنك استخدامات",
  [normForMatch("بنك استخدامات")]: "حساب البنك استخدامات",
  [normForMatch("حساب البنك اكتساب اصول غير مالية")]: "حساب البنك اكتساب أصول غير مالية محلية",
  [normForMatch("حساب النفقات المقدمة عن سلع وخدمات")]:
    "حساب النفقات المقدمة عن سلع وخدمات وممتلكات",
  [normForMatch("حساب دائنون التزمات قائمة")]: "حساب دائنون التزامات قائمة",
};

export function matchStatementAccount(raw: string): string | null {
  if (!raw) return null;
  const n = normForMatch(raw);
  if (!n) return null;

  const chapterMatch = CHAPTER_TO_STATEMENT_ACCOUNT[n];
  if (chapterMatch) return chapterMatch;

  const exact = ALL_STATEMENT_NORM.find((a) => a.norm === n);
  if (exact) return exact.name;

  // لا نستخدم أول نتيجة جزئية؛ فقد تتشابه أسماء حسابات متعددة (مثل حسابات البنك).
  const partialMatches = ALL_STATEMENT_NORM.filter((a) => n.includes(a.norm));
  if (partialMatches.length) {
    const longestLength = Math.max(...partialMatches.map((a) => a.norm.length));
    const longest = partialMatches.filter((a) => a.norm.length === longestLength);
    if (longest.length === 1) return longest[0].name;
  }

  // المطابقة التقريبية لا تعتمد إلا إذا كانت النتيجة فريدة ومرتفعة الثقة.
  const rawToks = tokensForMatch(raw);
  if (!rawToks.length) return null;
  const scored = ALL_STATEMENT_NORM.filter((a) => a.toks.length > 0)
    .map((a) => {
      const common = a.toks.filter((t) => rawToks.includes(t)).length;
      return { name: a.name, score: common / Math.max(a.toks.length, rawToks.length) };
    })
    .filter((a) => a.score >= 0.85)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[0].score === scored[1].score) return null;
  return scored[0].name;
}

function buildJournalSheet(journal: Journal[], XLSX: typeof XLSXTypes): XLSXTypes.WorkSheet {
  const ws: XLSXTypes.WorkSheet = {};

  for (const [letter, val] of Object.entries(TEMPLATE.top1)) {
    ws[`${letter}1`] = { v: val, t: typeof val === "number" ? "n" : "s" };
  }
  for (const [letter, val] of Object.entries(TEMPLATE.top2)) {
    ws[`${letter}2`] = { v: val, t: typeof val === "number" ? "n" : "s" };
  }
  for (const c of TEMPLATE.cols) {
    if (c.section != null) ws[`${c.col}3`] = { v: c.section, t: "s" };
    if (c.name != null) ws[`${c.col}4`] = { v: c.name, t: "s" };
  }

  const monthsArabic = [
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
  const sorted = [...journal].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const grouped = new Map<string, Journal[]>();
  for (const j of sorted) {
    const key = (j.date || "0000-00").slice(0, 7);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(j);
  }

  let row = 5;
  const merges: XLSXTypes.Range[] = TEMPLATE.merges.map((m) => XLSX.utils.decode_range(m));

  const firstDebitColLetter = XLSX.utils.encode_col(DEBIT_FIRST - 1);
  const lastDebitColLetter = XLSX.utils.encode_col(DEBIT_LAST - 1);
  const firstCreditColLetter = XLSX.utils.encode_col(CREDIT_FIRST - 1);
  const lastCreditColLetter = XLSX.utils.encode_col(CREDIT_LAST - 1);

  for (const [ymKey, items] of grouped) {
    let label = ymKey;
    const parts = ymKey.split("-");
    if (parts.length === 2) {
      const m = parseInt(parts[1], 10);
      const y = parts[0];
      if (m >= 1 && m <= 12) label = `${monthsArabic[m - 1]}  ${y}`;
    }
    ws[`A${row}`] = { v: label, t: "s" };
    merges.push({ s: { r: row - 1, c: 0 }, e: { r: row - 1, c: 3 } });
    row++;

    for (const j of items) {
      if (j.formNo) ws[`A${row}`] = { v: j.formNo, t: "s" };
      if (j.settlement) ws[`B${row}`] = { v: j.settlement, t: "s" };
      if (j.date) ws[`C${row}`] = { v: j.date, t: "s" };
      if (j.description) ws[`D${row}`] = { v: j.description, t: "s" };

      const debitCol =
        j.debitCol || (j.debitAccount ? findColByName(j.debitAccount, "debit") : null);
      const creditCol =
        j.creditCol || (j.creditAccount ? findColByName(j.creditAccount, "credit") : null);
      if (debitCol && j.debit) ws[`${debitCol}${row}`] = { v: j.debit, t: "n" };
      if (creditCol && j.credit) ws[`${creditCol}${row}`] = { v: j.credit, t: "n" };

      ws[`${DEBIT_TOTAL_COL}${row}`] = {
        f: `SUM(${firstDebitColLetter}${row}:${lastDebitColLetter}${row})`,
        v: j.debit || 0,
        t: "n",
      };
      ws[`${CREDIT_TOTAL_COL}${row}`] = {
        f: `SUM(${firstCreditColLetter}${row}:${lastCreditColLetter}${row})`,
        v: j.credit || 0,
        t: "n",
      };
      row++;
    }
  }

  const lastCol = 101;
  const lastRow = Math.max(row - 1, 5);
  ws["!ref"] = `A1:${XLSX.utils.encode_col(lastCol - 1)}${lastRow}`;

  const cols: XLSXTypes.ColInfo[] = [];
  for (let i = 1; i <= lastCol; i++) {
    const letter = XLSX.utils.encode_col(i - 1);
    const w = TEMPLATE.widths[letter];
    cols.push({ wch: w || 12 });
  }
  ws["!cols"] = cols;
  ws["!merges"] = merges;
  return ws;
}

export async function exportToExcel(
  data: {
    hafiza: Hafiza[];
    accounts: Account[];
    journal: Journal[];
    installments?: Installment[];
    openingBalance: number;
  },
  reportDate?: string,
) {
  const XLSX = await import("xlsx");
  const {
    appendXlsxSheet,
    createExcelWorkbook,
    downloadWorkbook,
    getExcelPalette,
    loadReportLetterhead,
    formatReportDate,
  } = await loadExcelExportTools();
  const dateValue = reportDate || new Date().toISOString().slice(0, 10);
  const reportDateLabel = formatReportDate(dateValue);
  const sourceSheets: {
    name: string;
    source: XLSXTypes.WorkSheet;
    title: string;
    count: number;
  }[] = [];

  const hafizaRows = data.hafiza.map((h, i) => ({
    م: i + 1,
    الاسم: h.name,
    الدفعة: h.batch,
    التخصص: h.specialty,
    التاريخ: h.date,
    "رقم الحافظة": h.hafizaNo,
    البيان: h.description,
    "مبلغ الحافظة": h.hafizaAmount,
    "تاريخ التوريد": h.notifyDate || "",
    "رقم الاشعار": h.notifyNo || "",
    "مبلغ التوريد": h.notifyAmount || "",
  }));
  sourceSheets.push({
    name: "الحوافظ",
    source: XLSX.utils.json_to_sheet(hafizaRows),
    title: "حوافظ التوريد",
    count: data.hafiza.length,
  });

  let bal = data.openingBalance;
  const accRows: Record<string, string | number>[] = [
    { م: 1, البيان: "رصيد افتتاحي", الإيرادات: data.openingBalance, الرصيد: data.openingBalance },
  ];
  data.accounts.forEach((a, i) => {
    bal = bal + (a.income || 0) - (a.expense || 0);
    accRows.push({
      م: i + 2,
      التاريخ: a.date,
      "رقم الحافظة": a.hafizaNo,
      "رقم الاشعار": a.notifyNo,
      "تاريخ التوريد": a.notifyDate,
      "رقم الشيك": a.checkNo,
      تاريخه: a.checkDate,
      البيان: a.description,
      التخصص: a.specialty,
      الاسم: a.name,
      "مبلغ الحافظة": a.hafizaAmount,
      الإيرادات: a.income || 0,
      المصروفات: a.expense || 0,
      الرصيد: bal,
    });
  });
  sourceSheets.push({
    name: "الحساب",
    source: XLSX.utils.json_to_sheet(accRows),
    title: "الحساب الجاري",
    count: data.accounts.length,
  });
  sourceSheets.push({
    name: JOURNAL_SHEET_NAME,
    source: buildJournalSheet(data.journal, XLSX),
    title: "قيود اليومية",
    count: data.journal.length,
  });

  if (data.installments && data.installments.length) {
    const instRows = data.installments.map((i, idx) => {
      const row: Record<string, string | number> = {
        م: idx + 1,
        الاسم: i.name,
        الدفعة: i.batch,
        التخصص: i.specialty,
        "رسوم الدراسة": i.fees,
        "المتبقي من 2025": i.prevDue,
      };
      INSTALLMENT_MONTHS.forEach((m) => (row[m] = i.payments[m] || 0));
      row["إجمالي المدفوع"] = i.totalPaid;
      row["المتبقي"] = i.remaining;
      row["الملاحظات"] = i.notes;
      row["الجوال"] = i.phone;
      return row;
    });
    sourceSheets.push({
      name: "الأقساط",
      source: XLSX.utils.json_to_sheet(instRows),
      title: "الأقساط",
      count: data.installments.length,
    });
  }

  const workbook = await createExcelWorkbook();
  const imageId = await loadReportLetterhead(workbook);
  for (const item of sourceSheets) {
    const sourceRange = XLSX.utils.decode_range(item.source["!ref"] || "A1");
    appendXlsxSheet(
      workbook,
      item.source,
      item.name,
      {
        title: item.title,
        reportDateLabel,
        recordCount: item.count,
        totalColumns: sourceRange.e.c - sourceRange.s.c + 1,
        palette: getExcelPalette(item.title),
      },
      imageId,
    );
  }
  await downloadWorkbook(workbook, `قيود_اليومية_${dateValue}.xlsx`);
}

export type ImportKind = "hafiza" | "account" | "journal" | "installments" | "revenue" | "monthly";

export type JournalImportMode = "legacy" | "adaptive";

export async function importFromExcel(
  source: File | ArrayBuffer,
  only?: ImportKind,
  _fileName?: string,
  options: { journalMode?: JournalImportMode } = {},
) {
  const useLegacyJournalImport = only === "journal" && options.journalMode === "legacy";
  const XLSX = await import("xlsx");
  const buf = source instanceof ArrayBuffer ? source : await source.arrayBuffer();
  if (!buf.byteLength) throw new Error("الملف فارغ أو تعذر قراءة محتواه.");
  const wb = XLSX.read(new Uint8Array(buf), {
    type: "array",
    cellStyles: false,
    cellHTML: false,
    dense: true,
  });

  const result: {
    hafiza: Hafiza[];
    accounts: Account[];
    journal: Journal[];
    installments: Installment[];
    revenue: Record<string, number>;
  } = {
    hafiza: [],
    accounts: [],
    journal: [],
    installments: [],
    revenue: {},
  };
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const toDate = (v: unknown): string => {
    if (!v) return "";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === "number") {
      const d = XLSX.SSF.parse_date_code(v);
      if (d) return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
    }
    const s = String(v).trim();
    const iso = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (iso) {
      return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
    }
    const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    }
    return s;
  };
  const norm = (s: unknown) =>
    String(s ?? "")
      .replace(/\s+/g, " ")
      .trim();
  const canonicalColumn = (value: unknown) => {
    const key = normHeader(value).toLowerCase();
    const aliases: Record<string, string> = {
      [normHeader("اسم المتدرب")]: normHeader("الاسم"),
      [normHeader("اسم الطالب")]: normHeader("الاسم"),
      [normHeader("student name")]: normHeader("الاسم"),
      [normHeader("trainee name")]: normHeader("الاسم"),
      [normHeader("name")]: normHeader("الاسم"),
      [normHeader("batch number")]: normHeader("الدفعة"),
      [normHeader("batch")]: normHeader("الدفعة"),
      [normHeader("specialty")]: normHeader("التخصص"),
      [normHeader("specialization")]: normHeader("التخصص"),
      [normHeader("date")]: normHeader("التاريخ"),
      [normHeader("transaction date")]: normHeader("التاريخ"),
      [normHeader("receipt number")]: normHeader("رقم الحافظة"),
      [normHeader("hafiza number")]: normHeader("رقم الحافظة"),
      [normHeader("supply receipt number")]: normHeader("رقم الحافظة"),
      [normHeader("receipt amount")]: normHeader("مبلغ الحافظة"),
      [normHeader("hafiza amount")]: normHeader("مبلغ الحافظة"),
      [normHeader("supply date")]: normHeader("تاريخ التوريد"),
      [normHeader("deposit date")]: normHeader("تاريخ التوريد"),
      [normHeader("notification date")]: normHeader("تاريخ التوريد"),
      [normHeader("notification number")]: normHeader("رقم الاشعار"),
      [normHeader("notice number")]: normHeader("رقم الاشعار"),
      [normHeader("supply amount")]: normHeader("مبلغ التوريد"),
      [normHeader("deposit amount")]: normHeader("مبلغ التوريد"),
      [normHeader("notification amount")]: normHeader("مبلغ التوريد"),
      [normHeader("check number")]: normHeader("رقم الشيك"),
      [normHeader("check no")]: normHeader("رقم الشيك"),
      [normHeader("check date")]: normHeader("تاريخ الشيك"),
      [normHeader("balance")]: normHeader("الرصيد"),
      [normHeader("description")]: normHeader("البيان"),
      [normHeader("statement")]: normHeader("البيان"),
      [normHeader("بيان")]: normHeader("البيان"),
      [normHeader("الوصف")]: normHeader("البيان"),
      [normHeader("وصف")]: normHeader("البيان"),
      [normHeader("الشرح")]: normHeader("البيان"),
      [normHeader("شرح")]: normHeader("البيان"),
      [normHeader("تفاصيل")]: normHeader("البيان"),
      [normHeader("الحركة")]: normHeader("البيان"),
      [normHeader("العملية")]: normHeader("البيان"),
      [normHeader("ملاحظات")]: normHeader("البيان"),
      [normHeader("debit")]: normHeader("مدين"),
      [normHeader("مبلغ مدين")]: normHeader("مدين"),
      [normHeader("debit amount")]: normHeader("مدين"),
      [normHeader("credit")]: normHeader("دائن"),
      [normHeader("مبلغ دائن")]: normHeader("دائن"),
      [normHeader("credit amount")]: normHeader("دائن"),
      [normHeader("income")]: normHeader("الإيرادات"),
      [normHeader("revenue")]: normHeader("الإيرادات"),
      [normHeader("إيراد")]: normHeader("الإيرادات"),
      [normHeader("إيداع")]: normHeader("الإيرادات"),
      [normHeader("إيداعات")]: normHeader("الإيرادات"),
      [normHeader("دائن")]: normHeader("الإيرادات"),
      [normHeader("وارد")]: normHeader("الإيرادات"),
      [normHeader("مقبوضات")]: normHeader("الإيرادات"),
      [normHeader("له")]: normHeader("الإيرادات"),
      [normHeader("مبالغ دائنة")]: normHeader("الإيرادات"),
      [normHeader("expenses")]: normHeader("المصروفات"),
      [normHeader("expense")]: normHeader("المصروفات"),
      [normHeader("expenditure")]: normHeader("المصروفات"),
      [normHeader("النفقات")]: normHeader("المصروفات"),
      [normHeader("مصروف")]: normHeader("المصروفات"),
      [normHeader("سحب")]: normHeader("المصروفات"),
      [normHeader("مسحوبات")]: normHeader("المصروفات"),
      [normHeader("مدين")]: normHeader("المصروفات"),
      [normHeader("منصرف")]: normHeader("المصروفات"),
      [normHeader("مدفوعات")]: normHeader("المصروفات"),
      [normHeader("منه")]: normHeader("المصروفات"),
      [normHeader("رقم الحافظه")]: normHeader("رقم الحافظة"),
      [normHeader("الحافظة")]: normHeader("رقم الحافظة"),
      [normHeader("حافظه")]: normHeader("رقم الحافظة"),
      [normHeader("رقم السند")]: normHeader("رقم الحافظة"),
      [normHeader("رقم التوريد")]: normHeader("رقم الحافظة"),
      [normHeader("رقم الإشعار")]: normHeader("رقم الحافظة"),
      [normHeader("إيصال")]: normHeader("رقم الحافظة"),
      [normHeader("رقم الإيصال")]: normHeader("رقم الحافظة"),
      [normHeader("مبلغ الحافظه")]: normHeader("مبلغ الحافظة"),
      [normHeader("القيمة")]: normHeader("مبلغ الحافظة"),
      [normHeader("المبلغ المودع")]: normHeader("مبلغ الحافظة"),
      [normHeader("المبلغ")]: normHeader("مبلغ الحافظة"),
      [normHeader("توريد")]: normHeader("مبلغ التوريد"),
    };
    const alias = Object.entries(aliases).find(
      ([candidate]) => candidate.toLowerCase() === key,
    )?.[1];
    return alias || key;
  };

  const cellStr = (v: unknown): string => {
    if (v == null || v === "") return "";
    return String(v).trim();
  };

  const journalHeaderText = (value: unknown) => normHeader(value).toLowerCase();
  const matchesJournalLabel = (value: unknown, aliases: string[]) => {
    const header = journalHeaderText(value);
    return aliases.some((alias) => {
      const normalized = journalHeaderText(alias);
      return header === normalized || header.startsWith(`${normalized} `);
    });
  };
  const isJournalDescriptionHeader = (value: unknown) =>
    matchesJournalLabel(value, [
      "البيان",
      "بيان",
      "شرح القيد",
      "بيان القيد",
      "شرح",
      "وصف القيد",
      "الوصف",
      "وصف الحركة",
      "التفاصيل",
      "تفاصيل",
      "ملاحظة",
      "ملاحظات",
      "الشرح",
      "اسم الحساب",
      "الحساب",
      "اسم الطرف",
      "الطرف",
      "description",
      "narration",
      "narrative",
      "memo",
      "details",
      "account",
      "account name",
      "party",
    ]);
  const isJournalDateHeader = (value: unknown) =>
    matchesJournalLabel(value, [
      "التاريخ",
      "تاريخ",
      "تاريخ السند",
      "تاريخ القيد",
      "التاريخ الميلادي",
      "تاريخ العملية",
      "تاريخ الحركة",
      "اليوم",
      "تاريخه",
      "date",
      "doc date",
      "posting date",
      "transaction date",
    ]);
  const isJournalDebitAmountHeader = (value: unknown) => {
    const header = journalHeaderText(value);
    return (
      [
        "مدين",
        "المبلغ المدين",
        "مبلغ مدين",
        "مبالغ مدينة",
        "منه",
        "debit",
        "debit amount",
        "dr",
      ].some((alias) => header === journalHeaderText(alias)) ||
      header.startsWith("مدين ريال") ||
      header.startsWith("مبلغ مدين ") ||
      header.startsWith("المبلغ المدين ") ||
      header.startsWith("مبالغ مدينة ") ||
      header.startsWith("debit amount ")
    );
  };
  const isJournalCreditAmountHeader = (value: unknown) => {
    const header = journalHeaderText(value);
    return (
      [
        "دائن",
        "المبلغ الدائن",
        "مبلغ دائن",
        "مبالغ دائنة",
        "له",
        "credit",
        "credit amount",
        "cr",
      ].some((alias) => header === journalHeaderText(alias)) ||
      header.startsWith("دائن ريال") ||
      header.startsWith("مبلغ دائن ") ||
      header.startsWith("المبلغ الدائن ") ||
      header.startsWith("مبالغ دائنة ") ||
      header.startsWith("credit amount ")
    );
  };
  const isJournalUnifiedAmountHeader = (value: unknown) =>
    matchesJournalLabel(value, ["المبلغ", "القيمة", "amount", "transaction amount", "value"]);
  const isJournalAccountHeader = (value: unknown) =>
    matchesJournalLabel(value, [
      "اسم الحساب",
      "الحساب",
      "اسم الطرف",
      "الطرف",
      "account",
      "account name",
      "party",
    ]);
  const isJournalTableHeaderRow = (row: unknown[]) => {
    const headers = row || [];
    const hasAmount =
      headers.some(isJournalDebitAmountHeader) ||
      headers.some(isJournalCreditAmountHeader) ||
      headers.some(isJournalUnifiedAmountHeader);
    const hasNarrativeOrAccount =
      headers.some(isJournalDescriptionHeader) || headers.some(isJournalAccountHeader);
    return hasNarrativeOrAccount && hasAmount;
  };
  const mergeJournalHeaderRows = (first: unknown[] = [], second: unknown[] = []) =>
    Array.from({ length: Math.max(first.length, second.length) }, (_, index) => {
      const upper = cellStr(first[index]);
      const lower = cellStr(second[index]);
      return upper && lower && upper !== lower ? `${upper} ${lower}` : lower || upper;
    });
  const findJournalHeaderRow = (matrix: unknown[][]): number => {
    // فضّل الترويسات التي تتضمن التاريخ، مع قبول الترويسات التي لا تتضمنه.
    for (let index = 0; index < matrix.length; index++) {
      const row = matrix[index] || [];
      if (isJournalTableHeaderRow(row) && row.some(isJournalDateHeader)) return index;
      if (index + 1 < matrix.length) {
        const merged = mergeJournalHeaderRows(row, matrix[index + 1] || []);
        if (isJournalTableHeaderRow(merged) && merged.some(isJournalDateHeader)) return index;
      }
    }
    for (let index = 0; index < matrix.length; index++) {
      if (isJournalTableHeaderRow(matrix[index] || [])) return index;
      if (
        index + 1 < matrix.length &&
        isJournalTableHeaderRow(
          mergeJournalHeaderRows(matrix[index] || [], matrix[index + 1] || []),
        )
      )
        return index;
    }
    return -1;
  };
  const hasJournalTableHeader = (matrix: unknown[][]) => findJournalHeaderRow(matrix) >= 0;

  const hasImportCellValue = (value: unknown): boolean => {
    if (!value || typeof value !== "object") return false;
    const cell = value as { v?: unknown; f?: unknown };
    const hasFormula = cell.f !== undefined && cell.f !== null && cell.f !== "";
    const hasCachedValue = cell.v !== undefined && cell.v !== null && cell.v !== "";

    // Some Excel files fill formulas down to XFD. Their cached results are
    // often zero even though those columns are outside the actual ledger.
    // Ignore formula-generated zeroes only while calculating the compact
    // worksheet boundary; the cells themselves are not deleted, so genuine
    // zero values inside the retained table remain available to the parser.
    if (hasFormula) {
      // An uncached formula cannot provide an importable value either.
      if (!hasCachedValue) return false;

      const cachedValue = cell.v;
      const isFormulaZero =
        (typeof cachedValue === "number" && cachedValue === 0) ||
        (typeof cachedValue === "string" && /^[-+]?0+(?:[.,]0+)?$/.test(cachedValue.trim()));
      if (isFormulaZero) return false;

      return true;
    }

    // Preserve literal numeric zero and false; ignore formatting-only cells.
    return hasCachedValue;
  };

  const compactWorksheetRange = (sheet: XLSXTypes.WorkSheet): boolean => {
    let minRow = Number.POSITIVE_INFINITY;
    let minColumn = Number.POSITIVE_INFINITY;
    let maxRow = -1;
    let maxColumn = -1;

    const includeCell = (row: number, column: number, cell: unknown) => {
      if (
        !Number.isInteger(row) ||
        row < 0 ||
        !Number.isInteger(column) ||
        column < 0 ||
        !hasImportCellValue(cell)
      )
        return;

      minRow = Math.min(minRow, row);
      minColumn = Math.min(minColumn, column);
      maxRow = Math.max(maxRow, row);
      maxColumn = Math.max(maxColumn, column);
    };

    if (Array.isArray(sheet)) {
      // SheetJS dense worksheets are sparse arrays: Object.keys visits stored cells
      // only, rather than iterating every column covered by an inflated !ref.
      const denseSheet = sheet as unknown as Record<string, unknown>;
      for (const rowKey of Object.keys(denseSheet)) {
        if (!/^\d+$/.test(rowKey)) continue;
        const row = denseSheet[rowKey];
        if (!Array.isArray(row)) continue;
        for (const columnKey of Object.keys(row)) {
          if (!/^\d+$/.test(columnKey)) continue;
          includeCell(Number(rowKey), Number(columnKey), row[Number(columnKey)]);
        }
      }
    } else {
      // Keep compatibility with sparse worksheet objects as well.
      const sparseSheet = sheet as XLSXTypes.WorkSheet;
      for (const address of Object.keys(sparseSheet)) {
        if (address.startsWith("!")) continue;
        let position: { r: number; c: number };
        try {
          position = XLSX.utils.decode_cell(address);
        } catch {
          continue;
        }
        includeCell(position.r, position.c, sparseSheet[address]);
      }
    }

    if (maxRow < 0 || maxColumn < 0) return false;

    // Preserve the original top-left origin. sheet_to_json returns offsets
    // relative to !ref, and the journal template relies on its original columns.
    let startRow = minRow;
    let startColumn = minColumn;
    const originalRange = sheet["!ref"];
    if (originalRange) {
      try {
        const originalStart = XLSX.utils.decode_range(originalRange).s;
        startRow = Math.min(startRow, originalStart.r);
        startColumn = Math.min(startColumn, originalStart.c);
      } catch {
        // Fall back to the first populated cell when !ref is malformed.
      }
    }

    const compactRange = XLSX.utils.encode_range({
      s: { r: startRow, c: startColumn },
      e: { r: maxRow, c: maxColumn },
    });
    if (sheet["!ref"] !== compactRange) {
      // sheet_to_json uses !ref as its iteration boundary. Replacing an inflated
      // Excel dimension avoids scanning thousands of formatting-only columns.
      sheet["!ref"] = compactRange;
    }
    return true;
  };

  const sheetToMatrix = (sheet: XLSXTypes.WorkSheet): unknown[][] => {
    if (!compactWorksheetRange(sheet)) return [];
    return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      blankrows: false,
    });
  };
  const looksLikeJournalAmount = (value: unknown): boolean => {
    if (typeof value === "number") return Number.isFinite(value) && value !== 0;
    const raw = String(value ?? "")
      .trim()
      .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
    if (!raw || /(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})/.test(raw))
      return false;
    return /^[+-]?(?:\d[\d,٬]*(?:[.٫]\d+)?|\(\d[\d,٬]*(?:[.٫]\d+)?\))$/.test(
      raw.replace(/[\s\u00A0]/g, ""),
    );
  };

  const parseJournalAmount = (value: unknown): number => {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    if (value == null || value === "") return 0;
    let text = String(value).trim();
    if (!text) return 0;
    const parenthesizedNegative = /^\(.*\)$/.test(text);
    text = text
      .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[٬,]/g, "")
      .replace(/٫/g, ".")
      .replace(/[\s\u00A0]/g, "")
      .replace(/[^0-9.+-]/g, "");
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return 0;
    return parenthesizedNegative ? -Math.abs(parsed) : parsed;
  };

  const legacyImport = only === "account" || only === "journal" || only === "hafiza";

  const detectKind = (sheetName: string, cols: string[]): ImportKind | null => {
    const n = sheetName;
    if (useLegacyJournalImport) {
      if (["يومية", "اليومية", "قيود", "القيود"].some((token) => n.includes(token)))
        return "journal";
      if (n.includes("ايراد") || n.includes("إيراد") || n.includes("موارد")) return "revenue";
      if (
        n.includes("كشف") ||
        n.includes("حساب المدة") ||
        n.includes("شهر يناير") ||
        n.includes("شهر فبراير")
      )
        return "monthly";
      if (n.includes("قسط") || n.includes("الأقساط") || n.includes("الاقساط"))
        return "installments";
      if (n.includes("حافظ") || n.includes("حوافظ")) return "hafiza";
      if (n.includes("الحساب") || n.includes("حساب")) return "account";
      const hasLegacy = (value: string) =>
        cols.some((column) => normHeader(column).includes(normHeader(value)));
      if (
        hasLegacy("الحساب المدين") ||
        (hasLegacy("مدين") && hasLegacy("دائن")) ||
        hasLegacy("بيان القيد") ||
        hasLegacy("شرح القيد")
      )
        return "journal";
      if (hasLegacy("الإيرادات") || hasLegacy("المصروفات") || hasLegacy("الرصيد")) return "account";
      if (INSTALLMENT_MONTHS.some((month) => hasLegacy(month))) return "installments";
      if (hasLegacy("مبلغ التوريد") || hasLegacy("رقم الحافظة")) return "hafiza";
      return null;
    }
    if ((!only || only === "journal") && isJournalTableHeaderRow(cols)) return "journal";
    const hasColumn = (value: string) =>
      cols.some((column) => canonicalColumn(column) === canonicalColumn(value));
    if (
      only === "account" &&
      (hasColumn("البيان") || hasColumn("التاريخ")) &&
      (hasColumn("الإيرادات") || hasColumn("المصروفات"))
    ) {
      return "account";
    }
    if (
      only === "hafiza" &&
      (hasColumn("رقم الحافظة") || hasColumn("مبلغ الحافظة") || hasColumn("مبلغ التوريد"))
    ) {
      return "hafiza";
    }
    if (legacyImport) {
      // اقرأ بنية الأعمدة قبل الاعتماد على اسم الورقة؛ قد تسمى ورقة القيد "كشف الحساب".
      if (
        isJournalTableHeaderRow(cols) ||
        ["يومية", "اليومية", "قيود", "القيود", "journal", "entries", "entry"].some((token) =>
          n.toLowerCase().includes(token),
        )
      ) {
        return "journal";
      }
      if (n.includes("ايراد") || n.includes("إيراد") || n.includes("موارد")) return "revenue";
      if (
        n.includes("كشف") ||
        n.includes("حساب المدة") ||
        n.includes("شهر يناير") ||
        n.includes("شهر فبراير")
      )
        return "monthly";
      if (n.includes("قسط") || n.includes("الأقساط") || n.includes("الاقساط"))
        return "installments";
      if (n.includes("حافظ") || n.includes("حوافظ")) return "hafiza";
      if (n.includes("الحساب") || n.includes("حساب")) return "account";
      const hasLegacy = (value: string) =>
        cols.some((column) => canonicalColumn(column).includes(canonicalColumn(value)));
      if (
        hasLegacy("الحساب المدين") ||
        (hasLegacy("مدين") && hasLegacy("دائن")) ||
        hasLegacy("بيان القيد") ||
        hasLegacy("شرح القيد")
      )
        return "journal";
      if (hasLegacy("الإيرادات") || hasLegacy("المصروفات") || hasLegacy("الرصيد")) return "account";
      if (INSTALLMENT_MONTHS.some((month) => hasLegacy(month))) return "installments";
      if (hasLegacy("مبلغ التوريد") || hasLegacy("رقم الحافظة")) return "hafiza";
      return null;
    }
    // أسماء القيود واليومية لها أولوية على كلمة "كشف" حتى لا تُقرأ ككشوف شهرية.
    if (["يومية", "اليومية", "قيود", "القيود"].some((token) => n.includes(token))) {
      return "journal";
    }
    if (n.includes("ايراد") || n.includes("إيراد") || n.includes("موارد")) return "revenue";
    const has = (value: string) =>
      cols.some((column) => canonicalColumn(column).includes(canonicalColumn(value)));
    if (has("الحساب المدين") || has("الحساب الدائن") || has("بيان القيد") || has("شرح القيد"))
      return "journal";
    if (n.includes("الحساب الجاري") || n.includes("الحسابات الجارية")) return "account";
    if (n.includes("قسط") || n.includes("الأقساط") || n.includes("الاقساط")) return "installments";
    if (n.includes("حافظ") || n.includes("حوافظ")) return "hafiza";
    if (has("مبلغ التوريد") || has("رقم الحافظة") || has("مبلغ الحافظة")) return "hafiza";
    if (has("الإيرادات") || has("المصروفات")) return "account";
    if (
      n.includes("كشف") ||
      n.includes("حساب المدة") ||
      n.includes("شهر يناير") ||
      n.includes("شهر فبراير")
    )
      return "monthly";
    if (n.includes("الحساب") || n.includes("حساب")) return "account";
    if ((has("مدين") && has("دائن")) || has("الحساب المدين")) return "journal";
    if (has("الرصيد")) return "account";
    if (INSTALLMENT_MONTHS.some((month) => has(month))) return "installments";
    if (has("مبلغ التوريد") || has("رقم الحافظة")) return "hafiza";
    return null;
  };
  const findHeaderRow = (aoa: unknown[][]): number => {
    // جدول القيود قد يسبقه غلاف أو تعليمات طويلة؛ ابحث في كامل الورقة عن توقيع أعمدة واضح.
    if (only === "journal" && !useLegacyJournalImport) {
      const explicitHeader = findJournalHeaderRow(aoa);
      if (explicitHeader >= 0) return explicitHeader;
      for (let i = 0; i < Math.min(aoa.length, 10); i++) {
        const row = aoa[i] || [];
        const hasAmount = row.some(looksLikeJournalAmount);
        const hasText = row.some(
          (value) => typeof value === "string" && value.trim() && !looksLikeJournalAmount(value),
        );
        if (hasAmount && hasText) return i;
      }
    }

    const markers = [
      "الاسم",
      "البيان",
      "رقم الحافظة",
      "مبلغ الحافظة",
      "مدين",
      "دائن",
      "الإيرادات",
      "المصروفات",
      "رقم الاستمارة",
      "رسوم الدراسة",
    ];
    const headerScanLimit =
      legacyImport && only !== "hafiza" && only !== "account"
        ? Math.min(aoa.length, 15)
        : aoa.length;
    for (let i = 0; i < headerScanLimit; i++) {
      const row = (aoa[i] || []).map(canonicalColumn);
      const hits = legacyImport
        ? row.filter((cell) => markers.some((marker) => cell.includes(normHeader(marker)))).length
        : row.filter((cell) => markers.some((marker) => cell === normHeader(marker))).length;
      if (hits >= 2) return i;
    }
    return only === "journal" && !useLegacyJournalImport ? -1 : legacyImport ? 0 : -1;
  };

  const sheetToRows = (aoa: unknown[][]): Record<string, unknown>[] => {
    if (!aoa.length) return [];
    const headerIdx = findHeaderRow(aoa as unknown[][]);
    if (headerIdx < 0) return [];
    const explicitJournalHeader =
      only === "journal" && !useLegacyJournalImport ? findJournalHeaderRow(aoa) : -1;
    const inferred = only === "journal" && !useLegacyJournalImport && explicitJournalHeader < 0;
    let headers: string[];
    let firstDataRow: number;
    if (inferred) {
      const sample = aoa[headerIdx] || [];
      const dateColumn = sample.findIndex(
        (value) =>
          typeof value === "string" &&
          /(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})/.test(value),
      );
      const amountColumn = sample.findIndex(looksLikeJournalAmount);
      const textColumns = sample
        .map((value, index) =>
          typeof value === "string" && value.trim() && index !== dateColumn ? index : -1,
        )
        .filter((index) => index >= 0);
      headers = Array.from({ length: sample.length }, () => "");
      if (dateColumn >= 0) headers[dateColumn] = journalHeaderText("التاريخ");
      if (textColumns[0] != null) headers[textColumns[0]] = journalHeaderText("اسم الحساب");
      if (textColumns[1] != null) headers[textColumns[1]] = journalHeaderText("البيان");
      if (amountColumn >= 0) headers[amountColumn] = journalHeaderText("المبلغ");
      firstDataRow = headerIdx;
    } else {
      const rawHeader = (aoa[headerIdx] as unknown[]) || [];
      const nextRow = (aoa[headerIdx + 1] as unknown[]) || [];
      const hasMergedHeader =
        only === "journal" &&
        !useLegacyJournalImport &&
        isJournalTableHeaderRow(mergeJournalHeaderRows(rawHeader, nextRow));
      const merged = hasMergedHeader ? mergeJournalHeaderRows(rawHeader, nextRow) : rawHeader;
      const normalizeHeader =
        only === "journal" && !useLegacyJournalImport
          ? journalHeaderText
          : legacyImport
            ? normHeader
            : canonicalColumn;
      headers = merged.map(normalizeHeader);
      firstDataRow = headerIdx + (hasMergedHeader ? 2 : 1);
    }
    const out: Record<string, unknown>[] = [];
    for (let i = firstDataRow; i < aoa.length; i++) {
      const row = aoa[i] as unknown[];
      if (!row || row.every((c) => c === "" || c == null)) continue;
      const obj: Record<string, unknown> = {};
      headers.forEach((h, j) => {
        if (h) obj[h] = row[j];
      });
      out.push(obj);
    }
    return out;
  };

  const get = (r: Record<string, unknown>, ...keys: string[]): unknown => {
    for (const k of keys) {
      const candidates = useLegacyJournalImport
        ? [normHeader(k)]
        : only === "journal"
          ? [journalHeaderText(k)]
          : [normHeader(k), canonicalColumn(k)];
      for (const key of candidates) {
        const v = r[key];
        if (v !== undefined && v !== "") return v;
      }
    }
    return "";
  };

  const parseRevenueSheet = (
    aoa: unknown[][],
    sheetName: string,
  ): Record<string, number> | null => {
    if (aoa.length < 6) return null;
    const mMatch = sheetName.match(/(\d{1,2})/);
    if (!mMatch) return null;
    const month = parseInt(mMatch[1], 10);
    if (month < 1 || month > 12) return null;
    let year = new Date().getFullYear();
    for (let i = 0; i < Math.min(aoa.length, 5); i++) {
      for (const c of aoa[i] as unknown[]) {
        const yMatch = String(c ?? "").match(/(20\d{2})/);
        if (yMatch) {
          year = parseInt(yMatch[1], 10);
          break;
        }
      }
    }
    const out: Record<string, number> = {};
    let curCh = 0,
      curSec = 0,
      curIt = 0;
    for (let i = 5; i < aoa.length; i++) {
      const row = aoa[i] as unknown[];
      if (!row) continue;
      const ch = parseNumericValue(row[2]),
        sec = parseNumericValue(row[3]),
        it = parseNumericValue(row[4]),
        tp = parseNumericValue(row[5]);
      const cur = parseNumericValue(row[8]);
      if (ch && !sec && !it && !tp) {
        curCh = ch;
        continue;
      }
      if (sec && !tp) {
        curSec = sec;
        if (it) curIt = it;
        continue;
      }
      if (it && !tp) {
        curIt = it;
        continue;
      }
      if (tp && curCh && curSec && curIt && cur) {
        out[`${year}-${month}-${curCh}-${curSec}-${curIt}-${tp}`] = cur;
      }
    }
    return out;
  };

  const parseDynamicJournalTemplate = (
    aoa: unknown[][],
    _sheet: XLSXTypes.WorkSheet,
  ): Journal[] | null => {
    if (aoa.length < 5) return null;

    const matchesHeader = (value: unknown, aliases: string[]): boolean => {
      const header = normHeader(value);
      if (!header) return false;
      return aliases.some((alias) => {
        const normalizedAlias = normHeader(alias);
        return normalizedAlias === normHeader("م")
          ? header === normalizedAlias
          : header === normalizedAlias || header.includes(normalizedAlias);
      });
    };

    const firstAliases = ["رقم الاستمارة", "الاستمارة", "استمارة", "رقم المستند", "م"];
    const settlementAliases = ["كشف التسوية", "التسوية", "تسوية"];
    const dateAliases = ["التاريخ", "تاريخ"];
    const descriptionAliases = ["البيان", "بيان", "شرح"];
    const isTotalHeader = (value: unknown): boolean => {
      const header = normHeader(value);
      return (
        header.includes(normHeader("المبلغ الكلي")) ||
        header.includes(normHeader("المبلغ الاجمالي")) ||
        header.includes(normHeader("المبلغ الإجمالي"))
      );
    };

    const findHeaderColumns = (row: unknown[]) => {
      for (const startCol of [1, 0]) {
        if (
          matchesHeader(row[startCol], firstAliases) &&
          matchesHeader(row[startCol + 1], settlementAliases) &&
          matchesHeader(row[startCol + 2], dateAliases) &&
          matchesHeader(row[startCol + 3], descriptionAliases)
        ) {
          return {
            formNoCol: startCol,
            settlementCol: startCol + 1,
            dateCol: startCol + 2,
            descriptionCol: startCol + 3,
          };
        }
      }
      return null;
    };

    let headerIdx = -1;
    let headerColumns: ReturnType<typeof findHeaderColumns> = null;
    for (let i = 0; i < aoa.length; i++) {
      const row = (aoa[i] as unknown[]) || [];
      const columns = findHeaderColumns(row);
      if (columns || row.some(isTotalHeader)) {
        headerIdx = i;
        headerColumns = columns || {
          formNoCol: 0,
          settlementCol: 1,
          dateCol: 2,
          descriptionCol: 3,
        };
        break;
      }
    }

    if (headerIdx < 0 || !headerColumns) return null;

    const headerRow = (aoa[headerIdx] as unknown[]) || [];
    const hasJournalTitle =
      headerIdx > 0 &&
      aoa
        .slice(0, headerIdx)
        .some((rawRow) =>
          (rawRow as unknown[]).some((cell) =>
            normHeader(cell).includes(normHeader("اليومية العامة")),
          ),
        );
    const detailedHeaderRow = (aoa[headerIdx + 1] as unknown[]) || [];
    const maxColumnExclusive = aoa.reduce(
      (max, row) => Math.max(max, (row as unknown[] | undefined)?.length || 0),
      0,
    );
    const totalColumns = headerRow
      .map((value, index) => (isTotalHeader(value) ? index : -1))
      .filter((index) => index >= 0);

    // اكتشف بداية جانب الدائن من عنوانه الفعلي، لا من رقم عمود ثابت.
    let creditStart = -1;
    for (let rowIndex = 0; rowIndex < headerIdx && creditStart < 0; rowIndex++) {
      const row = (aoa[rowIndex] as unknown[]) || [];
      const sideIndex = row.findIndex((value) => {
        const header = normHeader(value);
        return (
          header.includes(normHeader("الجانب الدائن")) ||
          header === normHeader("اليومية العامة دائن")
        );
      });
      if (sideIndex >= 0) creditStart = sideIndex;
    }

    // بعض نسخ الملف لا تحتوي عنواناً صريحاً للجانب الدائن؛ استدل عليه من
    // أول حساب ظاهر بعد عمود إجمالي المدين في صف أسماء الحسابات.
    const firstDebitTotal = totalColumns.find((index) => index > headerColumns!.descriptionCol);
    if (creditStart < 0 && firstDebitTotal != null) {
      creditStart = detailedHeaderRow.findIndex(
        (value, index) => index > firstDebitTotal && norm(value) !== "",
      );
    }

    const debitStart = headerColumns.descriptionCol + 2;
    const debitTotalCol =
      totalColumns.find(
        (index) => index >= debitStart && (creditStart < 0 || index < creditStart),
      ) ?? (creditStart > debitStart ? creditStart - 1 : -1);
    if (creditStart < 0 || debitTotalCol < debitStart) return null;

    const creditTotalCol = totalColumns.find((index) => index > creditStart);
    // يمتد الفحص حتى آخر عمود يحتوي بيانات فعلية، مع تخطي أعمدة الإجماليات؛
    // وبذلك تُقرأ الحسابات التي قد تُضاف بعد الأعمدة الحالية أيضاً.
    const creditEnd = maxColumnExclusive;
    const totalColumnSet = new Set(totalColumns);
    const hasTemplateTotal = totalColumns.length > 0;

    // لا نعتمد على حد أدنى ثابت للأعمدة أو الصفوف؛ يكفي أن يثبت هيكل
    // الجدول وجود جانبي المدين والدائن وعمود إجمالي المدين.
    const isWideJournalTemplate =
      debitTotalCol >= debitStart &&
      creditStart > debitTotalCol &&
      creditEnd > creditStart &&
      maxColumnExclusive >= creditEnd;
    if (!isWideJournalTemplate || (!hasTemplateTotal && !hasJournalTitle)) return null;

    const resolveTemplateAccountName = (column: number): string => {
      const detailedName = norm(detailedHeaderRow[column]);
      const headerName = norm(headerRow[column]);
      const isGenericSectionName = (value: string) => {
        const normalized = normHeader(value);
        return !normalized || ["الاستخدامات", "الموارد"].includes(normalized);
      };
      const visibleName = !isGenericSectionName(detailedName)
        ? detailedName
        : !isGenericSectionName(headerName)
          ? headerName
          : "";
      if (visibleName) return visibleName;
      const letter = XLSX.utils.encode_col(column);
      return TEMPLATE.cols.find((item) => item.col === letter)?.name || "";
    };

    const out: Journal[] = [];
    for (let i = headerIdx + 1; i < aoa.length; i++) {
      const row = (aoa[i] as unknown[]) || [];
      if (!row.length || row.every((cell) => cell === "" || cell == null)) continue;

      const desc = norm(row[headerColumns.descriptionCol]);
      const date = row[headerColumns.dateCol];
      if (!date && !desc) continue;

      let debitCol: string | null = null;
      let debitAmt = 0;
      for (let column = debitStart; column < creditStart; column++) {
        if (totalColumnSet.has(column)) continue;
        const amount = parseJournalAmount(row[column]);
        if (amount) {
          debitCol = XLSX.utils.encode_col(column);
          debitAmt = amount;
          break;
        }
      }

      let creditCol: string | null = null;
      let creditAmt = 0;
      for (let column = creditStart; column < creditEnd; column++) {
        if (totalColumnSet.has(column)) continue;
        const amount = parseJournalAmount(row[column]);
        if (amount) {
          creditCol = XLSX.utils.encode_col(column);
          creditAmt = amount;
          break;
        }
      }

      if (!debitAmt && !creditAmt && !desc) continue;
      const debitName = debitCol ? resolveTemplateAccountName(colLetterToIndex(debitCol) - 1) : "";
      const creditName = creditCol
        ? resolveTemplateAccountName(colLetterToIndex(creditCol) - 1)
        : "";

      out.push({
        id: uid(),
        date: toDate(date as string | number | undefined),
        formNo: cellStr(row[headerColumns.formNoCol]),
        settlement: cellStr(row[headerColumns.settlementCol]),
        description: desc,
        account: debitName || creditName,
        debitAccount: debitName,
        creditAccount: creditName,
        debitCol: debitCol || undefined,
        creditCol: creditCol || undefined,
        debit: debitAmt || parseJournalAmount(row[debitTotalCol]),
        credit: creditAmt || (creditTotalCol == null ? 0 : parseJournalAmount(row[creditTotalCol])),
      });
    }
    return out;
  };

  // توافق مع محلّل القالب الذي كان مستخدماً في تبويب القيود قبل 30 نوفمبر 2026.
  // يُستخدم فقط عندما لا يعيد المحلّل الديناميكي قيوداً، ولا يغيّر مسار الملفات الحديثة.
  const parseLegacyJournalTemplate = (aoa: unknown[][]): Journal[] | null => {
    if (aoa.length < 5) return null;

    const matchesHeader = (value: unknown, aliases: string[]): boolean => {
      const header = normHeader(value);
      if (!header) return false;
      return aliases.some((alias) => {
        const normalizedAlias = normHeader(alias);
        return normalizedAlias === normHeader("م")
          ? header === normalizedAlias
          : header === normalizedAlias || header.includes(normalizedAlias);
      });
    };

    const firstAliases = ["رقم الاستمارة", "الاستمارة", "استمارة", "رقم المستند", "م"];
    const settlementAliases = ["كشف التسوية", "التسوية", "تسوية"];
    const dateAliases = ["التاريخ", "تاريخ"];
    const descriptionAliases = ["البيان", "بيان", "شرح"];
    const findHeaderColumns = (row: unknown[]) => {
      for (const startCol of [1, 0]) {
        if (
          matchesHeader(row[startCol], firstAliases) &&
          matchesHeader(row[startCol + 1], settlementAliases) &&
          matchesHeader(row[startCol + 2], dateAliases) &&
          matchesHeader(row[startCol + 3], descriptionAliases)
        ) {
          return {
            formNoCol: startCol,
            settlementCol: startCol + 1,
            dateCol: startCol + 2,
            descriptionCol: startCol + 3,
          };
        }
      }
      return null;
    };

    let headerIdx = -1;
    let headerColumns: ReturnType<typeof findHeaderColumns> = null;
    for (let rowIndex = 0; rowIndex < aoa.length; rowIndex++) {
      const row = (aoa[rowIndex] as unknown[]) || [];
      const hasLegacyTotal = normHeader(row[51]).includes(normHeader("المبلغ الكلي"));
      const columns = findHeaderColumns(row);
      if (columns || hasLegacyTotal) {
        headerIdx = rowIndex;
        headerColumns = columns || {
          formNoCol: 0,
          settlementCol: 1,
          dateCol: 2,
          descriptionCol: 3,
        };
        break;
      }
    }
    if (headerIdx < 0 || !headerColumns) return null;

    const headerRow = (aoa[headerIdx] as unknown[]) || [];
    const detailedHeaderRow = (aoa[headerIdx + 1] as unknown[]) || [];
    const resolveAccountName = (column: number): string => {
      const detailedName = norm(detailedHeaderRow[column]);
      const headerName = norm(headerRow[column]);
      const isGenericSectionName = (value: string) => {
        const normalized = normHeader(value);
        return !normalized || ["الاستخدامات", "الموارد"].includes(normalized);
      };
      const visibleName = !isGenericSectionName(detailedName)
        ? detailedName
        : !isGenericSectionName(headerName)
          ? headerName
          : "";
      if (visibleName) return visibleName;
      const letter = XLSX.utils.encode_col(column);
      return TEMPLATE.cols.find((item) => item.col === letter)?.name || "";
    };

    const imported: Journal[] = [];
    for (let rowIndex = headerIdx + 1; rowIndex < aoa.length; rowIndex++) {
      const row = (aoa[rowIndex] as unknown[]) || [];
      if (!row.length || row.every((cell) => cell === "" || cell == null)) continue;

      const description = norm(row[headerColumns.descriptionCol]);
      const date = row[headerColumns.dateCol];
      if (!date && !description) continue;

      let debitCol: string | null = null;
      let debitAmount = 0;
      for (let column = DEBIT_FIRST - 1; column <= DEBIT_LAST - 1; column++) {
        const amount = parseNumericValue(row[column]);
        if (amount) {
          debitCol = XLSX.utils.encode_col(column);
          debitAmount = amount;
          break;
        }
      }

      let creditCol: string | null = null;
      let creditAmount = 0;
      for (let column = CREDIT_FIRST - 1; column <= CREDIT_LAST - 1; column++) {
        const amount = parseNumericValue(row[column]);
        if (amount) {
          creditCol = XLSX.utils.encode_col(column);
          creditAmount = amount;
          break;
        }
      }
      if (!debitAmount && !creditAmount && !description) continue;

      const debitAccount = debitCol ? resolveAccountName(colLetterToIndex(debitCol) - 1) : "";
      const creditAccount = creditCol ? resolveAccountName(colLetterToIndex(creditCol) - 1) : "";

      imported.push({
        id: uid(),
        date: toDate(date as string | number | undefined),
        formNo: cellStr(row[headerColumns.formNoCol]),
        settlement: cellStr(row[headerColumns.settlementCol]),
        description,
        account: debitAccount || creditAccount,
        debitAccount,
        creditAccount,
        debitCol: debitCol || undefined,
        creditCol: creditCol || undefined,
        debit: debitAmount || parseNumericValue(row[51]),
        credit: creditAmount || parseNumericValue(row[100]),
      });
    }

    return imported;
  };

  const parseJournalTemplate = (aoa: unknown[][], sheet: XLSXTypes.WorkSheet): Journal[] | null => {
    // تبويب القيود اليومية يستخدم محلّل القالب التاريخي مباشرة عند اختيار
    // journalMode=legacy؛ لا نسمح للمحلّل الديناميكي باعتراض الملف قبله.
    if (useLegacyJournalImport) {
      return parseLegacyJournalTemplate(aoa);
    }

    const dynamicRows = parseDynamicJournalTemplate(aoa, sheet);
    if (dynamicRows?.length) return dynamicRows;
    if (only !== undefined && only !== "journal") return dynamicRows;

    const legacyRows = parseLegacyJournalTemplate(aoa);
    if (legacyRows?.length) return legacyRows;
    return dynamicRows ?? legacyRows;
  };

  const monthIndexFromName = (name: string): number => {
    const n = normHeader(name);
    const map: Record<string, number> = {
      يناير: 1,
      فبراير: 2,
      مارس: 3,
      ابريل: 4,
      أبريل: 4,
      مايو: 5,
      يونيو: 6,
      يوليو: 7,
      اغسطس: 8,
      أغسطس: 8,
      سبتمبر: 9,
      اكتوبر: 10,
      أكتوبر: 10,
      نوفمبر: 11,
      ديسمبر: 12,
    };
    for (const k of Object.keys(map)) if (n.includes(normHeader(k))) return map[k];
    return 0;
  };

  const parseMonthlySheet = (aoa: unknown[][], sheetName: string): Journal[] => {
    if (aoa.length < 3) return [];

    let month = monthIndexFromName(sheetName);
    let year = new Date().getFullYear();
    for (let i = 0; i < Math.min(aoa.length, 10); i++) {
      const rowTxt = (aoa[i] as unknown[]).map((c) => String(c ?? "")).join(" ");
      if (!month) month = monthIndexFromName(rowTxt);
      const ym = rowTxt.match(/(20\d{2})/);
      if (ym) year = parseInt(ym[1], 10);
    }
    if (!month) month = new Date().getMonth() + 1;

    const lastDay = new Date(year, month, 0).getDate();
    const opsDate = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    const openDate =
      month === 1 ? `${year - 1}-12-31` : `${year}-${String(month - 1).padStart(2, "0")}-28`;

    let headerIdx = -1;
    for (let i = 0; i < Math.min(aoa.length, 12); i++) {
      const r = (aoa[i] as unknown[]).map((c) => normHeader(String(c ?? "")));
      if (r.some((c) => c.includes("مدين")) && r.some((c) => c.includes("دائن"))) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) return [];

    const headers = (aoa[headerIdx] as unknown[]).map((c) => normHeader(String(c ?? "")));

    let accCol = headers.findIndex(
      (h) => h.includes("حساب") || h.includes("بيان") || h.includes("باب") || h.includes("اسم"),
    );
    if (accCol < 0) accCol = 0;

    let openDCol = -1,
      openCCol = -1,
      opsDCol = -1,
      opsCCol = -1;

    headers.forEach((h, idx) => {
      if (idx === accCol) return;
      if (h.includes("مدين")) {
        if (h.includes("سابق") || h.includes("قبل") || h.includes("افتتاح")) {
          if (openDCol < 0) openDCol = idx;
        } else if (opsDCol < 0) {
          opsDCol = idx;
        }
      } else if (h.includes("دائن")) {
        if (h.includes("سابق") || h.includes("قبل") || h.includes("افتتاح")) {
          if (openCCol < 0) openCCol = idx;
        } else if (opsCCol < 0) {
          opsCCol = idx;
        }
      }
    });

    if (openDCol < 0) openDCol = 1;
    if (openCCol < 0) openCCol = 2;
    if (opsDCol < 0) opsDCol = 3;
    if (opsCCol < 0) opsCCol = 4;

    const out: Journal[] = [];
    const skipTitles = [
      "اجمالي",
      "إجمالي",
      "جملة",
      "مجموع",
      "الحسابات الرئيسية",
      "الحسابات المساعدة",
      "الحسابات الانتقالية",
      "الحسابات الإنتقالية",
      "الحسابات النظامية",
      "الحسابات الرقابية",
      "الرصيد الختامي",
      "بيان انواع الحسابات",
      "بيان أنواع الحسابات",
    ];

    for (let i = headerIdx + 1; i < aoa.length; i++) {
      const row = aoa[i] as unknown[];
      if (!row) continue;

      let rawAccount = norm(row[accCol]);
      if (!rawAccount || !isNaN(Number(rawAccount))) {
        rawAccount = norm(row[accCol + 1]);
      }
      if (!rawAccount) continue;

      const normAcc = normHeader(rawAccount);
      if (skipTitles.some((s) => normAcc.includes(normHeader(s)))) continue;

      const matched = matchStatementAccount(rawAccount) || rawAccount;

      const openD = parseNumericValue(row[openDCol]);
      const openC = parseNumericValue(row[openCCol]);
      const opsD = parseNumericValue(row[opsDCol]);
      const opsC = parseNumericValue(row[opsCCol]);

      if (openD > 0) {
        out.push({
          id: uid(),
          date: openDate,
          formNo: "",
          settlement: "",
          description: "رصيد سابق / افتتاحي (استيراد كشف شهري)",
          account: matched,
          debitAccount: matched,
          creditAccount: "",
          debit: openD,
          credit: 0,
        });
      }
      if (openC > 0) {
        out.push({
          id: uid(),
          date: openDate,
          formNo: "",
          settlement: "",
          description: "رصيد سابق / افتتاحي (استيراد كشف شهري)",
          account: matched,
          debitAccount: "",
          creditAccount: matched,
          debit: 0,
          credit: openC,
        });
      }
      if (opsD > 0) {
        out.push({
          id: uid(),
          date: opsDate,
          formNo: "",
          settlement: "",
          description: `حركة شهر ${month} (استيراد كشف شهري)`,
          account: matched,
          debitAccount: matched,
          creditAccount: "",
          debit: opsD,
          credit: 0,
        });
      }
      if (opsC > 0) {
        out.push({
          id: uid(),
          date: opsDate,
          formNo: "",
          settlement: "",
          description: `حركة شهر ${month} (استيراد كشف شهري)`,
          account: matched,
          debitAccount: "",
          creditAccount: matched,
          debit: 0,
          credit: opsC,
        });
      }
    }
    return out;
  };

  const shouldSkipByName = (sheetName: string): boolean => {
    if (!only) return false;
    const n = sheetName.toLowerCase();
    const isJournal = ["قيود", "القيود", "يومية", "اليومية", "journal", "entries", "entry"].some(
      (token) => n.includes(token),
    );
    const isHafiza = ["حافظ", "حوافظ", "hafiza", "receipt"].some((token) => n.includes(token));
    const isAccount = [
      "الحساب الجاري",
      "الحسابات الجارية",
      "current account",
      "account ledger",
    ].some((token) => n.includes(token));
    const isInstallments = ["قسط", "الأقساط", "الاقساط", "installment"].some((token) =>
      n.includes(token),
    );
    const isRevenue = ["ايراد", "إيراد", "موارد", "revenue"].some((token) => n.includes(token));
    // "كشف حساب شهري" عنوان ملتبس: قد يحتوي على بيانات الحساب الجاري،
    // لذلك لا نستبعده مبكراً اعتماداً على الاسم وحده.
    const isMonthly = ["كشف شهري", "monthly statement"].some((token) => n.includes(token));

    // لا نتخطى الاسم إلا إذا دلّ على نوع واحد فقط غير النوع المطلوب.
    // الأسماء المركبة/الملتبسة تظل خاضعة لفحص بنية الأعمدة للحفاظ على دقة الاستيراد.
    const namedKinds: ImportKind[] = [];
    if (isJournal) namedKinds.push("journal");
    if (isHafiza) namedKinds.push("hafiza");
    if (isAccount) namedKinds.push("account");
    if (isInstallments) namedKinds.push("installments");
    if (isRevenue) namedKinds.push("revenue");
    if (isMonthly) namedKinds.push("monthly");

    const requestedAndNamedAccountJournalOverlap =
      (only === "journal" && namedKinds[0] === "account") ||
      (only === "account" && namedKinds[0] === "journal");

    return (
      namedKinds.length === 1 && namedKinds[0] !== only && !requestedAndNamedAccountJournalOverlap
    );
  };

  for (const name of wb.SheetNames) {
    if (shouldSkipByName(name)) continue;
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    // Materialize each worksheet once; all detection and parsing paths reuse this AOA.
    const matrix = sheetToMatrix(sheet);
    if (!matrix.length) continue;
    const isJournalNamedSheet = [
      "قيود",
      "القيود",
      "يومية",
      "اليومية",
      "journal",
      "entries",
      "entry",
    ].some((token) => name.toLowerCase().includes(token));
    const hasJournalColumns = (!only || only === "journal") && hasJournalTableHeader(matrix);
    const isMonthlySheet =
      (!only || only === "monthly" || useLegacyJournalImport) &&
      !isJournalNamedSheet &&
      !hasJournalColumns &&
      (monthIndexFromName(name) > 0 ||
        name.includes("كشف") ||
        name.includes("حساب") ||
        only === "monthly");

    // عند استيراد اليومية، احتفظ بتوافق الكشوف الشهرية القديمة، لكن لا تسمح لها
    // باعتراض ورقة تحتوي فعلياً على أعمدة قيد يومية معروفة.
    if ((!only || only === "monthly" || only === "journal") && isMonthlySheet) {
      const mRows = parseMonthlySheet(matrix, name);
      if (mRows.length) {
        result.journal.push(...mRows);
        continue;
      }
    }

    if (
      (!only || only === "revenue") &&
      (name.includes("ايراد") || name.includes("إيراد") || name.includes("موارد"))
    ) {
      const rev = parseRevenueSheet(matrix, name);
      if (rev) {
        Object.assign(result.revenue, rev);
        continue;
      }
    }

    const tplRows =
      !only || only === "journal" || only === "monthly"
        ? parseJournalTemplate(matrix, sheet)
        : null;
    if (tplRows && tplRows.length) {
      if (!only || only === "journal" || only === "monthly") result.journal.push(...tplRows);
      continue;
    }

    const rows = sheetToRows(matrix);
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    const kind = detectKind(name, cols);
    if (!kind) continue;

    if (only && kind !== only && !(only === "monthly" && kind === "journal")) continue;

    if (kind === "monthly") {
      const mRows = parseMonthlySheet(matrix, name);
      if (mRows.length) {
        result.journal.push(...mRows);
      }
      continue;
    }

    if (kind === "hafiza") {
      rows.forEach((r) => {
        const name = cellStr(get(r, "الاسم"));
        const hafizaNo = cellStr(get(r, "رقم الحافظة"));
        if (!name && !hafizaNo) return;
        result.hafiza.push({
          id: uid(),
          name,
          batch: cellStr(get(r, "الدفعة")),
          specialty: cellStr(get(r, "التخصص")),
          date: toDate(get(r, "التاريخ")),
          hafizaNo,
          description: cellStr(get(r, "البيان")),
          hafizaAmount: parseNumericValue(get(r, "مبلغ الحافظة")),
          notifyDate: toDate(get(r, "تاريخ التوريد")),
          notifyNo: cellStr(get(r, "رقم الاشعار")),
          notifyAmount: parseNumericValue(get(r, "مبلغ التوريد")),
        });
      });
    } else if (kind === "account") {
      rows.forEach((r) => {
        const description = cellStr(get(r, "البيان"));
        const name = cellStr(get(r, "الاسم"));
        if (!description && !name) return;
        // Keep opening-balance rows in the current-account ledger so AccountTab
        // can establish the year's starting balance. They are not operating revenue.
        const isOpeningBalance = /رصيد\\s*افتتاحي/.test(description);
        const hafizaAmount = parseNumericValue(get(r, "مبلغ الحافظة"));
        const income = parseNumericValue(get(r, "الإيرادات", "الايرادات"));
        const expense = parseNumericValue(get(r, "المصروفات"));
        let hafizaNo = cellStr(get(r, "رقم الحافظة"));
        const hafizaNoNum = Number(hafizaNo);
        if (
          hafizaNo &&
          !isNaN(hafizaNoNum) &&
          hafizaNoNum > 10000 &&
          (hafizaNoNum === hafizaAmount || hafizaNoNum === income || hafizaNoNum === expense)
        ) {
          hafizaNo = "";
        }
        const accDate = toDate(get(r, "التاريخ"));
        let revenueKey: string | undefined;
        if (!isOpeningBalance && income > 0 && Number(accDate.slice(0, 4)) >= 2026) {
          revenueKey = description.includes("امتحان") ? "3-2-3-8" : "3-2-3-7";
        }
        result.accounts.push({
          id: uid(),
          date: accDate,
          hafizaNo,
          notifyNo: cellStr(get(r, "رقم الاشعار")),
          notifyDate: toDate(get(r, "تاريخ التوريد")),
          checkNo: cellStr(get(r, "رقم الشيك")),
          checkDate: toDate(get(r, "تاريخه", "تاريخ الشيك")),
          description,
          specialty: cellStr(get(r, "التخصص")),
          name,
          hafizaAmount,
          income,
          expense,
          revenueKey,
        });
      });
      // ── استيراد القيود اليومية مع المعالجة الذكية للحساب المنفرد والطرفين ──
    } else if (kind === "journal") {
      let previousJournalDescription = "";
      const headerDate = (() => {
        for (const row of matrix.slice(0, 10)) {
          for (const value of row || []) {
            const match = String(value ?? "").match(
              /(?:التاريخ|تاريخ)\s*[:：-]?\s*((?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})|(?:\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}))/i,
            );
            if (match) {
              const parsed = toDate(match[1]);
              if (parsed) return parsed;
            }
          }
        }
        return "";
      })();
      const today = (() => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      })();
      rows.forEach((r) => {
        let description = cellStr(
          get(
            r,
            "البيان",
            "بيان",
            "شرح القيد",
            "شرح",
            "الوصف",
            "وصف",
            "وصف الحركة",
            "التفاصيل",
            "تفاصيل",
            "بيان القيد",
            "ملاحظة",
            "ملاحظات",
            "الشرح",
            "description",
            "details",
            "narration",
            "narrative",
            "memo",
          ),
        );
        if (description.includes("الإجمالي") || description.includes("الاجمالي")) return;

        // قراءة الأعمدة باحتمالاتها المتعددة
        const singleAcc = cellStr(
          get(
            r,
            "الحساب",
            "اسم الحساب",
            "الطرف",
            "اسم_الحساب",
            "حساب",
            "الحساب/الطرف",
            "اسم الحساب / الطرف",
            "اسم الطرف",
            "الطرف",
            "account",
            "account name",
            "party",
          ),
        );
        let debitAcc = cellStr(
          get(
            r,
            "الحساب المدين",
            "حساب مدين",
            "الطرف المدين",
            "طرف مدين",
            "اسم الحساب المدين",
            "اسم حساب مدين",
            "مدين (الحساب)",
            "ح/ مدين",
            "ح/مدين",
            "من ح/",
            "من ح /",
            "من حساب",
            "debit account",
            "debit account name",
            "account debit",
            "from account",
          ),
        );
        let creditAcc = cellStr(
          get(
            r,
            "الحساب الدائن",
            "حساب دائن",
            "الطرف الدائن",
            "طرف دائن",
            "اسم الحساب الدائن",
            "اسم حساب دائن",
            "دائن (الحساب)",
            "ح/ دائن",
            "ح/دائن",
            "إلى ح/",
            "الى ح/",
            "إلى ح /",
            "الى حساب",
            "إلى حساب",
            "credit account",
            "credit account name",
            "account credit",
            "to account",
          ),
        );

        const debitValue = parseJournalAmount(
          get(
            r,
            "مدين",
            "المبلغ المدين",
            "مبلغ مدين",
            "مبالغ مدينة",
            "منه",
            "مدين ريال",
            "debit",
            "debit amount",
            "dr",
          ),
        );
        const creditValue = parseJournalAmount(
          get(
            r,
            "دائن",
            "المبلغ الدائن",
            "مبلغ دائن",
            "مبالغ دائنة",
            "له",
            "دائن ريال",
            "credit",
            "credit amount",
            "cr",
          ),
        );
        const unifiedAmount = parseJournalAmount(
          get(r, "المبلغ", "القيمة", "amount", "transaction amount", "value"),
        );
        const transactionType = cellStr(
          get(r, "نوع الحركة", "النوع", "الاتجاه", "direction", "transaction type", "type"),
        ).toLowerCase();
        let debit = debitValue;
        let credit = creditValue;
        if (!debit && !credit && unifiedAmount) {
          const isCredit = /دائن|له|إيداع|وارد|credit|income|deposit/.test(transactionType);
          if (isCredit) credit = unifiedAmount;
          else debit = unifiedAmount;
        }

        if (
          useLegacyJournalImport &&
          !description &&
          !singleAcc &&
          !debitAcc &&
          !creditAcc &&
          !debitValue &&
          !creditValue &&
          !unifiedAmount
        )
          return;
        if (!description)
          description =
            singleAcc || debitAcc || creditAcc || previousJournalDescription || "قيد مستورد";
        if (description !== "قيد مستورد") previousJournalDescription = description;

        // عند وجود عمود حساب موحد، اربط الاسم بالجانب ذي المبلغ.
        // وإذا كان السطر يمثل طرفين بمبلغين ولا توجد أسماء منفصلة لهما،
        // نعرض الطرف المقابل بوصفه موضحاً في البيان بدلاً من تكرار اسم الحساب أو تركه فارغاً.
        if (singleAcc) {
          if (debit > 0 && credit > 0 && !debitAcc && !creditAcc) {
            debitAcc = singleAcc;
            creditAcc = `الطرف المقابل موضح في البيان: ${description}`;
          } else {
            if (!debitAcc && debit > 0) debitAcc = singleAcc;
            if (!creditAcc && credit > 0) creditAcc = singleAcc;
          }
        }

        const hasDebitAmount = debit > 0;
        const hasCreditAmount = credit > 0;
        if (hasDebitAmount && hasCreditAmount && debitAcc && !creditAcc) {
          creditAcc = `الطرف المقابل موضح في البيان: ${description}`;
        } else if (hasDebitAmount && hasCreditAmount && creditAcc && !debitAcc) {
          debitAcc = `الطرف المقابل موضح في البيان: ${description}`;
        }

        // قراءة التاريخ ومعالجة الأرقام التسلسلية للإكسل
        const rawDate = get(
          r,
          "التاريخ",
          "تاريخ",
          "تاريخ السند",
          "تاريخ القيد",
          "التاريخ الميلادي",
          "تاريخ العملية",
          "تاريخ الحركة",
          "اليوم",
          "تاريخه",
          "date",
          "doc date",
          "posting date",
          "transaction date",
        );
        let parsedDate = toDate(rawDate) || headerDate || today;
        if (!parsedDate && rawDate) {
          const num = Number(rawDate);
          if (!isNaN(num) && num > 30000 && num < 60000) {
            const d = XLSX.SSF.parse_date_code(num);
            if (d)
              parsedDate = `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
          }
        }

        result.journal.push({
          id: uid(),
          date: parsedDate,
          formNo: cellStr(
            get(
              r,
              "رقم الاستمارة",
              "الاستمارة",
              "استمارة",
              "رقم المستند",
              "المستند",
              "مستند",
              "رقم السند",
              "سند",
              "رقم القيد",
              "قيد",
              "م",
              "entry number",
              "document number",
              "voucher number",
            ),
          ),
          settlement: "",
          description,
          account: debitAcc || creditAcc || singleAcc,
          debitAccount: debitAcc,
          creditAccount: creditAcc,
          debit,
          credit,
        });
      });
    } else if (kind === "installments") {
      rows.forEach((r) => {
        const name = cellStr(get(r, "الاسم"));
        if (!name) return;
        const payments: Record<string, number> = {};
        INSTALLMENT_MONTHS.forEach((m) => (payments[m] = parseNumericValue(get(r, m))));
        const fees = parseNumericValue(get(r, "رسوم الدراسة", "الرسوم", "رسوم"));
        const prevDue = parseNumericValue(get(r, "المتبقي من 2025", "المتبقي السابق", "عليه"));
        const totalPaid = Object.values(payments).reduce((s, v) => s + v, 0);
        result.installments.push({
          no: get(r, "م") ? Number(get(r, "م")) : null,
          name,
          batch: cellStr(get(r, "الدفعة")),
          specialty: cellStr(get(r, "التخصص")),
          fees,
          prevDue,
          payments,
          totalPaid,
          remaining: prevDue - totalPaid,
          notes: cellStr(get(r, "الملاحظات")),
          phone: cellStr(get(r, "الجوال")),
        });
      });
    }
  }
  return result;
}

function buildMonthlySheet(
  journal: Journal[],
  year: number,
  month: number,
  XLSX: typeof XLSXTypes,
): XLSXTypes.WorkSheet {
  const map: Record<string, { prevD: number; prevC: number; curD: number; curC: number }> = {};
  STATEMENT_GROUPS.forEach((g) =>
    g.accounts.forEach((a) => (map[normName(a)] = { prevD: 0, prevC: 0, curD: 0, curC: 0 })),
  );
  journal.forEach((j) => {
    const parsedDate = parseJournalDateForReport(j.date);
    if (!parsedDate || parsedDate.year !== year) return;
    const m = parsedDate.month;
    if (m > month) return;
    const isCurrent = m === month;
    const debitRaw = j.debitAccount || j.debitCol || j.account || "";
    const creditRaw = j.creditAccount || j.creditCol || (j.credit ? j.account : "") || "";

    const dMatched = matchStatementAccount(debitRaw);
    const cMatched = matchStatementAccount(creditRaw);

    const dKey = dMatched ? normName(dMatched) : normName(debitRaw);
    const cKey = cMatched ? normName(cMatched) : normName(creditRaw);

    if (dKey && map[dKey]) {
      if (isCurrent) map[dKey].curD += +j.debit || 0;
      else map[dKey].prevD += +j.debit || 0;
    }
    if (cKey && map[cKey]) {
      if (isCurrent) map[cKey].curC += +j.credit || 0;
      else map[cKey].prevC += +j.credit || 0;
    }
  });

  const rows: (string | number)[][] = [];
  rows.push([STATEMENT_TITLE, "", "", "", "", "", "", "", ""]);
  rows.push([
    `المحافظة: ${STATEMENT_GOV}`,
    "",
    `مكتب: ${STATEMENT_OFFICE}`,
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  rows.push([`عن شهر ${MONTHLY_NAMES[month - 1]} ${year}م`, "", "", "", "", "", "", "", ""]);
  rows.push([
    "بيان أنواع الحسابات الوسيطة",
    `الرصيد في 1/1/${year} مدين`,
    `الرصيد في 1/1/${year} دائن`,
    `عمليات شهر ${MONTHLY_NAMES[month - 1]} مدين`,
    `عمليات شهر ${MONTHLY_NAMES[month - 1]} دائن`,
    "الجملة مدين",
    "الجملة دائن",
    `الرصيد في ${year}/${month} مدين`,
    `الرصيد في ${year}/${month} دائن`,
  ]);

  let GPD = 0,
    GPC = 0,
    GCD = 0,
    GCC = 0;
  STATEMENT_GROUPS.forEach((g) => {
    rows.push([g.title, "", "", "", "", "", "", "", ""]);
    let gPD = 0,
      gPC = 0,
      gCD = 0,
      gCC = 0;
    g.accounts.forEach((a) => {
      const r = map[normName(a)] || { prevD: 0, prevC: 0, curD: 0, curC: 0 };
      const totD = r.prevD + r.curD;
      const totC = r.prevC + r.curC;
      const balD = Math.max(0, totD - totC);
      const balC = Math.max(0, totC - totD);
      gPD += r.prevD;
      gPC += r.prevC;
      gCD += r.curD;
      gCC += r.curC;
      rows.push([a, r.prevD, r.prevC, r.curD, r.curC, totD, totC, balD, balC]);
    });
    GPD += gPD;
    GPC += gPC;
    GCD += gCD;
    GCC += gCC;
    rows.push([
      "جملة " + g.title,
      gPD,
      gPC,
      gCD,
      gCC,
      gPD + gCD,
      gPC + gCC,
      Math.max(0, gPD + gCD - gPC - gCC),
      Math.max(0, gPC + gCC - gPD - gCD),
    ]);
  });
  rows.push([
    "الإجمالي العام",
    GPD,
    GPC,
    GCD,
    GCC,
    GPD + GCD,
    GPC + GCC,
    Math.max(0, GPD + GCD - GPC - GCC),
    Math.max(0, GPC + GCC - GPD - GCD),
  ]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [
    { wch: 42 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
  ];
  ws["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 8 } },
  ];
  return ws;
}

function buildQuarterlySheet(
  journal: Journal[],
  year: number,
  quarter: number,
  XLSX: typeof XLSXTypes,
): XLSXTypes.WorkSheet {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = quarter * 3;
  const map: Record<string, { prevD: number; prevC: number; curD: number; curC: number }> = {};
  STATEMENT_GROUPS.forEach((g) =>
    g.accounts.forEach((a) => (map[normName(a)] = { prevD: 0, prevC: 0, curD: 0, curC: 0 })),
  );
  journal.forEach((j) => {
    const parsedDate = parseJournalDateForReport(j.date);
    if (!parsedDate || parsedDate.year !== year) return;
    const m = parsedDate.month;
    if (m > endMonth) return;
    const isCurrent = m >= startMonth && m <= endMonth;
    const debitRaw = j.debitAccount || j.debitCol || j.account || "";
    const creditRaw = j.creditAccount || j.creditCol || (j.credit ? j.account : "") || "";

    const dMatched = matchStatementAccount(debitRaw);
    const cMatched = matchStatementAccount(creditRaw);

    const dKey = dMatched ? normName(dMatched) : normName(debitRaw);
    const cKey = cMatched ? normName(cMatched) : normName(creditRaw);

    if (dKey && map[dKey]) {
      if (isCurrent) map[dKey].curD += +j.debit || 0;
      else map[dKey].prevD += +j.debit || 0;
    }
    if (cKey && map[cKey]) {
      if (isCurrent) map[cKey].curC += +j.credit || 0;
      else map[cKey].prevC += +j.credit || 0;
    }
  });

  const qNames = ["الأول", "الثاني", "الثالث", "الرابع"];
  const periodLabel = `الربع ${qNames[quarter - 1]} (${MONTHLY_NAMES[startMonth - 1]} - ${MONTHLY_NAMES[endMonth - 1]}) ${year}م`;
  const lastDay = new Date(year, endMonth, 0).getDate();

  const rows: (string | number)[][] = [];
  rows.push([STATEMENT_TITLE, "", "", "", "", "", "", "", ""]);
  rows.push([
    `المحافظة: ${STATEMENT_GOV}`,
    "",
    `مكتب: ${STATEMENT_OFFICE}`,
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  rows.push([`حساب المدة - ${periodLabel}`, "", "", "", "", "", "", "", ""]);
  rows.push([
    "بيان أنواع الحسابات الوسيطة",
    `الرصيد في ${year}/${startMonth}/1 مدين`,
    `الرصيد في ${year}/${startMonth}/1 دائن`,
    `حساب المدة الربع ${qNames[quarter - 1]} مدين`,
    `حساب المدة الربع ${qNames[quarter - 1]} دائن`,
    "الجملة مدين",
    "الجملة دائن",
    `الرصيد في ${year}/${endMonth}/${lastDay} مدين`,
    `الرصيد في ${year}/${endMonth}/${lastDay} دائن`,
  ]);

  let GPD = 0,
    GPC = 0,
    GCD = 0,
    GCC = 0;
  STATEMENT_GROUPS.forEach((g) => {
    rows.push([g.title, "", "", "", "", "", "", "", ""]);
    let gPD = 0,
      gPC = 0,
      gCD = 0,
      gCC = 0;
    g.accounts.forEach((a) => {
      const r = map[normName(a)] || { prevD: 0, prevC: 0, curD: 0, curC: 0 };
      const totD = r.prevD + r.curD;
      const totC = r.prevC + r.curC;
      const balD = Math.max(0, totD - totC);
      const balC = Math.max(0, totC - totD);
      gPD += r.prevD;
      gPC += r.prevC;
      gCD += r.curD;
      gCC += r.curC;
      rows.push([a, r.prevD, r.prevC, r.curD, r.curC, totD, totC, balD, balC]);
    });
    GPD += gPD;
    GPC += gPC;
    GCD += gCD;
    GCC += gCC;
    rows.push([
      "جملة " + g.title,
      gPD,
      gPC,
      gCD,
      gCC,
      gPD + gCD,
      gPC + gCC,
      Math.max(0, gPD + gCD - gPC - gCC),
      Math.max(0, gPC + gCC - gPD - gCD),
    ]);
  });
  rows.push([
    "الإجمالي العام",
    GPD,
    GPC,
    GCD,
    GCC,
    GPD + GCD,
    GPC + GCC,
    Math.max(0, GPD + GCD - GPC - GCC),
    Math.max(0, GPC + GCC - GPD - GCD),
  ]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [
    { wch: 42 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
  ];
  ws["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 8 } },
  ];
  return ws;
}

export async function exportMonthlyStatement(
  journal: Journal[],
  year: number,
  reportDate?: string,
) {
  const XLSX = await import("xlsx");
  const {
    appendXlsxSheet,
    createExcelWorkbook,
    downloadWorkbook,
    getExcelPalette,
    loadReportLetterhead,
    formatReportDate,
  } = await loadExcelExportTools();
  const dateValue = reportDate || new Date().toISOString().slice(0, 10);
  const reportDateLabel = formatReportDate(dateValue);
  const workbook = await createExcelWorkbook();
  const imageId = await loadReportLetterhead(workbook);
  for (let m = 1; m <= 12; m++) {
    const source = buildMonthlySheet(journal, year, m, XLSX);
    const range = XLSX.utils.decode_range(source["!ref"] || "A1");
    appendXlsxSheet(
      workbook,
      source,
      `شهر ${MONTHLY_NAMES[m - 1]}`,
      {
        title: `الحساب الشهري - شهر ${MONTHLY_NAMES[m - 1]} ${year}م`,
        reportDateLabel,
        recordCount: journal.length,
        totalColumns: range.e.c - range.s.c + 1,
        palette: getExcelPalette("الحساب الشهري"),
      },
      imageId,
    );
  }
  const qNames = ["الأول", "الثاني", "الثالث", "الرابع"];
  for (let q = 1; q <= 4; q++) {
    const source = buildQuarterlySheet(journal, year, q, XLSX);
    const range = XLSX.utils.decode_range(source["!ref"] || "A1");
    appendXlsxSheet(
      workbook,
      source,
      `حساب المدة - ${qNames[q - 1]}`,
      {
        title: `حساب المدة - الربع ${qNames[q - 1]} ${year}م`,
        reportDateLabel,
        recordCount: journal.length,
        totalColumns: range.e.c - range.s.c + 1,
        palette: getExcelPalette("الحساب الشهري"),
      },
      imageId,
    );
  }
  await downloadWorkbook(workbook, `كشف_الحساب_الشهري_${year}_${dateValue}.xlsx`);
}

export function buildMonthlyStatementRows(
  journal: Journal[],
  year: number,
  startMonth: number,
  endMonth: number,
) {
  const map: Record<string, { prevD: number; prevC: number; curD: number; curC: number }> = {};
  const unmatchedEntries: Array<{
    id: string;
    date: string;
    side: "مدين" | "دائن";
    account: string;
    amount: number;
  }> = [];
  STATEMENT_GROUPS.forEach((g) =>
    g.accounts.forEach((a) => (map[normName(a)] = { prevD: 0, prevC: 0, curD: 0, curC: 0 })),
  );

  journal.forEach((j) => {
    const parsedDate = parseJournalDateForReport(j.date);
    if (!parsedDate || parsedDate.year !== year) return;
    const m = parsedDate.month;
    if (m < 1 || m > 12 || m > endMonth) return;
    const isCurrent = m >= startMonth && m <= endMonth;

    const debitRaw = j.debitAccount || j.account || j.debitCol || "";
    const creditRaw = j.creditAccount || (j.credit ? j.account : "") || j.creditCol || "";
    const debitAmount = Number(j.debit) || 0;
    const creditAmount = Number(j.credit) || 0;
    const dMatchedName = matchStatementAccount(debitRaw);
    const cMatchedName = matchStatementAccount(creditRaw);
    const dKey = dMatchedName ? normName(dMatchedName) : "";
    const cKey = cMatchedName ? normName(cMatchedName) : "";

    if (debitAmount !== 0) {
      if (dKey && map[dKey]) {
        if (isCurrent) map[dKey].curD += debitAmount;
        else map[dKey].prevD += debitAmount;
      } else {
        unmatchedEntries.push({
          id: j.id,
          date: String(j.date || ""),
          side: "مدين",
          account: String(debitRaw || "اسم الحساب غير محدد"),
          amount: debitAmount,
        });
      }
    }
    if (creditAmount !== 0) {
      if (cKey && map[cKey]) {
        if (isCurrent) map[cKey].curC += creditAmount;
        else map[cKey].prevC += creditAmount;
      } else {
        unmatchedEntries.push({
          id: j.id,
          date: String(j.date || ""),
          side: "دائن",
          account: String(creditRaw || "اسم الحساب غير محدد"),
          amount: creditAmount,
        });
      }
    }
  });
  return {
    map,
    unmatchedEntries,
    groups: STATEMENT_GROUPS,
    title: STATEMENT_TITLE,
    office: STATEMENT_OFFICE,
    gov: STATEMENT_GOV,
  };
}

function buildPeriodicStatementSheet(
  journal: Journal[],
  year: number,
  startMonth: number,
  endMonth: number,
  periodLabel: string,
  movementLabel: string,
  XLSX: typeof XLSXTypes,
): XLSXTypes.WorkSheet {
  const { map, groups, title, office, gov } = buildMonthlyStatementRows(
    journal,
    year,
    startMonth,
    endMonth,
  );
  const lastDay = new Date(year, endMonth, 0).getDate();
  const rows: (string | number)[][] = [];

  rows.push([title, "", "", "", "", "", "", "", ""]);
  rows.push([`المحافظة: ${gov}`, "", `مكتب: ${office}`, "", "", "", "", "", ""]);
  rows.push([`تقرير مالي عن: ${periodLabel}`, "", "", "", "", "", "", "", ""]);
  rows.push([
    "بيان أنواع الحسابات الوسيطة",
    `الرصيد قبل الفترة حتى ${year}/${startMonth}/1 مدين`,
    `الرصيد قبل الفترة حتى ${year}/${startMonth}/1 دائن`,
    `${movementLabel} مدين`,
    `${movementLabel} دائن`,
    "الجملة مدين",
    "الجملة دائن",
    `الرصيد الختامي في ${year}/${endMonth}/${lastDay} مدين`,
    `الرصيد الختامي في ${year}/${endMonth}/${lastDay} دائن`,
  ]);

  let GPD = 0,
    GPC = 0,
    GCD = 0,
    GCC = 0;
  groups.forEach((g) => {
    rows.push([g.title, "", "", "", "", "", "", "", ""]);
    let gPD = 0,
      gPC = 0,
      gCD = 0,
      gCC = 0;
    g.accounts.forEach((a) => {
      const r = map[normName(a)] || { prevD: 0, prevC: 0, curD: 0, curC: 0 };
      const totD = r.prevD + r.curD;
      const totC = r.prevC + r.curC;
      const balD = Math.max(0, totD - totC);
      const balC = Math.max(0, totC - totD);
      gPD += r.prevD;
      gPC += r.prevC;
      gCD += r.curD;
      gCC += r.curC;
      rows.push([a, r.prevD, r.prevC, r.curD, r.curC, totD, totC, balD, balC]);
    });
    GPD += gPD;
    GPC += gPC;
    GCD += gCD;
    GCC += gCC;
    rows.push([
      `جملة ${g.title}`,
      gPD,
      gPC,
      gCD,
      gCC,
      gPD + gCD,
      gPC + gCC,
      Math.max(0, gPD + gCD - gPC - gCC),
      Math.max(0, gPC + gCC - gPD - gCD),
    ]);
  });
  rows.push([
    "الإجمالي العام",
    GPD,
    GPC,
    GCD,
    GCC,
    GPD + GCD,
    GPC + GCC,
    Math.max(0, GPD + GCD - GPC - GCC),
    Math.max(0, GPC + GCC - GPD - GCD),
  ]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [
    { wch: 42 },
    { wch: 17 },
    { wch: 17 },
    { wch: 17 },
    { wch: 17 },
    { wch: 14 },
    { wch: 14 },
    { wch: 17 },
    { wch: 17 },
  ];
  ws["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 8 } },
  ];
  if (!ws["!views"]) ws["!views"] = [];
  ws["!views"].push({ RTL: true });
  return ws;
}

export async function exportPeriodicStatement(
  journal: Journal[],
  year: number,
  selection: ReportPeriodSelection & { reportDate?: string },
) {
  const XLSX = await import("xlsx");
  const {
    appendXlsxSheet,
    createExcelWorkbook,
    downloadWorkbook,
    getExcelPalette,
    loadReportLetterhead,
    formatReportDate,
  } = await loadExcelExportTools();
  const { startMonth, endMonth } = getPeriodRange(selection);
  const periodLabel = getReportPeriodLabel(selection);
  const movementLabel = getReportMovementLabel(selection);
  const dateValue = selection.reportDate || new Date().toISOString().slice(0, 10);
  const source = buildPeriodicStatementSheet(
    journal,
    year,
    startMonth,
    endMonth,
    periodLabel,
    movementLabel,
    XLSX,
  );
  const range = XLSX.utils.decode_range(source["!ref"] || "A1");
  const workbook = await createExcelWorkbook();
  const imageId = await loadReportLetterhead(workbook);
  appendXlsxSheet(
    workbook,
    source,
    `تقرير ${periodLabel}`.slice(0, 31),
    {
      title: `تقرير مالي عن: ${periodLabel}`,
      reportDateLabel: formatReportDate(dateValue),
      recordCount: journal.length,
      totalColumns: range.e.c - range.s.c + 1,
      palette: getExcelPalette("الحساب الشهري"),
    },
    imageId,
  );
  await downloadWorkbook(workbook, `تقرير_الحساب_${year}_${dateValue}.xlsx`);
}

function buildRevenueSheet(
  revenue: Record<string, number>,
  year: number,
  month: number,
  XLSX: typeof XLSXTypes,
): XLSXTypes.WorkSheet {
  const getVal = (m: number, key: string) => revenue[`${year}-${m}-${key}`] || 0;
  const sumPrev = (key: string) => {
    let s = 0;
    for (let m = 1; m < month; m++) s += getVal(m, key);
    return s;
  };

  const types: Record<string, { cur: number; prev: number }> = {};
  const itemsAgg: Record<string, { cur: number; prev: number }> = {};
  const sectionsAgg: Record<string, { cur: number; prev: number }> = {};
  const chaptersAgg: Record<string, { cur: number; prev: number }> = {};
  let grandCur = 0,
    grandPrev = 0;
  REV.chapters.forEach((ch) => {
    let cCur = 0,
      cPrev = 0;
    ch.sections.forEach((sec) => {
      let sCur = 0,
        sPrev = 0;
      sec.items.forEach((it) => {
        let iCur = 0,
          iPrev = 0;
        it.types.forEach((t) => {
          const k = `${ch.no}-${sec.no}-${it.no}-${t.no}`;
          const cur = getVal(month, k),
            prev = sumPrev(k);
          types[k] = { cur, prev };
          iCur += cur;
          iPrev += prev;
        });
        itemsAgg[`${ch.no}-${sec.no}-${it.no}`] = { cur: iCur, prev: iPrev };
        sCur += iCur;
        sPrev += iPrev;
      });
      sectionsAgg[`${ch.no}-${sec.no}`] = { cur: sCur, prev: sPrev };
      cCur += sCur;
      cPrev += sPrev;
    });
    chaptersAgg[`${ch.no}`] = { cur: cCur, prev: cPrev };
    grandCur += cCur;
    grandPrev += cPrev;
  });

  const ws: XLSXTypes.WorkSheet = {};
  const merges: XLSXTypes.Range[] = [];

  ws["I2"] = { v: "كشف الحساب الشهري للموارد", t: "s" };
  merges.push(XLSX.utils.decode_range("E2:F2"));
  ws["B3"] = { v: "المجلس اليمني للاختصاصات الطبية", t: "s" };
  merges.push(XLSX.utils.decode_range("B3:F3"));
  ws["H3"] = { v: `${year}  عن شهر ${MONTHLY_NAMES[month - 1]} من العام المالي`, t: "s" };
  merges.push(XLSX.utils.decode_range("H3:L3"));

  ws["A4"] = { v: "بيان مفردات الموارد", t: "s" };
  merges.push(XLSX.utils.decode_range("A4:B5"));
  ["C4", "D4", "E4", "F4"].forEach((c, i) => {
    ws[c] = { v: ["الباب", "الفصل", "البند", "النوع"][i], t: "s" };
    merges.push(XLSX.utils.decode_range(`${c}:${c[0]}5`));
  });
  ws["H4"] = { v: "الشهر الجاري", t: "s" };
  merges.push(XLSX.utils.decode_range("H4:I4"));
  ws["J4"] = { v: "الأشهر السابقة", t: "s" };
  merges.push(XLSX.utils.decode_range("J4:K4"));
  ws["L4"] = { v: "الجملة", t: "s" };
  merges.push(XLSX.utils.decode_range("L4:M4"));
  ws["H5"] = { v: "ف", t: "s" };
  ws["I5"] = { v: "ريال", t: "s" };
  ws["J5"] = { v: "ف", t: "s" };
  ws["K5"] = { v: "ريال", t: "s" };
  ws["L5"] = { v: "ف", t: "s" };
  ws["M5"] = { v: "ريال", t: "s" };

  let row = 6;
  const numCell = (r: number, col: string, v: number) => {
    if (v) ws[`${col}${r}`] = { v, t: "n" };
  };
  const sumRow = (r: number, col: string, cur: number, prev: number, total = true) => {
    numCell(r, "I", cur);
    numCell(r, "K", prev);
    if (total) ws[`M${r}`] = { f: `I${r}+K${r}`, v: cur + prev, t: "n" };
  };

  ws[`A${row}`] = { v: "إجمالي الموارد", t: "s" };
  merges.push(XLSX.utils.decode_range(`A${row}:B${row}`));
  sumRow(row, "I", grandCur, grandPrev);
  row++;

  REV.chapters.forEach((ch) => {
    if (ch.sections.length === 0) return;
    ws[`A${row}`] = { v: ch.longTitle || ch.title, t: "s" };
    merges.push(XLSX.utils.decode_range(`A${row}:B${row}`));
    ws[`C${row}`] = { v: ch.no, t: "n" };
    sumRow(row, "I", chaptersAgg[ch.no].cur, chaptersAgg[ch.no].prev);
    row++;
    ch.sections.forEach((sec) => {
      ws[`A${row}`] = { v: sec.title, t: "s" };
      merges.push(XLSX.utils.decode_range(`A${row}:B${row}`));
      ws[`D${row}`] = { v: sec.no, t: "n" };
      sumRow(
        row,
        "I",
        sectionsAgg[`${ch.no}-${sec.no}`].cur,
        sectionsAgg[`${ch.no}-${sec.no}`].prev,
      );
      row++;
      sec.items.forEach((it) => {
        ws[`A${row}`] = { v: it.title, t: "s" };
        merges.push(XLSX.utils.decode_range(`A${row}:B${row}`));
        ws[`E${row}`] = { v: it.no, t: "n" };
        sumRow(
          row,
          "I",
          itemsAgg[`${ch.no}-${sec.no}-${it.no}`].cur,
          itemsAgg[`${ch.no}-${sec.no}-${it.no}`].prev,
        );
        row++;
        it.types.forEach((t) => {
          const k = `${ch.no}-${sec.no}-${it.no}-${t.no}`;
          const v = types[k];
          ws[`A${row}`] = { v: t.title, t: "s" };
          merges.push(XLSX.utils.decode_range(`A${row}:B${row}`));
          ws[`F${row}`] = { v: t.no, t: "n" };
          sumRow(row, "I", v.cur, v.prev);
          row++;
        });
      });
    });
  });

  const order = ["اﻷول", "الثاني", "الثالث", "الرابع", "الخامس"];
  REV.chapters.forEach((ch) => {
    const agg = chaptersAgg[ch.no] || { cur: 0, prev: 0 };
    ws[`A${row}`] = { v: `جملة الباب ${order[ch.no - 1]} : ${ch.title}`, t: "s" };
    merges.push(XLSX.utils.decode_range(`A${row}:F${row}`));
    sumRow(row, "I", agg.cur, agg.prev);
    row++;
  });

  ws[`A${row}`] = { v: "اجمالي عام الموارد", t: "s" };
  merges.push(XLSX.utils.decode_range(`A${row}:F${row}`));
  sumRow(row, "I", grandCur, grandPrev);

  ws["!ref"] = `A1:M${row}`;
  ws["!cols"] = [
    { wch: 13 },
    { wch: 35 },
    { wch: 5 },
    { wch: 5 },
    { wch: 5 },
    { wch: 5 },
    { wch: 2 },
    { wch: 4 },
    { wch: 16 },
    { wch: 4 },
    { wch: 16 },
    { wch: 4 },
    { wch: 16 },
  ];
  ws["!merges"] = merges;
  return ws;
}

export async function exportRevenueStatement(
  revenue: Record<string, number>,
  year: number,
  reportDate?: string,
) {
  const XLSX = await import("xlsx");
  const {
    appendXlsxSheet,
    createExcelWorkbook,
    downloadWorkbook,
    getExcelPalette,
    loadReportLetterhead,
    formatReportDate,
  } = await loadExcelExportTools();
  const dateValue = reportDate || new Date().toISOString().slice(0, 10);
  const reportDateLabel = formatReportDate(dateValue);
  const workbook = await createExcelWorkbook();
  const imageId = await loadReportLetterhead(workbook);
  for (let m = 1; m <= 12; m++) {
    const source = buildRevenueSheet(revenue, year, m, XLSX);
    const range = XLSX.utils.decode_range(source["!ref"] || "A1");
    appendXlsxSheet(
      workbook,
      source,
      `الايرادات شهر ${m}`,
      {
        title: `كشف الحساب الشهري للموارد - شهر ${MONTHLY_NAMES[m - 1]} ${year}م`,
        reportDateLabel,
        recordCount: Object.keys(revenue).filter((key) => key.startsWith(`${year}-${m}-`)).length,
        totalColumns: range.e.c - range.s.c + 1,
        palette: getExcelPalette("الإيرادات"),
      },
      imageId,
    );
  }
  await downloadWorkbook(workbook, `كشف_الايرادات_${year}_${dateValue}.xlsx`);
}
