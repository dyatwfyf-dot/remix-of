import * as XLSX from "xlsx";
import type { TraineeFinancialRecord } from "./store";
import database from "@/data/traineeFinancialDatabase.json";
import { TRAINEE_FEE_SCHEDULE_HEADERS, STUDY_YEARS_HEADER } from "./traineeFinancialCalculations";

const HEADERS = database.headers as string[];
const PAYMENT_SUMMARY_HEADERS = [
  "المسدد من رسوم القيد والتسجيل",
  "المسدد من رسوم الامتحان الكتابي الأول",
  "المسدد من رسوم الامتحان الكتابي النهائي",
  "المسدد من رسوم الامتحان السريري الشفوي",
  "المسدد من رسوم الامتحانات",
  "حالة سداد رسوم القيد والتسجيل",
  "حالة سداد رسوم الامتحانات",
  "إجمالي المسدد من رسوم القيد والامتحانات",
  "المتبقي من رسوم القيد والامتحانات",
];
const normalizeHeader = (value: unknown) =>
  String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640\u200B-\u200F\uFEFF]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLocaleLowerCase("ar");

const aliases = new Map<string, string>();
const addAliases = (target: string, values: string[]) =>
  values.forEach((value) => aliases.set(normalizeHeader(value), target));
HEADERS.forEach((header) => addAliases(header, [header]));
[
  [HEADERS[0], ["م", "مسلسل", "تسلسل", "no", "number"]],
  [
    HEADERS[1],
    [
      "رقم السجل",
      "رقم التسجيل",
      "الرقم الأكاديمي",
      "رقم المتدرب",
      "registry number",
      "registration number",
      "record number",
    ],
  ],
  [
    HEADERS[2],
    [
      "الاسم",
      "اسم المتدرب",
      "اسم الطالب",
      "اسم المتدرب حسب الشهادة",
      "اسم الطالب حسب الشهادة",
      "trainee name",
      "student name",
      "name",
    ],
  ],
  [HEADERS[3], ["الدفعة", "رقم الدفعة", "batch", "batch number"]],
  [HEADERS[4], ["المستوى", "المستوى الحالي", "level"]],
  [HEADERS[5], ["التخصص", "المساق", "المساق الطبي", "specialty", "course"]],
  [HEADERS[6], ["رسوم القيد", "رسوم التسجيل", "رسوم قيد وتسجيل", "registration fees"]],
  [HEADERS[7], ["رسوم الدراسة", "الرسوم الدراسية", "الأقساط الدراسية", "tuition fees", "tuition"]],
  ["إجمالي رسوم الامتحانات", ["اجمالي رسوم الاختبارات", "اجمالي الامتحانات", "exam fees total"]],
  ["إجمالي المستحق الكلي (ريال)", ["الاجمالي الكلي", "اجمالي المستحق", "grand total"]],
].forEach(([target, list]) => addAliases(target as string, list as string[]));

const computedHeaders = new Set([
  ...TRAINEE_FEE_SCHEDULE_HEADERS,
  ...PAYMENT_SUMMARY_HEADERS,
  STUDY_YEARS_HEADER,
]);
const resolveHeader = (value: unknown) => aliases.get(normalizeHeader(value)) || null;
const valueIsPresent = (value: unknown) => value !== "" && value !== null && value !== undefined;

export type TraineeFinancialImportResult = {
  records: TraineeFinancialRecord[];
  customColumns: string[];
  sourceSheets: number;
};

export function parseTraineeFinancialExcel(buffer: ArrayBuffer): TraineeFinancialImportResult {
  if (!buffer.byteLength) throw new Error("الملف فارغ أو تعذر قراءة محتواه.");
  const workbook = XLSX.read(new Uint8Array(buffer), {
    type: "array",
    cellDates: true,
    dense: false,
  });
  const records: TraineeFinancialRecord[] = [];
  const customColumns = new Set<string>();
  let sourceSheets = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      raw: true,
      blankrows: false,
    });
    let headerIndex = -1;
    let resolved = new Map<number, string>();
    let bestScore = -1;
    for (let rowIndex = 0; rowIndex < Math.min(matrix.length, 50); rowIndex += 1) {
      const row = matrix[rowIndex] || [];
      const map = new Map<number, string>();
      const used = new Set<string>();
      row.forEach((cell, column) => {
        const target = resolveHeader(cell);
        if (target && !used.has(target)) {
          map.set(column, target);
          used.add(target);
        }
      });
      const hasName = [...map.values()].includes(HEADERS[2]);
      const hasFee = [...map.values()].includes(HEADERS[6]);
      if (!hasName || !hasFee) continue;
      const score = map.size;
      if (score > bestScore) {
        headerIndex = rowIndex;
        resolved = map;
        bestScore = score;
      }
    }
    if (headerIndex < 0) continue; // غلاف/تعليمات أو ورقة غير مطابقة.
    sourceSheets += 1;
    const headers = matrix[headerIndex] || [];
    const sheetColumns = new Map<number, string>(resolved);
    headers.forEach((raw, column) => {
      const header = String(raw ?? "").trim();
      if (!header || sheetColumns.has(column)) return;
      const canonical = resolveHeader(header);
      if (canonical) sheetColumns.set(column, canonical);
      else if (!computedHeaders.has(header) && !HEADERS.includes(header)) {
        sheetColumns.set(column, header);
        customColumns.add(header);
      }
    });
    for (const row of matrix.slice(headerIndex + 1)) {
      if (!row?.some(valueIsPresent)) continue;
      const record: TraineeFinancialRecord = {};
      sheetColumns.forEach((header, column) => {
        const value = row[column];
        if (header && valueIsPresent(value)) record[header] = value as string | number;
      });
      if (!String(record[HEADERS[2]] ?? "").trim()) continue;
      records.push(record);
    }
  }
  if (!sourceSheets)
    throw new Error("لم أجد ورقة بيانات تحتوي أعمدة اسم المتدرب ورسوم القيد والتسجيل.");
  if (!records.length) throw new Error("لم يتم العثور على صفوف متدربين بعد صف العناوين.");
  return { records, customColumns: [...customColumns], sourceSheets };
}
