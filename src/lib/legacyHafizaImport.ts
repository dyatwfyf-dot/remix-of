import * as XLSX from "xlsx";
import type { Account, Hafiza, Installment, Journal } from "./store";
import { DEBIT_FIRST, DEBIT_LAST, CREDIT_FIRST, CREDIT_LAST } from "./journalTemplate";

// This module intentionally preserves the November 4, 2026 Hafiza behavior.
// Keep it independent from the adaptive shared importer used by the other tabs.
const INSTALLMENT_MONTHS = [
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

export type LegacyHafizaImportResult = {
  hafiza: Hafiza[];
  accounts: Account[];
  journal: Journal[];
  installments: Installment[];
  revenue: Record<string, number>;
};

const parseNumericValue = (value: unknown): number =>
  value === "" || value == null ? 0 : Number(value) || 0;

const normHeader = (value: unknown): string =>
  String(value ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/[\u0649\u064A]/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/[()[\]./\\،,:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export async function importLegacyHafizaExcel(
  source: File | ArrayBuffer,
  _fileName?: string,
): Promise<LegacyHafizaImportResult> {
  const buf = source instanceof ArrayBuffer ? source : await source.arrayBuffer();
  const wb = XLSX.read(buf);

  const result: LegacyHafizaImportResult = {
    hafiza: [],
    accounts: [],
    journal: [],
    installments: [],
    revenue: {},
  };

  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const toDate = (value: unknown): string => {
    if (!value) return "";
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === "number") {
      const date = XLSX.SSF.parse_date_code(value);
      if (date) {
        return `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
      }
    }
    const text = String(value).trim();
    const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
    return text;
  };
  const norm = (value: unknown) =>
    String(value ?? "")
      .replace(/\s+/g, " ")
      .trim();
  const cellStr = (value: unknown): string => {
    if (value == null || value === "") return "";
    return String(value).trim();
  };

  const detectKind = (sheetName: string, cols: string[]) => {
    const n = sheetName;
    if (n.includes("ايراد") || n.includes("إيراد") || n.includes("موارد")) return "revenue";
    if (
      n.includes("كشف") ||
      n.includes("حساب المدة") ||
      n.includes("شهر يناير") ||
      n.includes("شهر فبراير")
    )
      return "monthly";
    if (n.includes("قسط") || n.includes("الأقساط") || n.includes("الاقساط")) return "installments";
    if (n.includes("حافظ") || n.includes("حوافظ")) return "hafiza";
    if (n.includes("يومية") || n.includes("اليومية") || n.includes("قيود")) return "journal";
    if (n.includes("الحساب") || n.includes("حساب")) return "account";
    const has = (value: string) => cols.some((column) => column.includes(value));
    if (has("الحساب المدين") || (has("مدين") && has("دائن"))) return "journal";
    if (has("الإيرادات") || has("المصروفات") || has("الرصيد")) return "account";
    if (INSTALLMENT_MONTHS.some((month) => has(month))) return "installments";
    if (has("مبلغ التوريد") || has("رقم الحافظة")) return "hafiza";
    return null;
  };

  const findHeaderRow = (aoa: unknown[][]): number => {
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
    for (let i = 0; i < Math.min(aoa.length, 15); i++) {
      const row = (aoa[i] || []).map(norm);
      const hits = row.filter((cell) => markers.some((marker) => cell.includes(marker))).length;
      if (hits >= 2) return i;
    }
    return 0;
  };

  const sheetToRows = (sheet: XLSX.WorkSheet): Record<string, unknown>[] => {
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      blankrows: false,
    });
    if (!aoa.length) return [];
    const headerIdx = findHeaderRow(aoa as unknown[][]);
    const headers = ((aoa[headerIdx] as unknown[]) || []).map(normHeader);
    const out: Record<string, unknown>[] = [];
    for (let i = headerIdx + 1; i < aoa.length; i++) {
      const row = aoa[i] as unknown[];
      if (!row || row.every((cell) => cell === "" || cell == null)) continue;
      const obj: Record<string, unknown> = {};
      headers.forEach((header, index) => {
        if (header) obj[header] = row[index];
      });
      out.push(obj);
    }
    return out;
  };

  const get = (row: Record<string, unknown>, ...keys: string[]): unknown => {
    for (const key of keys) {
      const value = row[normHeader(key)];
      if (value !== undefined && value !== "") return value;
    }
    return "";
  };

  // The old importer tried this template before ordinary Hafiza rows. A
  // non-empty journal template therefore causes the sheet to be skipped here.
  const hasLegacyJournalRows = (sheet: XLSX.WorkSheet): boolean => {
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      blankrows: false,
    });
    if (aoa.length < 5) return false;
    const row4 = (aoa[3] as unknown[]) || [];
    const az = norm(row4[51]);
    const isTemplate =
      az.includes("المبلغ الكلي") || norm((aoa[1] as unknown[])?.[5]).includes("اليومية العامة");
    if (!isTemplate) return false;

    for (let i = 4; i < aoa.length; i++) {
      const row = aoa[i] as unknown[];
      if (!row || row.every((cell) => cell === "" || cell == null)) continue;
      const desc = norm(row[3]);
      const date = row[2];
      if (!date && !desc) continue;
      let debitAmt = 0;
      for (let c = DEBIT_FIRST - 1; c <= DEBIT_LAST - 1; c++) {
        const value = parseNumericValue(row[c]);
        if (value) {
          debitAmt = value;
          break;
        }
      }
      let creditAmt = 0;
      for (let c = CREDIT_FIRST - 1; c <= CREDIT_LAST - 1; c++) {
        const value = parseNumericValue(row[c]);
        if (value) {
          creditAmt = value;
          break;
        }
      }
      if (!debitAmt && !creditAmt && !desc) continue;
      return true;
    }
    return false;
  };

  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet || hasLegacyJournalRows(sheet)) continue;

    const rows = sheetToRows(sheet);
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]!);
    if (detectKind(name, cols) !== "hafiza") continue;

    rows.forEach((row) => {
      const rowName = cellStr(get(row, "الاسم"));
      const hafizaNo = cellStr(get(row, "رقم الحافظة"));
      if (!rowName && !hafizaNo) return;
      result.hafiza.push({
        id: uid(),
        name: rowName,
        batch: cellStr(get(row, "الدفعة")),
        specialty: cellStr(get(row, "التخصص")),
        date: toDate(get(row, "التاريخ")),
        hafizaNo,
        description: cellStr(get(row, "البيان")),
        hafizaAmount: parseNumericValue(get(row, "مبلغ الحافظة")),
        notifyDate: toDate(get(row, "تاريخ التوريد")),
        notifyNo: cellStr(get(row, "رقم الاشعار")),
        notifyAmount: parseNumericValue(get(row, "مبلغ التوريد")),
      });
    });
  }

  return result;
}
