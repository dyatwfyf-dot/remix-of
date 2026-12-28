import type { Hafiza, TraineeFinancialRecord } from "@/lib/store";
import { calculateTraineeFeeSchedule } from "@/lib/traineeFinancialCalculations";

export const REQUIRED_TRAINEE_FEE_LABELS = [
  "رسوم القيد والتسجيل",
  "رسوم الامتحان الكتابي الأول",
  "رسوم الامتحان الكتابي النهائي",
  "رسوم الامتحان الشفهي",
  "رسوم البحث العلمي",
] as const;

const normalize = (value: unknown) =>
  String(value ?? "")
    .normalize("NFKC")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("ar");

const nameKey = (value: unknown) => normalize(value).replace(/[^\p{L}\p{N}]/gu, "");
const parseAmount = (value: unknown) => {
  const amount =
    typeof value === "number" ? value : Number(String(value ?? "").replace(/[,،٬\s]/g, ""));
  return Number.isFinite(amount) ? amount : 0;
};
const parseDate = (value: unknown): Date | null => {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

export const isInactiveTraineeStatus = (value: unknown) => {
  const status = normalize(value);
  return /(انسحاب\s*اختياري|انقطاع\s*عن\s*التدريب|انقطاع|منسحب|منقطع|انسحب|مستقيل|مفصول|متخرج|خريج)/.test(
    status,
  );
};

const feeCategory = (value: unknown): number => {
  const description = normalize(value);
  if (!description) return -1;
  if (/(بحث\s*علمي|رساله|اطروحه)/.test(description)) return 4;
  if (/(قيد|تسجيل)/.test(description) && !/(كتابي|شفوي|شفهي|سريري|امتحان)/.test(description))
    return 0;
  if (/(كتابي|كتابه|تحريري)/.test(description)) {
    if (/(نهائي|الاخير|ختامي)/.test(description)) return 2;
    if (/(الاول|اول|1)/.test(description)) return 1;
  }
  if (/(شفوي|شفهي|شفويه|سريري|كلينيكي|clinical|oral)/i.test(description)) return 3;
  return -1;
};

const normalizedAliasCache = new WeakMap<string[], string[]>();
const getNormalizedAliases = (aliases: string[]) => {
  let cached = normalizedAliasCache.get(aliases);
  if (!cached) {
    cached = aliases.map((alias) => normalize(alias));
    normalizedAliasCache.set(aliases, cached);
  }
  return cached;
};

const recordValue = (record: TraineeFinancialRecord, aliases: string[]) => {
  for (const alias of aliases) {
    const direct = record[alias];
    if (direct !== undefined && String(direct).trim()) return direct;
  }
  const entries = Object.entries(record);
  const normalizedAliases = getNormalizedAliases(aliases);
  for (const key of normalizedAliases) {
    const match = entries.find(([header]) => normalize(header) === key)?.[1];
    if (match !== undefined && String(match).trim()) return match;
  }
  return "";
};

export type TraineeExamNotification = {
  fee: string;
  date: string;
};

export type TraineeFeeNotification = {
  name: string;
  batch: string;
  unpaidExams: TraineeExamNotification[];
};

const parseScheduleDate = (value: unknown): Date | null => {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const ymd = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dmy = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  const year = ymd ? Number(ymd[1]) : dmy ? Number(dmy[3]) : NaN;
  const month = ymd ? Number(ymd[2]) : dmy ? Number(dmy[2]) : NaN;
  const day = ymd ? Number(ymd[3]) : dmy ? Number(dmy[1]) : NaN;
  if (![year, month, day].every(Number.isFinite)) return null;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
};

const getBatchStartDate = (batch: string, dates: Record<string, string>) => {
  const normalizedBatch = normalize(batch)
    .replace(/^الدفعة\s*/, "")
    .replace(/^دفعة\s*/, "");
  const match = Object.entries(dates || {}).find(
    ([key]) =>
      normalize(key)
        .replace(/^الدفعة\s*/, "")
        .replace(/^دفعة\s*/, "") === normalizedBatch,
  );
  return match?.[1] || "";
};

export function buildTraineeFeeNotifications(
  records: TraineeFinancialRecord[],
  hafiza: Hafiza[],
  batchStudyStartDates: Record<string, string> = {},
  asOf = new Date(),
  targetYear = asOf.getFullYear(),
): TraineeFeeNotification[] {
  const paidByTrainee = new Map<string, Set<number>>();
  const roster: Array<{
    name: string;
    batch: string;
    record: TraineeFinancialRecord;
    key: string;
  }> = [];

  (records || []).forEach((record) => {
    const name = recordValue(record, [
      "اسم المتدرب حسب الشهادة",
      "اسم المتدرب",
      "اسم المتدرب ",
      "اسم الطالب",
      "الاسم الكامل",
      "الاسم",
    ]);
    if (!String(name).trim()) return;
    const status = recordValue(record, ["الحالة الأكاديمية", "الحالة", "وضع المتدرب"]);
    if (isInactiveTraineeStatus(status)) return;
    const key = nameKey(name);
    if (!key) return;
    const batch = String(recordValue(record, ["رقم الدفعة", "الدفعة"])).trim();
    roster.push({ name: String(name).trim(), batch, record, key });
    if (!paidByTrainee.has(key)) paidByTrainee.set(key, new Set<number>());
  });

  const cutoff = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate(), 23, 59, 59, 999);
  (hafiza || []).forEach((receipt) => {
    const key = nameKey(receipt.name);
    const paid = paidByTrainee.get(key);
    if (!paid) return;
    const date = parseDate(receipt.notifyDate || receipt.date);
    if (!date || date > cutoff) return;
    const amount =
      parseAmount(receipt.notifyAmount) > 0
        ? parseAmount(receipt.notifyAmount)
        : String(receipt.hafizaNo || "").trim() && parseAmount(receipt.hafizaAmount) > 0
          ? parseAmount(receipt.hafizaAmount)
          : 0;
    if (amount <= 0) return;
    const category = feeCategory(receipt.description);
    if (category >= 0) paid.add(category);
  });

  const currentYear = targetYear;
  const examDefinitions = [
    { category: 1, fee: "رسوم امتحان الكتابي الأول", dateHeader: "موعد الكتابي الأول المتوقع" },
    { category: 2, fee: "رسوم امتحان الكتابي النهائي", dateHeader: "موعد الكتابي النهائي المتوقع" },
    { category: 3, fee: "رسوم الامتحان السريري الشفوي", dateHeader: "موعد السريري الشفوي المتوقع" },
  ] as const;

  return roster
    .map(({ name, batch, record, key }) => {
      const schedule = calculateTraineeFeeSchedule(
        batch,
        getBatchStartDate(batch, batchStudyStartDates),
        asOf,
        recordValue(record, ["عدد سنوات الدراسة"]),
      );
      const paid = paidByTrainee.get(key) || new Set<number>();
      const unpaidExams = examDefinitions.flatMap((exam) => {
        const rawDate = recordValue(record, [exam.dateHeader]) || schedule[exam.dateHeader];
        const date = parseScheduleDate(rawDate);
        if (!date || date.getFullYear() !== currentYear || paid.has(exam.category)) return [];
        return [{ fee: exam.fee, date: date.toLocaleDateString("ar-YE") }];
      });
      return { name, batch, unpaidExams };
    })
    .filter((trainee) => trainee.unpaidExams.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}
