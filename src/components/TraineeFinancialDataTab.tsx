import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import "./TraineeFinancialDataTab.css";
import {
  AlertTriangle,
  CalendarDays,
  Download,
  FileSpreadsheet,
  FileCheck2,
  FileText,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { excelImportErrorMessage } from "@/lib/excelImportError";
import { importTraineeFinancialsInWorker } from "@/lib/excelImportWorkerClient";
import database from "@/data/traineeFinancialDatabase.json";
import { useStore, type TraineeFinancialRecord } from "@/lib/store";
import { isRegistrationFeeDescription } from "@/lib/feeClassification";
import { openBrowserPrintPreview } from "@/lib/browserPrintPreview";
import {
  deliverBlobToUser,
  isNativeFileStorageAvailable,
  saveBlobToInternalStorage,
} from "@/lib/nativeFileStorage";
import { escapeHtml, reportLetterheadHtml } from "@/lib/printTableHtml";
import { calculateBillableStudyYears, calculateUnifiedTraineeFinancials } from "@/lib/unifiedTraineeFinancials";
import {
  calculateTraineeFeeSchedule,
  isRegistrationFeeExemptBatch,
  recalculateTraineeFinancialRecord,
  STUDY_YEARS_HEADER,
  TRAINEE_FEE_SCHEDULE_HEADERS,
} from "@/lib/traineeFinancialCalculations";

const HEADERS = database.headers as string[];
const WITHDRAWAL_DATE_HEADER = "تاريخ الانسحاب"; // مفتاح تخزين قديم للحفاظ على البيانات الحالية
const REGISTRY_HEADER = HEADERS[1];
const VISIBLE_BASE_HEADERS = [
  HEADERS[0],
  HEADERS[2],
  HEADERS[3],
  HEADERS[4],
  STUDY_YEARS_HEADER,
  HEADERS[5],
  ...HEADERS.slice(6),
];
const SHEET_NAME = database.sheetName;
const TITLE = database.title;
const RULES = database.rules;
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
] as const;
const CURRENCY_COLUMNS = new Set([
  "المسدد من رسوم القيد والتسجيل",
  "المسدد من رسوم الامتحان الكتابي الأول",
  "المسدد من رسوم الامتحان الكتابي النهائي",
  "المسدد من رسوم الامتحان السريري الشفوي",
  "المسدد من رسوم الامتحانات",
  "إجمالي المسدد من رسوم القيد والامتحانات",
  "المتبقي من رسوم القيد والامتحانات",
  "رسوم القيد والتسجيل",
  "الأقساط الدراسية المستحقة",
  "رسم الكتابي الأول",
  "رسم الكتابي النهائي",
  "رسم السريري الشفوي",
  "إجمالي رسوم الامتحانات",
  "إجمالي المستحق الكلي (ريال)",
]);
const normalize = (value: unknown) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");

const arabicIntegerToWords = (input: number): string => {
  const value = Math.floor(Math.abs(input));
  if (!Number.isFinite(value) || value > 999_999_999_999) return String(value);
  if (value === 0) return "صفر";
  const ones = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
  const teens = [
    "عشرة",
    "أحد عشر",
    "اثنا عشر",
    "ثلاثة عشر",
    "أربعة عشر",
    "خمسة عشر",
    "ستة عشر",
    "سبعة عشر",
    "ثمانية عشر",
    "تسعة عشر",
  ];
  const tens = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
  const hundreds = [
    "",
    "مائة",
    "مائتان",
    "ثلاثمائة",
    "أربعمائة",
    "خمسمائة",
    "ستمائة",
    "سبعمائة",
    "ثمانمائة",
    "تسعمائة",
  ];
  const underThousand = (n: number) => {
    const parts: string[] = [];
    const h = Math.floor(n / 100);
    const rest = n % 100;
    if (h) parts.push(hundreds[h]);
    if (rest >= 10 && rest <= 19) parts.push(teens[rest - 10]);
    else if (rest >= 20) {
      const unit = rest % 10;
      if (unit) parts.push(ones[unit]);
      parts.push(tens[Math.floor(rest / 10)]);
    } else if (rest > 0) parts.push(ones[rest]);
    return parts.join(" و");
  };
  const scales = [
    { value: 1_000_000_000, one: "مليار", two: "ملياران", many: "مليارات", plural: "مليارًا" },
    { value: 1_000_000, one: "مليون", two: "مليونان", many: "ملايين", plural: "مليونًا" },
    { value: 1_000, one: "ألف", two: "ألفان", many: "آلاف", plural: "ألفًا" },
    { value: 1, one: "", two: "", many: "", plural: "" },
  ];
  let remainder = value;
  const parts: string[] = [];
  for (const scale of scales) {
    const group = Math.floor(remainder / scale.value);
    remainder %= scale.value;
    if (!group) continue;
    if (scale.value === 1) {
      parts.push(underThousand(group));
    } else if (group === 1) {
      parts.push(scale.one);
    } else if (group === 2) {
      parts.push(scale.two);
    } else if (group <= 10) {
      parts.push(`${underThousand(group)} ${scale.many}`);
    } else {
      parts.push(`${underThousand(group)} ${scale.plural}`);
    }
  }
  return parts.join(" و");
};

const amountInArabicWords = (amount: number) => `${arabicIntegerToWords(amount)} ريال يمني`;

const isLikelyFemaleTrainee = (value: unknown) => {
  const normalized = normalize(value)
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ة/g, "ه")
    .toLocaleLowerCase("ar");
  const tokens = normalized.split(" ").filter(Boolean);
  const femaleNames = new Set([
    "ايات",
    "ابتسام",
    "ابتهال",
    "اسماء",
    "املاك",
    "افراح",
    "اماني",
    "اميره",
    "انتصار",
    "انعام",
    "انجي",
    "ايمان",
    "اخلاص",
    "رجاء",
    "بسمله",
    "بيان",
    "تهاني",
    "جمانه",
    "جميله",
    "حنان",
    "حنين",
    "هديل",
    "حوريه",
    "خديجه",
    "دعاء",
    "جهاد",
    "رحاب",
    "رحمه",
    "رزان",
    "رقيه",
    "روان",
    "رؤى",
    "ريم",
    "ريهام",
    "زينب",
    "ساره",
    "سعاد",
    "هديل",
    "سمر",
    "سناء",
    "رجاء",
    "ساره",
    "شيماء",
    "صفاء",
    "جهاد",
    "طيبه",
    "عائشه",
    "عبير",
    "املاك",
    "غاده",
    "امل",
    "أمل",
    "فاطمه",
    "فدوى",
    "فريده",
    "كوثر",
    "ليان",
    "ليلى",
    "لمياء",
    "مريم",
    "مها",
    "منال",
    "منى",
    "مهيره",
    "مي",
    "مياده",
    "ناديه",
    "نجوى",
    "نورا",
    "نورين",
    "نهى",
    "هدى",
    "هبه",
    "وفاء",
    "ياسمين",
    "يمنى",
  ]);
  const firstName = tokens[0] || "";
  const lastName = tokens[tokens.length - 1] || "";
  return normalized.includes("الدكتوره") || femaleNames.has(firstName) || femaleNames.has(lastName);
};

const resolveTraineeGender = (
  trainee: TraineeFinancialRecord,
  traineeName: unknown,
): "female" | "male" => {
  const normalizeGenderText = (value: unknown) =>
    normalize(value)
      .replace(/[ًٌٍَُِّْـ]/g, "")
      .replace(/[إأآ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .toLocaleLowerCase("ar");

  const genderEntry = Object.entries(trainee).find(([key, value]) => {
    const normalizedKey = normalizeGenderText(key).replace(/[\s_-]/g, "");
    const isGenderField =
      normalizedKey.includes("جنس") ||
      [
        "النوع",
        "نوعالجنس",
        "نوعالمتدرب",
        "نوعالمتدربه",
        "النوعالاجتماعي",
        "gender",
        "sex",
      ].includes(normalizedKey);
    return isGenderField && normalize(value) !== "";
  });
  const genderValue = normalizeGenderText(genderEntry?.[1]);

  if (["انثي", "female", "f", "امراه", "مؤنث"].includes(genderValue)) return "female";
  if (["ذكر", "male", "m", "مذكر", "رجل"].includes(genderValue)) return "male";

  // The current trainee master data does not include a dedicated gender column.
  // Keep explicit gender values authoritative, then use the same name-based
  // fallback already used by the receipt and withdrawal documents.
  return isLikelyFemaleTrainee(traineeName) ? "female" : "male";
};

const normalizeTraineeName = (value: unknown) =>
  String(value ?? "")
    .trim()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[ـ،,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .sort()
    .join(" ");

const normalizeAcademicStatus = (value: unknown) =>
  String(value ?? "")
    .trim()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("ar");

const OPTIONAL_WITHDRAWAL_STATUSES = new Set([
  "انسحاب اختياري",
  "منسحب",
  "منسحبه",
  "انسحاب",
  "انسحب",
  "انسحبت",
  "مستقيل",
  "مستقيله",
]);
const TRAINING_INTERRUPTION_STATUSES = new Set([
  "انقطاع عن التدريب/انسحاب",
  "انقطاع عن التدريب / انسحاب",
  "انقطاع عن التدريب",
  "انقطاع",
  "منقطع",
  "منقطعه",
  "طي قيد وجوبي",
]);
const isOptionalWithdrawalStatus = (value: unknown) =>
  OPTIONAL_WITHDRAWAL_STATUSES.has(normalizeAcademicStatus(value));
const isTrainingInterruptionStatus = (value: unknown) =>
  TRAINING_INTERRUPTION_STATUSES.has(normalizeAcademicStatus(value));
const canonicalAcademicStatusLabel = (value: unknown) => {
  const raw = normalize(value);
  if (isOptionalWithdrawalStatus(raw)) return "انسحاب اختياري";
  if (isTrainingInterruptionStatus(raw)) return "انقطاع عن التدريب/انسحاب";
  return raw;
};

const ACADEMIC_STATUS_OPTIONS = [
  { value: "مستمر", label: "مستمر" },
  { value: "انسحاب اختياري", label: "انسحاب اختياري" },
  { value: "انقطاع عن التدريب/انسحاب", label: "انقطاع عن التدريب/انسحاب" },
  { value: "مفصول", label: "مفصول" },
  { value: "متخرج", label: "متخرج" },
  { value: "موقوف", label: "موقوف" },
  { value: "مؤجل", label: "مؤجل" },
  { value: "إيقاف قيد مؤقت (سنة)", label: "إيقاف قيد مؤقت (سنة)" },
] as const;

const isTemporarySuspensionStatus = (value: unknown) => {
  const status = normalizeAcademicStatus(value);
  const hasTemporaryMarker = ["موقت", "مؤقت", "موقتا", "مؤقتا"].some((word) =>
    status.includes(word),
  );
  const hasSuspensionMarker = ["ايقاف", "وقف", "موقوف"].some((word) => status.includes(word));
  return status.includes("قيد") && hasTemporaryMarker && hasSuspensionMarker;
};

const getTraineeMemoButtonLabel = (row: TraineeFinancialRecord): string => {
  const rawStatus = row["الحالة الأكاديمية"] ?? row["حالة أكاديمية"] ?? row["حالة المتدرب"];
  const normalized = normalizeAcademicStatus(canonicalAcademicStatusLabel(rawStatus));
  if (isOptionalWithdrawalStatus(normalized)) return "مذكرة انسحاب";
  if (isTrainingInterruptionStatus(normalized)) return "مذكرة انقطاع";
  if (["متخرج", "متخرجه", "متخرجين", "متخرجون", "خريج", "خريجه", "خريجين", "خريجون"].includes(normalized)) return "مذكرة تخرج";
  if (["مفصول", "مفصوله", "مفصولين", "مفصولون", "فصل", "راسب", "راسبه"].includes(normalized)) return "مذكرة فصل";
  if (isTemporarySuspensionStatus(normalized)) return "مذكرة وقف قيد";
  if (["موقوف", "موقوفه", "معتذر", "معتذره", "مؤجل", "مؤجله"].includes(normalized)) return "مذكرة وقف/تأجيل";
  return "مذكرة مالية";
};

const getAcademicStatusRowClass = (value: unknown) => {
  const status = normalizeAcademicStatus(value);
  if (!status) return "";
  if (isOptionalWithdrawalStatus(status))
    return "academic-status-withdrawn bg-red-200 [&>td]:!bg-red-200";
  if (isTrainingInterruptionStatus(status))
    return "academic-status-interruption bg-pink-200 [&>td]:!bg-pink-200";
  if (["مفصول", "مفصوله", "فصل", "راسب", "راسبه"].includes(status))
    return "academic-status-dismissed bg-yellow-200 [&>td]:!bg-yellow-200";
  if (["متخرج", "متخرجه", "خريج", "خريجه"].includes(status))
    return "academic-status-graduate bg-green-200 [&>td]:!bg-green-200";
  if (isTemporarySuspensionStatus(status))
    return "academic-status-suspended-year bg-violet-200 [&>td]:!bg-violet-200";
  if (["موقوف", "موقوفه", "معتذر", "معتذره"].includes(status))
    return "academic-status-paused bg-orange-200 [&>td]:!bg-orange-200";
  if (["مؤجل", "مؤجله"].includes(status))
    return "academic-status-postponed bg-sky-100 [&>td]:!bg-sky-100";
  if (["مستمر", "مستمره", "منتظم", "منتظمه", "على راس العمل"].includes(status))
    return "academic-status-active bg-emerald-50 [&>td]:!bg-emerald-50";
  return "academic-status-other bg-slate-100 [&>td]:!bg-slate-100";
};

const isExcludedFromExamSchedule = (value: unknown) => {
  const status = normalizeAcademicStatus(value);
  return [
    "مفصول",
    "مفصوله",
    "مفصولين",
    "مفصولون",
    "فصل",
    "متخرج",
    "متخرجه",
    "متخرجين",
    "متخرجون",
    "خريج",
    "خريجه",
    "خريجين",
    "خريجون",
    "انسحاب اختياري",
    "انقطاع عن التدريب/انسحاب",
    "منسحب",
    "منسحبه",
    "منسحبين",
    "منسحبون",
    "انسحاب",
    "انسحب",
    "انسحبت",
    "انقطاع عن التدريب",
    "انقطاع",
    "منقطع",
    "منقطعه",
    "مستقيل",
    "مستقيله",
    "موقوف",
    "موقوفه",
    "موقوفين",
    "موقوفون",
    "معتذر",
    "معتذره",
    "ايقاف قيد موقت (سنه)",
  ].includes(status);
};
const formatValue = (value: unknown, header: string) =>
  CURRENCY_COLUMNS.has(header) && typeof value === "number"
    ? value.toLocaleString("en-US")
    : String(value ?? "");
const parseAmount = (value: unknown) => Number(String(value ?? 0).replace(/[,٬\s]/g, "")) || 0;
const parseTrainingDate = (value: unknown): Date | null => {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dayFirstMatch = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  const year = isoMatch ? Number(isoMatch[1]) : dayFirstMatch ? Number(dayFirstMatch[3]) : NaN;
  const month = isoMatch ? Number(isoMatch[2]) : dayFirstMatch ? Number(dayFirstMatch[2]) : NaN;
  const day = isoMatch ? Number(isoMatch[3]) : dayFirstMatch ? Number(dayFirstMatch[1]) : NaN;
  if (Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day)) {
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      ? date
      : null;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime())
    ? null
    : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
};
const ACADEMIC_STATUS_WITHOUT_FUTURE_EXAM_FEES = new Set([
  "انسحاب اختياري",
  "انقطاع عن التدريب/انسحاب",
  "انقطاع عن التدريب",
  "انقطاع",
  "منسحب",
  "منسحبه",
  "انسحاب",
  "انسحب",
  "انسحبت",
  "منقطع",
  "منقطعه",
  "مستقيل",
  "مستقيله",
  "مفصول",
  "مفصوله",
  "مفصولين",
  "مفصولون",
  "فصل",
  "راسب",
  "راسبه",
  "موقوف",
  "موقوفه",
  "موقوفين",
  "موقوفون",
  "معتذر",
  "معتذره",
  "معتذرين",
  "معتذرون",
  "موقوف قيد مؤقت (سنه)",
  "ايقاف قيد موقت (سنه)",
  "ايقاف القيد",
  "ايقاف القيد المؤقت",
  "ايقاف قيد مؤقت",
  "وقف القيد",
  "متخرج",
  "متخرجه",
  "متخرجين",
  "متخرجون",
  "خريج",
  "خريجه",
  "خريجين",
  "خريجون",
  "مؤجل",
  "مؤجله",
  "مؤجلين",
  "مؤجلون",
]);
const EXAM_FEE_DATE_RULES = [
  {
    feeHeader: "رسم الكتابي الأول",
    resultHeaders: ["نتيجة الكتابي الأول"],
    actualDateHeaders: ["تاريخ الكتابي الأول الفعلي"],
    label: "الكتابي الأول",
  },
  {
    feeHeader: "رسم الكتابي النهائي",
    resultHeaders: ["نتيجة الكتابي النهائي"],
    actualDateHeaders: ["تاريخ الكتابي النهائي الفعلي"],
    label: "الكتابي النهائي",
  },
  {
    feeHeader: "رسم السريري الشفوي",
    resultHeaders: ["نتيجة الامتحان الشفوي", "نتيجة الامتحان العملي"],
    actualDateHeaders: ["تاريخ الامتحان الشفوي الفعلي", "تاريخ الامتحان العملي الفعلي"],
    label: "السريري الشفوي/العملي",
  },
] as const;
const getExamFeesDueBeforeAcademicStatus = (
  trainee: TraineeFinancialRecord,
  academicStatus: string,
  startDate: Date | null,
  statusDate: Date | null,
) => {
  const appliesExitCutoff =
    ACADEMIC_STATUS_WITHOUT_FUTURE_EXAM_FEES.has(academicStatus) ||
    isTemporarySuspensionStatus(academicStatus) ||
    academicStatus.includes("ايقاف قيد") ||
    academicStatus.includes("وقف القيد");
  const excluded: string[] = [];
  const amount = EXAM_FEE_DATE_RULES.reduce((sum, rule) => {
    const fee = parseAmount(trainee[rule.feeHeader]);
    if (!fee) return sum;
    const eligibleAttemptExists = rule.resultHeaders.some((resultHeader, index) => {
      const result = normalize(trainee[resultHeader]);
      if (!result || ["لم يختبر", "لم تختبر", "لم يتم الاختبار", "لم يتقدم"].includes(result))
        return false;
      const dateHeader = rule.actualDateHeaders[index];
      const actualDate = dateHeader ? parseTrainingDate(trainee[dateHeader]) : null;
      return Boolean(
        startDate &&
        statusDate &&
        actualDate &&
        actualDate.getTime() >= startDate.getTime() &&
        actualDate.getTime() <= statusDate.getTime(),
      );
    });
    if (!eligibleAttemptExists) {
      excluded.push(rule.label);
      return sum;
    }
    return sum + fee;
  }, 0);
  return { amount, excluded, appliesExitCutoff };
};
const addTrainingYears = (date: Date, years: number): Date => {
  const year = date.getFullYear() + years;
  const month = date.getMonth();
  const day = Math.min(date.getDate(), new Date(year, month + 1, 0).getDate());
  return new Date(year, month, day);
};
const formatTrainingDurationPart = (
  count: number,
  singular: string,
  dual: string,
  plural: string,
  many: string,
): string => {
  if (count === 1) return singular;
  if (count === 2) return dual;
  return count <= 10 ? `${count} ${plural}` : `${count} ${many}`;
};
const formatTrainingDuration = (startDate: Date | null, endDate: Date | null): string => {
  if (!startDate || !endDate || endDate.getTime() < startDate.getTime()) return "غير محددة";

  // تعتمد المدة الإدارية على وحدات ثابتة: 30 يوماً للشهر و12 شهراً للسنة.
  const totalDays = Math.floor(
    (Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()) -
      Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())) /
      86400000,
  );
  const totalMonths = Math.floor(totalDays / 30);
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  const days = totalDays % 30;

  const parts: string[] = [];
  if (years > 0)
    parts.push(formatTrainingDurationPart(years, "سنة واحدة", "سنتان", "سنوات", "سنة"));
  if (months > 0)
    parts.push(formatTrainingDurationPart(months, "شهر واحد", "شهران", "أشهر", "شهراً"));
  if (days > 0) parts.push(formatTrainingDurationPart(days, "يوم واحد", "يومان", "أيام", "يوماً"));

  return parts.length ? parts.join(" و") : "أقل من يوم";
};
const isStudyPeriodUnderOneYear = (startDate: Date | null, endDate: Date | null): boolean => {
  if (!startDate || !endDate || endDate.getTime() < startDate.getTime()) return false;
  // أقل من سنة يعني قبل حلول الذكرى السنوية الأولى، ويشمل ذلك أقل من ستة أشهر.
  return endDate.getTime() < addTrainingYears(startDate, 1).getTime();
};
const getTrainingDurationDays = (startDate: Date | null, endDate: Date | null): number | null => {
  if (!startDate || !endDate || endDate.getTime() < startDate.getTime()) return null;
  return Math.floor(
    (Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()) -
      Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())) /
      86400000,
  );
};
const isStudyPeriodUnderOneMonth = (startDate: Date | null, endDate: Date | null): boolean => {
  const durationDays = getTrainingDurationDays(startDate, endDate);
  // الشهر التدريبي المعتمد 30 يوماً؛ لا تستحق الرسوم السنوية قبل إكماله.
  return durationDays !== null && durationDays < 30;
};
const formatTrainingDate = (value: unknown): string => {
  const date = parseTrainingDate(value);
  return date
    ? `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`
    : String(value ?? "");
};
const normalizeDescription = (value: unknown) =>
  String(value ?? "")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/\s+/g, " ");
const normalizeBatchKey = (value: unknown) =>
  normalizeAcademicStatus(value)
    .replace(/^الدفعة\s*/, "")
    .replace(/^دفعة\s*/, "")
    .replace(/\s+/g, "");
const traineeFinancialKey = (name: unknown, batch: unknown) =>
  `${normalizeTraineeName(name)}\u0000${normalizeBatchKey(batch) || "__missing__"}`;
const COLUMN_HEADER_LABELS: Record<string, string> = {
  "تاريخ الانسحاب": "تاريخ الحالة",
  "اسم المتدرب حسب الشهادة": "اسم المتدرب",
  "رقم الدفعة": "الدفعة",
  "موعد الكتابي الأول": "حالة الكتابي الأول",
  "موعد الكتابي النهائي": "حالة الكتابي النهائي",
  "موعد السريري الشفوي": "حالة السريري الشفوي",
};
const displayColumnHeader = (header: string): string =>
  COLUMN_HEADER_LABELS[header] ?? header;

const EXAM_SCHEDULE_COLUMNS = [
  { exam: "الكتابي الأول", date: "موعد الكتابي الأول المتوقع", status: "موعد الكتابي الأول" },
  { exam: "الكتابي النهائي", date: "موعد الكتابي النهائي المتوقع", status: "موعد الكتابي النهائي" },
  { exam: "السريري الشفوي", date: "موعد السريري الشفوي المتوقع", status: "موعد السريري الشفوي" },
] as const;
const EXAM_RESULT_COLUMNS = [
  {
    exam: "الكتابي الأول",
    actualDate: "تاريخ الكتابي الأول الفعلي",
    result: "نتيجة الكتابي الأول",
    retake: "موعد إعادة الكتابي الأول",
    expectedDate: "موعد الكتابي الأول المتوقع",
    status: "موعد الكتابي الأول",
  },
  {
    exam: "الكتابي النهائي",
    actualDate: "تاريخ الكتابي النهائي الفعلي",
    result: "نتيجة الكتابي النهائي",
    retake: "موعد إعادة الكتابي النهائي",
    expectedDate: "موعد الكتابي النهائي المتوقع",
    status: "موعد الكتابي النهائي",
  },
  {
    exam: "الشفوي",
    actualDate: "تاريخ الامتحان الشفوي الفعلي",
    result: "نتيجة الامتحان الشفوي",
    retake: "موعد إعادة الامتحان الشفوي",
    expectedDate: "موعد السريري الشفوي المتوقع",
    status: "موعد السريري الشفوي",
  },
  {
    exam: "العملي",
    actualDate: "تاريخ الامتحان العملي الفعلي",
    result: "نتيجة الامتحان العملي",
    retake: "موعد إعادة الامتحان العملي",
    expectedDate: "موعد السريري الشفوي المتوقع",
    status: "موعد السريري الشفوي",
  },
] as const;
const EXAM_RESULT_HEADERS = EXAM_RESULT_COLUMNS.map((column) => column.result);
const EXAM_DATE_HEADERS = EXAM_RESULT_COLUMNS.flatMap((column) => [
  column.actualDate,
  column.retake,
]);
const EXAM_RESULT_HEADER_SET = new Set<string>(EXAM_RESULT_HEADERS);
const EXAM_DATE_HEADER_SET = new Set<string>(EXAM_DATE_HEADERS);
const TRAINEE_ACTIONS_COLUMN_WIDTH = 430;
const getTraineeColumnWidth = (header: string, serialColumnWidth = 56): number => {
  if (header === HEADERS[0]) return serialColumnWidth;
  if (header === HEADERS[2]) return 200;
  if (header === HEADERS[3]) return 140;
  if (header === HEADERS[4] || header === HEADERS[5]) return 140;
  if (header === "بداية الدراسة" || EXAM_DATE_HEADER_SET.has(header)) return 160;
  if (CURRENCY_COLUMNS.has(header)) return 140;
  if (EXAM_RESULT_HEADER_SET.has(header) || header.includes("حالة")) return 140;
  if (header.includes("موعد") || header.includes("تاريخ")) return 160;
  return 150;
};
const RESIT_RESULT_VALUES = new Set(["راسب", "غايب", "رافض", "تأجيل", "تاجيل"]);
const requiresExamRetake = (value: unknown) => RESIT_RESULT_VALUES.has(normalize(value));

const calculateRetakeDate = (value: unknown): string => {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const year = Number(match[1]) + 1;
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const maxDay = new Date(year, month + 1, 0).getDate();
  const date = new Date(year, month, Math.min(day, maxDay));
  if (date.getFullYear() !== year || date.getMonth() !== month) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const formatExamDate = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
};

const getRetakeDate = (row: TraineeFinancialRecord, column: (typeof EXAM_RESULT_COLUMNS)[number]) =>
  String(row[column.retake] ?? "") || calculateRetakeDate(row[column.actualDate]);

const parseExamYear = (value: unknown): number | null => {
  const match = String(value ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const date = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
  return date.getFullYear() === Number(match[3]) &&
    date.getMonth() === Number(match[2]) - 1 &&
    date.getDate() === Number(match[1])
    ? date.getFullYear()
    : null;
};

const examYearLabel = (year: number, currentYear = new Date().getFullYear()) =>
  year < currentYear
    ? `موعد سابق (${year})`
    : year === currentYear
      ? "العام الحالي"
      : year === currentYear + 1
        ? "العام القادم"
        : `عام ${year}`;

const TABLE_META_HEADERS = [
  ...VISIBLE_BASE_HEADERS.slice(0, 6).filter((header) => header !== STUDY_YEARS_HEADER),
  "بداية الدراسة",
] as const;

const FEE_TABLE_GROUPS = [
  {
    title: "رسوم القيد والتسجيل",
    className: "fee-group-registration",
    columns: [
      { header: "موعد استحقاق القيد والتسجيل", label: "موعد الاستحقاق" },
      { header: "حالة سداد رسوم القيد والتسجيل", label: "حالة السداد" },
      { header: "رسوم القيد والتسجيل", label: "قيمة الرسم" },
      { header: "المسدد من رسوم القيد والتسجيل", label: "المسدد" },
    ],
  },
  {
    title: "امتحان الكتابي الأول",
    className: "fee-group-first-written",
    columns: [
      { header: "موعد الكتابي الأول المتوقع", label: "موعد الامتحان" },
      { header: "موعد الكتابي الأول", label: "الحالة" },
      { header: "نتيجة الكتابي الأول", label: "النتيجة" },
      { header: "تاريخ الكتابي الأول الفعلي", label: "تاريخ الامتحان الفعلي" },
      { header: "موعد إعادة الكتابي الأول", label: "موعد الإعادة / الرسم" },
      { header: "رسم الكتابي الأول", label: "الرسم" },
      { header: "المسدد من رسوم الامتحان الكتابي الأول", label: "المسدد" },
    ],
  },
  {
    title: "امتحان الكتابي النهائي",
    className: "fee-group-final-written",
    columns: [
      { header: "موعد الكتابي النهائي المتوقع", label: "موعد الامتحان" },
      { header: "موعد الكتابي النهائي", label: "الحالة" },
      { header: "نتيجة الكتابي النهائي", label: "النتيجة" },
      { header: "تاريخ الكتابي النهائي الفعلي", label: "تاريخ الامتحان الفعلي" },
      { header: "موعد إعادة الكتابي النهائي", label: "موعد الإعادة / الرسم" },
      { header: "رسم الكتابي النهائي", label: "الرسم" },
      { header: "المسدد من رسوم الامتحان الكتابي النهائي", label: "المسدد" },
    ],
  },
  {
    title: "الامتحان السريري الشفوي",
    className: "fee-group-clinical",
    columns: [
      { header: "موعد السريري الشفوي المتوقع", label: "موعد الامتحان" },
      { header: "موعد السريري الشفوي", label: "الحالة" },
      { header: "نتيجة الامتحان الشفوي", label: "النتيجة" },
      { header: "تاريخ الامتحان الشفوي الفعلي", label: "تاريخ الامتحان الفعلي" },
      { header: "موعد إعادة الامتحان الشفوي", label: "موعد الإعادة / الرسم" },
      { header: "رسم السريري الشفوي", label: "الرسم" },
      { header: "المسدد من رسوم الامتحان السريري الشفوي", label: "المسدد" },
    ],
  },
  {
    title: "الامتحان العملي",
    className: "fee-group-practical",
    columns: [
      { header: "نتيجة الامتحان العملي", label: "النتيجة" },
      { header: "تاريخ الامتحان العملي الفعلي", label: "تاريخ الامتحان الفعلي" },
      { header: "موعد إعادة الامتحان العملي", label: "موعد الإعادة / الرسم" },
    ],
  },
] as const;

const FEE_GROUP_PAYMENT_HEADERS = [
  "المسدد من رسوم القيد والتسجيل",
  "المسدد من رسوم الامتحان الكتابي الأول",
  "المسدد من رسوم الامتحان الكتابي النهائي",
  "المسدد من رسوم الامتحان السريري الشفوي",
] as const;
const TABLE_PAYMENT_SUMMARY_HEADERS = PAYMENT_SUMMARY_HEADERS.filter(
  (header) =>
    header !== "حالة سداد رسوم القيد والتسجيل" &&
    !FEE_GROUP_PAYMENT_HEADERS.includes(header as (typeof FEE_GROUP_PAYMENT_HEADERS)[number]),
);
const TABLE_TOTAL_HEADERS = ["إجمالي رسوم الامتحانات", "إجمالي المستحق الكلي (ريال)"] as const;

export default function TraineeFinancialDataTab() {
  const records = useStore((state) => state.traineeFinancialRecords);
  const setRecords = useStore((state) => state.setTraineeFinancialRecords);
  const customColumns = useStore((state) => state.traineeFinancialCustomColumns);
  const setCustomColumns = useStore((state) => state.setTraineeFinancialCustomColumns);
  const hiddenColumns = useStore((state) => state.traineeFinancialHiddenColumns || []);
  const setHiddenColumns = useStore((state) => state.setTraineeFinancialHiddenColumns);
  const batchStudyStartDates = useStore((state) => state.traineeBatchStudyStartDates || {});
  const setBatchStudyStartDates = useStore((state) => state.setTraineeBatchStudyStartDates);
  const hafiza = useStore((state) => state.hafiza);
  const installments2025 = useStore((state) => state.installments2025);
  const installments2026 = useStore((state) => state.installments);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const orderedCustomColumns = useMemo(() => {
    const next = Array.from(
      new Set(customColumns.filter((header) => header !== WITHDRAWAL_DATE_HEADER)),
    );
    const academicStatusIndex = next.indexOf("الحالة الأكاديمية");
    next.splice(
      academicStatusIndex < 0 ? next.length : academicStatusIndex,
      0,
      WITHDRAWAL_DATE_HEADER,
    );
    return next;
  }, [customColumns]);
  const columns = useMemo(
    () => [...VISIBLE_BASE_HEADERS, ...orderedCustomColumns],
    [orderedCustomColumns],
  );
  const visibleMetaHeaders = useMemo(
    () => TABLE_META_HEADERS.filter((header) => !hiddenColumns.includes(header)),
    [hiddenColumns],
  );
  const visibleFeeGroups = useMemo(
    () =>
      FEE_TABLE_GROUPS.map((group) => ({
        ...group,
        columns: group.columns.filter((column) => !hiddenColumns.includes(column.header)),
      })).filter((group) => group.columns.length > 0),
    [hiddenColumns],
  );
  const visibleSummaryHeaders = useMemo<string[]>(
    () =>
      [...TABLE_PAYMENT_SUMMARY_HEADERS, ...TABLE_TOTAL_HEADERS].filter(
        (header) => !hiddenColumns.includes(header),
      ),
    [hiddenColumns],
  );
  const visibleCustomColumns = useMemo(
    () => orderedCustomColumns.filter((header) => !hiddenColumns.includes(header)),
    [orderedCustomColumns, hiddenColumns],
  );
  // إزالة العمود من العرض فقط؛ القيم الأصلية تظل محفوظة ويمكن استعادتها.
  const tableColumns = useMemo(
    () => [
      ...visibleMetaHeaders,
      ...visibleFeeGroups.flatMap((group) => group.columns.map((column) => column.header)),
      ...visibleSummaryHeaders,
      ...visibleCustomColumns,
    ],
    [visibleMetaHeaders, visibleFeeGroups, visibleSummaryHeaders, visibleCustomColumns],
  );
  // يحافظ ملف Excel على كامل الحقول الأصلية، بما فيها بيانات الأقساط المخفية من عرض الجدول.
  const exportColumns = useMemo(
    () => [
      ...VISIBLE_BASE_HEADERS.slice(0, 6),
      ...TRAINEE_FEE_SCHEDULE_HEADERS,
      ...VISIBLE_BASE_HEADERS.slice(6),
      ...PAYMENT_SUMMARY_HEADERS,
      ...orderedCustomColumns,
    ],
    [orderedCustomColumns],
  );
  const batchOptions = useMemo(() => {
    const options = new Map<string, string>();
    (records || []).forEach((row) => {
      const label = normalize(row[HEADERS[3]]);
      const key = normalizeBatchKey(label);
      if (key && !["غيرمحدد", "منسحب"].includes(key) && !options.has(key)) options.set(key, label);
    });
    return Array.from(options.entries()).sort((a, b) =>
      a[1].localeCompare(b[1], "ar", { numeric: true }),
    );
  }, [records]);
  const batchFilterOptions = useMemo(() => {
    const options = new Map<string, string>();
    (records || []).forEach((row) => {
      const label = normalize(row[HEADERS[3]]) || "غير محدد";
      const key = normalizeBatchKey(label) || "__missing__";
      if (!options.has(key)) options.set(key, label);
    });
    return Array.from(options.entries()).sort((a, b) =>
      a[1].localeCompare(b[1], "ar", { numeric: true }),
    );
  }, [records]);
  const [query, setQuery] = useState("");
  const [selectedBatch, setSelectedBatch] = useState("all");
  const deferredQuery = useDeferredValue(query);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<TraineeFinancialRecord>({});
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null);
  const [cardTrainee, setCardTrainee] = useState<TraineeFinancialRecord | null>(null);
  const [receiptTrainee, setReceiptTrainee] = useState<TraineeFinancialRecord | null>(null);
  const [receiptFeeOptions, setReceiptFeeOptions] = useState<
    Array<{ key: string; label: string; amount: number }>
  >([]);
  const [receiptFeeKey, setReceiptFeeKey] = useState("");
  const [receiptSerial, setReceiptSerial] = useState("");
  const [receiptDate, setReceiptDate] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  });
  const [receiptAmount, setReceiptAmount] = useState("");
  const [showExamScheduleReport, setShowExamScheduleReport] = useState(false);
  const [examScheduleYear, setExamScheduleYear] = useState(new Date().getFullYear());
  const [showAcademicStatusReport, setShowAcademicStatusReport] = useState(false);
  const [academicReportStatus, setAcademicReportStatus] = useState("withdrawn");

  const addColumn = () => {
    const name = normalize(window.prompt("اكتب اسم العمود الجديد:") || "");
    if (!name) return;
    if (columns.some((column) => normalize(column) === name)) {
      toast.error("يوجد عمود بهذا الاسم بالفعل");
      return;
    }
    setCustomColumns([...customColumns, name]);
    toast.success(`تمت إضافة العمود «${name}»`);
  };

  const hideColumn = (name: string) => {
    if (
      !window.confirm(
        `إزالة العمود «${name}» من الجدول؟ ستبقى بياناته محفوظة ويمكن استعادته لاحقاً.`,
      )
    )
      return;
    setHiddenColumns(Array.from(new Set([...hiddenColumns, name])));
    if (sort?.key === name) setSort(null);
    toast.success(`تمت إزالة العمود «${name}» من العرض مع الاحتفاظ ببياناته`);
  };
  const restoreHiddenColumns = () => {
    setHiddenColumns([]);
    toast.success("تمت استعادة جميع الأعمدة المخفية");
  };
  const getFeeGroupForColumn = (header: string) =>
    FEE_TABLE_GROUPS.find((group) => group.columns.some((column) => column.header === header));
  const isFirstColumnInFeeGroup = (header: string) =>
    visibleFeeGroups.some((group) => group.columns[0]?.header === header);

  // تدقيق مستقل للأسماء: لا يغير المطابقة المالية أو أي بيانات محفوظة.
  const nameAuditByName = useMemo(() => {
    type NameAudit = {
      status: "exact" | "variant" | "spacing" | "typo" | "missing";
      candidate?: string;
    };
    const rawKey = (value: unknown) =>
      String(value ?? "")
        .normalize("NFKC")
        .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
        .replace(/[\u0640\u200B-\u200F\uFEFF]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLocaleLowerCase("ar");
    const compactKey = (value: unknown) => rawKey(value).replace(/[^\p{L}\p{N}]/gu, "");
    const differsByOneCharacter = (left: string, right: string) => {
      const a = Array.from(left);
      const b = Array.from(right);
      if (a.length < 6 || b.length < 6 || Math.abs(a.length - b.length) > 1 || left === right)
        return false;
      let i = 0;
      let j = 0;
      let edits = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
          i += 1;
          j += 1;
          continue;
        }
        edits += 1;
        if (edits > 1) return false;
        if (a.length > b.length) i += 1;
        else if (b.length > a.length) j += 1;
        else {
          i += 1;
          j += 1;
        }
      }
      if (i < a.length || j < b.length) edits += 1;
      return edits === 1;
    };

    const names = Array.from(
      new Set((hafiza || []).map((item) => normalize(item.name)).filter(Boolean)),
    );
    const hafizaNames = names.map((name) => ({
      name,
      raw: rawKey(name),
      canonical: normalizeTraineeName(name),
      compact: compactKey(name),
    }));
    const audits = new Map<string, NameAudit>();

    (records || []).forEach((record) => {
      const traineeName = normalize(record[HEADERS[2]]);
      if (!traineeName) return;
      const raw = rawKey(traineeName);
      const canonical = normalizeTraineeName(traineeName);
      const compact = compactKey(traineeName);

      if (hafizaNames.some((item) => item.raw === raw)) {
        audits.set(traineeName, { status: "exact" });
        return;
      }
      const variant = hafizaNames.find((item) => item.canonical === canonical);
      if (variant) {
        audits.set(traineeName, { status: "variant", candidate: variant.name });
        return;
      }
      const spacing = hafizaNames.find((item) => item.compact === compact && compact.length > 0);
      if (spacing) {
        audits.set(traineeName, { status: "spacing", candidate: spacing.name });
        return;
      }
      const typo = hafizaNames.find((item) => differsByOneCharacter(compact, item.compact));
      audits.set(
        traineeName,
        typo ? { status: "typo", candidate: typo.name } : { status: "missing" },
      );
    });

    return audits;
  }, [records, hafiza]);
  // تدقيق الدفعة والتخصص بمقارنتهما مع السجلات المرتبطة باسم المتدرب في حوافظ التوريد.
  // يعتمد على كل حوافظ الاسم نفسه لتجنب التنبيه الخاطئ عند وجود أكثر من توريد للمتدرب.
  const hafizaFieldAuditByName = useMemo(() => {
    const normalizeSpecialtyKey = (value: unknown) =>
      normalizeAcademicStatus(value)
        .replace(/[إأآ]/g, "ا")
        .replace(/[ىي]/g, "ي")
        .replace(/[ة]/g, "ه")
        .replace(/[\sـ،,.؛-]/g, "");
    const grouped = new Map<
      string,
      { batches: string[]; specialties: string[]; batchLabels: string[]; specialtyLabels: string[] }
    >();
    (hafiza || []).forEach((item) => {
      const nameKey = normalizeTraineeName(item.name);
      if (!nameKey) return;
      const current = grouped.get(nameKey) || {
        batches: [],
        specialties: [],
        batchLabels: [],
        specialtyLabels: [],
      };
      const batchKey = normalizeBatchKey(item.batch);
      const specialtyKey = normalizeSpecialtyKey(item.specialty);
      if (batchKey && !current.batches.includes(batchKey)) {
        current.batches.push(batchKey);
        current.batchLabels.push(normalize(item.batch));
      }
      if (specialtyKey && !current.specialties.includes(specialtyKey)) {
        current.specialties.push(specialtyKey);
        current.specialtyLabels.push(normalize(item.specialty));
      }
      grouped.set(nameKey, current);
    });

    const audits = new Map<
      string,
      {
        batch?: { status: "missing" | "mismatch"; candidates: string[] };
        specialty?: { status: "missing" | "mismatch"; candidates: string[] };
      }
    >();
    (records || []).forEach((record) => {
      const traineeName = normalize(record[HEADERS[2]]);
      if (!traineeName) return;
      const canonicalName = normalizeTraineeName(traineeName);
      const nameAudit = nameAuditByName.get(traineeName);
      const matched =
        grouped.get(canonicalName) ||
        (nameAudit?.candidate ? grouped.get(normalizeTraineeName(nameAudit.candidate)) : undefined);
      if (!matched) return;

      const batchKey = normalizeBatchKey(record[HEADERS[3]]);
      const specialtyKey = normalizeSpecialtyKey(record[HEADERS[5]]);
      const audit: {
        batch?: { status: "missing" | "mismatch"; candidates: string[] };
        specialty?: { status: "missing" | "mismatch"; candidates: string[] };
      } = {};
      if (matched.batches.length && (!batchKey || !matched.batches.includes(batchKey))) {
        audit.batch = {
          status: batchKey ? "mismatch" : "missing",
          candidates: matched.batchLabels,
        };
      }
      if (
        matched.specialties.length &&
        (!specialtyKey || !matched.specialties.includes(specialtyKey))
      ) {
        audit.specialty = {
          status: specialtyKey ? "mismatch" : "missing",
          candidates: matched.specialtyLabels,
        };
      }
      if (audit.batch || audit.specialty) audits.set(traineeName, audit);
    });
    return audits;
  }, [records, hafiza, nameAuditByName]);
  // مزامنة متدربي الدفعة السادسة من جدول أقساط 2026 إلى قاعدة بيانات المتدربين.
  // تتم الإضافة/استكمال الحقول الناقصة فقط، دون تعديل سجلات الأقساط أو بيانات المتدرب الأخرى.
  useEffect(() => {
    const isSixthBatch = (value: unknown) => {
      const batch = normalize(value)
        .replace(/[ًٌٍَُِّْـ]/g, "")
        .replace(/[إأآ]/g, "ا")
        .replace(/\s+/g, "")
        .replace(/^الدفعة/, "")
        .replace(/^دفعة/, "");
      return (
        batch === "السادسة" ||
        batch === "سادسة" ||
        batch === "السادس" ||
        batch === "سادس" ||
        batch === "6" ||
        batch === "٦"
      );
    };

    const sixthBatchRows = (installments2026 || []).filter((row) => isSixthBatch(row.batch));
    if (!sixthBatchRows.length) return;

    const nextRecords = [...(records || [])];
    let changed = false;

    sixthBatchRows.forEach((installment) => {
      const name = normalizeTraineeName(installment.name);
      if (!name) return;

      const existingIndex = nextRecords.findIndex((record) => {
        const sameName = normalizeTraineeName(record[HEADERS[2]]) === name;
        const existingBatch = normalize(record[HEADERS[3]]);
        // استكمل رقم الدفعة للمتدرب الموجود إذا كان حقل الدفعة فارغاً،
        // أو حدّث التخصص الناقص إذا كان مسجلاً بالفعل في الدفعة السادسة.
        return sameName && (!existingBatch || isSixthBatch(existingBatch));
      });

      if (existingIndex >= 0) {
        const existing = nextRecords[existingIndex];
        const next = { ...existing };
        if (!normalize(next[HEADERS[3]])) next[HEADERS[3]] = installment.batch || "السادسة";
        if (!normalize(next[HEADERS[5]])) next[HEADERS[5]] = installment.specialty || "";
        if (
          next[HEADERS[3]] !== existing[HEADERS[3]] ||
          next[HEADERS[5]] !== existing[HEADERS[5]]
        ) {
          nextRecords[existingIndex] = next;
          changed = true;
        }
        return;
      }

      // إذا كان الاسم موجوداً ببيانات دفعة أخرى فلا ندمج السجلين ولا نستبدل بياناته.
      const duplicateInSource = nextRecords.some(
        (record) =>
          normalizeTraineeName(record[HEADERS[2]]) === name && isSixthBatch(record[HEADERS[3]]),
      );
      if (duplicateInSource) return;

      nextRecords.push({
        [HEADERS[0]]: nextRecords.length + 1,
        [HEADERS[2]]: installment.name || "",
        [HEADERS[3]]: installment.batch || "السادسة",
        [HEADERS[5]]: installment.specialty || "",
      });
      changed = true;
    });

    if (changed) setRecords(nextRecords);
  }, [installments2026, records, setRecords]);

  const accountCardRows = useMemo(() => {
    if (!cardTrainee) return [];
    const key = traineeFinancialKey(cardTrainee[HEADERS[2]], cardTrainee[HEADERS[3]]);
    const nameKey = normalizeTraineeName(cardTrainee[HEADERS[2]]);
    const sameNameCount = (records || []).filter(
      (record) => normalizeTraineeName(record[HEADERS[2]]) === nameKey,
    ).length;
    return (hafiza || [])
      .filter((item) => {
        const amount = parseAmount(item.notifyAmount);
        const description = String(item.description || "");
        const isAllowedFee =
          isRegistrationFeeDescription(description) ||
          /(امتحان|اختبار)/.test(normalizeDescription(description));
        return (
          (traineeFinancialKey(item.name, item.batch) === key ||
            (!normalizeBatchKey(item.batch) &&
              sameNameCount === 1 &&
              normalizeTraineeName(item.name) === nameKey)) &&
          Boolean(normalize(item.hafizaNo)) &&
          Boolean(normalize(item.notifyNo)) &&
          amount > 0 &&
          isAllowedFee
        );
      })
      .sort((a, b) =>
        String(a.notifyDate || a.date || "").localeCompare(String(b.notifyDate || b.date || "")),
      );
  }, [cardTrainee, hafiza, records]);

  const openTemporaryReceipt = (trainee: TraineeFinancialRecord) => {
    const candidates = [
      {
        key: "registration",
        label: "رسوم القيد والتسجيل",
        amount: parseAmount(trainee["رسوم القيد والتسجيل"]),
      },
      {
        key: "tuition",
        label: "الأقساط الدراسية المستحقة",
        amount: parseAmount(trainee["الأقساط الدراسية المستحقة"]),
      },
      {
        key: "first-written",
        label: "رسوم الامتحان الكتابي الأول",
        amount: parseAmount(trainee["رسم الكتابي الأول"]),
      },
      {
        key: "final-written",
        label: "رسوم الامتحان الكتابي النهائي",
        amount: parseAmount(trainee["رسم الكتابي النهائي"]),
      },
      {
        key: "clinical",
        label: "رسوم الامتحان السريري الشفوي",
        amount: parseAmount(trainee["رسم السريري الشفوي"]),
      },
    ].filter((item) => item.amount > 0);
    if (!candidates.length) {
      toast.error("لا توجد رسوم موجبة مسجلة لهذا المتدرب في جدول البيانات المالية.");
      return;
    }
    const today = new Date();
    setReceiptTrainee(trainee);
    setReceiptFeeOptions(candidates);
    setReceiptFeeKey(candidates[0].key);
    setReceiptAmount(String(candidates[0].amount));
    setReceiptSerial("");
    setReceiptDate(
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`,
    );
  };

  const printTemporaryReceipt = () => {
    if (!receiptTrainee) return;
    const selectedFee = receiptFeeOptions.find((item) => item.key === receiptFeeKey);
    const amount = parseAmount(receiptAmount);
    if (!selectedFee || amount <= 0 || amount > selectedFee.amount) {
      toast.error("يجب أن يكون مبلغ السند أكبر من صفر وألا يتجاوز قيمة الرسم المحدد في الجدول.");
      return;
    }
    const name = normalize(receiptTrainee[HEADERS[2]]) || "................................";
    const genderValue = normalize(
      receiptTrainee["الجنس"] ??
        receiptTrainee["النوع"] ??
        receiptTrainee["نوع الجنس"] ??
        receiptTrainee["Gender"],
    )
      .replace(/[إأآ]/g, "ا")
      .toLocaleLowerCase("ar");
    const female =
      ["انثى", "انثي", "female", "f"].includes(genderValue) ||
      (!genderValue && isLikelyFemaleTrainee(name));
    const dateParts = receiptDate.split("-");
    const formattedDate =
      dateParts.length === 3
        ? `${dateParts[2]} / ${dateParts[1]} / ${dateParts[0]}م`
        : "..... / ..... / ........م";
    const year = dateParts[0] || String(new Date().getFullYear());
    const receiptNumber = `ص / ص / ${year} / ${normalize(receiptSerial) || "................................"}`;
    const amountText = amountInArabicWords(amount);
    const traineeTitle = female ? "الطبيبة المتدربة" : "الطبيب المتدرب";
    const body = `
      <section class="temporary-receipt" dir="rtl">
        ${reportLetterheadHtml()}
        <h1>سنـد قـبـض مؤقـت</h1>
        <h2>(مبالغ أمانات تحت التوريد للبنك المركزي)</h2>
        <div class="receipt-meta">
          <div><b>رقم السند المؤقت:</b> ${escapeHtml(receiptNumber)}</div>
          <div><b>التاريخ:</b> ${escapeHtml(formattedDate)}</div>
        </div>
        <p class="receipt-intro">استلمنا من الاخ :- <b>${escapeHtml(traineeTitle)}:</b> <strong>${escapeHtml(name)}</strong></p>
        <div class="trainee-details">
          <span><b>الدفعة:</b> ${escapeHtml(normalize(receiptTrainee[HEADERS[3]]) || "................................")}</span>
          <span class="detail-separator">،</span>
          <span><b>التخصص:</b> ${escapeHtml(normalize(receiptTrainee[HEADERS[5]]) || "................................")}</span>
          <span class="detail-separator">،</span>
          <span><b>المستوى التدريبي:</b> ${escapeHtml(normalize(receiptTrainee[HEADERS[4]]) || "................................")}</span>
        </div>
        <p class="receipt-amount-line">
          <span>
          
  <b>مبلغ وقدرة(رقماً):</b> <strong>( ${escapeHtml(amount.toLocaleString("en-US"))} ريال يمني )</strong></span>
          <span class="amount-separator">،</span>
          <span><b>كتابتاً:</b> فقط <strong>${escapeHtml(amountText)}</strong> لا غير.</span>
        </p>
  <p class="receipt-reason">
          <b>وذلك مقابل سداد:</b> <strong>${escapeHtml(selectedFee.label)}</strong>
        </p> 
<div class="signatures">
          <div>
<b>المستلم / أمين صندوق الفرع</b>
<p>توفيق الداعي</p>
<p>التوقيع: .............</p>
          </div>
          <div>
<b>الاعتماد / مدير الشؤون المالية</b>
    <p>صالح الشعبي</p>
          
<p>التوقيع:..........</p>
</div>
          </div>
<aside class="legal-note">
<b>⚠️ تنبيه وإقرار مالي وقانوني هام:</b>
يُعد هذا السند «سند قبض مؤقت (أمانات)» صادر عن خزينة الفرع لاستلام الرسوم مؤقتاً
تمهيدا
لتوريدها لحساب المجلس بالبنك
المركزي اليمني. ولا يُعد هذا السند سنداً رسمياً نهائياً ولا تُبرأ به ذمة المتدرب لائحياً إلا بعد التوريد للبنك المركزي اليمني واستبداله بسند التوريد الرسمي المعتمد الصادر عن الإدارة المالية بالفرع.
        </aside>
      </section>`;
    const contentCss = `
      * { box-sizing:border-box; }
      .temporary-receipt { border:1.5px solid #17324d; padding:4mm 5mm; color:#0f172a; background:#fff; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); font-size:calc(var(--print-cell-font-size)); font-weight:var(--print-data-font-weight,1000); font-style:var(--print-table-font-style,normal); line-height:var(--print-cell-line-height,1.5); }
      .report-letterhead-block { margin-bottom:3mm!important; }
      /* العنوان الرئيسي: Cairo، أكبر وأثقل من جميع العناوين التابعة. */
      .temporary-receipt h1 { margin:1mm 0 1mm; padding:2.5mm 2mm; border-top:3px double #17324d; border-bottom:3px double #17324d; color:#102a43; text-align:center; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif); font-size:calc(var(--print-header-font-size,16px) + 8px); line-height:1.2; font-weight:950; }
      /* العناوين الفرعية: IBM Plex Sans Arabic بحجم أقل ووزن واضح. */
      .temporary-receipt h2 { margin:0 0 4mm; color:#315c78; text-align:center; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); font-size:calc(var(--print-header-font-size,16px) + 1px); line-height:1.35; font-weight:850; }
      .receipt-meta { display:flex; justify-content:space-between; gap:4mm; padding:2mm 1mm; border-bottom:1px solid #8ea6ba; color:#17324d; font-size:var(--print-cell-font-size,15px); line-height:1.45; font-weight:850; }
      .receipt-intro { 
margin:4mm 0 2mm; 
padding:2.5mm 3mm; 
border-right:3px solid #17324d; 
background:#f3f7fa;
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif,"Cairo");
      font-size:calc(var(--print-cell-font-size,18px) + 1px); line-height:1.45; font-weight:1000; }
      .receipt-intro strong { color:#17324d; 
font-size:calc(var(--print-cell-font-size,16px) + 2px); font-weight:950; 
  font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); 
      }
      .trainee-details { display:flex; flex-wrap:nowrap; align-items:center; justify-content:space-between; gap:1.5mm; margin:2mm 0 3mm; padding:3mm 3.5mm; border:1px solid #8ea6ba; background:#f8fafc; white-space:nowrap; 
font-size:var(--print-cell-font-size,18px); 
line-height:1.5; 
  
  font-weight:800;
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif,"Cairo");
      }
      .trainee-details > span { min-width:0;
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); 
font-size:var(--print-cell-font-size,16px); 
      }
      .trainee-details b { color:#17324d; }
      .detail-separator,.amount-separator { color:#9a6b24; font-weight:900; }
      .receipt-amount-line { display:flex; flex-wrap:nowrap; align-items:center; justify-content:center; gap:2mm; margin:3mm 0; padding:3.5mm; border:1px solid #8ea6ba; border-right:4px solid #17324d; background:#edf4f8; white-space:nowrap; 
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif,"Cairo"); 
font-size:calc(var(--print-cell-font-size,16px) + 2px); line-height:1.5; 
font-weight:850; }
      .receipt-amount-line b { font-size:var(--print-cell-font-size,14px); color:#17324d; font-weight:900; }
      .receipt-amount-line strong,.receipt-reason strong { color:#102a43; font-weight:950; }
      .receipt-reason {
margin:3mm 0; padding:3mm 3.5mm; border:1px solid #c8d4de; border-right:3px solid #c39a4a; background:#fbfdff; 
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif,"Cairo"); 
font-size:calc(var(--print-cell-font-size,18px) + 1px); line-height:1.5; font-weight:1000; }
      .receipt-reason b { 
font-size:var(--print-cell-font-size,16px); color:#17324d; 
font-weight:900; 
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); 

      }
.temporary-receipt h3 { margin:5mm 0 2mm; padding:2.5mm; border-top:2px solid #17324d; border-bottom:1px solid #8ea6ba; background:#eaf1f6; color:#17324d; text-align:center; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); font-size:calc(var(--print-header-font-size,16px) + 1px); line-height:1.3; font-weight:900; }
      .signatures {
display:grid; grid-template-columns:1fr 1fr; gap:4mm; padding:3mm; border:1px solid #8ea6ba; background:#f8fafc; }
      .signatures > div { 
min-height:32mm; padding:3mm; border:1px solid #8ea6ba; border-top:3px solid #c39a4a; background:#fbfdff; text-align:center; font-size:var(--print-cell-font-size,13px); line-height:1.5; font-weight:800; }
      .signatures > div > b { display:block; margin-bottom:2mm; color:#17324d; 
font-size:calc(var(--print-cell-font-size,15px) + 1px);
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif,"Cairo"); 
      font-weight:1000;
    }
      .signatures p { 
margin:2.5mm 0; 
text-align:center; 
font-size:var(--print-cell-font-size,13px); 
font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif);
      }
.legal-note { display:block; clear:both; margin-top:5mm; padding:3mm; border:1px solid #b7791f; border-right:4px solid #b7791f; background:#fff8e8; color:#422006; text-align:justify; font-size:calc(var(--print-cell-font-size,13px) - 2px); line-height:1.5;
font-weight:700; }
      .legal-note b { color:#92400e; }
      @media print {
        @page { size:A4 portrait; margin:3mm; }
        .temporary-receipt,.temporary-receipt * { print-color-adjust:exact; -webkit-print-color-adjust:exact; }
        .temporary-receipt { break-inside:avoid; page-break-inside:avoid; }
      }
    `;
    const opened = openBrowserPrintPreview({
      title: `سند قبض مؤقت - ${escapeHtml(name)}`,
      tableHtml: body,
      contentCss,
      defaultOrientation: "portrait",
      defaultPageSize: "A4",
      defaultMarginMm: 8,
      defaultFontSize: "13",
    });
    if (!opened) toast.error("تعذر فتح معاينة سند القبض؛ اسمح بالنوافذ المنبثقة في المتصفح.");
  };

  const printFinancialAuthorization = (trainee: TraineeFinancialRecord) => {
    const value = (key: string) => normalize(trainee[key]);
    const traineeName = value(HEADERS[2]);
    const female = resolveTraineeGender(trainee, traineeName) === "female";
    const course = value("المساق") || value("مساق") || value("المساق الطبي");
    const datePlaceholder = `<bdi class="date-value" dir="rtl">
    <span>    </span>
    <span>/</span>
    <span>      </span>
    <span>/</span>
    <span>       م</span></bdi>`;
    const examChoices = [
      { label: "امتحان كتابي أول Part 1", fee: "30,000" },
      { label: "امتحان كتابي نهائي", fee: "30,000" },
      { label: "امتحان سريري وشفوي OSCE", fee: "30,000" },
      { label: "إعادة امتحان مادة", fee: "15,000" },
    ]
      .map(
        ({ label, fee }) =>
          `<div class="exam-choice"><span class="exam-check" aria-hidden="true">( )</span><span class="exam-choice-copy"><bdi dir="auto">${escapeHtml(label)}</bdi><span class="exam-choice-fee">(<bdi dir="ltr">${escapeHtml(fee)}</bdi> ريال)</span></span></div>`,
      )
      .join("");
    const body = `<div class="authorization-sheet" dir="rtl">${reportLetterheadHtml()}<main class="authorization">
      <h1>إقرار وتفويض بالخصم من المرتب</h1>
      <section class="identity">
        <div class="identity-name"><b>${female ? "أنا الطبيبة المتدربة:" : "أنا الطبيب المتدرب:"}</b> ${escapeHtml(value(HEADERS[2]) || ".....................................")}</div>
        <div><b>التخصـص الطبـي:</b> ${escapeHtml(value(HEADERS[5]) || ".......................................")}</div>
        <div><b>المسـاق:</b> ${escapeHtml(course || "....................")}</div>
        <div><b>الدفعـة التدريبية:</b> ${escapeHtml(value(HEADERS[3]) || ".........................")}</div>
        <div><b>المستـوى الدراسي:</b> ${escapeHtml(value(HEADERS[4]) || ".................")}</div>
      </section>
      <p class="declaration">أقر بأني اطلعت على الرسوم المستحقة عليّ للامتحان المقرر انعقاده بتاريخ ${datePlaceholder}، وهي عبارة عن رسم:</p>
      <section class="exam-section"><div class="exam-grid">${examChoices}</div></section>
      <p class="authorization-text">ونظراً لعدم توفر الرسوم نقداً وقت السداد، فإنني أُفوّض الإدارة المالية بالفرع وهيئة المستشفى تفويضاً كاملاً وغير مشروط بخصم مبلغ وقدره:</p>
      <section class="amount-line">
        <div class="deduction-amount"><b>المبلغ المطلوب خصمه:</b> (..................... ريال يمني)</div>
        <p class="salary-deduction">من مستحقاتي/مرتبي لشهر: (........................) دفعة واحدة لصالح حساب المجلس.</p>
      </section>
      <div class="trainee-signature">${female ? "توقيع الطبيبة المتدربة:" : "توقيع الطبيب المتدرب:"} .......................................</div>
      <section class="approval-block">
        <h2 class="financial-approval-note">اعتماد وتوثيق الإدارة المالية (قسم الحسابات)</h2>
        <p class="financial-approval-statement">تم التأكد من قيد ${female ? "الطبيبة المتدربة" : "الطبيب المتدرب"} بكشف المرتبات، وحجز المبلغ المطلوب للخصم نهاية الشهر.</p>
        <section class="financial-approval">
          <div><b>امين الصندوق :</b><span>........................................</span></div>
          <div><b>مدير عام الشؤون المالية :</b><span>.........................</span></div>
        </section>
      </section>
    </main></div>`;
    const contentCss = `
      * { box-sizing:border-box; }
      .report-letterhead-block { margin-bottom:4mm!important; }
      .authorization-sheet { position:relative; direction:rtl; display:flex; min-height:var(--print-page-content-height,281mm); flex-direction:column; border:1.5px solid #17324d; padding:5mm 6mm; color:#0f172a;
      background:#fff; font-family:"Cairo","IBM Plex Sans Arabic",Tahoma,sans-serif;
      }
      .authorization-sheet::before { position:absolute; content:""; inset:2.5mm; border:0.5px solid #c39a4a; pointer-events:none; }
      .authorization-sheet > * { position:relative; }
      .authorization { direction:rtl; display:flex; min-height:0; flex:1; flex-direction:column; color:#0f172a; font-size:14px; line-height:1.6; }
      .authorization h1 { margin:1mm 0 4mm; padding:2.5mm 3mm 3mm; border-top:3px double #17324d; border-bottom:3px double #17324d; color:#17324d; text-align:center; font-size:21px; font-weight:900; letter-spacing:.1px; }
      .date-line { display:flex; direction:rtl; justify-content:space-between; align-items:center; margin:0 0 3mm; padding:1mm 0 2mm; border-bottom:1px solid #b7c5d3; color:#17324d; font-weight:900; }
      .date-value { direction:rtl; unicode-bidi:isolate; display:inline-flex; align-items:center; justify-content:space-between; gap:1mm; min-width:54mm;
      border-bottom:1px dotted #111;
      white-space:nowrap; }
      .date-value > span { display:inline-block; direction:rtl; unicode-bidi:isolate; }
      .identity { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:2.2mm 5mm; margin:1mm 0 3mm; padding:3mm; border:1px solid #8ea6ba; border-top:3px solid #17324d; background:#f7fafc; color:#0f172a; font-weight:700; }
      .identity b,.date-line b { color:#17324d; font-weight:900; }
      .identity > div:not(.identity-name) { padding:1mm 1mm; border-bottom:1px dotted #aebdca; }
      .identity-name { grid-column:1 / -1; padding:1.5mm 1mm 2mm; border-bottom:1px solid #c39a4a; font-weight:900; }
      .declaration,.authorization-text { margin:2mm 0; border:1px solid #c8d4de; border-right:3px solid #17324d; padding:2.5mm 3mm; background:#f8fafc;
      color:#0f172a; text-align:justify; font-weight:800; }
      .exam-section { margin:1.5mm 0 2mm; border:1px solid #8ea6ba; border-top:3px solid #c39a4a; padding:2.5mm; background:#fff; }
      .exam-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:2.2mm 3mm; }
      .exam-choice { display:grid; grid-template-columns:10mm minmax(0,1fr); align-items:center; gap:2mm; min-height:11mm; border:1px solid #b7c5d3; padding:2mm 2.5mm; background:#fbfdff; color:#0f172a; font-weight:800; }
      .exam-check { direction:ltr; color:#17324d; font-size:18px; font-weight:900; text-align:center; white-space:nowrap; }
      .exam-choice-copy { display:flex; min-width:0; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:1.5mm 3mm; }
      .exam-choice-copy > bdi { min-width:0; overflow-wrap:anywhere; }
      .exam-choice-fee { flex:0 0 auto; white-space:nowrap; font-weight:900; }
      .amount-line { display:flex; flex-direction:column; align-items:stretch; gap:2.5mm; margin:1.5mm 0 2mm; border:1px solid #8ea6ba; border-right:3px solid #17324d; padding:2.5mm 3mm; background:#f1f6fa; color:#0f172a; font-weight:900; }
      .deduction-amount { display:block; max-width:100%; border:1px solid #c39a4a; padding:1.5mm 3mm; background:#fff; text-align:center; }
      .salary-deduction { display:block; margin:0; padding:0; text-align:center; }
      .trainee-signature { margin:4mm 0; padding:4mm 3mm; border-top:1px solid #b7c5d3; border-bottom:1px solid #b7c5d3; color:#17324d; text-align:left; font-size:16px; font-weight:900; font-family:"Cairo",sans-serif; }
      .approval-block { margin-top:auto; padding-top:2mm; }
      .financial-approval-note { margin:0; border-top:3px double #17324d; border-bottom:2px solid #17324d; padding:2.5mm 2mm; background:#17324d; color:#fff; text-align:center; font-family:"Cairo",sans-serif; font-size:17px; font-weight:900; line-height:1.5; }
      .financial-approval-statement { margin:0; padding:2.5mm 2mm; border:1px solid #c8d4de; border-top:0; background:#f1f6fa; color:#17324d; text-align:center; font-weight:800; }
      .financial-approval { display:grid; grid-template-columns:1fr 1fr; gap:5mm; margin-top:4mm; padding-top:4mm; border-top:1px solid #b7c5d3; }
      .financial-approval > div { display:flex; min-height:24mm; flex-direction:column; justify-content:space-between; text-align:center; gap:5mm; border:1px solid #8ea6ba; border-top:3px solid #c39a4a; padding:3mm; background:#fff; }
      .financial-approval b { color:#17324d; font-size:14px; font-weight:900; }
      @media print {
        @page { size:A4 portrait; margin:8mm; }
        .authorization-sheet, .authorization-sheet * { print-color-adjust:exact; -webkit-print-color-adjust:exact; }
        .authorization-sheet { min-height:281mm; }
        .identity, .exam-section, .trainee-signature, .approval-block, .financial-approval-note, .financial-approval { break-inside:avoid; page-break-inside:avoid; }
      }

    `;
    const opened = openBrowserPrintPreview({
      title: `تفويض مالي - ${escapeHtml(value(HEADERS[2]))}`,
      tableHtml: body,
      contentCss,
      defaultOrientation: "portrait",
      defaultPageSize: "A4",
      defaultMarginMm: 8,
    });
    if (!opened) toast.error("تعذر فتح معاينة التفويض؛ اسمح بالنوافذ المنبثقة في المتصفح");
  };

  const printWithdrawalMemo = (
    trainee: TraineeFinancialRecord,
    useInterruptionTemplate = false,
    preopenedWindow?: Window | null,
  ) => {
    const value = (key: string, fallback = "غير محدد") => normalize(trainee[key]) || fallback;
    const name = value(HEADERS[2]);
    const female = resolveTraineeGender(trainee, name) === "female";
    const traineeNoun = female ? "الطبيبة المتدربة" : "الطبيب المتدرب";
    const traineeLabel = female ? "المتدربة" : "المتدرب";
    const batch = value(HEADERS[3]);
    const batchKey = normalizeBatchKey(batch) || "__missing__";
    const nameKey = normalizeTraineeName(name);
    const academicStatus = normalizeAcademicStatus(trainee["الحالة الأكاديمية"]);
    const isGraduate = [
      "متخرج",
      "متخرجه",
      "متخرجين",
      "متخرجون",
      "خريج",
      "خريجه",
      "خريجين",
      "خريجون",
    ].includes(academicStatus);
    const isUnexcusedInterruption = isTrainingInterruptionStatus(academicStatus);
    const isWithdrawn = isOptionalWithdrawalStatus(academicStatus);
    const isDismissed = ["مفصول", "مفصوله", "مفصولين", "مفصولون", "فصل", "راسب", "راسبه"].includes(
      academicStatus,
    );
    const statusLabel = canonicalAcademicStatusLabel(value("الحالة الأكاديمية", "غير محددة"));
    const traineeNameLabel = female ? "اسم الطبيبة المتدربة" : "اسم الطبيب المتدرب";
    const manualWithdrawalDate = normalize(trainee[WITHDRAWAL_DATE_HEADER]);
    const memoDateLabel = manualWithdrawalDate
      ? isGraduate
        ? "تاريخ التخرج المعتمد"
        : isUnexcusedInterruption
          ? "تاريخ قرار طي القيد/الانقطاع"
          : isDismissed
            ? "تاريخ قرار الفصل/الإنهاء"
            : isWithdrawn
              ? "تاريخ الانسحاب المعتمد"
              : "التاريخ المرجعي للحالة الأكاديمية"
      : isGraduate
        ? "آخر تاريخ سداد مثبت"
        : isUnexcusedInterruption
          ? "تاريخ الانقطاع وفق آخر قسط مسدد"
          : isDismissed
            ? "التاريخ المرجعي وفق آخر قسط مسدد"
            : isWithdrawn
              ? "تاريخ الانسحاب وفق آخر قسط مسدد"
              : "التاريخ المرجعي وفق آخر قسط مسدد";

    const installmentYears = [
      {
        year: 2025,
        rows: installments2025 || [],
        months: [
          "يونيو 2024",
          "يوليو 2024",
          "أغسطس 2024",
          "مارس 2025",
          "ابريل 2025",
          "مايو 2025",
          "يونيو 2025",
          "يوليو 2025",
          "أغسطس 2025",
          "سبتمبر 2025",
          "أكتوبر 2025",
          "نوفمبر2025",
          "ديسمبر2025",
        ],
      },
      {
        year: 2026,
        rows: installments2026 || [],
        months: [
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
        ],
      },
    ];
    const paidInstallmentEntries = installmentYears.flatMap(({ year, rows, months }) =>
      rows
        .filter(
          (item) =>
            normalizeTraineeName(item.name) === nameKey &&
            (normalizeBatchKey(item.batch) || "__missing__") === batchKey,
        )
        .flatMap((item) =>
          months.map((month, index) => ({
            year,
            month,
            index,
            amount: parseAmount(item.payments?.[month]),
          })),
        )
        .filter((entry) => entry.amount > 0),
    );
    const lastPaidInstallment = paidInstallmentEntries.sort(
      (a, b) => b.year - a.year || b.index - a.index,
    )[0];
    // يجمع الأقساط الدراسية المسددة من جدولي 2025 و2026 فقط.
    // تبقى رسوم القيد والتسجيل والامتحانات مستقلة ولا تدخل ضمن هذا الرصيد.
    const installmentPaid = paidInstallmentEntries.reduce(
      (sum, entry) => sum + entry.amount,
      0,
    );
    const feeSummary = feePaymentSummaryByRow.get(trainee) || { registrationPaid: 0, examsPaid: 0 };
    const academicLevel = value(HEADERS[4]);
    const levelKey = normalizeAcademicStatus(academicLevel)
      .replace(/^المستوى\s*/, "")
      .replace(/^مستوى\s*/, "");
    const levelYear = levelKey.includes("اول")
      ? 1
      : levelKey.includes("ثان")
        ? 2
        : levelKey.includes("ثال")
          ? 3
          : levelKey.includes("راب")
            ? 4
            : levelKey.includes("خامس")
              ? 5
              : levelKey.includes("سادس")
                ? 6
                : parseAmount(levelKey);
    const monthIndexes: Record<string, number> = {
      يناير: 0,
      فبراير: 1,
      مارس: 2,
      ابريل: 3,
      أبريل: 3,
      مايو: 4,
      يونيو: 5,
      يوليو: 6,
      أغسطس: 7,
      اغسطس: 7,
      سبتمبر: 8,
      أكتوبر: 9,
      اكتوبر: 9,
      نوفمبر: 10,
      ديسمبر: 11,
    };
    const startDate = normalize(batchStudyStartDates[batchKey]) || value("بداية الدراسة");
    const startDateObject = parseTrainingDate(startDate);
    const installmentStatusDate = lastPaidInstallment
      ? (() => {
          const monthText = lastPaidInstallment.month.replace(/\s*\d{4}\s*$/, "").trim();
          const monthIndex = monthIndexes[monthText];
          const yearMatch = lastPaidInstallment.month.match(/(20\d{2})/);
          const year = yearMatch ? Number(yearMatch[1]) : lastPaidInstallment.year;
          return monthIndex === undefined ? null : new Date(year, monthIndex + 1, 0);
        })()
      : null;
    // تاريخ الانسحاب/الانقطاع المدخل يظل المرجع النهائي؛ وعند غيابه يستخدم آخر شهر سداد مثبت.
    const statusDateObject = manualWithdrawalDate
      ? parseTrainingDate(manualWithdrawalDate)
      : installmentStatusDate;
    const calendarMonthDifference =
      startDateObject && statusDateObject
        ? (statusDateObject.getFullYear() - startDateObject.getFullYear()) * 12 +
          statusDateObject.getMonth() -
          startDateObject.getMonth()
        : 0;
    const hasValidStudyDateRange = Boolean(
      startDateObject && statusDateObject && calendarMonthDifference >= 0,
    );
    const shortTrainingPeriod =
      hasValidStudyDateRange && isStudyPeriodUnderOneMonth(startDateObject, statusDateObject);
    const trainingDurationDays = hasValidStudyDateRange
      ? getTrainingDurationDays(startDateObject, statusDateObject)
      : null;
    const actualStudyMonths =
      trainingDurationDays === null ? 0 : Math.floor(trainingDurationDays / 30);
    const actualStudyDurationLabel = formatTrainingDuration(startDateObject, statusDateObject);
    const studyYears = hasValidStudyDateRange
      ? calculateBillableStudyYears(startDateObject, statusDateObject)
      : 0;

    const firstBatch = isRegistrationFeeExemptBatch(batch);
    const tuitionExempt = shortTrainingPeriod;
    // رسوم القيد والتسجيل 10,000 ريال مرة واحدة، مع الإبقاء على إعفاء الدفعة الأولى المعتمد.
    const registrationValue = normalize(trainee["رسوم القيد والتسجيل"]);
    const scheduledRegistrationDue = firstBatch
      ? 0
      : registrationValue
        ? parseAmount(registrationValue)
        : 10000;
    const registrationDue = firstBatch
      ? 0
      : startDateObject && statusDateObject
        ? statusDateObject.getTime() >= startDateObject.getTime()
          ? scheduledRegistrationDue
          : 0
        : scheduledRegistrationDue;
    const tuitionDue = firstBatch || tuitionExempt ? 0 : studyYears * 300000;
    const examFeeRule = getExamFeesDueBeforeAcademicStatus(
      trainee,
      academicStatus,
      startDateObject,
      statusDateObject,
    );
    const examDue = examFeeRule.amount;
    // يضاف رسم الشهادة الكرتونية وبيان الدرجات للخريج فقط؛ لا تضاف قيمة للتعميد دون تعرفة رقمية.
    const graduationDocumentsDue = isGraduate ? 40000 : 0;
    const graduationDocumentsPaid = isGraduate
      ? (hafiza || []).reduce((sum, item) => {
          const matchesTrainee =
            normalizeTraineeName(item.name) === nameKey &&
            (normalizeBatchKey(item.batch) || "__missing__") === batchKey;
          const description = normalizeDescription(item.description);
          const isGraduationDocumentReceipt = /(شهادة|بيان\s*الدرجات|بيان\s*درجات)/.test(
            description,
          );
          const amount = parseAmount(item.notifyAmount);
          return matchesTrainee &&
            isGraduationDocumentReceipt &&
            amount > 0 &&
            normalize(item.hafizaNo) &&
            normalize(item.notifyNo)
            ? sum + amount
            : sum;
        }, 0)
      : 0;

    const unifiedFinancials = calculateUnifiedTraineeFinancials({
      batch,
      startDate: startDateObject,
      endDate: statusDateObject,
      registrationDue: registrationDue || (firstBatch ? 0 : 10000),
      registrationPaid: feeSummary.registrationPaid,
      installmentPaid,
      examDue,
      examPaid: feeSummary.examsPaid,
      graduationDocumentsDue,
      graduationDocumentsPaid,
    });
    const totalDue = unifiedFinancials.totalDue;
    const totalPaid = unifiedFinancials.totalPaid;
    const remaining = unifiedFinancials.totalRemaining;
    const money = (amount: number | null) => amount === null ? "غير محسوب" : amount.toLocaleString("en-US");
    const withdrawalDate = manualWithdrawalDate
      ? formatTrainingDate(manualWithdrawalDate)
      : lastPaidInstallment
        ? lastPaidInstallment.year === 2026
          ? lastPaidInstallment.month + " 2026"
          : lastPaidInstallment.month
        : "غير مسجل";
    const paidStatement = totalPaid ? money(totalPaid) + " ريال" : "لا يوجد مبلغ مثبت";
    const remainingNote =
      remaining === 0
        ? "لا يوجد رصيد مالي متبقٍ بعد مطابقة الرسوم والمدفوعات"
        : shortTrainingPeriod
          ? "لا رسوم دراسية سنوية؛ وتبقى الرسوم الأخرى المستحقة فقط"
          : "مبالغ مستحقة لم يثبت توريدها بالكامل";
    const tuitionNote = shortTrainingPeriod
      ? "لا تستحق رسوم سنوية قبل إكمال 30 يوماً"
      : firstBatch
        ? "إعفاء الدفعة الأولى من الأقساط السنوية"
        : studyYears + " سنة كاملة × 300,000 ريال";
    const registrationNote = firstBatch
      ? "إعفاء الدفعة الأولى وفق الضابط المعتمد"
      : "10,000 ريال مرة واحدة عند بدء الدراسة؛ يخصم المسدد المثبت";
    const examNote = examFeeRule.excluded.length
      ? "احتُسبت فقط الامتحانات الواقعة خلال مدة التدريب الفعلية حتى تاريخ الحالة؛ واستُبعد: " +
        examFeeRule.excluded.join("، ")
      : "احتُسبت رسوم الامتحانات التي ثبت وقوعها خلال مدة التدريب الفعلية حتى تاريخ الحالة";
    const totalDueNote = shortTrainingPeriod
      ? "لا رسوم سنوية لمدة أقل من 30 يوماً"
      : firstBatch
        ? "إعفاء الدفعة الأولى من الأقساط السنوية"
        : isUnexcusedInterruption
          ? "حتى تاريخ قرار طي القيد الوجوبي"
          : "مجموع الرسوم المستحقة وفق الضوابط";
    const financialRows: Array<[string, string, string, number]> = [
      ["1", "الأقساط الدراسية السنوية", tuitionNote, tuitionDue ?? 0],
      ["2", "رسوم القيد والتسجيل", registrationNote, registrationDue ?? 0],
      ["3", "رسوم الامتحانات", examNote, examDue ?? 0],
      ...(isGraduate
        ? [
            ["4", "الشهادة الكرتونية", "30,000 ريال", 30000] as [string, string, string, number],
            ["5", "بيان الدرجات النهائي", "10,000 ريال", 10000] as [string, string, string, number],
            ["6", "رسوم التعميد", "وفق التعرفة المعتمدة؛ القيمة غير محددة", 0] as [
              string,
              string,
              string,
              number,
            ],
          ]
        : []),
      ["", "إجمالي الالتزامات المستحقة (أ)", totalDueNote, totalDue ?? 0],
      [
        "",
        "إجمالي المبالغ المسددة (ب)",
        "الأقساط والقيد والامتحانات ووثائق التخرج المثبتة",
        -(totalPaid ?? 0),
      ],
      ["", "صافي المتبقي بعد المطابقة", remainingNote, remaining ?? 0],
    ];
    const longestFinancialCellLength = financialRows.reduce(
      (longest, row) =>
        Math.max(longest, ...row.slice(0, 3).map((cell) => String(cell ?? "").length)),
      0,
    );
    const memoTableFontSize =
      longestFinancialCellLength > 105
        ? 5.3
        : longestFinancialCellLength > 85
          ? 5.8
          : longestFinancialCellLength > 65
            ? 6.3
            : longestFinancialCellLength > 45
              ? 6.8
              : 7.2;
    const rowsHtml = financialRows
      .map((row, index) => {
        const amount = row[3];
        const displayAmount = amount < 0 ? "(" + money(Math.abs(amount)) + ")" : money(amount);
        const isTotal = index >= financialRows.length - 3;
        return (
          '<tr class="' +
          (isTotal ? "memo-total-row" : "") +
          '"><td>' +
          escapeHtml(row[1]) +
          "</td><td>" +
          escapeHtml(row[2]) +
          '</td><td class="' +
          (amount < 0 ? "negative-amount" : "") +
          '">' +
          displayAmount +
          "</td></tr>"
        );
      })
      .join("");

    const tuitionLegalText = shortTrainingPeriod
      ? "لا تستحق رسوم دراسية سنوية إذا كانت مدة التدريب الفعلية أقل من 30 يوماً."
      : firstBatch
        ? "تُعفى الدفعة الأولى من الأقساط الدراسية السنوية وفق الضابط المعتمد."
        : "تُحتسب رسوم سنة دراسية كاملة بمبلغ 300,000 ريال عن كل سنة مستحقة بحسب مدة التدريب الفعلية.";
    const legalText = isGraduate
      ? "تثبت الحالة الأكاديمية بالتخرج بعد استكمال المتطلبات؛ ولا تسلّم الشهادة الكرتونية (30,000 ريال) وبيان الدرجات النهائي (10,000 ريال) إلا بعد إخلاء الطرف المالي. رسوم التعميد وفق التعرفة المعتمدة. " +
        tuitionLegalText
      : isUnexcusedInterruption
        ? "يطبق طي القيد الوجوبي عند انقطاع 30 يوماً متصلة أو 45 يوماً متفرقة دون عذر كتابي مقبول؛ وتحتسب الالتزامات حتى تاريخ صدور القرار. " +
          tuitionLegalText
        : "بعد انقضاء أول 30 يوماً يسقط حق استرداد المبالغ المسددة؛ " +
          tuitionLegalText +
          " وتعفى الامتحانات غير المنعقدة التي لم يسجل فيها المتدرب ولم يدرج بكشوفها ولم يؤدها.";

    const recommendation = (() => {
      const financialNotice =
        remaining === 0
          ? "وبعد المطابقة المالية، لا يظهر رصيد متبقٍ على " +
            traineeLabel +
            "، ويوصى باستكمال الإجراء الإداري وفق الاعتماد."
          : "وبعد المطابقة المالية، يظهر مبلغ متبقٍ قدره (" +
            money(remaining) +
            " ريال يمني) على " +
            traineeLabel +
            "، ويوصى بإبلاغ " +
            (female ? "الطبيبة المتدربة" : "الطبيب المتدرب") +
            " به ومتابعة التحصيل والتوريد.";
      if (isGraduate) {
        return (
          "ثبت استكمال " +
          traineeNoun +
          " متطلبات التخرج. وتوصي الإدارة بإثبات التخرج دون تعليق الحالة الأكاديمية، وإبلاغ " +
          (female ? "الخريجة" : "الخريج") +
          " بضرورة سداد المتبقي، على ألا تسلّم الشهادة الكرتونية وبيان الدرجات إلا بعد إتمام الإخلاء المالي. " +
          financialNotice
        );
      }
      if (isUnexcusedInterruption) {
        return (
          "بشأن انقطاع " +
          traineeLabel +
          " عن التدريب، توصي الإدارة بعرض الحالة على المجلس العلمي للتحقق من الانقطاع لمدة (30) يوماً متصلة أو (45) يوماً متفرقة دون عذر كتابي مقبول، والتوجيه بإصدار قرار طي القيد الوجوبي عند ثبوت ذلك، مع احتساب المستحقات حتى تاريخ القرار ومتابعة تحصيل المتبقي. " +
          financialNotice
        );
      }
      if (isWithdrawn) {
        return (
          "بشأن حالة انسحاب " +
          traineeLabel +
          " المثبتة في الملف، توصي الإدارة بإثبات تاريخ الانسحاب الفعلي وتحديث السجلات الأكاديمية وفقاً له، واستكمال الإجراء الإداري لدى الجهة المختصة بالقيد بحسب الاختصاص، مع متابعة الالتزامات المالية الواردة في البيان. " +
          financialNotice
        );
      }
      if (isDismissed) {
        return (
          "بشأن حالة الفصل/الرسوب المسجلة، توصي الإدارة بإحاطة رئيس الفرع بالقرار الأكاديمي المعتمد وتحديث القيد والسجلات، ومتابعة الالتزامات المالية الواردة في البيان. " +
          financialNotice
        );
      }
      return (
        "توصي الإدارة بإحاطة رئيس الفرع بالحالة الأكاديمية المسجلة، واستكمال الإجراء الإداري المناسب وفق القرار المعتمد، ومتابعة الالتزامات المالية المبينة في هذا البيان. " +
        financialNotice
      );
    })();

    const memoTitle = isGraduate
      ? "مذكرة تخرج والموقف المالي بشأن "
      : isUnexcusedInterruption
        ? "مذكرة رفع بطلب طي القيد الوجوبي بسبب الانقطاع بشأن "
        : isDismissed
          ? "مذكرة إحاطة بحالة الفصل والموقف المالي بشأن "
          : isWithdrawn
            ? "مذكرة إحاطة بحالة الانسحاب والموقف المالي بشأن "
            : "مذكرة إحاطة بالحالة الأكاديمية والموقف المالي بشأن ";
    const memoIntro = isGraduate
      ? "ترفع الإدارة المالية والحسابات هذه المذكرة للإحاطة بثبوت تخرج " +
        traineeNoun +
        "، وبيان الموقف المالي والالتزامات المتبقية، والتوصية بإبلاغ " +
        (female ? "الخريجة" : "الخريج") +
        " بالسداد دون ربط ثبوت التخرج بتسوية المديونية."
      : isUnexcusedInterruption
        ? "ترفع الإدارة المالية والحسابات هذه المذكرة بشأن انقطاع " +
          traineeNoun +
          " عن التدريب دون عذر كتابي مقبول، لعرض الحالة والتوجيه باستكمال إجراءات طي القيد الوجوبي، مع بيان المستحقات حتى تاريخ القرار."
        : isDismissed
          ? "ترفع الإدارة المالية والحسابات هذه المذكرة بشأن قرار الفصل/الرسوب المسجل بحق " +
            traineeNoun +
            "، مع بيان المستحقات والدفعات والتوصية باستكمال الإجراء الإداري والمالي."
          : isWithdrawn
            ? "نرفع لسيادتكم هذه المذكرة الرسمية بشأن حالة انسحاب " +
              traineeNoun +
              " المثبتة في الملف الأكاديمي، لتحديد التكييف اللائحي والحساب المالي للالتزامات المستحقة والمتبقية بذمة " +
              traineeLabel +
              " لصالح الفرع، وبيان المبالغ المسددة فعلاً والتوصية بالإجراء الإداري والمالي المناسب وفقاً للوائح التدريب والأحكام المالية المعتمدة بالمجلس."
            : "ترفع الإدارة المالية والحسابات هذه المذكرة للإحاطة بالحالة الأكاديمية المسجلة (" +
              statusLabel +
              ") وبيان الموقف المالي والإجراء الإداري المطلوب وفق اللوائح.";
    const statusTrainingSummary =
      "وتوضح بيانات الملف أن الحالة الأكاديمية (" +
      statusLabel +
      ") قد ثبتت بتاريخ (" +
      withdrawalDate +
      ")، وأن المستوى التدريبي عند " +
      (isGraduate ? "التخرج" : "انتهاء التدريب") +
      " كان (" +
      academicLevel +
      ")، وأن مدة التدريب الفعلية بالفرع بلغت (" +
      actualStudyDurationLabel +
      ").";
    const regularBody =
      '<div class="withdrawal-sheet" dir="rtl" style="--memo-table-font-size:' +
      memoTableFontSize +
      'px">' +
      reportLetterheadHtml() +
      '<div class="memo-title">' +
      memoTitle +
      escapeHtml(female ? "المتدربة" : "المتدرب") +
      "</div>" +
      '<div class="memo-meta"><span>الرقم المرجعي: ص/م/ت/...................../ 2026</span><span>التاريخ: ..... / ..... / 2026م</span></div>' +
      '<div class="memo-recipient"><b>الأخ الأستاذ الدكتور / رئيس فرع المجلس اليمني للاختصاصات الطبية بالمحافظة</b><strong>المحترم</strong><p class="memo-greeting">تحية طيبة وبعد ،،،</p></div>' +
      '<p class="memo-intro">' +
      escapeHtml(memoIntro + " " + statusTrainingSummary) +
      "</p>" +
      '<section class="memo-section"><h3>أولاً: البيانات الشخصية والتدريبية (تُعبأ دفترياً)</h3><div class="memo-details">' +
      "<div><b>" +
      traineeNameLabel +
      "</b><span>" +
      escapeHtml(name) +
      " — رقم السجل: " +
      escapeHtml(value(REGISTRY_HEADER)) +
      "</span></div>" +
      "<div><b>الحالة الأكاديمية والتخصص</b><span>" +
      escapeHtml(statusLabel) +
      " — " +
      escapeHtml(value(HEADERS[5])) +
      "</span></div>" +
      "<div><b>الدفعة والمستوى</b><span>" +
      escapeHtml(batch) +
      " — " +
      escapeHtml(academicLevel) +
      "</span></div>" +
      "<div><b>بداية الدراسة</b><span>" +
      escapeHtml(startDate) +
      "</span></div>" +
      "<div><b>" +
      memoDateLabel +
      "</b><span>" +
      escapeHtml(withdrawalDate) +
      "</span></div>" +
      "<div><b>مدة التدريب الفعلية</b><span>" +
      escapeHtml(actualStudyDurationLabel) +
      "</span></div>" +
      "</div></section>" +
      '<section class="memo-section"><h3>ثانياً: البيان المالي المختصر (ريال يمني)</h3>' +
      '<table class="memo-financial-table"><thead><tr><th>البند المالي</th><th>البيان والضابط</th><th>المبلغ</th></tr></thead><tbody>' +
      rowsHtml +
      "</tbody></table>" +
      '<p class="memo-paid-note">إجمالي المبالغ المسددة المثبتة بسندات القبض: <b>' +
      escapeHtml(paidStatement) +
      "</b></p></section>" +
      '<section class="memo-section memo-legal"><h3>ثالثاً: الأحكام والضوابط الخاصة بالحالة</h3><p>' +
      escapeHtml(legalText) +
      "</p></section>" +
      '<section class="memo-section recommendation"><h3>رابعاً: التوصية والإجراءات المطلوبة</h3><p>' +
      escapeHtml(recommendation) +
      "</p></section>" +
      '<p class="memo-closing">وتقبلوا خالص الشكر والتقدير ،،،</p>' +
      '<div class="memo-signatures">' +
      "<div>\n          \n  <b> الشؤون المالية والحسابات</b>\n  <br>صالح الشعبي\n  \n  <br>التوقيع: .........................\n </div>" +
      "<div>\n <b> الشؤون الأكاديمية</b>\n <br>أ.د/عبدالرب المروني\n <br>\nالتوقيع ......................\n <br>\n </div>" +
      "<div>\n <b>يعتمد/رئيس فرع المجلس</b>\n <br>أ.د/كمال الحوثي\n <br>التوقيع والختم: ......................\n <br>\n </div>" +
      "</div></div>";

    const examFeeDueForMemoNote = (rule: typeof examFeeRule, amount: number) =>
      amount > 0
        ? "امتحانات منفذة ومثبتة خلال التدريب"
        : rule.excluded.length > 0
          ? "لا رسوم؛ لا يوجد امتحان مثبت"
          : "لا رسوم امتحانات مثبتة";
    const isAbruptInterruptionMemo = useInterruptionTemplate && isUnexcusedInterruption;
    const interruptionMemoTitle =
      "مذكرة إبلاغ وتحديد موقف مالي بشأن انسحاب " +
      (female ? "طبيبة متدربة" : "طبيب متدرب") +
      " بشكل مفاجئ وانقطاع" +
      (female ? "ها" : "ه") +
      " دون إشعار رسمي";
    const interruptionAnnualRows =
      tuitionDue > 0
        ? Array.from({ length: Math.max(1, Math.round(tuitionDue / 300000)) }, (_, index) => {
            const yearNames = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة"];
            const yearName = yearNames[index] || String(index + 1);
            return {
              label: "الأقساط الدراسية السنوية (السنة " + yearName + ")",
              note: "300,000 ريال عن كل سنة مستحقة",
              amount: 300000,
            };
          })
        : [
            {
              label: "الأقساط الدراسية السنوية",
              note: shortTrainingPeriod
                ? "لا رسوم؛ المدة أقل من 30 يوماً"
                : firstBatch
                  ? "إعفاء الدفعة الأولى"
                  : "لا يوجد قسط مستحق",
              amount: 0,
            },
          ];
    const interruptionFinancialRows = [
      ...interruptionAnnualRows,
      {
        label: "رسوم التسجيل (مرة واحدة)",
        note: firstBatch ? "إعفاء الدفعة الأولى" : "10,000 ريال؛ يخصم المسدد",
        amount: registrationDue,
      },
      {
        label: "رسوم الامتحانات الفعلية",
        note: examFeeDueForMemoNote(examFeeRule, examDue),
        amount: examDue,
      },
      {
        label: "إجمالي المستحق (أ)",
        note: "الأقساط والتسجيل والامتحانات المستحقة",
        amount: totalDue,
        total: true,
      },
      {
        label: "إجمالي المسدد (ب)",
        note: "المبالغ المثبتة بسندات القبض",
        amount: totalPaid,
        total: true,
      },
      {
        label: "صافي المتبقي",
        note: "المتبقي بعد المطابقة دون ترحيل الفائض",
        amount: remaining,
        total: true,
      },
    ];
    const interruptionFinancialRowsHtml = interruptionFinancialRows
      .map(
        (row) =>
          '<tr class="' +
          ("total" in row && row.total ? "interruption-total-row" : "") +
          '">' +
          "<td>" +
          escapeHtml(row.label) +
          "</td>" +
          "<td>" +
          escapeHtml(row.note) +
          "</td>" +
          '<td class="interruption-amount">' +
          escapeHtml(money(row.amount)) +
          "</td>" +
          "</tr>",
      )
      .join("");
    const interruptionLegalItems = [
      "طي القيد الوجوبي بسبب الانقطاع (المادة 11 من اللائحة العامة): يُرفع ملف المتدرب للنظر في طي القيد عند الانقطاع عن الحضور والتدريب السريري مدة 30 يوماً متصلة أو 45 يوماً متفرقة دون عذر كتابي مقبول أو طلب رسمي لوقف القيد أو الانسحاب.",
      "استحقاق الرسوم الدراسية والامتحانية (المادتان 2 و9 من الأحكام المالية): تحتسب الرسوم السنوية بمبلغ 300,000 ريال عن كل سنة مستحقة وفق مدة التدريب الفعلية، ولا تُفرض إذا كانت المدة أقل من 30 يوماً، مع استمرار إعفاء الدفعة الأولى من الأقساط السنوية. ولا تستحق رسوم الامتحان إلا إذا انعقد فعلياً وثبتت نتيجته وتاريخه خلال مدة التدريب.",
    ];
    const interruptionRecommendations = [
      "الإجراء الإداري والمالي المقترح: الموافقة على رفع حالة الانقطاع إلى المجلس العلمي للنظر في إصدار قرار طي القيد الوجوبي نهائياً، مع مخاطبة الأمانة العامة للمجلس (المركز الرئيسي) والإدارة المالية بالفرع الجديد عند ثبوت التحاق" +
        (female ? "ها" : "ه") +
        " به، للنظر في تجميد البطاقة والقيد إلى حين تسوية المستحقات المالية المستحقة للفرع، والبالغ متبقيها (" +
        money(remaining) +
        ") ريال يمني إن وجد، وعدم استكمال إعادة القيد أو تسليم الوثائق قبل التسوية وفق اللوائح المعتمدة.",
    ];
    const interruptionDateLabel = manualWithdrawalDate ? "تاريخ الانقطاع" : "التاريخ المرجعي";
    const interruptionIntro =
      "نرفع لسيادتكم هذه المذكرة الرسمية للإبلاغ والإحاطة بانقطاع " +
      traineeNoun +
      " عن التدريب وانسحاب" +
      (female ? "ها" : "ه") +
      " دون إشعار رسمي، حيث " +
      (female ? "تركت" : "ترك") +
      " التدريب السريري بالمركز و" +
      (female ? "انقطعت" : "انقطع") +
      " عن الحضور دون تقديم طلب انسحاب خطي أو إشعار رسمي للإدارة الأكاديمية أو المالية بالفرع، مع بيان الالتزامات والمستحقات المالية وفق اللوائح والأحكام المعتمدة بالمجلس.";
    const interruptionDetails = [
      [female ? "اسم المتدربة" : "اسم المتدرب", name],
      ["التخصص", value(HEADERS[5])],
      ["الدفعة", batch],
      ["رقم المتدرب", value(REGISTRY_HEADER)],
      ["نظام القبول", value("نظام القبول", value("النظام", "غير محدد"))],
      ["المستوى التدريبي", academicLevel],
      ["الحالة الأكاديمية", "منقطع"],
      ["تاريخ بدء التدريب", formatTrainingDate(startDate)],
      [interruptionDateLabel, withdrawalDate],
      ["مدة التدريب الفعلية", actualStudyDurationLabel],
    ];
    const interruptionDetailsRowsHtml = Array.from(
      { length: Math.ceil(interruptionDetails.length / 3) },
      (_, rowIndex) => {
        const rowItems = interruptionDetails.slice(rowIndex * 3, rowIndex * 3 + 3);
        const cells = rowItems.map(
          ([label, content]) =>
            '<th scope="row">' +
            escapeHtml(label) +
            "</th>" +
            "<td>" +
            escapeHtml(content) +
            "</td>",
        );
        // كل عنصر في cells يمثل زوجاً كاملاً (عنوان th + قيمة td)، لذلك نكمل حتى ثلاثة أزواج فقط.
        while (cells.length < 3)
          cells.push('<th aria-hidden="true"></th><td aria-hidden="true"></td>');
        return "<tr>" + cells.join("") + "</tr>";
      },
    ).join("");
    const interruptionBody = `
      <div class="withdrawal-sheet abrupt-interruption-sheet" dir="rtl">
        ${reportLetterheadHtml()}
        <div class="memo-title interruption-title">${escapeHtml(interruptionMemoTitle)}</div>
        <div class="memo-meta interruption-meta">
          <span>الرقم المرجعي: ص/م/م/...................../${new Date().getFullYear()}</span>
          <span>التاريخ: ..... / ..... / ${new Date().getFullYear()}م</span>
        </div>
        <div class="memo-recipient interruption-recipient">
          <b>الأخ الأستاذ الدكتور / رئيس فرع المجلس اليمني للاختصاصات الطبية بالمحافظة</b>
          <strong>المحترم</strong>
          <p class="memo-greeting">تحية طيبة وبعد ،،،</p>
        </div>
        <p class="memo-intro interruption-intro">${escapeHtml(interruptionIntro)}</p>
        <section class="memo-section interruption-section">
          <h3>أولاً: بيانات المتدرب والتدريب</h3>
          <table class="memo-details interruption-details interruption-details-table">
            <colgroup>${Array.from({ length: 3 }, () => '<col class="interruption-label-column"><col class="interruption-value-column">').join("")}</colgroup>
            <tbody>${interruptionDetailsRowsHtml}</tbody>
          </table>
        </section>
        <section class="memo-section interruption-section">
          <h3>ثانياً: الحساب والبيان المالي للالتزامات والمستحقات المتأخرة</h3>
          <table class="memo-financial-table interruption-financial-table">
            <thead><tr><th>البند المالي</th><th>البيان المختصر</th><th>المبلغ (ريال)</th></tr></thead>
            <tbody>${interruptionFinancialRowsHtml}</tbody>
          </table>
        </section>
        <section class="memo-section memo-legal interruption-section interruption-legal">
          <h3>ثالثاً: القواعد والأسانيد اللائحية المنظمة لحالة الانقطاع والانسحاب المفاجئ</h3>
          <ol>${interruptionLegalItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ol>
        </section>
        <section class="memo-section recommendation interruption-section interruption-recommendation">
          <h3>رابعاً: التوصيات والقرار المقترح للاعتماد</h3>
          <p>وبناءً على ما تقدم من وقائع وأسانيد لائحية وبيان مالي، نوصي بالتكرم بالموافقة على الإجراء الإداري والمالي الموحد الآتي، واستكمال ما يلزم بشأنه وفق اللوائح والأحكام المعتمدة بالمجلس:</p>
          <ol class="interruption-actions">${interruptionRecommendations.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ol>
        </section>
        <p class="memo-closing interruption-closing">وتقبلوا خالص الشكر والتقدير ،،،</p>
        <div class="memo-signatures">
          <div><b>الشؤون المالية والحسابات</b><br>صالح الشعبي<br>التوقيع: .........................</div>
          <div><b>الشؤون الأكاديمية</b><br>أ.د/عبدالرب المروني<br>التوقيع: .........................</div>
          <div><b>يعتمد/رئيس فرع المجلس</b><br>أ.د/كمال الحوثي<br>التوقيع والختم: ......................</div>
        </div>
      </div>
    `;
    const body = isAbruptInterruptionMemo ? interruptionBody : regularBody;
    // One shared print stylesheet for optional-withdrawal and abrupt-interruption memos.
    // Report-specific styling lives here; live typography controls are applied centrally by browserPrintPreview.
    const contentCss = [
      "* { box-sizing:border-box; }",
      '.withdrawal-sheet { width:100%; min-height:0; height:auto; max-height:none; border:1.5px solid #17324d; padding:2mm 3mm; color:#0f172a; background:#fff; font-family:var(--print-data-font-family,"Cairo","IBM Plex Sans Arabic",Tahoma,sans-serif); font-size:var(--print-cell-font-size,9px); font-weight:var(--print-data-font-weight,800); font-style:var(--print-table-font-style,normal); line-height:var(--print-cell-line-height,1.25); page-break-inside:avoid; break-inside:avoid; }',
      ".withdrawal-sheet .report-letterhead-block { margin-bottom:1mm!important; }",
      '.withdrawal-sheet .memo-title { margin:0 0 1mm; padding:1mm 1.5mm; border:1px solid #8ea6ba; background:#f3f7fa; color:#17324d; text-align:center; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif); font-size:calc(var(--print-header-font-size,10px)*1.25); line-height:1.18; font-weight:var(--print-header-font-weight,900); }',
      ".withdrawal-sheet .memo-meta,.withdrawal-sheet .memo-recipient { display:flex; justify-content:space-between; gap:2mm; padding:1mm 0.8mm 0; }",
      ".withdrawal-sheet .memo-recipient { display:grid; grid-template-columns:minmax(0,1fr) auto; padding-top:1mm; }",
      ".withdrawal-sheet .memo-recipient p,.withdrawal-sheet .memo-greeting { grid-column:1/-1; width:100%; max-width:100%; margin:0.8mm 0 0; padding:0 1mm; text-align:center; white-space:normal; overflow-wrap:anywhere; font-weight:var(--print-data-font-weight,800); }",
      ".withdrawal-sheet .memo-intro { margin:1.2mm 0; padding:1.2mm 1.8mm; border:1px solid #e0e8ef; border-right:3px solid #17324d; background:#f8fafc; color:#0f172a; text-align:justify; line-height:1.3; }",
      ".withdrawal-sheet .memo-section { margin:1.3mm 0; break-inside:avoid; page-break-inside:avoid; }",
      '.withdrawal-sheet .memo-section h3 { margin:0 0 1mm; padding:1.5mm 2mm; border:1px solid #17324d; border-right:4px solid #c69b45; border-radius:1mm; background:#173b59; color:#fff; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif); font-size:calc(var(--print-header-font-size,10px) * 1.2); line-height:1.25; font-weight:var(--print-header-font-weight,900); text-align:right; }',
      ".withdrawal-sheet .memo-details { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); border:1px solid #8ea6ba; border-top:0; background:#fff; }",
      ".withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table { display:table; width:100%; table-layout:fixed; border-collapse:collapse; direction:rtl; border:1px solid #111; background:#fff; }",
      ".withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table th,.withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table td { border:1px solid #7f8d98; padding:var(--print-cell-padding,1mm 1.2mm); vertical-align:middle; text-align:center; white-space:normal; overflow-wrap:anywhere; word-break:normal; line-height:var(--print-cell-line-height,1.2); }",
      '.withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table th { width:14% ; background:#edf2f6; color:#172b3d; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif); font-size:var(--print-header-font-size,10px); font-weight:var(--print-header-font-weight,900); font-style:var(--print-table-font-style,normal); }',
      '.withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table td { width:19.333%; background:#fff; color:#111; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); font-size:var(--print-cell-font-size,9px); font-weight:var(--print-data-font-weight,800); font-style:var(--print-table-font-style,normal); }',
      ".withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table tr:nth-child(even) td { background:#f8fafc; }",
      ".withdrawal-sheet .memo-details > div { display:flex; flex-direction:column; gap:0.4mm; min-height:7mm; padding:0.8mm 1.2mm; border-bottom:1px solid #c8d4de; }",
      ".withdrawal-sheet .memo-details > div:nth-child(odd) { border-left:1px solid #c8d4de; }",
      ".withdrawal-sheet .memo-details b { color:#17324d; font-weight:var(--print-header-font-weight,900); }",
      ".withdrawal-sheet .memo-details span { color:#0f172a; font-weight:var(--print-data-font-weight,800); text-align:right; }",
      ".withdrawal-sheet .memo-financial-table { width:100%; border-collapse:collapse; table-layout:fixed; border:1px solid #294b68; }",
      ".withdrawal-sheet .memo-financial-table th,.withdrawal-sheet .memo-financial-table td { border:1px solid #9aa9b7; padding:var(--print-cell-padding,0.8mm); text-align:center; vertical-align:middle; white-space:normal; overflow-wrap:anywhere; word-break:normal; line-height:var(--print-cell-line-height,1.25); }",
      '.withdrawal-sheet .memo-financial-table th { background:#173b59; color:#fff; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif); font-size:var(--print-header-font-size,10px); font-weight:var(--print-header-font-weight,900); border-bottom:2px solid #c69b45; }',
      ".withdrawal-sheet .memo-financial-table th:nth-child(1),.withdrawal-sheet .memo-financial-table td:nth-child(1) { width:31%; }",
      ".withdrawal-sheet .memo-financial-table th:nth-child(2),.withdrawal-sheet .memo-financial-table td:nth-child(2) { width:47%; }",
      ".withdrawal-sheet .memo-financial-table th:nth-child(3),.withdrawal-sheet .memo-financial-table td:nth-child(3) { width:22%; direction:ltr; font-variant-numeric:tabular-nums; }",
      ".withdrawal-sheet .memo-financial-table tbody tr:nth-child(even) td { background:#f6f8fa; }",
      ".withdrawal-sheet .memo-financial-table tbody td:first-child { background:#edf3f8; color:#173b59; font-weight:900; }",
      ".withdrawal-sheet .memo-financial-table .memo-total-row td,.withdrawal-sheet .memo-financial-table .interruption-total-row td { background:#e8eff4!important; color:#17324d!important; font-weight:900!important; }",
      ".withdrawal-sheet .memo-paid-note { margin:1mm 0 0; padding:1mm 1.5mm; border:1px solid #8ea6ba; background:#f1f6fa; color:#17324d; font-weight:var(--print-data-font-weight,800); }",
      ".withdrawal-sheet .memo-legal p,.withdrawal-sheet .memo-legal li { margin:0.7mm 0; padding:0.8mm 1mm; border:1px solid #e2eaf0; color:#0f172a; background:#fbfdff; text-align:justify; }",
      ".withdrawal-sheet .memo-legal ol { margin:0; padding:0 5mm 0 0; }",
      ".withdrawal-sheet .recommendation > p { margin:0.8mm 0; padding:1.2mm 1.5mm; border:1px solid #8ea6ba; background:#f1f6fa; color:#0f172a; text-align:justify; font-weight:var(--print-data-font-weight,800); }",
      ".withdrawal-sheet .interruption-actions { margin:0.7mm 0 0; padding:0 5mm 0 0; list-style-type:decimal; }",
      ".withdrawal-sheet .interruption-actions li { margin:1mm 0; padding:1mm 1.5mm; border:1px solid #d4e0e9; border-right:3px solid #17324d; background:#f5f8fb; color:#0f172a; text-align:justify; break-inside:avoid; page-break-inside:avoid; }",
      ".withdrawal-sheet .memo-closing { margin:1mm 0; text-align:center; font-weight:900; }",
      ".withdrawal-sheet .memo-signatures { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:2.5mm; margin-top:1.4mm; padding-top:1.4mm; border-top:1px solid #8ea6ba; text-align:center; }",
      ".withdrawal-sheet .memo-signatures > div { min-height:16mm; padding:0.8mm 1mm; border:1px solid #d5e0e8; background:#f7fafc; color:#0f172a; text-align:center; }",
      '.withdrawal-sheet .memo-signatures b { display:block; color:#17324d; text-align:center; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif); font-weight:var(--print-header-font-weight,900); }',
      "@media print { @page { size:A4 portrait; margin:2mm; } .withdrawal-sheet,.withdrawal-sheet * { print-color-adjust:exact; -webkit-print-color-adjust:exact; } .withdrawal-sheet,.withdrawal-sheet .memo-section,.withdrawal-sheet .memo-financial-table tr,.withdrawal-sheet .memo-signatures { break-inside:avoid; page-break-inside:avoid; } .withdrawal-sheet { min-height:0!important; height:auto!important; max-height:none!important; overflow:visible!important; } }",
    ].join("\n");

    const opened = openBrowserPrintPreview({
      title: isAbruptInterruptionMemo
        ? interruptionMemoTitle + " — " + escapeHtml(name)
        : memoTitle + " — " + escapeHtml(name),
      preopenedWindow,
      tableHtml: body,
      contentCss,
      // The live print-settings stylesheet owns typography for both memo variants.
      // Keep only structural sizing here so no stale selector can override the shared rules.
      finalCss: `
        #paperContainer #tableContainer .withdrawal-sheet { width:100% !important; min-height:0 !important; height:auto !important; max-height:none !important; box-sizing:border-box !important; border:1.5px solid #17324d !important; padding:2mm 3mm !important; background:#fff !important; color:#0f172a !important; }
        #paperContainer #tableContainer .withdrawal-sheet .memo-section { margin:1.3mm 0 !important; padding:0 !important; border:0 !important; background:transparent !important; break-inside:avoid !important; page-break-inside:avoid !important; }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .memo-section h3 {
          margin:0 0 1mm !important; padding:1.5mm 2mm !important;
          border:1px solid #17324d !important; border-right:4px solid #c69b45 !important;
          border-radius:1mm !important; background:#173b59 !important; color:#fff !important;
          font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif) !important;
          font-size:calc(var(--print-header-font-size,9px) * 1.2) !important;
          line-height:1.25 !important; font-weight:var(--print-header-font-weight,900) !important;
          text-align:right !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet .memo-details { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important; border:1px solid #8ea6ba !important; border-top:0 !important; background:#fff !important; }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table { display:table !important; width:100% !important; table-layout:fixed !important; border-collapse:collapse !important; direction:rtl !important; border:1px solid #111 !important; background:#fff !important; }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table th,
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table td { border:1px solid #7f8d98 !important; padding:var(--print-cell-padding,1mm 1.2mm) !important; vertical-align:middle !important; text-align:center !important; white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important; line-height:var(--print-cell-line-height,1.2) !important; }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table th { width:14% !important; background:#edf2f6 !important; color:#172b3d !important; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif) !important; font-size:var(--print-header-font-size,10px) !important; font-weight:var(--print-header-font-weight,900) !important; font-style:var(--print-table-font-style,normal) !important; }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table td { width:19.333% !important; background:#fff !important; color:#111 !important; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif) !important; font-size:var(--print-cell-font-size,9px) !important; font-weight:var(--print-data-font-weight,800) !important; font-style:var(--print-table-font-style,normal) !important; }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table tr:nth-child(even) td { background:#f8fafc !important; }
        #paperContainer #tableContainer .withdrawal-sheet .memo-financial-table { width:100% !important; border-collapse:collapse !important; table-layout:fixed !important; }
        #paperContainer #tableContainer .withdrawal-sheet .memo-financial-table th { border:1px solid #334155 !important; background:#17324d !important; color:#fff !important; }
        #paperContainer #tableContainer .withdrawal-sheet .memo-financial-table td { border:1px solid #334155 !important; background:#fff !important; color:#0f172a !important; }
        #paperContainer #tableContainer .withdrawal-sheet .memo-financial-table .memo-total-row td,
        #paperContainer #tableContainer .withdrawal-sheet .memo-financial-table .interruption-total-row td { background:#e2eef5 !important; color:#17324d !important; font-weight:900 !important; }
        /* Dedicated redesign for the interruption memo financial obligations table. */
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table {
          width:100% !important; table-layout:auto !important; border-collapse:collapse !important;
          border:1.5px solid #000 !important; direction:rtl !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table th,
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table td {
          border:1px solid #000 !important; text-align:center !important; vertical-align:middle !important;
          padding:var(--print-cell-padding,1mm 1.4mm) !important; white-space:normal !important;
          overflow-wrap:anywhere !important; word-break:normal !important;
          line-height:var(--print-cell-line-height,1.25) !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table thead th {
          background:#dce7ef !important; color:#172b3d !important;
          font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif) !important;
          font-size:var(--print-header-font-size,10px) !important;
          font-weight:var(--print-header-font-weight,900) !important;
          font-style:var(--print-table-font-style,normal) !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table tbody td {
          color:#111 !important; background:#fff !important;
          font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif) !important;
          font-size:var(--print-cell-font-size,9px) !important;
          font-weight:var(--print-data-font-weight,800) !important;
          font-style:var(--print-table-font-style,normal) !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table tbody tr:nth-child(even) td {
          background:#eef3f7 !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table tbody td:first-child {
          background:#e3ebf1 !important; color:#17324d !important;
          font-weight:var(--print-header-font-weight,900) !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table tbody tr.interruption-total-row td {
          background:#f5e9c8 !important; color:#332710 !important;
          font-weight:var(--print-data-font-weight,800) !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table tbody tr.interruption-total-row:last-child td {
          background:#dce9df !important; color:#173b24 !important;
          font-weight:var(--print-header-font-weight,900) !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table td.interruption-amount {
          direction:ltr !important; font-variant-numeric:tabular-nums !important; white-space:nowrap !important;
        }
        #paperContainer #tableContainer .withdrawal-sheet .memo-signatures { display:grid !important; grid-template-columns:repeat(3,minmax(0,1fr)) !important; gap:2.5mm !important; margin-top:1.4mm !important; padding-top:1.4mm !important; border-top:1px solid #8ea6ba !important; }
        #paperContainer #tableContainer .withdrawal-sheet .memo-signatures > div { min-height:16mm !important; padding:0.8mm 1mm !important; border:1px solid #d5e0e8 !important; background:#f7fafc !important; }
        @media print {
          #paperContainer #tableContainer .withdrawal-sheet,
          #paperContainer #tableContainer .withdrawal-sheet .memo-section,
          #paperContainer #tableContainer .withdrawal-sheet .memo-financial-table tr,
          #paperContainer #tableContainer .withdrawal-sheet .memo-signatures { break-inside:avoid !important; page-break-inside:avoid !important; }
        }
      `,
      defaultOrientation: "portrait",
      defaultPageSize: "A4",
      defaultMarginMm: 2,
      defaultBottomMarginMm: 2,
      defaultFontSize: "8",
      fitToContent: true,
    });
    if (!opened) toast.error("تعذر فتح معاينة المذكرة؛ اسمح بالنوافذ المنبثقة في المتصفح");
  };

  const printClearanceStatement = (
    trainee: TraineeFinancialRecord,
    preopenedWindow?: Window | null,
  ) => {
    const value = (key: string, fallback = "غير محدد") => normalize(trainee[key]) || fallback;
    const name = value(HEADERS[2]);
    const manualWithdrawalDate = normalize(trainee[WITHDRAWAL_DATE_HEADER]);
    const female = resolveTraineeGender(trainee, name) === "female";
    const traineeLabel = female ? "المتدربة" : "المتدرب";
    const traineeNoun = female ? "الطبيبة المتدربة" : "الطبيب المتدرب";
    const withdrawalPhrase = female ? "بانسحابها" : "بانسحابه";
    const trainingPhrase = female ? "قضتها المتدربة مقيدةً" : "قضاها المتدرب مقيداً";
    const refundPhrase = female
      ? "مطالبة المتدربة باسترداد الرسوم الدراسية في حالة الانسحاب خلال (30 يوماً) الأولى فقط من تاريخ القبول، وبناءً عليه يسقط حقها لائحياً"
      : "مطالبة المتدرب باسترداد الرسوم الدراسية في حالة الانسحاب خلال (30 يوماً) الأولى فقط من تاريخ القبول، وبناءً عليه يسقط حق المتدرب لائحياً";
    const duePronoun = female ? "ذمتها" : "ذمته";
    const mentionedTrainee = female ? "للطبيبة المذكورة" : "للطبيب المذكور";
    const batch = value(HEADERS[3]);
    const batchKey = normalizeBatchKey(batch) || "__missing__";
    const nameKey = normalizeTraineeName(name);
    const academicStatus = normalizeAcademicStatus(trainee["الحالة الأكاديمية"]);
    const isWithdrawn = isOptionalWithdrawalStatus(academicStatus);
    const isGraduate = [
      "متخرج",
      "متخرجه",
      "متخرجين",
      "متخرجون",
      "خريج",
      "خريجه",
      "خريجين",
      "خريجون",
    ].includes(academicStatus);
    const installmentYears = [
      {
        year: 2025,
        rows: installments2025 || [],
        months: [
          "يونيو 2024",
          "يوليو 2024",
          "أغسطس 2024",
          "مارس 2025",
          "ابريل 2025",
          "مايو 2025",
          "يونيو 2025",
          "يوليو 2025",
          "أغسطس 2025",
          "سبتمبر 2025",
          "أكتوبر 2025",
          "نوفمبر2025",
          "ديسمبر2025",
        ],
      },
      {
        year: 2026,
        rows: installments2026 || [],
        months: [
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
        ],
      },
    ];
    const paidInstallmentEntries = installmentYears.flatMap(({ year, rows, months }) =>
      rows
        .filter(
          (item) =>
            normalizeTraineeName(item.name) === nameKey &&
            (normalizeBatchKey(item.batch) || "__missing__") === batchKey,
        )
        .flatMap((item) =>
          months.map((month, index) => ({
            year,
            month,
            index,
            amount: parseAmount(item.payments?.[month]),
          })),
        )
        .filter((entry) => entry.amount > 0),
    );
    const lastPaidInstallment = paidInstallmentEntries.sort(
      (a, b) => b.year - a.year || b.index - a.index,
    )[0];
    // لا تُحتسب إلا أشهر الأقساط المعتمدة من جدولي 2025 و2026؛
    // يمنع ذلك احتساب مفاتيح إضافية أو مبالغ غير شهرية ضمن الرسوم الدراسية.
    const installmentPaid = paidInstallmentEntries.reduce(
      (sum, entry) => sum + entry.amount,
      0,
    );
    const feeSummary = feePaymentSummaryByRow.get(trainee) || {
      registrationPaid: 0,
      examsPaid: 0,
    };
    const academicLevel = value(HEADERS[4]);
    const levelKey = normalizeAcademicStatus(academicLevel)
      .replace(/^المستوى\s*/, "")
      .replace(/^مستوى\s*/, "");
    const levelYear = levelKey.includes("اول")
      ? 1
      : levelKey.includes("ثان")
        ? 2
        : levelKey.includes("ثال")
          ? 3
          : levelKey.includes("راب")
            ? 4
            : levelKey.includes("خامس")
              ? 5
              : levelKey.includes("سادس")
                ? 6
                : parseAmount(levelKey);
    const monthIndexes: Record<string, number> = {
      يناير: 0,
      فبراير: 1,
      مارس: 2,
      ابريل: 3,
      أبريل: 3,
      مايو: 4,
      يونيو: 5,
      يوليو: 6,
      أغسطس: 7,
      اغسطس: 7,
      سبتمبر: 8,
      أكتوبر: 9,
      اكتوبر: 9,
      نوفمبر: 10,
      ديسمبر: 11,
    };
    const startDate = normalize(batchStudyStartDates[batchKey]) || value("بداية الدراسة");
    const startDateObject = parseTrainingDate(startDate);
    const installmentWithdrawalDateObject = lastPaidInstallment
      ? (() => {
          const monthText = lastPaidInstallment.month.replace(/\s*\d{4}\s*$/, "").trim();
          const monthIndex = monthIndexes[monthText];
          const yearMatch = lastPaidInstallment.month.match(/(20\d{2})/);
          const year = yearMatch ? Number(yearMatch[1]) : lastPaidInstallment.year;
          return monthIndex === undefined ? null : new Date(year, monthIndex + 1, 0);
        })()
      : null;
    const withdrawalDateObject = manualWithdrawalDate
      ? parseTrainingDate(manualWithdrawalDate)
      : installmentWithdrawalDateObject;
    const calendarMonthDifference =
      startDateObject && withdrawalDateObject
        ? (withdrawalDateObject.getFullYear() - startDateObject.getFullYear()) * 12 +
          withdrawalDateObject.getMonth() -
          startDateObject.getMonth()
        : 0;
    const hasValidStudyDateRange = Boolean(
      startDateObject && withdrawalDateObject && calendarMonthDifference >= 0,
    );
    const shortTrainingPeriod =
      hasValidStudyDateRange && isStudyPeriodUnderOneMonth(startDateObject, withdrawalDateObject);
    // تُحسب السنوات الدراسية من الذكرى السنوية لتاريخ بداية التدريب.
    const trainingDurationDays = hasValidStudyDateRange
      ? getTrainingDurationDays(startDateObject, withdrawalDateObject)
      : null;
    const actualStudyMonths =
      trainingDurationDays === null ? 0 : Math.floor(trainingDurationDays / 30);
    const actualStudyDurationLabel = formatTrainingDuration(startDateObject, withdrawalDateObject);
    const studyYears = hasValidStudyDateRange
      ? calculateBillableStudyYears(startDateObject, withdrawalDateObject)
      : 0;
    const studyDurationLabel =
      studyYears === 1
        ? "سنة دراسية واحدة"
        : studyYears === 2
          ? "سنتان دراسيتان"
          : `${studyYears} سنوات دراسية`;
    const firstBatch = isRegistrationFeeExemptBatch(batch);
    const tuitionExempt = firstBatch || shortTrainingPeriod;
    const scheduledRegistrationDue = firstBatch ? 0 : parseAmount(trainee["رسوم القيد والتسجيل"]) || 10_000;
    const tuitionDue = tuitionExempt ? 0 : studyYears * 300000;
    const examFeeRule = getExamFeesDueBeforeAcademicStatus(
      trainee,
      academicStatus,
      startDateObject,
      withdrawalDateObject,
    );
    const registrationDue = firstBatch
      ? 0
      : startDateObject && withdrawalDateObject
        ? withdrawalDateObject.getTime() >= startDateObject.getTime()
          ? scheduledRegistrationDue
          : 0
        : isWithdrawn
          ? feeSummary.registrationPaid
          : scheduledRegistrationDue;
    const regularExamPaid = Math.min(feeSummary.examsPaid, examFeeRule.amount);
    const examDue = examFeeRule.amount;
    // رسوم وثائق التخرج مستقلة عن الرسوم الدراسية والتسجيل والامتحانات.
    const graduationDocumentsDue = isGraduate ? 40_000 : 0;
    const graduationDocumentsPaid = isGraduate
      ? (hafiza || []).reduce((sum, item) => {
          const matchesTrainee =
            normalizeTraineeName(item.name) === nameKey &&
            (normalizeBatchKey(item.batch) || "__missing__") === batchKey;
          const description = normalizeDescription(item.description);
          const isGraduationDocumentReceipt = /(شهادة|بيان\s*الدرجات|بيان\s*درجات)/.test(
            description,
          );
          const amount = parseAmount(item.notifyAmount);
          return matchesTrainee &&
            isGraduationDocumentReceipt &&
            amount > 0 &&
            normalize(item.hafizaNo) &&
            normalize(item.notifyNo)
            ? sum + amount
            : sum;
        }, 0)
      : 0;
    const unifiedFinancials = calculateUnifiedTraineeFinancials({
      batch,
      startDate: startDateObject,
      endDate: withdrawalDateObject,
      registrationDue,
      registrationPaid: feeSummary.registrationPaid,
      installmentPaid,
      examDue,
      examPaid: feeSummary.examsPaid,
      graduationDocumentsDue,
      graduationDocumentsPaid,
    });
    const totalDue = unifiedFinancials.totalDue;
    const totalPaid = unifiedFinancials.totalPaid;
    const remaining = unifiedFinancials.totalRemaining;
    const money = (amount: number | null) => amount === null ? "غير محسوب" : amount.toLocaleString("en-US");
    const tuitionNote = shortTrainingPeriod
      ? "لا تستحق رسوم دراسية سنوية لأن مدة التدريب الفعلية أقل من شهر"
      : firstBatch
        ? "إعفاء كامل للدفعة الأولى من الأقساط الدراسية طوال مدة الدراسة"
        : `مستحق لائحياً بمبلغ 300,000 ريال عن سنة دراسية كاملة (رسوم سنة كاملة) — ${studyDurationLabel}`;
    const registrationNote = firstBatch
      ? "إعفاء كامل للدفعة الأولى من رسوم القيد والتسجيل طوال مدة الدراسة"
      : "رسوم القيد والتسجيل (10,000 ريال) واجبة عند بدء الدراسة؛ يخصم المسدد المثبت";
    const examNote =
      examFeeRule.excluded.length > 0
        ? `استُبعدت الامتحانات الواقعة خارج مدة التدريب الفعلية أو التي لم يثبت موعدها (${examFeeRule.excluded.join("، ")})؛ المسدد المثبت: ${money(feeSummary.examsPaid)} ريال`
        : `احتُسبت رسوم الامتحانات الواقعة خلال مدة التدريب الفعلية فقط — المسدد: ${money(feeSummary.examsPaid)} ريال`;
    const totalDueNote = shortTrainingPeriod
      ? "لا تُسجل رسوم دراسية سنوية لأن مدة التدريب أقل من 30 يوماً؛ وتُطبق أحكام رسوم الامتحانات بحسب الاستحقاق"
      : firstBatch
        ? "إعفاء الدفعة الأولى من الأقساط الدراسية السنوية طوال مدة الدراسة، مع تطبيق بقية الاستحقاقات والإعفاءات"
        : examFeeRule.excluded.length > 0
          ? "الأقساط ورسوم القيد والامتحانات التي ثبت وقوعها خلال مدة التدريب الفعلية حتى تاريخ الحالة الأكاديمية فقط"
          : isWithdrawn
            ? "الأقساط ورسوم القيد والامتحانات المستحقة حتى تاريخ الحالة الأكاديمية"
            : "إجمالي الرسوم والأقساط المستحقة لائحياً";
    const tuitionRule = shortTrainingPeriod
      ? "1. <b>الإعفاء بسبب قِصر مدة التدريب:</b> إذا كانت المدة الفعلية أقل من شهر كامل من تاريخ بدء الدراسة حتى تاريخ الانسحاب، فلا تُسجل على المتدرب أي رسوم دراسية سنوية."
      : firstBatch
        ? "1. <b>إعفاء الدفعة الأولى من الأقساط الدراسية:</b> تُعفى الدفعة الأولى إعفاءً كاملاً من الأقساط الدراسية السنوية طوال مدة الدراسة، وفق القاعدة المعتمدة لهذه الدفعة."
        : `1. <b>إلزامية سداد الأقساط عن فترات القيد (المادتان 2 و9 من الأحكام المالية):</b> تُحتسب الأقساط الدراسية بمبلغ 300,000 ريال عن كل سنة دراسية بحسب المستوى المسجل لـ${female ? "لمتدربة" : "لمتدرب"}، لقاء تقديم خدمات التدريب والإشراف السريري وحجز المقعد التدريبي بالمركز.`;
    const examPhrase =
      examFeeRule.excluded.length > 0
        ? `لا تُسجل على ${female ? "المتدربة" : "المتدرب"} رسوم أي امتحان يقع خارج مدة التدريب الفعلية أو لم يثبت موعده؛ وتُحتسب فقط الامتحانات الواقعة بين تاريخ بداية الدراسة وتاريخ الحالة الأكاديمية (${examFeeRule.excluded.join("، ")})`
        : female
          ? "تُحتسب على المتدربة رسوم الامتحانات التي وقعت فعلياً خلال مدة تدريبها فقط"
          : "تُحتسب على المتدرب رسوم الامتحانات التي وقعت فعلياً خلال مدة تدريبه فقط";
    const annualTuition = tuitionDue ? Math.round(tuitionDue / studyYears) : 0;
    const withdrawalDate = manualWithdrawalDate
      ? formatTrainingDate(manualWithdrawalDate)
      : lastPaidInstallment
        ? lastPaidInstallment.year === 2026
          ? `${lastPaidInstallment.month} 2026`
          : lastPaidInstallment.month
        : "غير مسجل";
    const specialty = value(HEADERS[5]);
    const tuitionBalance = tuitionDue - installmentPaid;
    const registrationBalance = registrationDue - feeSummary.registrationPaid;
    const examBalance = examDue - feeSummary.examsPaid;
    const financialRows = [
      {
        cells: ["1", `القسط الدراسي السنوي — ${studyDurationLabel}`, tuitionNote],
        amount: annualTuition,
      },
      {
        cells: [
          "2",
          "إجمالي الأقساط الدراسية المستحقة عن مدة التدريب الفعلية",
          `احتُسبت المدة من ${startDate} حتى ${withdrawalDate}`,
        ],
        amount: tuitionDue,
      },
      {
        cells: [
          "3",
          "يُخصم: الأقساط المسددة",
          `إجمالي ما سُدد في جدولي الأقساط لعامي 2025 و2026 (${money(installmentPaid)})`,
        ],
        amount: -installmentPaid,
      },
      {
        cells: [
          "4",
          "المتبقي من الأقساط الدراسية",
          tuitionBalance > 0
            ? "مبلغ مازال واجب السداد"
            : tuitionExempt
              ? shortTrainingPeriod
                ? "لا تستحق رسوم سنوية لأن مدة التدريب أقل من شهر"
                : "إعفاء الدفعة الأولى"
              : "تمت تغطية الأقساط المستحقة",
        ],
        amount: tuitionBalance > 0 ? -tuitionBalance : 0,
      },
      {
        cells: ["5", "رسوم القيد والتسجيل", registrationNote],
        amount: feeSummary.registrationPaid > 0 ? feeSummary.registrationPaid : -registrationDue,
      },
      {
        cells: ["6", "رسوم الامتحانات", examNote],
        amount: regularExamPaid > 0 ? regularExamPaid : -examDue,
      },
      {
        cells: ["—", "إجمالي المستحقات المالية المقررة عن فترة التدريب", totalDueNote],
        amount: totalDue,
      },
      {
        cells: [
          "—",
          "يُخصم: إجمالي الرسوم المسددة بالفعل",
          `الأقساط (${money(installmentPaid)}) + القيد والامتحانات من بيانات ${traineeLabel}`,
        ],
        amount: -totalPaid,
      },
    ];
    const rowsHtml = financialRows
      .map(
        ({ cells, amount }) => {
          const safeAmount = amount ?? 0;
          return `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}<td class="${safeAmount < 0 ? "negative-amount" : ""}">${safeAmount < 0 ? `(${money(Math.abs(safeAmount))})` : money(safeAmount)}</td></tr>`;
        },
      )
      .join("");
    const unpaidItems = [
      registrationBalance > 0
        ? `رسوم القيد والتسجيل المتبقية (${money(registrationBalance)} ريال)`
        : "",
      examBalance > 0 ? `رسوم الامتحانات المتبقية (${money(examBalance)} ريال)` : "",
      tuitionBalance > 0 ? `أقساط دراسية متبقية (${money(tuitionBalance)} ريال)` : "",
      unifiedFinancials.graduationDocuments.remaining > 0
        ? `رسوم وثائق التخرج المتبقية (${money(unifiedFinancials.graduationDocuments.remaining)} ريال)`
        : "",
    ]
      .filter(Boolean)
      .join("، ");
    const unpaidStatement = unpaidItems
      ? `وتبين من المطابقة المالية أن ${unpaidItems} مازالت مستحقة على ${duePronoun} ولم يثبت سدادها بالكامل.`
      : `وتبين من المطابقة المالية عدم وجود مبالغ مستحقة غير مسددة على ${duePronoun} بعد خصم جميع المدفوعات المثبتة.`;
    const isDismissed = ["مفصول", "مفصوله", "فصل", "راسب", "راسبه"].includes(academicStatus);
    const isTemporarilySuspended = isTemporarySuspensionStatus(academicStatus);
    const isPausedOrPostponed = ["موقوف", "موقوفه", "معتذر", "معتذره", "مؤجل", "مؤجله"].includes(
      academicStatus,
    );
    const statusLabel = value("الحالة الأكاديمية");
    const statusAction = isWithdrawn
      ? "الانسحاب"
      : isGraduate
        ? "التخرج"
        : isDismissed
          ? "الفصل/الرسوب"
          : isTemporarilySuspended
            ? "إيقاف القيد المؤقت"
            : isPausedOrPostponed
              ? "وقف/تأجيل القيد"
              : "الحالة الأكاديمية";
    const statusDateLabel = manualWithdrawalDate
      ? isWithdrawn
        ? "تاريخ الانسحاب الفعلي المعتمد"
        : isGraduate
          ? "تاريخ انتهاء التدريب الفعلي المعتمد"
          : "التاريخ المرجعي المعتمد للحالة الأكاديمية"
      : lastPaidInstallment
        ? isWithdrawn
          ? "تاريخ الانسحاب وفق آخر قسط مسدد"
          : "آخر تاريخ سداد مثبت (مرجع زمني)"
        : "التاريخ المرجعي للحالة الأكاديمية غير مسجل";
    const financialNotice =
      remaining === 0
        ? `وبعد المطابقة المالية، تبين عدم وجود مبالغ أو التزامات مالية متبقية على ${traineeLabel}، ويوصى باستكمال إجراءات إخلاء الطرف المالي وفق الاعتمادات المعمول بها.`
        : `وبعد المطابقة المالية، تبين وجود التزامات مالية متبقية على ${traineeLabel} بمبلغ (${money(remaining)} ريال يمني). وتوصي الإدارة بإشعار ${traineeLabel} بالمبلغ واستكمال إجراءات التحصيل والتوريد وإرفاق سندات السداد قبل اعتماد إخلاء الطرف المالي.`;
    const recommendationText = (() => {
      if (isGraduate)
        return `بعد التحقق من السجل الأكاديمي، تبين أن ${traineeLabel} قد ${female ? "استكملت" : "استكمل"} متطلبات التخرج. وتوصي الإدارة بإثبات التخرج دون تعليق الحالة الأكاديمية، وعدم تسليم الشهادة الكرتونية وبيان الدرجات إلا بعد إتمام الإخلاء المالي، مع معالجة المديونية بصورة مستقلة. ${financialNotice}`;
      if (isWithdrawn)
        return `بشأن حالة انسحاب ${traineeLabel} المثبتة في الملف، توصي الإدارة باعتماد تاريخ الانسحاب الفعلي المعتمد وتحديث السجلات وفقاً له. ${shortTrainingPeriod ? "ولأن مدة التدريب أقل من ثلاثين يوماً، فلا تُحتسب رسوم دراسية سنوية، مع تطبيق أحكام رسوم الامتحانات بحسب الاستحقاق." : firstBatch ? "وتُطبق قاعدة إعفاء الدفعة الأولى من الأقساط الدراسية السنوية طوال مدة الدراسة." : `ولأن مدة التدريب بلغت ثلاثين يوماً فأكثر، تُحتسب رسوم سنة دراسية كاملة بمبلغ (300,000 ريال) عن كل سنة مستحقة وفق مدة التدريب.`} ${financialNotice}`;
      if (isDismissed)
        return `بشأن حالة ${statusLabel} المثبتة في ملف ${traineeLabel}، توصي الإدارة بإحاطة رئيس الفرع بالموقف الأكاديمي وإثبات الحالة وفق القرار المعتمد، واستكمال الإجراءات الإدارية والمالية المترتبة عليها بحسب اللوائح، دون اعتبارها طلب انسحاب أو تخرج ما لم يصدر قرار بذلك. ${financialNotice}`;
      if (isTemporarilySuspended)
        return `توصي الإدارة بإثبات إيقاف قيد ${traineeLabel} المؤقت لمدة سنة وفق القرار المعتمد، ومتابعة شروط وموعد استئناف التدريب، مع بقاء الحالة منفصلة عن حالتي الانسحاب والتخرج. ${financialNotice}`;
      if (isPausedOrPostponed)
        return `توصي الإدارة بإثبات حالة ${statusLabel} الخاصة بـ${traineeLabel} وفق القرار المعتمد، وإحالة المتابعة إلى الشؤون الأكاديمية، مع استكمال المطابقة المالية وفق اللوائح. ${financialNotice}`;
      return `توصي الإدارة بإبقاء القيد والحالة الأكاديمية المسجلين لـ${traineeLabel}، ومتابعة استكمال متطلبات البرنامج التدريبي والالتزامات المالية وفق لوائح المجلس اليمني للاختصاصات الطبية. ${financialNotice}`;
    })();
    const systemLabel = value("نظام التسجيل والقبول", "النظام الموازي (على النفقة الخاصة)");
    const memoFinancialRows = [
      {
        label: "إجمالي الرسوم الدراسية السنوية المستحقة",
        note: firstBatch
          ? "إعفاء الدفعة الأولى من الرسوم الدراسية السنوية"
          : `${unifiedFinancials.billableStudyYears ?? 0} سنة مستحقة × 300,000 ريال`,
        amount: unifiedFinancials.tuition.due,
      },
      {
        label: "يُخصم: الأقساط الدراسية المسددة",
        note: "مجموع الأقساط المسجلة فعلياً في جدولي 2025 و2026 فقط",
        amount: -unifiedFinancials.tuition.paid,
      },
      {
        label: "المتبقي من الرسوم الدراسية",
        note: "بعد خصم الأقساط الدراسية المسددة دون ترحيل فائضها إلى رسوم أخرى",
        amount: unifiedFinancials.tuition.remaining,
      },
      {
        label: "رسوم القيد والتسجيل المستحقة",
        note: firstBatch ? "إعفاء الدفعة الأولى" : "10,000 ريال مرة واحدة عند الالتحاق",
        amount: unifiedFinancials.registration.due,
      },
      {
        label: "يُخصم: المسدد من رسوم القيد والتسجيل",
        note: "المدفوعات المثبتة والمصنفة كرسوم قيد وتسجيل",
        amount: -unifiedFinancials.registration.paid,
      },
      {
        label: "المتبقي من رسوم القيد والتسجيل",
        note: "لا تُخصم الزيادة من الأقساط أو رسوم الامتحانات",
        amount: unifiedFinancials.registration.remaining,
      },
      {
        label: "رسوم الامتحانات المستحقة",
        note: examFeeRule.excluded.length
          ? `الامتحانات الفعلية فقط؛ المستبعد: ${examFeeRule.excluded.join("، ")}`
          : "الامتحانات التي ثبتت نتيجتها وتاريخها خلال مدة التدريب",
        amount: unifiedFinancials.exams.due,
      },
      {
        label: "يُخصم: المسدد من رسوم الامتحانات",
        note: "المدفوعات المثبتة والمصنفة كرسوم امتحانات",
        amount: -unifiedFinancials.exams.paid,
      },
      {
        label: "المتبقي من رسوم الامتحانات",
        note: "لا تُخصم الزيادة من الأقساط الدراسية أو التسجيل",
        amount: unifiedFinancials.exams.remaining,
      },
      ...(isGraduate
        ? [
            {
              label: "رسوم وثائق التخرج",
              note: "الشهادة الكرتونية 30,000 ريال وبيان الدرجات 10,000 ريال",
              amount: unifiedFinancials.graduationDocuments.due,
            },
            {
              label: "يُخصم: المسدد من وثائق التخرج",
              note: "التوريدات المثبتة والمصنفة لوثائق التخرج",
              amount: -unifiedFinancials.graduationDocuments.paid,
            },
            {
              label: "المتبقي من رسوم وثائق التخرج",
              note: "لا تُخلط برسوم الدراسة أو الامتحانات",
              amount: unifiedFinancials.graduationDocuments.remaining,
            },
          ]
        : []),
      {
        label: "إجمالي الرسوم المستحقة",
        note: "مجموع الرسوم الدراسية والتسجيل والامتحانات ووثائق التخرج إن وجدت",
        amount: totalDue ?? 0,
      },
      {
        label: "يُخصم: إجمالي المبالغ المسددة",
        note: "الأقساط والتسجيل والامتحانات ووثائق التخرج كلٌ في بنده",
        amount: -totalPaid,
      },
      {
        label: "صافي المتبقي بعد المطابقة",
        note: "الرصيد النهائي دون نقل فائض أي بند إلى بند آخر",
        amount: remaining ?? 0,
      },
    ];
    const financialTableMaxLength = memoFinancialRows.reduce(
      (longest, item) => Math.max(longest, item.label.length, item.note.length),
      0,
    );
    const financialTableFontSize =
      financialTableMaxLength > 42 ? 8.2 : financialTableMaxLength > 35 ? 8.5 : 8.8;
    const memoRowsHtml = memoFinancialRows
      .map(
        (item) =>
          "<tr><td>" +
          escapeHtml(item.label) +
          "</td><td>" +
          escapeHtml(item.note) +
          "</td><td>" +
          (item.amount < 0 ? "(" + money(Math.abs(item.amount)) + ")" : money(item.amount)) +
          "</td></tr>",
      )
      .join("");
    const remainingText = remaining === null ? "غير محسوب لعدم اكتمال التواريخ" : remaining.toLocaleString("en-US") + " ريال يمني";
    const academicStatusDescription =
      statusLabel && statusLabel !== "غير محدد" ? statusLabel : "غير محددة";
    const introText =
      "تتقدم الإدارة المالية بفرع المجلس بهذا التقرير المالي والأكاديمي التفصيلي لسيادتكم بشأن " +
      statusAction +
      " الخاصة بـ" +
      traineeLabel +
      "، لتحديد المستحقات والالتزامات المالية، وبيان المبالغ المسددة فعلاً والمتبقية، والتوصية بالإجراء الإداري والمالي المناسب، وفقاً للائحة التدريب العامة والأحكام المالية المعتمدة بالمجلس.";
    const recommendationMemoText = isGraduate
      ? "ثبت استكمال " +
        traineeNoun +
        " متطلبات التخرج، وتوصي الإدارة بإثبات التخرج دون تعليق الحالة الأكاديمية، وعدم تسليم الشهادة الكرتونية وبيان الدرجات إلا بعد إتمام الإخلاء المالي. " +
        (remaining === null || remaining > 0
          ? "ويبلغ صافي المبلغ المتبقي (" +
            remainingText +
            ")، ويوصى بإشعار " +
            traineeLabel +
            " ومتابعة السداد والتوريد."
          : "ولا يظهر رصيد مالي متبقٍ بعد مطابقة الرسوم بالمبالغ المسددة فعلاً؛ ويوصى باستكمال إجراءات الإخلاء المالي.")
      : remaining === null || remaining > 0
        ? "بناءً على ما تقدم، ترفع الإدارة المالية لسيادتكم بالتوصية بعدم إصدار إفادة الإخلاء المالي أو تسليم وثائق إخلاء الطرف لـ" +
          traineeNoun +
          " إلا بعد استيفاء وسداد صافي المبلغ المتبقي بذمة " +
          traineeLabel +
          " وقدره (" +
          remainingText +
          ") لحساب الفرع، وذلك قيداً للقوانين المعتمدة وحفاظاً على حقوق المجلس المالية."
        : "بناءً على ما تقدم، ترفع الإدارة المالية لسيادتكم بالتوصية باستكمال إجراءات إصدار إفادة الإخلاء المالي لـ" +
          traineeNoun +
          "، حيث تبين عدم وجود صافي مبالغ مالية متبقية بذمة " +
          traineeLabel +
          " بعد مطابقة الرسوم المقررة بالمبالغ المسددة فعلاً، وذلك وفقاً للضوابط والاعتمادات المعتمدة بالمجلس.";
    const body =
      '<div class="clearance-sheet" dir="rtl">' +
      reportLetterheadHtml() +
      '<header class="clearance-title"><h1>مذكرة رفع مالية وإدارية</h1><h2>بشأن بيان ' +
      escapeHtml(statusAction) +
      " لـ" +
      escapeHtml(traineeNoun) +
      ' واحتساب المستحقات النهائية</h2><div class="memo-date">التاريخ: ..... / ..... / ' +
      new Date().getFullYear() +
      "م</div></header>" +
      '<div class="recipient-row"><span>الأخ الأستاذ الدكتور / رئيس فرع المجلس اليمني للاختصاصات الطبية بالمحافظة</span><b>المحترم</b></div><p class="greeting">تحية طيبة وبعد ،،،</p>' +
      '<p class="intro">' +
      escapeHtml(introText) +
      "</p>" +
      '<section class="section"><h3>أولاً: البيانات التفصيلية لـ' +
      escapeHtml(traineeNoun) +
      ' ومدة التدريب بالفرع</h3><table class="details-table"><tbody>' +
      "<tr><th>اسم " +
      (female ? "الطبيبة المتدربة" : "الطبيب المتدرب") +
      ":</th><td>" +
      escapeHtml(name) +
      "</td><th>التخصص والمساق الطبي:</th><td>" +
      escapeHtml(specialty) +
      "</td></tr>" +
      "<tr><th>نظام التسجيل والقبول:</th><td>" +
      escapeHtml(systemLabel) +
      "</td><th>رقم الدفعة:</th><td>" +
      escapeHtml(batch) +
      "</td></tr>" +
      "<tr><th>المستوى التدريبي:</th><td>" +
      escapeHtml(academicLevel) +
      "</td><th>الحالة الأكاديمية:</th><td>" +
      escapeHtml(academicStatusDescription) +
      "</td></tr>" +
      "<tr><th>تاريخ بدء الانتظام الفعلي بالتدريب:</th><td>" +
      escapeHtml(startDate) +
      "</td><th>" +
      escapeHtml(statusDateLabel) +
      ":</th><td>" +
      escapeHtml(withdrawalDate) +
      "</td></tr>" +
      "<tr><th>مدة التدريب الفعلية التي " +
      (female ? "قضتها" : "قضاها") +
      ' بالفرع:</th><td colspan="3">' +
      escapeHtml(actualStudyDurationLabel) +
      "</td></tr>" +
      "</tbody></table></section>" +
      '<section class="section"><h3>ثانياً: التقييم والموقف المالي التفصيلي (النظام الموازي)</h3><table class="financial-table" style="--financial-table-font-size:' +
      financialTableFontSize +
      'px"><thead><tr><th>البيان المالي</th><th>الغرض والضابط</th><th>المبلغ (ريال يمني)</th></tr></thead><tbody>' +
      memoRowsHtml +
      "</tbody></table>" +
      '<p class="balance-line">💰 صافي المبلغ المتبقي المستحق بذمة ' +
      escapeHtml(traineeLabel) +
      " لصالح الفرع: (" +
      escapeHtml(remainingText) +
      ")</p></section>" +
      '<section class="section legal"><h3>ثالثاً: الأحكام والقوانين المعتمدة المنظمة لهذه الحالة</h3>' +
      "<p>• <b>إلزامية سداد الأقساط عن فترات القيد (المادتان 2 و9 من الأحكام المالية):</b> تُحصل الأقساط الدراسية السنوية بصورة كاملة عن كل سنة تدريبية مستحقة " +
      (female ? "قضتها المتدربة مقيدةً" : "قضاها المتدرب مقيداً") +
      " بالبرنامج، لقاء تقديم خدمات التدريب والإشراف السريري وحجز المقعد التدريبي بالمركز، ولا تُسقط هذه الأقساط أو تُخفض بسبب عدم دخول الامتحانات، مع مراعاة الإعفاءات والاستثناءات المعتمدة.</p>" +
      "<p>• <b>ضوابط استرداد الرسوم المسددة (المادة 7 من الأحكام المالية):</b> ينحصر حق مطالبة " +
      escapeHtml(traineeLabel) +
      " باسترداد الرسوم الدراسية في حالة الانسحاب خلال (30 يوماً) الأولى فقط من تاريخ القبول، ويُراعى في تطبيق هذا الحكم تاريخ القبول المثبت بالملف والضوابط اللائحية المعتمدة.</p>" +
      "<p>• <b>الإعفاء من رسوم الامتحانات غير المنعقدة:</b> لا تستحق رسوم الامتحانات إلا عند ثبوت التقدم الفعلي للاختبار، بوجود نتيجة مسجلة وتاريخ فعلي لإجرائه خلال مدة التدريب؛ ولا تُحتسب رسوم عن امتحان لم يختبره " +
      escapeHtml(traineeLabel) +
      " أو كانت نتيجته فارغة أو لم يثبت تاريخ إجرائه.</p></section>" +
      '<section class="section recommendation"><h3>رابعاً: توصية الإدارة المالية</h3><p>' +
      escapeHtml(recommendationMemoText) +
      "</p></section>" +
      '<p class="closing">وتقبلوا خالص الشكر والتقدير ،،،</p><div class="signatures">' +
      "<div><b>الشؤون المالية والحسابات</b><br>صالح الشعبي<br>التوقيع: .........................</div>" +
      "<div><b>الشؤون الأكاديمية</b><br>أ.د/عبدالرب المروني<br>التوقيع: .........................</div>" +
      "<div><b>يعتمد/رئيس فرع المجلس</b><br>أ.د/كمال الحوثي<br>التوقيع والختم: ......................</div>" +
      "</div></div>";
    const genderedBody = body;
    const contentCss = `
      * { box-sizing:border-box; }
      .clearance-sheet { width:100%; min-height:calc(var(--print-page-content-height,285mm) - 5mm); border:1.5px solid #17324d; padding:2mm 3mm; color:#0f172a; background:#fff; font-family:"Cairo","IBM Plex Sans Arabic",Tahoma,sans-serif; font-size:9.3px; line-height:1.3; page-break-inside:avoid; break-inside:avoid; }
      .report-letterhead-block { margin-bottom:1mm!important; }
      .clearance-title { border:1px solid #8ea6ba; background:#f3f7fa; padding:1.2mm; text-align:center; }
      .clearance-title h1 { margin:0; color:#17324d; font-size:13px; font-weight:900; line-height:1.18; }
      .clearance-title h2 { margin:0.8mm 0; color:#17324d; font-size:10.5px; font-weight:900; line-height:1.18; }
      .recipient-row { display:flex; align-items:center; justify-content:space-between; gap:3mm; margin-top:1.2mm; padding:1mm 1mm 0; font-size:9.3px; font-weight:900; line-height:1.25; }
      .recipient-row span { text-align:right; }
      .recipient-row b { margin-right:auto; text-align:left; white-space:nowrap; }
      .greeting { margin:1.2mm 0 0; text-align:center; font-size:10.5px; font-weight:900; line-height:1.3; }
      .intro {
  margin:1.6mm 0; 
  padding:1.5mm 2mm; 
  border-right:3px solid #17324d; 
  background:#f8fafc; 
  text-align:center; 
  font-size:14px;
  line-height:1.3;
  font-weight:1000; }
      .section { margin:1.3mm 0; break-inside:avoid; page-break-inside:avoid; }
      .section h3 { margin:0; padding:0.9mm 1.3mm; border-top:1.5px solid #17324d; border-bottom:1px solid #17324d; background:#eaf1f6; color:#17324d; font-size:9px; line-height:1.2; font-weight:900; }
      .details { display:grid; grid-template-columns:1fr 1fr; border:1px solid #8ea6ba; border-top:0; }
      .details div { display:flex; align-items:baseline; gap:1.2mm; padding:0.8mm 1.2mm; border-bottom:1px solid #c8d4de; font-size:9px; line-height:1.25; }
      .details div:nth-child(odd) { border-left:1px solid #c8d4de; }
      .details b { color:#17324d; white-space:nowrap; font-size:8.6px; }
      .details span { font-weight:800; }
      .details-table,.financial-table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:9px; line-height:1.25; }
      .details-table th,.details-table td,.financial-table th,.financial-table td { border:1px solid #334155; padding:1mm 1.2mm; text-align:center; vertical-align:middle; white-space:normal; overflow-wrap:anywhere; }
      .details-table th { width:18%; background:#eef3f7; color:#17324d; font-weight:900; }
      .details-table td { width:32%; font-weight:800; }
      /* Match the financial table in the withdrawal memo across every other memo type. */
      .financial-table { border:1px solid #294b68; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); }
      .financial-table th,.financial-table td { border:1px solid #9aa9b7; padding:var(--print-cell-padding,0.8mm); text-align:center; vertical-align:middle; white-space:normal; overflow-wrap:anywhere; word-break:normal; line-height:var(--print-cell-line-height,1.25); }
      .financial-table th { background:#173b59; color:#fff; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif); font-size:var(--print-header-font-size,10px); font-weight:var(--print-header-font-weight,900); border-bottom:2px solid #c69b45; }
      .financial-table td { color:#0f172a; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif); font-size:var(--print-cell-font-size,9px); font-weight:var(--print-data-font-weight,800); font-style:var(--print-table-font-style,normal); }
      .financial-table th:nth-child(1),.financial-table td:nth-child(1) { width:31%; }
      .financial-table th:nth-child(2),.financial-table td:nth-child(2) { width:47%; }
      .financial-table th:nth-child(3),.financial-table td:nth-child(3) { width:22%; direction:ltr; font-variant-numeric:tabular-nums; }
      .financial-table tbody tr:nth-child(even) td { background:#f6f8fa; }
      .financial-table tbody td:first-child { background:#edf3f8; color:#173b59; font-weight:900; }
      .financial-table .negative-amount { color:#b42318; font-weight:900; direction:ltr; }
      .balance-line { margin:1.5mm 0 0; padding:1.5mm; border:1px solid #8ea6ba; background:#f1f6fa; color:#17324d; text-align:center; font-size:10px; font-weight:900; }
      .memo-date { margin-top:1mm; font-size:9px; font-weight:800; }
      .memo-signature { display:flex; flex-wrap:wrap; justify-content:space-between; gap:2mm; margin-top:2mm; padding-top:2mm; border-top:1px solid #8ea6ba; font-size:9px; font-weight:800; }
      .memo-signature div:first-child { width:100%; text-align:center; }
      .financial-note { margin:1.3mm 0 0; padding:1.2mm 1.5mm; border:1px solid #b91c1c; border-right:3px solid #b91c1c; background:#fff1f2; color:#991b1b; font-size:8.8px; line-height:1.25; font-weight:900; text-align:justify; }
      .legal p { margin:1.1mm 0; text-align:justify; font-size:8.6px; line-height:1.3; font-weight:700; }
      .recommendation p { margin:1.2mm 0; padding:1.5mm 1.8mm; border:1px solid #8ea6ba; background:#f1f6fa; text-align:justify; font-size:9px; line-height:1.3; font-weight:700; }
      .closing { margin:1.4mm 0; text-align:center; font-size:9.5px; line-height:1.25; font-weight:900; }
      .signatures { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:2.5mm; margin-top:1.4mm; padding-top:1.4mm; border-top:1px solid #8ea6ba; font-size:9px; font-weight:800; line-height:1.35; text-align:center; }
      .signatures > div { min-height:16mm; padding:0.8mm 1mm; text-align:center; background:#f7fafc; }
      .signatures b { display:block; color:#000; font-family:"Cairo",sans-serif; font-size:8.5px; font-weight:900; }
      @media print { @page { size:A4 portrait; margin:6mm; } .clearance-sheet,.clearance-sheet * { print-color-adjust:exact; -webkit-print-color-adjust:exact; } .clearance-sheet { min-height:var(--print-page-content-height,285mm); page-break-inside:avoid; break-inside:avoid; } .financial-table tr { page-break-inside:avoid; break-inside:avoid; } }
    `;
    const opened = openBrowserPrintPreview({
      title: `مذكرة رفع مالية وإدارية - ${escapeHtml(name)}`,
      preopenedWindow,
      tableHtml: body,
      contentCss,
      finalCss: `
        #paperContainer #tableContainer .clearance-sheet {
          font-family:var(--print-data-font-family,"Cairo","IBM Plex Sans Arabic",Tahoma,sans-serif) !important;
          font-size:var(--print-cell-font-size,9px) !important;
          font-weight:var(--print-data-font-weight,800) !important;
          font-style:var(--print-table-font-style,normal) !important;
          line-height:clamp(1.2,var(--print-cell-line-height,1.3),1.4) !important;
        }
        #paperContainer #tableContainer .clearance-sheet .report-letterhead-block { margin-bottom:1mm !important; }
        #paperContainer #tableContainer .clearance-sheet :is(.letterhead-title-ar,.letterhead-title-en,.letterhead-bismillah,.clearance-title h1,.clearance-title h2,.section h3,.details b) {
          font-family:var(--print-header-font-family,"Cairo",sans-serif) !important;
          font-weight:var(--print-header-font-weight,900) !important;
          font-style:var(--print-table-font-style,normal) !important;
        }
        #paperContainer #tableContainer .clearance-sheet :is(.letterhead-sub-ar,.letterhead-sub-en,.letterhead-branch-ar,.letterhead-branch-en,.recipient-row,.greeting,.intro,.details div,.details span,.financial-note,.legal p,.recommendation p,.closing,.signatures) {
          font-family:var(--print-data-font-family,"IBM Plex Sans Arabic",Tahoma,sans-serif) !important;
          font-weight:var(--print-data-font-weight,800) !important;
          font-style:var(--print-table-font-style,normal) !important;
          line-height:clamp(1.2,var(--print-cell-line-height,1.3),1.4) !important;
        }
        #paperContainer #tableContainer .clearance-sheet .letterhead-title-ar,
        #paperContainer #tableContainer .clearance-sheet .letterhead-title-en { font-size:calc(var(--print-header-font-size,9px) * 1.15) !important; }
        #paperContainer #tableContainer .clearance-sheet :is(.letterhead-sub-ar,.letterhead-sub-en,.letterhead-branch-ar,.letterhead-branch-en) { font-size:calc(var(--print-cell-font-size,9px) * .92) !important; }
        #paperContainer #tableContainer .clearance-sheet .letterhead-bismillah { font-size:calc(var(--print-header-font-size,9px) * 1.15) !important; }
        #paperContainer #tableContainer .clearance-sheet .report-letterhead-frame { padding:2px 6px !important; }
        #paperContainer #tableContainer .clearance-sheet .clearance-title h1 { font-size:calc(var(--print-header-font-size,9px) * 1.4) !important; }
        #paperContainer #tableContainer .clearance-sheet .clearance-title h2 { font-size:calc(var(--print-header-font-size,9px) * 1.2) !important; }
        #paperContainer #tableContainer .clearance-sheet .recipient-row { font-size:var(--print-cell-font-size,9px) !important; }
        #paperContainer #tableContainer .clearance-sheet .greeting { font-family:var(--print-header-font-family,"Cairo",sans-serif) !important; font-size:calc(var(--print-header-font-size,9px) * 1.1) !important; font-weight:var(--print-header-font-weight,900) !important; }
        #paperContainer #tableContainer .clearance-sheet .intro { font-size:var(--print-cell-font-size,9px) !important; }
        #paperContainer #tableContainer .clearance-sheet .section h3 { font-size:var(--print-header-font-size,8px) !important; line-height:1.2 !important; padding:0.9mm 1.3mm !important; }
        #paperContainer #tableContainer .clearance-sheet .details div,
        #paperContainer #tableContainer .clearance-sheet .details span { font-size:var(--print-cell-font-size,9px) !important; }
        #paperContainer #tableContainer .clearance-sheet .details b { font-size:calc(var(--print-header-font-size,9px) * .96) !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table { width:100% !important; table-layout:fixed !important; border-collapse:collapse !important; border:1px solid #294b68 !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th,
        #paperContainer #tableContainer .clearance-sheet .financial-table td { border:1px solid #9aa9b7 !important; text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important; padding:var(--print-cell-padding,0.8mm) !important; line-height:var(--print-cell-line-height,1.25) !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th { background:#173b59 !important; color:#fff !important; border-bottom:2px solid #c69b45 !important; font-family:var(--print-header-font-family,"Cairo",Tahoma,sans-serif) !important; font-size:var(--print-header-font-size,10px) !important; font-weight:var(--print-header-font-weight,900) !important; font-style:var(--print-table-font-style,normal) !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table td { background:#fff !important; color:#0f172a !important; font-family:var(--print-data-font-family,"IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif) !important; font-size:var(--print-cell-font-size,9px) !important; font-weight:var(--print-data-font-weight,800) !important; font-style:var(--print-table-font-style,normal) !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table tbody tr:nth-child(even) td { background:#f6f8fa !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table tbody td:first-child { background:#edf3f8 !important; color:#173b59 !important; font-weight:var(--print-header-font-weight,900) !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table td.negative-amount { color:#b42318 !important; font-weight:900 !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th:nth-child(1),
        #paperContainer #tableContainer .clearance-sheet .financial-table td:nth-child(1) { width:31% !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th:nth-child(2),
        #paperContainer #tableContainer .clearance-sheet .financial-table td:nth-child(2) { width:47% !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th:nth-child(3),
        #paperContainer #tableContainer .clearance-sheet .financial-table td:nth-child(3) { width:22% !important; direction:ltr !important; font-variant-numeric:tabular-nums !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table tfoot td { font-size:calc(var(--print-cell-font-size,9px) * 1.02) !important; }
        #paperContainer #tableContainer .clearance-sheet :is(.financial-note,.legal p,.recommendation p,.signatures) { font-size:var(--print-cell-font-size,9px) !important; }
        #paperContainer #tableContainer .clearance-sheet .closing { font-family:var(--print-header-font-family,"Cairo",sans-serif) !important; font-size:calc(var(--print-header-font-size,9px) * 1.05) !important; font-weight:var(--print-header-font-weight,900) !important; }
        #paperContainer #tableContainer .clearance-sheet .signatures,
        #paperContainer #tableContainer .clearance-sheet .signatures > div { text-align:center !important; }
        #paperContainer #tableContainer .clearance-sheet .signatures { display:grid !important; grid-template-columns:repeat(3,minmax(0,1fr)) !important; gap:2.5mm !important; }
        #paperContainer #tableContainer .clearance-sheet .signatures > div { min-height:16mm !important; padding:0.8mm 1mm !important; }
        #paperContainer #tableContainer .clearance-sheet .signatures b { font-family:var(--print-header-font-family,"Cairo",sans-serif) !important; font-size:calc(var(--print-header-font-size,9px) * .98) !important; font-weight:var(--print-header-font-weight,900) !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th:nth-child(1),
        #paperContainer #tableContainer .clearance-sheet .financial-table td:nth-child(1) { width:34% !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th:nth-child(2),
        #paperContainer #tableContainer .clearance-sheet .financial-table td:nth-child(2) { width:46% !important; }
        #paperContainer #tableContainer .clearance-sheet .financial-table th:nth-child(3),
        #paperContainer #tableContainer .clearance-sheet .financial-table td:nth-child(3) { width:20% !important; }
        #paperContainer #tableContainer .clearance-sheet .details-table { width:100% !important; table-layout:fixed !important; border-collapse:collapse !important; }
        #paperContainer #tableContainer .clearance-sheet .details-table th,
        #paperContainer #tableContainer .clearance-sheet .details-table td { white-space:normal !important; overflow-wrap:anywhere !important; }
        @media print { #paperContainer #tableContainer .clearance-sheet { min-height:calc(var(--print-page-content-height,285mm) - 5mm) !important; height:auto !important; max-height:none !important; overflow:visible !important; page-break-inside:avoid !important; break-inside:avoid !important; box-sizing:border-box !important; } }
      `,
      defaultOrientation: "portrait",
      defaultPageSize: "A4",
      defaultMarginMm: 2,
      defaultBottomMarginMm: 2,
      defaultFontSize: "8",
      fitToContent: true,
    });
    if (!opened) toast.error("تعذر فتح معاينة إفادة الإخلاء؛ اسمح بالنوافذ المنبثقة في المتصفح");
  };

  const printAcademicFinancialMemo = (trainee: TraineeFinancialRecord) => {
    // افتح نافذة المعاينة مباشرة داخل حدث النقر قبل حساب المذكرة وتجهيز HTML،
    // حتى لا يمنع Chrome على Android النافذة بسبب تأخر إنشاء المستند.
    const nativePrinting = Capacitor.isNativePlatform();
    const previewWindow = nativePrinting ? null : window.open("", "_blank");
    if (!nativePrinting && (!previewWindow || previewWindow.closed)) {
      toast.error(
        "تعذر فتح معاينة المذكرة المالية؛ اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة.",
      );
      return;
    }

    if (previewWindow) {
      previewWindow.document.open();
      previewWindow.document.write(
        '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>جار تجهيز المذكرة المالية</title></head><body style="margin:0;padding:32px;background:#f3f6fa;color:#17324d;font-family:Tahoma,Arial,sans-serif;text-align:center;font-size:18px;font-weight:700">جار تجهيز المذكرة المالية...</body></html>',
      );
      previewWindow.document.close();
    }

    try {
      if (isTrainingInterruptionStatus(trainee["الحالة الأكاديمية"])) {
        printWithdrawalMemo(trainee, true, previewWindow);
        return;
      }
      printClearanceStatement(trainee, previewWindow);
    } catch (error) {
      console.error("[TraineeFinancialDataTab] Failed to prepare financial memo:", error);
      if (previewWindow && !previewWindow.closed) previewWindow.close();
      toast.error("تعذر تجهيز المذكرة المالية لهذا المتدرب. تحقق من البيانات ثم أعد المحاولة.");
    }
  };

  const printTraineeAccountCard = () => {
    if (!cardTrainee) return;
    const value = (key: string, fallback = "—") =>
      String(cardTrainee[key] ?? "").trim() || fallback;
    const academicStatus =
      value("الحالة الأكاديمية", "") ||
      value("حالة أكاديمية", "") ||
      value("حالة المتدرب", "غير محدد");
    const info = [
      ["اسم المتدرب", value(HEADERS[2])],
      ["التخصص", value(HEADERS[5])],
      ["رقم الدفعة", value(HEADERS[3])],
      ["المستوى", value(HEADERS[4])],
      ["الحالة الأكاديمية", academicStatus],
    ]
      .map(
        ([label, content]) =>
          `<div class="info"><b>${escapeHtml(label)}</b><span>${escapeHtml(content)}</span></div>`,
      )
      .join("");
    const rows = accountCardRows
      .map((item) => {
        const category = isRegistrationFeeDescription(item.description)
          ? "رسوم القيد والتسجيل"
          : "رسوم الامتحانات/الاختبارات";
        return `<tr><td>${escapeHtml(category)}</td><td>${escapeHtml(item.notifyDate || item.date || "—")}</td><td>${escapeHtml(item.hafizaNo)}</td><td>${escapeHtml(item.notifyNo)}</td><td>${escapeHtml(item.description)}</td><td class="amount">${escapeHtml(parseAmount(item.notifyAmount).toLocaleString("en-US"))}</td></tr>`;
      })
      .join("");
    const total = accountCardRows.reduce((sum, item) => sum + parseAmount(item.notifyAmount), 0);
    const body = `${reportLetterheadHtml()}<h1>كشف بطاقة حساب متدرب</h1><div class="info-grid">${info}</div><table><thead><tr><th>نوع الرسم</th><th>تاريخ التوريد</th><th>رقم الحافظة</th><th>رقم الإشعار</th><th>البيان</th><th>مبلغ التوريد</th></tr></thead><tbody>${rows || '<tr><td colspan="6">لا توجد حركات مطابقة</td></tr>'}</tbody><tfoot><tr><td colspan="5">إجمالي المبالغ المسددة</td><td class="amount">${total.toLocaleString("en-US")}</td></tr></tfoot></table><div class="report-date">تاريخ الطباعة: ${new Date().toLocaleDateString("ar-YE")}</div>`;
    const contentCss = `
      .report-letterhead-block { margin-bottom: 5mm !important; }
      h1 { text-align:center; font-size:18px; margin:4mm 0; font-weight:900; }
      .info-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:3mm; margin:0 0 5mm; }
      .info {
        min-height:22mm;
        border:1.4px solid #8aa9c2;
        border-radius:3mm;
        padding:3mm 2mm;
        display:flex;
        flex-direction:column;
        align-items:center;
        justify-content:center;
        gap:2mm;
        text-align:center;
        font-size:12px;
        font-weight:800;
        line-height:1.5;
        white-space:normal;
        color:#172b4d;
        background:#eaf3fb;
        box-shadow:0 1mm 2mm rgba(23,43,77,.10);
        print-color-adjust:exact;
        -webkit-print-color-adjust:exact;
      }
      .info b { color:#173b63; font-size:12px; font-weight:900; }
      .info span { color:#111f33; font-size:13px; font-weight:900; overflow-wrap:anywhere; }
      .info:nth-child(2) { background:#e7f5f1; border-color:#78b8a8; }
      .info:nth-child(2) b { color:#145b4c; }
      .info:nth-child(3) { background:#fff2df; border-color:#e3b66e; }
      .info:nth-child(3) b { color:#75430d; }
      .info:nth-child(4) { background:#f0eafd; border-color:#ad98dc; }
      .info:nth-child(4) b { color:#4b347e; }
      .info:nth-child(5) { background:#fcebed; border-color:#d99aa3; }
      .info:nth-child(5) b { color:#7b2938; }
      @media print {
        .info, .info * {
          print-color-adjust:exact !important;
          -webkit-print-color-adjust:exact !important;
        }
      }
      table { width:100%; border-collapse:collapse; table-layout:auto; font-size:9px; }
      th,td { border:1px solid #334155; padding:1.5mm 0; text-align:center; white-space:nowrap; }
      thead th { background:gold !important; color:#fff !important; }
      tfoot td { background:#e2eef5 !important; font-weight:900; }
      .amount { direction:ltr; font-variant-numeric:tabular-nums; }
      .report-date { margin-top:4mm; text-align:left; font-size:9px; }
      @media print { @page { size:A4 landscape; margin:6mm; } }
    `;
    const opened = openBrowserPrintPreview({
      title: `كشف بطاقة حساب متدرب - ${escapeHtml(String(cardTrainee[HEADERS[2]] ?? ""))}`,
      tableHtml: body,
      contentCss,
      defaultOrientation: "landscape",
      defaultPageSize: "A4",
      defaultMarginMm: 6,
    });
    if (!opened) toast.error("تعذر فتح معاينة الطباعة؛ اسمح بالنوافذ المنبثقة في المتصفح");
  };

  const feeScheduleByRecord = useMemo(() => {
    const schedules = new Map<
      TraineeFinancialRecord,
      ReturnType<typeof calculateTraineeFeeSchedule>
    >();

    (records || []).forEach((row) => {
      const batchKey = normalizeBatchKey(row[HEADERS[3]]);
      schedules.set(
        row,
        calculateTraineeFeeSchedule(
          row[HEADERS[3]],
          batchStudyStartDates[batchKey],
          new Date(),
          row[STUDY_YEARS_HEADER],
        ),
      );
    });

    return schedules;
  }, [records, batchStudyStartDates]);

  const examScheduleRows = useMemo(() => {
    const rows: Array<{
      trainee: string;
      batch: string;
      specialty: string;
      exam: string;
      date: string;
      status: string;
      year: number;
    }> = [];
    (records || []).forEach((row) => {
      const batchKey = normalizeBatchKey(row[HEADERS[3]]) || "__missing__";
      if (selectedBatch !== "all" && batchKey !== selectedBatch) return;
      if (
        isExcludedFromExamSchedule(
          row["الحالة الأكاديمية"] ?? row["حالة أكاديمية"] ?? row["حالة المتدرب"],
        )
      )
        return;
      const schedule = feeScheduleByRecord.get(row);
      if (!schedule) return;
      EXAM_SCHEDULE_COLUMNS.forEach((column) => {
        const resultColumn = EXAM_RESULT_COLUMNS.find((item) => item.status === column.status);
        const result = resultColumn ? normalize(row[resultColumn.result]) : "";
        if (result === "ناجح") return;
        if (requiresExamRetake(result)) {
          if (!resultColumn) return;
          const retakeDate = getRetakeDate(row, resultColumn);
          const retakeYear = parseExamYear(formatExamDate(retakeDate));
          if (retakeDate && retakeYear !== null)
            rows.push({
              trainee: normalize(row[HEADERS[2]]),
              batch: normalize(row[HEADERS[3]]),
              specialty: normalize(row[HEADERS[5]]),
              exam: `${resultColumn.exam} — إعادة`,
              date: formatExamDate(retakeDate),
              status: examYearLabel(retakeYear),
              year: retakeYear,
            });
          return;
        }
        const date = String(schedule[column.date] || "");
        const year = parseExamYear(date);
        if (year === null || normalizeAcademicStatus(row[column.status]) === "تم") return;
        rows.push({
          trainee: normalize(row[HEADERS[2]]),
          batch: normalize(row[HEADERS[3]]),
          specialty: normalize(row[HEADERS[5]]),
          exam: column.exam,
          date,
          status: examYearLabel(year),
          year,
        });
      });
      const practical = EXAM_RESULT_COLUMNS.find((column) => column.exam === "العملي");
      if (practical && requiresExamRetake(row[practical.result])) {
        const retakeDate = getRetakeDate(row, practical);
        const retakeYear = parseExamYear(formatExamDate(retakeDate));
        if (retakeDate && retakeYear !== null)
          rows.push({
            trainee: normalize(row[HEADERS[2]]),
            batch: normalize(row[HEADERS[3]]),
            specialty: normalize(row[HEADERS[5]]),
            exam: "العملي — إعادة",
            date: formatExamDate(retakeDate),
            status: examYearLabel(retakeYear),
            year: retakeYear,
          });
      }
    });
    return rows.sort(
      (a, b) =>
        a.year - b.year || a.date.localeCompare(b.date) || a.trainee.localeCompare(b.trainee, "ar"),
    );
  }, [records, feeScheduleByRecord, selectedBatch]);

  const availableExamYears = useMemo(
    () => Array.from(new Set(examScheduleRows.map((row) => row.year))).sort((a, b) => a - b),
    [examScheduleRows],
  );

  const getDisplayValue = (row: TraineeFinancialRecord, header: string) => {
    if (header === "الحالة الأكاديمية") return canonicalAcademicStatusLabel(row[header]);
    if (header === WITHDRAWAL_DATE_HEADER) return formatTrainingDate(row[header]);
    const retakeColumn = EXAM_RESULT_COLUMNS.find((column) => column.retake === header);
    if (retakeColumn) return getRetakeDate(row, retakeColumn);
    if (header === "رسوم القيد والتسجيل" && isRegistrationFeeExemptBatch(row[HEADERS[3]])) return 0;
    if (header === "إجمالي المستحق الكلي (ريال)") {
      return (
        (isRegistrationFeeExemptBatch(row[HEADERS[3]])
          ? 0
          : parseAmount(row["رسوم القيد والتسجيل"])) +
        parseAmount(row["الأقساط الدراسية المستحقة"]) +
        parseAmount(row["إجمالي رسوم الامتحانات"])
      );
    }
    if (
      TRAINEE_FEE_SCHEDULE_HEADERS.includes(header as (typeof TRAINEE_FEE_SCHEDULE_HEADERS)[number])
    ) {
      const schedule = feeScheduleByRecord.get(row);
      return schedule?.[header as (typeof TRAINEE_FEE_SCHEDULE_HEADERS)[number]] ?? "";
    }
    const examColumn = EXAM_SCHEDULE_COLUMNS.find((column) => column.status === header);
    if (examColumn) {
      if (normalizeAcademicStatus(row[header]) === "تم") return "تم";
      const expectedDate = feeScheduleByRecord.get(row)?.[examColumn.date];
      const year = parseExamYear(expectedDate);
      return year === null ? expectedDate || "لم يحدد موعد الامتحان" : examYearLabel(year);
    }
    if (PAYMENT_SUMMARY_HEADERS.includes(header as (typeof PAYMENT_SUMMARY_HEADERS)[number])) {
      const summary = getFeePaymentSummary(row);
      const values: Record<(typeof PAYMENT_SUMMARY_HEADERS)[number], string | number> = {
        "المسدد من رسوم القيد والتسجيل": summary.registrationPaid,
        "المسدد من رسوم الامتحان الكتابي الأول": summary.firstWrittenPaid,
        "المسدد من رسوم الامتحان الكتابي النهائي": summary.finalWrittenPaid,
        "المسدد من رسوم الامتحان السريري الشفوي": summary.clinicalPaid,
        "المسدد من رسوم الامتحانات": summary.examsPaid,
        "حالة سداد رسوم القيد والتسجيل": summary.registrationStatus,
        "حالة سداد رسوم الامتحانات": summary.examsStatus,
        "إجمالي المسدد من رسوم القيد والامتحانات": summary.totalPaid,
        "المتبقي من رسوم القيد والامتحانات": summary.remaining,
      };
      return values[header as (typeof PAYMENT_SUMMARY_HEADERS)[number]];
    }
    return row[header] ?? "";
  };

  const feePaymentSummaryByTrainee = useMemo(() => {
    const summaries = new Map<
      string,
      {
        registrationPaid: number;
        firstWrittenPaid: number;
        finalWrittenPaid: number;
        clinicalPaid: number;
        examsPaid: number;
      }
    >();
    const keysByName = new Map<string, string[]>();

    // Create one accumulator per normalized trainee name and batch.
    (records || []).forEach((record) => {
      const nameKey = normalizeTraineeName(record[HEADERS[2]]);
      if (!nameKey) return;
      const key = traineeFinancialKey(nameKey, record[HEADERS[3]]);
      if (!summaries.has(key)) {
        summaries.set(key, {
          registrationPaid: 0,
          firstWrittenPaid: 0,
          finalWrittenPaid: 0,
          clinicalPaid: 0,
          examsPaid: 0,
        });
        keysByName.set(nameKey, [...(keysByName.get(nameKey) || []), key]);
      }
    });

    // Index eligible receipts in one pass instead of filtering all receipts for every trainee.
    (hafiza || []).forEach((item) => {
      const nameKey = normalizeTraineeName(item.name);
      if (!nameKey) return;
      const key = traineeFinancialKey(nameKey, item.batch);
      const nameKeys = keysByName.get(nameKey) || [];
      const uniqueNameKey = nameKeys.length === 1 ? nameKeys[0] : undefined;
      const summary =
        summaries.get(key) ||
        (!normalizeBatchKey(item.batch) && uniqueNameKey
          ? summaries.get(uniqueNameKey)
          : undefined);
      if (!summary) return;

      const amount = parseAmount(item.notifyAmount);
      if (amount <= 0 || !normalize(item.hafizaNo) || !normalize(item.notifyNo)) return;

      const isRegistration = isRegistrationFeeDescription(item.description);
      const isExam = /(امتحان|اختبار)/.test(normalizeDescription(item.description));
      if (!isRegistration && !isExam) return;

      if (isRegistration) {
        summary.registrationPaid += amount;
      } else if (isExam) {
        summary.examsPaid += amount;
        const description = normalizeDescription(item.description);
        if (/كتابي/.test(description) && /(اول|الأول)/.test(description))
          summary.firstWrittenPaid += amount;
        else if (/كتابي/.test(description) && /(نهائي|النهائي)/.test(description))
          summary.finalWrittenPaid += amount;
        else if (/(سريري|شفوي)/.test(description)) summary.clinicalPaid += amount;
      }
    });

    return summaries;
  }, [records, hafiza]);

  const feePaymentSummaryByRow = useMemo(() => {
    const map = new Map<
      TraineeFinancialRecord,
      {
        registrationPaid: number;
        firstWrittenPaid: number;
        finalWrittenPaid: number;
        clinicalPaid: number;
        examsPaid: number;
        totalPaid: number;
        registrationStatus: string;
        examsStatus: string;
        remaining: number;
      }
    >();
    const status = (due: number, amountPaid: number) =>
      due <= 0
        ? "غير مستحق"
        : amountPaid <= 0
          ? "غير مسدد"
          : amountPaid < due
            ? "مسدد جزئياً"
            : "مسدد";
    (records || []).forEach((row) => {
      const paid = feePaymentSummaryByTrainee.get(
        traineeFinancialKey(row[HEADERS[2]], row[HEADERS[3]]),
      ) || {
        registrationPaid: 0,
        firstWrittenPaid: 0,
        finalWrittenPaid: 0,
        clinicalPaid: 0,
        examsPaid: 0,
      };
      const registrationDue = isRegistrationFeeExemptBatch(row[HEADERS[3]])
        ? 0
        : parseAmount(row["رسوم القيد والتسجيل"]);
      const examsDue = parseAmount(row["إجمالي رسوم الامتحانات"]);
      map.set(row, {
        ...paid,
        totalPaid: paid.registrationPaid + paid.examsPaid,
        registrationStatus: status(registrationDue, paid.registrationPaid),
        examsStatus: status(examsDue, paid.examsPaid),
        remaining:
          Math.max(0, registrationDue - paid.registrationPaid) +
          Math.max(0, examsDue - paid.examsPaid),
      });
    });
    return map;
  }, [records, feePaymentSummaryByTrainee]);

  const getFeePaymentSummary = (row: TraineeFinancialRecord) =>
    feePaymentSummaryByRow.get(row) || {
      registrationPaid: 0,
      firstWrittenPaid: 0,
      finalWrittenPaid: 0,
      clinicalPaid: 0,
      examsPaid: 0,
      totalPaid: 0,
      registrationStatus: "غير مستحق",
      examsStatus: "غير مستحق",
      remaining: 0,
    };

  const visibleRows = useMemo(() => {
    const q = normalize(deferredQuery).toLocaleLowerCase("ar");
    const filtered = (records || [])
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => {
        const batchKey = normalizeBatchKey(row[HEADERS[3]]) || "__missing__";
        const matchesBatch = selectedBatch === "all" || batchKey === selectedBatch;
        const matchesQuery =
          !q ||
          tableColumns.some((header) =>
            normalize(getDisplayValue(row, header)).toLocaleLowerCase("ar").includes(q),
          );
        return matchesBatch && matchesQuery;
      });
    if (sort) {
      filtered.sort((a, b) => {
        const av = getDisplayValue(a.row, sort.key);
        const bv = getDisplayValue(b.row, sort.key);
        const an = Number(String(av ?? "").replace(/[,٬\s]/g, ""));
        const bn = Number(String(bv ?? "").replace(/[,٬\s]/g, ""));
        const cmp =
          Number.isFinite(an) && Number.isFinite(bn)
            ? an - bn
            : String(av ?? "").localeCompare(String(bv ?? ""), "ar", { numeric: true });
        return sort.desc ? -cmp : cmp;
      });
    }
    return filtered;
  }, [
    records,
    deferredQuery,
    selectedBatch,
    sort,
    tableColumns,
    batchStudyStartDates,
    feeScheduleByRecord,
    feePaymentSummaryByRow,
  ]);

  const serialColumnWidth = useMemo(() => {
    const longestSerialLength = visibleRows.reduce((longest, { row }) => {
      const serialValue = formatValue(getDisplayValue(row, HEADERS[0]), HEADERS[0]);
      return Math.max(longest, String(serialValue ?? "").trim().length);
    }, 1);
    return Math.max(56, Math.min(120, 34 + longestSerialLength * 9));
  }, [visibleRows]);

  const startEdit = (index: number) => {
    setEditingIndex(index);
    const row = { ...(records[index] || {}) };
    if (row["الحالة الأكاديمية"] !== undefined) {
      row["الحالة الأكاديمية"] = canonicalAcademicStatusLabel(row["الحالة الأكاديمية"]);
    }
    setDraft(row);
  };
  const saveEdit = () => {
    if (editingIndex === null) return;
    if (!normalize(draft[HEADERS[2]])) {
      toast.error("اسم المتدرب مطلوب");
      return;
    }
    const next = [...records];
    const nextRow = recalculateTraineeFinancialRecord(
      Object.fromEntries(columns.map((header) => [header, draft[header] ?? ""])),
    );
    if (editingIndex === next.length) next.push(nextRow);
    else next[editingIndex] = nextRow;
    setRecords(next);
    setEditingIndex(null);
    toast.success("تم حفظ بيانات المتدرب");
  };
  const addRow = () => {
    const row = Object.fromEntries(columns.map((header) => [header, ""])) as TraineeFinancialRecord;
    const index = records.length;
    setEditingIndex(index);
    setDraft(row);
  };
  const deleteRow = (index: number) => {
    if (!window.confirm("هل تريد حذف هذا الصف؟ لا يمكن التراجع عن الحذف.")) return;
    setRecords(records.filter((_, i) => i !== index));
    if (editingIndex === index) setEditingIndex(null);
    else if (editingIndex !== null && editingIndex > index) setEditingIndex(editingIndex - 1);
    toast.success("تم حذف الصف");
  };
  const updateExamField = (index: number, header: string, value: string) => {
    const next = [...records];
    next[index] = { ...(next[index] || {}), [header]: value };
    setRecords(next);
  };

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const aoa: unknown[][] = [
      [TITLE],
      [RULES],
      [],
      exportColumns,
      ...records.map((row) => exportColumns.map((header) => getDisplayValue(row, header))),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(aoa);
    sheet["!views"] = [{ rightToLeft: true }];
    sheet["!cols"] = exportColumns.map((header) => ({
      wch: Math.min(34, Math.max(14, header.length + 4)),
      // إخفاء حقول الأقساط السنوية في ملف العرض مع الاحتفاظ بقيمها لاستيرادها دون فقدان.
      hidden:
        header === STUDY_YEARS_HEADER ||
        header === "مواعيد استحقاق الأقساط السنوية" ||
        header === "الأقساط الدراسية المستحقة",
    }));
    sheet["!autofilter"] = {
      ref: `A4:${XLSX.utils.encode_col(exportColumns.length - 1)}${records.length + 4}`,
    };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, SHEET_NAME.slice(0, 31));
    if (isNativeFileStorageAvailable()) {
      const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      try {
        await deliverBlobToUser(blob, "بيانات_المتدربين.xlsx");
      } catch {
        await saveBlobToInternalStorage(blob, "بيانات_المتدربين.xlsx");
      }
      toast.success("تم تصدير بيانات المتدربين");
      return;
    }
    XLSX.writeFile(workbook, "بيانات_المتدربين.xlsx");
    toast.success("تم تصدير بيانات المتدربين");
  };

  const printTraineeDataTable = () => {
    // الطباعة تعرض الأعمدة التي تحمل قيمة فعلية في السجلات المعروضة فقط؛
    // لا يتم إخفاء أي عمود من شاشة التبويب أو من ملف Excel.
    const hasPrintableValue = (header: string) =>
      visibleRows.length === 0 ||
      visibleRows.some(({ row }) => {
        const value = getDisplayValue(row, header);
        return (
          value !== undefined &&
          value !== null &&
          String(value).trim() !== "" &&
          String(value).trim() !== "—"
        );
      });
    const printMetaHeaders = visibleMetaHeaders.filter(hasPrintableValue);
    const printFeeGroups = visibleFeeGroups
      .map((group) => ({
        ...group,
        columns: group.columns.filter((column) => hasPrintableValue(column.header)),
      }))
      .filter((group) => group.columns.length > 0);
    const printSummaryHeaders = visibleSummaryHeaders.filter(hasPrintableValue);
    const printCustomColumns = visibleCustomColumns.filter(hasPrintableValue);
    const printColumns = [
      ...printMetaHeaders,
      ...printFeeGroups.flatMap((group) => group.columns.map((column) => column.header)),
      ...printSummaryHeaders,
      ...printCustomColumns,
    ];
    const metaHeaders = printMetaHeaders
      .map(
        (header) =>
          `<th rowspan="2" class="meta-header">${escapeHtml(displayColumnHeader(header))}</th>`,
      )
      .join("");
    const feeGroupHeaders = printFeeGroups
      .map(
        (group) =>
          `<th colspan="${group.columns.length}" class="fee-category-group ${group.className} fee-group-start">${escapeHtml(group.title)}</th>`,
      )
      .join("");
    const summaryColumnCount = printSummaryHeaders.length;
    const summaryGroupHeader = summaryColumnCount
      ? `<th colspan="${summaryColumnCount}" class="fee-category-group fee-group-summary fee-group-start">ملخص السداد والإجماليات</th>`
      : "";
    const customGroupHeader = printCustomColumns.length
      ? `<th colspan="${printCustomColumns.length}" class="fee-category-group fee-group-custom fee-group-start">حقول إضافية</th>`
      : "";
    const feeSubHeaders = printFeeGroups
      .flatMap((group) =>
        group.columns.map(
          (column, index) =>
            `<th class="fee-subcolumn ${group.className}-sub ${index === 0 ? "fee-group-start" : ""}">${escapeHtml(column.label)}</th>`,
        ),
      )
      .join("");
    const summarySubHeaders = printSummaryHeaders
      .map(
        (header, index) =>
          `<th class="fee-subcolumn fee-group-summary-sub ${index === 0 ? "fee-group-start" : ""}">${escapeHtml(displayColumnHeader(header))}</th>`,
      )
      .join("");
    const customSubHeaders = printCustomColumns
      .map(
        (label, index) =>
          `<th class="fee-subcolumn fee-group-custom-sub ${index === 0 ? "fee-group-start" : ""}">${escapeHtml(label)}</th>`,
      )
      .join("");
    const tableHead = `<tr>${metaHeaders}${feeGroupHeaders}${summaryGroupHeader}${customGroupHeader}</tr><tr>${feeSubHeaders}${summarySubHeaders}${customSubHeaders}</tr>`;
    const getPrintStatusClass = (value: unknown) => {
      const status = normalizeAcademicStatus(value);
      if (isOptionalWithdrawalStatus(status)) return "status-withdrawn";
      if (isTrainingInterruptionStatus(status)) return "status-interruption";
      if (["مفصول", "مفصوله", "فصل", "راسب", "راسبه"].includes(status)) return "status-dismissed";
      if (["متخرج", "متخرجه", "خريج", "خريجه"].includes(status)) return "status-graduate";
      if (isTemporarySuspensionStatus(status)) return "status-suspended-year";
      if (["موقوف", "موقوفه", "معتذر", "معتذره"].includes(status)) return "status-paused";
      if (["مؤجل", "مؤجله"].includes(status)) return "status-postponed";
      if (["مستمر", "مستمره", "منتظم", "منتظمه", "على راس العمل"].includes(status))
        return "status-active";
      return status ? "status-other" : "";
    };
    const tableBody = visibleRows
      .map(
        ({ row, index }) =>
          `<tr class="${getPrintStatusClass(row["الحالة الأكاديمية"]) || (index % 2 ? "row-even" : "row-odd")}">${printColumns
            .map((header) => {
              const group = printFeeGroups.find((item) =>
                item.columns.some((column) => column.header === header),
              );
              const groupStart =
                printFeeGroups.some((item) => item.columns[0]?.header === header) ||
                printSummaryHeaders[0] === header ||
                printCustomColumns[0] === header;
              const groupClass = group
                ? group.className
                : printSummaryHeaders.includes(header)
                  ? "fee-group-summary"
                  : printCustomColumns.includes(header)
                    ? "fee-group-custom"
                    : "";
              return `<td class="${groupClass}-cell ${groupStart ? "fee-group-start" : ""}">${escapeHtml(getDisplayValue(row, header))}</td>`;
            })
            .join("")}</tr>`,
      )
      .join("");
    const firstFinancialHeader =
      printFeeGroups[0]?.columns[0]?.header || printSummaryHeaders[0] || printCustomColumns[0];
    const firstFinancialIndex = firstFinancialHeader
      ? printColumns.indexOf(firstFinancialHeader)
      : printColumns.length;
    const footerCells = printColumns
      .slice(firstFinancialIndex)
      .map((header) => {
        const groupStart =
          printFeeGroups.some((item) => item.columns[0]?.header === header) ||
          printSummaryHeaders[0] === header ||
          printCustomColumns[0] === header;
        const separatorClass = groupStart ? " fee-group-start" : "";
        if (!CURRENCY_COLUMNS.has(header)) return `<td class="${separatorClass.trim()}"></td>`;
        const total = visibleRows.reduce(
          (sum, item) => sum + parseAmount(getDisplayValue(item.row, header)),
          0,
        );
        return `<td class="amount${separatorClass}">${total.toLocaleString("en-US")}</td>`;
      })
      .join("");
    const printColumnWeights = printColumns.map((header) => {
      if (header === HEADERS[0]) return 2;
      if (header === HEADERS[2]) return 8;
      if (header === HEADERS[3] || header === HEADERS[4]) return 3.5;
      if (header === HEADERS[5]) return 5.5;
      if (header === "بداية الدراسة" || header === WITHDRAWAL_DATE_HEADER) return 4.2;
      if (CURRENCY_COLUMNS.has(header)) return 3.3;
      if (/تاريخ|موعد/.test(header)) return 4.2;
      if (/نتيجة|حالة/.test(header)) return 3.2;
      return 3.8;
    });
    const totalPrintColumnWeight = printColumnWeights.reduce((sum, weight) => sum + weight, 0);
    const printColumnGroup = `<colgroup>${printColumnWeights
      .map((weight) => `<col style="width:${((weight / totalPrintColumnWeight) * 100).toFixed(3)}%">`)
      .join("")}</colgroup>`;
    const tableHtml = `${reportLetterheadHtml()}<h1>${escapeHtml(TITLE)}</h1><p class="rule-line">${escapeHtml(RULES)}</p><p class="record-count">عدد السجلات المعروضة: ${visibleRows.length}</p><table dir="rtl" class="trainee-data-print-table">${printColumnGroup}<thead>${tableHead}</thead><tbody>${tableBody || `<tr><td colspan="${printColumns.length}">لا توجد سجلات مطابقة</td></tr>`}</tbody><tfoot><tr><td colspan="${firstFinancialIndex}" class="total-label">الإجمالي العام للسجلات المعروضة</td>${footerCells}</tr></tfoot></table><p class="report-date">تاريخ الطباعة: ${new Date().toLocaleDateString("ar-YE")}</p>`;
    const contentCss = `
      h1 { text-align:center; font-size:16px; margin:3mm 0; font-weight:900; }
      .rule-line { text-align:center; font-size:8px; font-weight:800; margin:2mm 0; }
      .record-count { text-align:right; font-size:8px; font-weight:800; margin:2mm 0; }
      table { width:100%; border-collapse:collapse; table-layout:auto; direction:rtl; font-size:7px; }
      th,td { border:0.7px solid #333 !important; padding:1mm .6mm; text-align:center; vertical-align:middle; white-space:normal; overflow-wrap:anywhere; line-height:1.25; font-family:"Cairo",sans-serif; font-weight:800; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
      /* اتجاه الجدول RTL: حد المجموعة الفاصل يقع على الحافة اليمنى لأول عمود منها. */
      .trainee-data-print-table .fee-group-start { border-right:0.7px solid #17212b !important; border-inline-start:0 !important; }
      thead tr:first-child th { background:linear-gradient(180deg,#246b8d 0%,#104968 100%) !important; color:#fff !important; font-weight:900; }
      thead tr:nth-child(2) th { background:#f4e4b5 !important; color:#17212b !important; font-weight:900; }
      thead th.fee-category-group { color:#fff !important; }
      thead th.fee-group-registration { background:linear-gradient(180deg,#168b83,#075c59) !important; }
      thead th.fee-group-first-written { background:linear-gradient(180deg,#2d77a8,#164c75) !important; }
      thead th.fee-group-final-written { background:linear-gradient(180deg,#7256a4,#493476) !important; }
      thead th.fee-group-clinical { background:linear-gradient(180deg,#b06a38,#7b3f20) !important; }
      thead th.fee-group-practical { background:linear-gradient(180deg,#64748b,#334155) !important; color:#fff !important; }
      thead th.fee-group-summary { background:linear-gradient(180deg,#4b6175,#293d50) !important; }
      thead th.fee-group-custom { background:linear-gradient(180deg,#667b4d,#3f512f) !important; }
      thead th.fee-group-registration-sub { background:linear-gradient(180deg,#d5f1ed,#a9ddd5) !important; color:#064e4b !important; border-color:#168b83 !important; }
      thead th.fee-group-first-written-sub { background:linear-gradient(180deg,#dceefa,#b8d9ed) !important; color:#103e62 !important; border-color:#2d77a8 !important; }
      thead th.fee-group-final-written-sub { background:linear-gradient(180deg,#eee8f8,#d8c9ee) !important; color:#3d2b67 !important; border-color:#7256a4 !important; }
      thead th.fee-group-clinical-sub { background:linear-gradient(180deg,#f8e7d9,#edc9ae) !important; color:#683317 !important; border-color:#b06a38 !important; }
      thead th.fee-group-summary-sub { background:linear-gradient(180deg,#e1e8ef,#c5d2df) !important; color:#1e3142 !important; border-color:#71869a !important; }
      thead th.fee-group-custom-sub { background:linear-gradient(180deg,#e8eedf,#cbd9b8) !important; color:#354426 !important; border-color:#667b4d !important; }
      tbody td { background:#fff !important; color:#111 !important; }
      tbody tr.row-even td { background:#f0f9ff !important; }
      tbody tr.row-odd td { background:#fff !important; }
      /* ألوان خفيفة لأعمدة تفاصيل كل رسم، مطابقة لألوان رؤوس مجموعاتها. */
      .trainee-data-print-table tbody td.fee-group-registration-cell { background:#effaf8 !important; border-color:#a9d8d2 !important; }
      .trainee-data-print-table tbody td.fee-group-first-written-cell { background:#f0f7fc !important; border-color:#b8d9ed !important; }
      .trainee-data-print-table tbody td.fee-group-final-written-cell { background:#f6f2fb !important; border-color:#d8c9ee !important; }
      .trainee-data-print-table tbody td.fee-group-clinical-cell { background:#fcf5ef !important; border-color:#edc9ae !important; }
      .trainee-data-print-table tbody td.fee-group-practical-cell { background:#f1f5f9 !important; border-color:#cbd5e1 !important; }
      tbody tr.status-withdrawn td { background:#fecaca !important; }
      tbody tr.status-dismissed td { background:#fef08a !important; }
      tbody tr.status-graduate td { background:#bbf7d0 !important; }
      tbody tr.status-suspended-year td { background:#ddd6fe !important; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
      tbody tr.status-paused td { background:#fed7aa !important; }
      tbody tr.status-postponed td { background:#e0f2fe !important; }
      tbody tr.status-active td { background:#d1fae5 !important; }
      tfoot td { background:linear-gradient(180deg,#bfdbfe 0%,#60a5fa 48%,#1d4ed8 100%) !important; color:#fff !important; font-weight:900; border-color:#1e40af !important; }
      .total-label { text-align:right; }
      .amount { direction:ltr; white-space:nowrap; font-variant-numeric:tabular-nums; }
      .report-date { margin-top:4mm; text-align:left; font-size:8px; }

      /* أولوية أعلى من القواعد العامة اللاحقة في browserPrintPreview؛ خاصة بهذا الجدول فقط. */
      #paperContainer #tableContainer table.trainee-data-print-table th,
      #paperContainer #tableContainer table.trainee-data-print-table td {
        border:0.7px solid #333 !important;
        font-family:"Cairo",sans-serif !important;
        font-weight:800 !important;
        -webkit-print-color-adjust:exact !important;
        print-color-adjust:exact !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead tr:first-child th {
        background:linear-gradient(180deg,#246b8d 0%,#104968 100%) !important;
        color:#fff !important;
        font-weight:900 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-registration {
        background:linear-gradient(180deg,#168b83,#075c59) !important;
        color:#fff !important;
        border-color:#064e4b !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-first-written {
        background:linear-gradient(180deg,#2d77a8,#164c75) !important;
        color:#fff !important;
        border-color:#103e62 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-final-written {
        background:linear-gradient(180deg,#7256a4,#493476) !important;
        color:#fff !important;
        border-color:#3d2b67 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-clinical {
        background:linear-gradient(180deg,#b06a38,#7b3f20) !important;
        color:#fff !important;
        border-color:#683317 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-summary {
        background:linear-gradient(180deg,#4b6175,#293d50) !important;
        color:#fff !important;
        border-color:#1e3142 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-custom {
        background:linear-gradient(180deg,#667b4d,#3f512f) !important;
        color:#fff !important;
        border-color:#354426 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead tr:nth-child(2) th {
        background:linear-gradient(180deg,#f4e4b5,#e9cc80) !important;
        color:#17212b !important;
        font-weight:900 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-registration-sub {
        background:linear-gradient(180deg,#d5f1ed,#a9ddd5) !important;
        color:#064e4b !important;
        border-color:#168b83 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-first-written-sub {
        background:linear-gradient(180deg,#dceefa,#b8d9ed) !important;
        color:#103e62 !important;
        border-color:#2d77a8 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-final-written-sub {
        background:linear-gradient(180deg,#eee8f8,#d8c9ee) !important;
        color:#3d2b67 !important;
        border-color:#7256a4 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-clinical-sub {
        background:linear-gradient(180deg,#f8e7d9,#edc9ae) !important;
        color:#683317 !important;
        border-color:#b06a38 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-summary-sub {
        background:linear-gradient(180deg,#e1e8ef,#c5d2df) !important;
        color:#1e3142 !important;
        border-color:#71869a !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-group-custom-sub {
        background:linear-gradient(180deg,#e8eedf,#cbd9b8) !important;
        color:#354426 !important;
        border-color:#667b4d !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody td {
        background:#fff !important;
        color:#111 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.row-even td {
        background:#f0f9ff !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.row-odd td {
        background:#fff !important;
      }
      /* أولوية مرتفعة حتى لا تطغى القواعد العامة لمعاينة المتصفح على تلوين مجموعات الرسوم. */
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-registration-cell {
        background:#effaf8 !important; border-color:#a9d8d2 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-first-written-cell {
        background:#f0f7fc !important; border-color:#b8d9ed !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-final-written-cell {
        background:#f6f2fb !important; border-color:#d8c9ee !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-clinical-cell {
        background:#fcf5ef !important; border-color:#edc9ae !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-practical-cell {
        background:#f1f5f9 !important; border-color:#cbd5e1 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start {
        border-right:0.7px solid #17212b !important;
        border-inline-start:0 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-category-group.fee-group-start {
        border-right:0.75px solid rgba(255,255,255,.95) !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-withdrawn td {
        background:#fecaca !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-dismissed td {
        background:#fef08a !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-graduate td {
        background:#bbf7d0 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-paused td {
        background:#fed7aa !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-postponed td {
        background:#e0f2fe !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-active td {
        background:#ecfdf5 !important;
      }
      /* ألوان أعمدة الرسوم لها الأولوية داخل الصفوف ذات الحالة الأكاديمية حتى تبقى هوية كل مجموعة ظاهرة. */
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr:is(.status-withdrawn,.status-dismissed,.status-graduate,.status-paused,.status-postponed,.status-active) td.fee-group-registration-cell {
        background:#effaf8 !important; border-color:#a9d8d2 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr:is(.status-withdrawn,.status-dismissed,.status-graduate,.status-paused,.status-postponed,.status-active) td.fee-group-first-written-cell {
        background:#f0f7fc !important; border-color:#b8d9ed !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr:is(.status-withdrawn,.status-dismissed,.status-graduate,.status-paused,.status-postponed,.status-active) td.fee-group-final-written-cell {
        background:#f6f2fb !important; border-color:#d8c9ee !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr:is(.status-withdrawn,.status-dismissed,.status-graduate,.status-paused,.status-postponed,.status-active) td.fee-group-clinical-cell {
        background:#fcf5ef !important; border-color:#edc9ae !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tfoot td {
        background:linear-gradient(180deg,#bfdbfe 0%,#60a5fa 48%,#1d4ed8 100%) !important;
        color:#fff !important;
        font-weight:900 !important;
        border-color:#1e40af !important;
      }
      /* تمييز مستقل وواضح لرؤوس مجموعات الرسوم في معاينة المتصفح والطباعة. */
      #paperContainer #tableContainer table.trainee-data-print-table thead tr:first-child th.fee-group-registration { background:linear-gradient(180deg,#168b83,#075c59) !important; color:#fff !important; border-color:#064e4b !important; }
      #paperContainer #tableContainer table.trainee-data-print-table thead tr:first-child th.fee-group-first-written { background:linear-gradient(180deg,#2d77a8,#164c75) !important; color:#fff !important; border-color:#103e62 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table thead tr:first-child th.fee-group-final-written { background:linear-gradient(180deg,#7256a4,#493476) !important; color:#fff !important; border-color:#3d2b67 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table thead tr:first-child th.fee-group-clinical { background:linear-gradient(180deg,#b06a38,#7b3f20) !important; color:#fff !important; border-color:#683317 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start { border-right:0.7px solid #17212b !important; border-inline-start:0 !important; box-shadow:none !important; }
      /* توحيد لون حدود التقرير بالكامل، مع إبقاء ألوان الخلفيات الخاصة بالمجموعات. */
      #paperContainer #tableContainer table.trainee-data-print-table th:not(.fee-group-start),
      #paperContainer #tableContainer table.trainee-data-print-table td:not(.fee-group-start) {
        border-color:#333 !important;
        box-shadow:none !important;
      }
      /* ألوان الحالة الأكاديمية تتغلب على ألوان خلفيات أعمدة الرسوم حتى يتلون الصف كله. */
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-withdrawn > td { background:#fecaca !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-dismissed > td { background:#fef08a !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-graduate > td { background:#bbf7d0 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-paused > td { background:#fed7aa !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-postponed > td { background:#e0f2fe !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-active > td { background:#ecfdf5 !important; }



      /* فواصل مزدوجة متصلة بصرياً من أول رأس المجموعة حتى آخر صف وإجمالي في كل صفحة. */
      .trainee-data-print-table .fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start {
        position:relative !important;
        border-right:0.7px solid #17212b !important;
        padding-right:8px !important;
        box-shadow:none !important;
      }
      .trainee-data-print-table .fee-group-start::after,
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start::after {
        content:"" !important;
        position:absolute !important;
        top:-1px !important;
        bottom:-1px !important;
        right:0 !important;
        width:6px !important;
        z-index:10 !important;
        pointer-events:none !important;
        background:linear-gradient(to left,#17212b 0 1px,transparent 1px 4px,#17212b 4px 5px,transparent 5px 6px) !important;
      }
      .trainee-data-print-table thead th.fee-category-group.fee-group-start::after,
      #paperContainer #tableContainer table.trainee-data-print-table thead th.fee-category-group.fee-group-start::after {
        background:linear-gradient(to left,#fff 0 1px,transparent 1px 4px,#fff 4px 5px,transparent 5px 6px) !important;
      }
      @media print { @page { size:A3 landscape; margin:6mm; } }

      /* Final print-preview rules: black 1px grid and white ordinary rows. */
      .trainee-data-print-table,
      #paperContainer #tableContainer table.trainee-data-print-table {
        border-collapse:collapse !important;
        border-color:#000 !important;
      }
      .trainee-data-print-table th,
      .trainee-data-print-table td,
      #paperContainer #tableContainer table.trainee-data-print-table th,
      #paperContainer #tableContainer table.trainee-data-print-table td {
        border:1px solid #000 !important;
        border-color:#000 !important;
        box-shadow:none !important;
      }
      .trainee-data-print-table .fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start {
        border-right:1px solid #000 !important;
        border-inline-start:1px solid #000 !important;
      }
      .trainee-data-print-table tbody tr:not(.status-withdrawn):not(.status-dismissed):not(.status-graduate):not(.status-paused):not(.status-postponed):not(.status-active) > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr:not(.status-withdrawn):not(.status-dismissed):not(.status-graduate):not(.status-paused):not(.status-postponed):not(.status-active) > td {
        background:#fff !important;
        color:#111 !important;
      }
      .trainee-data-print-table tbody td.fee-group-registration-cell,
      .trainee-data-print-table tbody td.fee-group-first-written-cell,
      .trainee-data-print-table tbody td.fee-group-final-written-cell,
      .trainee-data-print-table tbody td.fee-group-clinical-cell,
      .trainee-data-print-table tbody td.fee-group-practical-cell,
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-registration-cell,
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-first-written-cell,
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-final-written-cell,
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-clinical-cell,
      #paperContainer #tableContainer table.trainee-data-print-table tbody td.fee-group-practical-cell {
        border-color:#000 !important;
      }
      .trainee-data-print-table tbody tr.status-withdrawn > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-withdrawn > td { background:#fecaca !important; }
      .trainee-data-print-table tbody tr.status-dismissed > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-dismissed > td { background:#fef08a !important; }
      .trainee-data-print-table tbody tr.status-graduate > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-graduate > td { background:#bbf7d0 !important; }
      .trainee-data-print-table tbody tr.status-paused > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-paused > td { background:#fed7aa !important; }
      .trainee-data-print-table tbody tr.status-postponed > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-postponed > td { background:#e0f2fe !important; }
      .trainee-data-print-table tbody tr.status-active > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-active > td { background:#ecfdf5 !important; }
      .trainee-data-print-table tbody tr.status-interruption > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-interruption > td { background:#fbcfe8 !important; }
      .trainee-data-print-table tbody tr.status-other > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-other > td { background:#e2e8f0 !important; }
      /* Final normalized layout for the very wide trainee financial register.
         Column widths are supplied by the colgroup above; remove legacy double separators. */
      .trainee-data-print-table,
      #paperContainer #tableContainer table.trainee-data-print-table {
        width:100% !important;
        min-width:0 !important;
        max-width:100% !important;
        table-layout:fixed !important;
        border-collapse:collapse !important;
        direction:rtl !important;
        font-size:7.2px !important;
      }
      .trainee-data-print-table th,
      .trainee-data-print-table td,
      #paperContainer #tableContainer table.trainee-data-print-table th,
      #paperContainer #tableContainer table.trainee-data-print-table td {
        box-sizing:border-box !important;
        border:0.75px solid #344454 !important;
        padding:0.75mm 0.35mm !important;
        text-align:center !important;
        vertical-align:middle !important;
        white-space:normal !important;
        overflow-wrap:anywhere !important;
        word-break:normal !important;
        line-height:1.18 !important;
        font-family:"Cairo","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,Arial,sans-serif !important;
        font-weight:750 !important;
        color:#17212b !important;
        -webkit-print-color-adjust:exact !important;
        print-color-adjust:exact !important;
      }
      .trainee-data-print-table thead,
      #paperContainer #tableContainer table.trainee-data-print-table thead {
        display:table-header-group !important;
      }
      .trainee-data-print-table tbody tr,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr {
        break-inside:avoid !important;
        page-break-inside:avoid !important;
      }
      .trainee-data-print-table tbody tr.row-even > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.row-even > td {
        background:#f2f6fa !important;
      }
      .trainee-data-print-table tbody tr.row-odd > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.row-odd > td {
        background:#ffffff !important;
      }
      /* Persistent double vertical separators between fee sections.
         In an RTL table the section boundary is the left edge of its first column. */
      .trainee-data-print-table .fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start {
        position:static !important;
        padding-right:0.35mm !important;
        border-left:3px double #17212b !important;
        border-inline-start:3px double #17212b !important;
        box-shadow:none !important;
      }
      .trainee-data-print-table thead .fee-category-group.fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table thead .fee-category-group.fee-group-start {
        border-left:4px double #17212b !important;
        border-inline-start:4px double #17212b !important;
      }
      .trainee-data-print-table tfoot .fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table tfoot .fee-group-start {
        border-left:3px double #b18c4e !important;
        border-inline-start:3px double #b18c4e !important;
      }
      .trainee-data-print-table .fee-group-start::after,
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start::after {
        display:none !important;
        content:none !important;
      }
      .trainee-data-print-table tbody tr.status-withdrawn > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-withdrawn > td { background:#fee2e2 !important; }
      .trainee-data-print-table tbody tr.status-interruption > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-interruption > td { background:#fce7f3 !important; }
      .trainee-data-print-table tbody tr.status-dismissed > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-dismissed > td { background:#fef3c7 !important; }
      .trainee-data-print-table tbody tr.status-graduate > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-graduate > td { background:#dcfce7 !important; }
      .trainee-data-print-table tbody tr.status-suspended-year > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-suspended-year > td { background:#ede9fe !important; }
      .trainee-data-print-table tbody tr.status-paused > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-paused > td { background:#ffedd5 !important; }
      .trainee-data-print-table tbody tr.status-postponed > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-postponed > td { background:#e0f2fe !important; }
      .trainee-data-print-table tbody tr.status-active > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-active > td { background:#ecfdf5 !important; }
      .trainee-data-print-table tbody tr.status-other > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-other > td { background:#f1f5f9 !important; }
      .trainee-data-print-table tfoot td,
      #paperContainer #tableContainer table.trainee-data-print-table tfoot td {
        background:#17324d !important;
        color:#ffffff !important;
        border:1px solid #b18c4e !important;
        font-weight:900 !important;
        line-height:1.2 !important;
      }
      .trainee-data-print-table .total-label { text-align:center !important; }
      .trainee-data-print-table .amount { direction:ltr !important; white-space:nowrap !important; font-variant-numeric:tabular-nums !important; }
      /* Final table palette: white ordinary rows, academic-status colors only, black cell grid. */
      .trainee-data-print-table th,
      .trainee-data-print-table td,
      #paperContainer #tableContainer table.trainee-data-print-table th,
      #paperContainer #tableContainer table.trainee-data-print-table td {
        border:1px solid #000 !important;
      }
      .trainee-data-print-table tbody td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody td {
        background:#fff !important;
        color:#111 !important;
      }
      .trainee-data-print-table tbody tr.status-withdrawn > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-withdrawn > td { background:#fee2e2 !important; }
      .trainee-data-print-table tbody tr.status-interruption > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-interruption > td { background:#fce7f3 !important; }
      .trainee-data-print-table tbody tr.status-dismissed > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-dismissed > td { background:#fef3c7 !important; }
      .trainee-data-print-table tbody tr.status-graduate > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-graduate > td { background:#dcfce7 !important; }
      .trainee-data-print-table tbody tr.status-suspended-year > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-suspended-year > td { background:#ede9fe !important; }
      .trainee-data-print-table tbody tr.status-paused > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-paused > td { background:#ffedd5 !important; }
      .trainee-data-print-table tbody tr.status-postponed > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-postponed > td { background:#e0f2fe !important; }
      .trainee-data-print-table tbody tr.status-active > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-active > td { background:#ecfdf5 !important; }
      .trainee-data-print-table tbody tr.status-other > td,
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-other > td { background:#f1f5f9 !important; }
      /* Remove legacy fee-column tinting so non-status trainee rows stay uniformly white. */
      #paperContainer #tableContainer table.trainee-data-print-table tbody td[class*="fee-group-"] {
        background:#fff !important;
        border-color:#000 !important;
      }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-withdrawn > td[class*="fee-group-"] { background:#fee2e2 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-interruption > td[class*="fee-group-"] { background:#fce7f3 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-dismissed > td[class*="fee-group-"] { background:#fef3c7 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-graduate > td[class*="fee-group-"] { background:#dcfce7 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-suspended-year > td[class*="fee-group-"] { background:#ede9fe !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-paused > td[class*="fee-group-"] { background:#ffedd5 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-postponed > td[class*="fee-group-"] { background:#e0f2fe !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-active > td[class*="fee-group-"] { background:#ecfdf5 !important; }
      #paperContainer #tableContainer table.trainee-data-print-table tbody tr.status-other > td[class*="fee-group-"] { background:#f1f5f9 !important; }
      /* Strong continuous separators at the start of each financial section in the RTL table. */
      .trainee-data-print-table .fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table .fee-group-start {
        border-left:3px double #17212b !important;
        border-inline-start:3px double #17212b !important;
      }
      .trainee-data-print-table thead .fee-category-group.fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table thead .fee-category-group.fee-group-start {
        border-left:4px double #17212b !important;
        border-inline-start:4px double #17212b !important;
      }
      .trainee-data-print-table tfoot .fee-group-start,
      #paperContainer #tableContainer table.trainee-data-print-table tfoot .fee-group-start {
        border-left:3px double #b18c4e !important;
        border-inline-start:3px double #b18c4e !important;
      }
      @media print {
        @page { size:A3 landscape; margin:6mm; }
        .trainee-data-print-table th,
        .trainee-data-print-table td {
          -webkit-print-color-adjust:exact !important;
          print-color-adjust:exact !important;
        }
      }
    `;
    const opened = openBrowserPrintPreview({
      title: "جدول بيانات المتدربين ومواعيد وحالات الرسوم",
      tableHtml,
      contentCss,
      defaultOrientation: "landscape",
      defaultPageSize: "A3",
      defaultMarginMm: 6,
    });
    if (!opened) toast.error("تعذر فتح معاينة الطباعة؛ اسمح بالنوافذ المنبثقة في المتصفح");
  };

  const printExamScheduleReport = () => {
    const rows = examScheduleRows.filter((row) => row.year === examScheduleYear);
    if (!rows.length) {
      toast.info(`لا توجد مواعيد امتحانات مسجلة لعام ${examScheduleYear}`);
      return;
    }
    // Group all exam appointments by specialty inside one continuous table.
    const groupedRows = new Map<string, typeof rows>();
    rows.forEach((row) => {
      const specialtyKey = normalize(row.specialty) || "غير محدد";
      const group = groupedRows.get(specialtyKey) || [];
      group.push(row);
      groupedRows.set(specialtyKey, group);
    });
    const orderedGroups = Array.from(groupedRows.entries()).sort(([a], [b]) => a.localeCompare(b, "ar"));
    let serial = 0;
    const bodyRows = orderedGroups.map(([specialty, specialtyRows]) => {
      const groupHeading = `<tr class="specialty-group-row"><th colspan="7">التخصص / المساق: ${escapeHtml(specialty)}</th></tr>`;
      const groupItems = specialtyRows
        .sort((a, b) => a.date.localeCompare(b.date) || a.trainee.localeCompare(b.trainee, "ar") || a.exam.localeCompare(b.exam, "ar"))
        .map((row) => {
          serial += 1;
          return `<tr>
            <td class="serial">${serial}</td>
            <td class="name">${escapeHtml(row.trainee)}</td>
            <td>${escapeHtml(row.batch || "—")}</td>
            <td>${escapeHtml(row.specialty || "—")}</td>
            <td class="exam-type">${escapeHtml(row.exam)}</td>
            <td class="date">${escapeHtml(row.date)}</td>
            <td><span class="year-label">${escapeHtml(examYearLabel(row.year))}</span></td>
          </tr>`;
        }).join("");
      return groupHeading + groupItems;
    }).join("");
    const body = `${reportLetterheadHtml()}<main class="exam-report">
      <div class="report-kicker">إدارة شؤون المتدربين والامتحانات</div>
      <h1>كشف مواعيد الامتحانات</h1>
      <p class="report-subtitle">الامتحانات المتوقع انعقادها خلال ${escapeHtml(examYearLabel(examScheduleYear))} — ${examScheduleYear}م</p>
      <div class="report-summary"><span>السنة الامتحانية</span><strong>${examScheduleYear}</strong><span>عدد المواعيد</span><strong>${rows.length}</strong><span>عدد المتدربين</span><strong>${new Set(rows.map((row) => row.trainee)).size}</strong></div>
      <table class="exam-schedule-table"><thead><tr><th>م</th><th>اسم المتدرب</th><th>الدفعة</th><th>التخصص</th><th>نوع الامتحان</th><th>الموعد المتوقع</th><th>الفترة</th></tr></thead><tbody>${bodyRows}</tbody></table>
      <footer class="report-footer"><span>تنبيه: المواعيد تقديرية بحسب بداية الدراسة المسجلة ولا تغني عن التقويم الرسمي.</span><span>تاريخ الإصدار: ${new Date().toLocaleDateString("ar-YE")}</span></footer>
      <div class="signatures"><div>مسؤول شؤون المتدربين<br/><i></i></div><div>مسؤول الامتحانات<br/><i></i></div><div>رئيس الفرع<br/><i></i></div></div>
    </main>`;
    const contentCss = `
      * { box-sizing:border-box; }
      .report-letterhead-block { margin-bottom:4mm!important; }
      .exam-report { direction:rtl; color:#172b3b; font-family:"Cairo","IBM Plex Sans Arabic",Tahoma,sans-serif; }
      .report-kicker { text-align:center; color:#8b6a34; font-weight:900; font-size:14px; letter-spacing:.3px; }
      .exam-report h1 { text-align:center; margin:2mm 0 1mm; color:#17324d; font-size:21px; font-weight:900; }
      .report-subtitle { text-align:center; margin:0 0 5mm; color:#51677a; font-size:13px; font-weight:800; }
      .report-summary { display:grid; grid-template-columns:1fr 1fr 1fr 1fr 1fr 1fr; align-items:center; margin-bottom:4mm; padding:3mm; border:1px solid #cad4df; border-top:3px solid #b18c4e; background:#f3f6f9; text-align:center; }
      .report-summary span { color:#53677a; font-size:10px; font-weight:800; }
      .report-summary strong { color:#17324d; font-size:15px; font-weight:900; }
      .exam-schedule-table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:11px; }
      .exam-schedule-table { border:1px solid #000 !important; }
      .exam-schedule-table th,.exam-schedule-table td { border:1px solid #000 !important; padding:2.2mm 1.2mm; text-align:center!important; vertical-align:middle!important; overflow-wrap:break-word; }
      .exam-schedule-table thead th { background:#17324d!important; color:#fff!important; border-color:#000 !important; font-weight:900; print-color-adjust:exact; -webkit-print-color-adjust:exact; }
      .exam-schedule-table .specialty-group-row th { padding:2mm!important; background:#dce8f1!important; color:#17324d!important; border:1px solid #000!important; text-align:center!important; vertical-align:middle!important; font-weight:900!important; font-size:12px!important; print-color-adjust:exact; -webkit-print-color-adjust:exact; }
      .exam-schedule-table tbody tr:nth-child(even) td { background:#f3f6f9; }
      .exam-schedule-table td.name { 
      text-align:center; 
      font-weight:900;
      color:#000;
      }
      .exam-schedule-table td.serial { 
      width:7mm; 
      color:#000;
      }
      .exam-schedule-table td.exam-type { color:#1c526e; font-weight:900; }
      .exam-schedule-table td.date { 
      direction:ltr;
  font-variant-numeric:tabular-nums; font-weight:900; 
    color:#000;
      }
      .year-label { display:inline-block; padding:1mm 2mm; border:1px solid #d3bd91; border-radius:2mm; background:#fff7e8; color:#725321; font-weight:900; }
      .report-footer { display:flex; justify-content:space-between; gap:8mm; margin-top:4mm; padding-top:2mm; border-top:1px solid #cbd5df; color:#5b6875; font-size:9px; font-weight:700; }
      .signatures { display:grid; grid-template-columns:repeat(3,1fr); gap:10mm; margin-top:12mm; text-align:center; color:#17324d; font-size:11px; font-weight:900; }
      .signatures i { display:block; width:70%; height:9mm; margin:2mm auto 0; border-bottom:1px solid #526170; }
      .exam-schedule-table tr { break-inside:avoid; page-break-inside:avoid; }
      @media print { @page { size:A4 landscape; margin:8mm; } thead { display:table-header-group; } }
    `;
    const opened = openBrowserPrintPreview({
      title: `كشف مواعيد الامتحانات ${examScheduleYear}`,
      tableHtml: body,
      contentCss,
      finalCss: `
        #tableContainer .exam-report { direction:rtl!important; color:#172b3b!important; }
        #tableContainer .exam-report h1 { color:#17324d!important; font-size:21px!important; text-align:center!important; }
        #tableContainer .report-kicker { color:#8b6a34!important; }
        #tableContainer .report-subtitle { color:#51677a!important; text-align:center!important; }
        #tableContainer .report-summary { display:grid!important; grid-template-columns:repeat(6,minmax(0,1fr))!important; border:1px solid #cad4df!important; border-top:3px solid #b18c4e!important; background:#f3f6f9!important; }
        #tableContainer .report-summary span { color:#53677a!important; }
        #tableContainer .report-summary strong { color:#17324d!important; }
        #tableContainer table.exam-schedule-table { width:100%!important; min-width:0!important; max-width:100%!important; table-layout:fixed!important; border-collapse:collapse!important; }
        #tableContainer table.exam-schedule-table { border:1px solid #000!important; }
        #tableContainer table.exam-schedule-table th,#tableContainer table.exam-schedule-table td { border:1px solid #000!important; padding:2.2mm 1.2mm!important; white-space:normal!important; overflow-wrap:break-word!important; }
        #tableContainer table.exam-schedule-table thead th { background:#17324d!important; color:#fff!important; border-color:#000!important; font-weight:900!important; }
        #tableContainer table.exam-schedule-table th,
        #tableContainer table.exam-schedule-table td { text-align:center!important; vertical-align:middle!important; }
        #tableContainer table.exam-schedule-table tbody td.name { text-align:center!important; }
        #tableContainer table.exam-schedule-table tbody tr.specialty-group-row th { padding:2mm!important; background:#dce8f1!important; color:#17324d!important; border:1px solid #000!important; text-align:center!important; vertical-align:middle!important; font-weight:900!important; font-size:12px!important; }
        #tableContainer table.exam-schedule-table tbody tr:nth-child(even) td { background:#f3f6f9!important; }
        #tableContainer table.exam-schedule-table tbody td.name { text-align:center!important; font-weight:900!important; }
        #tableContainer table.exam-schedule-table tbody td.exam-type { color:#1c526e!important; font-weight:900!important; }
        #tableContainer table.exam-schedule-table tbody td.date { direction:ltr!important; font-variant-numeric:tabular-nums!important; }
        /* Keep every appointment cell centered in preview and print, including specialty group headings. */
        #tableContainer table.exam-schedule-table th,
        #tableContainer table.exam-schedule-table td { text-align:center!important; vertical-align:middle!important; }
        #tableContainer .year-label { border:1px solid #d3bd91!important; background:#fff7e8!important; color:#725321!important; }
        #tableContainer .report-footer { border-top:1px solid #cbd5df!important; color:#5b6875!important; }
      `,
      defaultOrientation: "landscape",
      defaultPageSize: "A4",
      defaultMarginMm: 8,
    });
    if (opened) setShowExamScheduleReport(false);
    else toast.error("تعذر فتح معاينة الكشف؛ اسمح بالنوافذ المنبثقة في المتصفح");
  };

  const printAcademicStatusReport = () => {
    const statusLabels: Record<string, string> = {
      all: "جميع الحالات الأكاديمية",
      withdrawalGroup: "الانسحاب والانقطاع ووقف القيد المؤقت",
      dismissed: "مفصول",
      graduate: "متخرج",
      active: "مستمر",
      paused: "موقوف",
      suspendedYear: "إيقاف قيد مؤقت (سنة)",
      postponed: "مؤجل",
      other: "حالات أخرى",
    };
    const classifyStatus = (value: unknown) => {
      const status = normalizeAcademicStatus(value);
      if (isOptionalWithdrawalStatus(status) || isTrainingInterruptionStatus(status) || isTemporarySuspensionStatus(status)) return "withdrawalGroup";
      if (["مفصول", "مفصوله", "مفصولين", "مفصولون", "فصل", "راسب", "راسبه"].includes(status))
        return "dismissed";
      if (
        ["متخرج", "متخرجه", "متخرجين", "متخرجون", "خريج", "خريجه", "خريجين", "خريجون"].includes(
          status,
        )
      )
        return "graduate";
      if (["موقوف", "موقوفه", "موقوفين", "موقوفون", "معتذر", "معتذره"].includes(status))
        return "paused";
      if (["مؤجل", "مؤجله"].includes(status)) return "postponed";
      if (!status || ["مستمر", "مستمره", "منتظم", "منتظمه", "على راس العمل"].includes(status))
        return "active";
      return "other";
    };
    const rows = (records || []).filter(
      (row) =>
        academicReportStatus === "all" ||
        classifyStatus(row["الحالة الأكاديمية"] ?? row["حالة أكاديمية"] ?? row["حالة المتدرب"]) ===
          academicReportStatus,
    );
    if (!rows.length) {
      toast.info(
        `لا توجد سجلات للمتدربين ضمن حالة «${statusLabels[academicReportStatus] || academicReportStatus}»`,
      );
      return;
    }
    const bodyRows = rows
      .map((row, index) => {
        const rawAcademicStatus =
          row["الحالة الأكاديمية"] ?? row["حالة أكاديمية"] ?? row["حالة المتدرب"];
        const academicStatus = canonicalAcademicStatusLabel(rawAcademicStatus) || "غير محدد";
        const normalizedStatus = normalizeAcademicStatus(academicStatus);
        const isOptionalWithdrawal = isOptionalWithdrawalStatus(normalizedStatus);
        const isTrainingInterruption = isTrainingInterruptionStatus(normalizedStatus);
        const isWithdrawn = isOptionalWithdrawal || isTrainingInterruption;
        const isGraduate = [
          "متخرج", "متخرجه", "متخرجين", "متخرجون", "خريج", "خريجه", "خريجين", "خريجون",
        ].includes(normalizedStatus);
        const isDismissed = [
          "مفصول", "مفصوله", "مفصولين", "مفصولون", "فصل", "راسب", "راسبه",
        ].includes(normalizedStatus);
        const memoButtonLabel = isOptionalWithdrawal
          ? "مذكرة انسحاب"
          : isTrainingInterruption
            ? "مذكرة انقطاع"
            : isGraduate
              ? "مذكرة تخرج"
              : isDismissed
                ? "مذكرة فصل"
                : isTemporarySuspensionStatus(normalizedStatus)
                  ? "مذكرة وقف قيد"
                  : ["موقوف", "موقوفه", "معتذر", "معتذره", "مؤجل", "مؤجله"].includes(normalizedStatus)
                    ? "مذكرة وقف/تأجيل"
                    : "مذكرة مالية";
        const batch = normalize(row[HEADERS[3]]);
        const batchKey = normalizeBatchKey(batch) || "__missing__";
        const traineeNameKey = normalizeTraineeName(row[HEADERS[2]]);
        const installmentYears = [
          {
            year: 2025,
            rows: installments2025 || [],
            months: [
              "يونيو 2024",
              "يوليو 2024",
              "أغسطس 2024",
              "مارس 2025",
              "ابريل 2025",
              "مايو 2025",
              "يونيو 2025",
              "يوليو 2025",
              "أغسطس 2025",
              "سبتمبر 2025",
              "أكتوبر 2025",
              "نوفمبر2025",
              "ديسمبر2025",
            ],
          },
          {
            year: 2026,
            rows: installments2026 || [],
            months: [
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
            ],
          },
        ];
        const matchingInstallments = installmentYears
          .flatMap(({ rows: installmentRows }) => installmentRows)
          .filter(
            (item) =>
              normalizeTraineeName(item.name) === traineeNameKey &&
              (normalizeBatchKey(item.batch) || "__missing__") === batchKey,
          );
        const paidInstallmentEntries = installmentYears.flatMap(
          ({ year, rows: installmentRows, months }) =>
            installmentRows
              .filter(
                (item) =>
                  normalizeTraineeName(item.name) === traineeNameKey &&
                  (normalizeBatchKey(item.batch) || "__missing__") === batchKey,
              )
              .flatMap((item) =>
                months.map((month, monthIndex) => ({
                  year,
                  month,
                  index: monthIndex,
                  amount: parseAmount(item.payments?.[month]),
                })),
              )
              .filter((entry) => entry.amount > 0),
        );
        const lastPaidInstallment = paidInstallmentEntries.sort(
          (a, b) => b.year - a.year || b.index - a.index,
        )[0];
        const installmentPaid = matchingInstallments.reduce(
          (sum, item) =>
            sum +
            Object.values(item.payments || {}).reduce(
              (itemSum, amount) => itemSum + parseAmount(amount),
              0,
            ),
          0,
        );
        const feeSummary = feePaymentSummaryByRow.get(row) || { registrationPaid: 0, examsPaid: 0 };
        const academicLevel = normalize(row[HEADERS[4]]) || "غير محدد";
        const levelKey = normalizeAcademicStatus(academicLevel)
          .replace(/^المستوى\s*/, "")
          .replace(/^مستوى\s*/, "");
        const levelYear = levelKey.includes("اول")
          ? 1
          : levelKey.includes("ثان")
            ? 2
            : levelKey.includes("ثال")
              ? 3
              : levelKey.includes("راب")
                ? 4
                : levelKey.includes("خامس")
                  ? 5
                  : levelKey.includes("سادس")
                    ? 6
                    : parseAmount(levelKey);
        const monthIndexes: Record<string, number> = {
          يناير: 0,
          فبراير: 1,
          مارس: 2,
          ابريل: 3,
          أبريل: 3,
          مايو: 4,
          يونيو: 5,
          يوليو: 6,
          أغسطس: 7,
          اغسطس: 7,
          سبتمبر: 8,
          أكتوبر: 9,
          اكتوبر: 9,
          نوفمبر: 10,
          ديسمبر: 11,
        };
        const startDate =
          normalize(batchStudyStartDates[batchKey]) || normalize(row["بداية الدراسة"]);
        const startDateObject = parseTrainingDate(startDate);
        const manualWithdrawalDate = normalize(row[WITHDRAWAL_DATE_HEADER]);
        const installmentWithdrawalDateObject = lastPaidInstallment
          ? (() => {
              const monthText = lastPaidInstallment.month.replace(/\s*\d{4}\s*$/, "").trim();
              const monthIndex = monthIndexes[monthText];
              const yearMatch = lastPaidInstallment.month.match(/(20\d{2})/);
              const year = yearMatch ? Number(yearMatch[1]) : lastPaidInstallment.year;
              return monthIndex === undefined ? null : new Date(year, monthIndex + 1, 0);
            })()
          : null;
        const withdrawalDateObject = manualWithdrawalDate
          ? parseTrainingDate(manualWithdrawalDate)
          : installmentWithdrawalDateObject;
        const calendarMonthDifference =
          startDateObject && withdrawalDateObject
            ? (withdrawalDateObject.getFullYear() - startDateObject.getFullYear()) * 12 +
              withdrawalDateObject.getMonth() -
              startDateObject.getMonth()
            : 0;
        const hasValidStudyDateRange = Boolean(
          startDateObject && withdrawalDateObject && calendarMonthDifference >= 0,
        );
        const shortStudyWithdrawal =
          isWithdrawn &&
          hasValidStudyDateRange &&
          isStudyPeriodUnderOneYear(startDateObject, withdrawalDateObject);
        const shortTrainingPeriod =
          hasValidStudyDateRange &&
          isStudyPeriodUnderOneMonth(startDateObject, withdrawalDateObject);
        const trainingDurationDays = hasValidStudyDateRange
          ? getTrainingDurationDays(startDateObject, withdrawalDateObject)
          : null;
        const actualStudyMonths =
          trainingDurationDays === null ? 0 : Math.floor(trainingDurationDays / 30);
        const studyYears = hasValidStudyDateRange
          ? calculateBillableStudyYears(startDateObject, withdrawalDateObject)
          : 0;
        const studyDurationLabel =
          studyYears === 1
            ? "سنة دراسية واحدة"
            : studyYears === 2
              ? "سنتان دراسيتان"
              : `${studyYears} سنوات دراسية`;
        const firstBatch = isRegistrationFeeExemptBatch(batch);
        const tuitionExempt = firstBatch || shortTrainingPeriod;
        const scheduledRegistrationDue = firstBatch ? 0 : parseAmount(row["رسوم القيد والتسجيل"]);
        const tuitionDue = tuitionExempt ? 0 : studyYears * 300000;
        const scheduledExamDue =
          parseAmount(row["إجمالي رسوم الامتحانات"]) ||
          ["رسم الكتابي الأول", "رسم الكتابي النهائي", "رسم السريري الشفوي"].reduce(
            (sum, header) => sum + parseAmount(row[header]),
            0,
          );
        const registrationDue = isWithdrawn
          ? feeSummary.registrationPaid
          : scheduledRegistrationDue;
        const examDue = shortStudyWithdrawal
          ? 0
          : isWithdrawn
            ? feeSummary.examsPaid
            : scheduledExamDue;
        const totalDue = registrationDue + tuitionDue + examDue;
        const totalPaid = installmentPaid + feeSummary.registrationPaid + feeSummary.examsPaid;
        const remaining = Math.max(0, totalDue - totalPaid);
        const withdrawalDate = manualWithdrawalDate
          ? formatTrainingDate(manualWithdrawalDate)
          : lastPaidInstallment
            ? `${lastPaidInstallment.month}${lastPaidInstallment.year === 2026 ? " 2026" : ""}`
            : "غير مسجل";
        const money = (amount: number) => amount.toLocaleString("en-US");
        const studyDuration = `${studyDurationLabel} (${actualStudyMonths} شهراً)`;
        const reportRowClass = getAcademicStatusRowClass(normalizedStatus).split(" ")[0] || "";
        return `<tr class="${reportRowClass}">
        <td class="serial">${index + 1}</td>
        <td class="name">${escapeHtml(normalize(row[HEADERS[2]]) || "—")}</td>
        <td>${escapeHtml(batch || "—")}</td>
        <td>${escapeHtml(normalize(row[HEADERS[5]]) || "—")}</td>
        <td>${escapeHtml(academicLevel)}</td>
        <td class="date">${escapeHtml(startDate ? formatTrainingDate(startDate) : "—")}</td>
        <td class="date">${escapeHtml(withdrawalDate === "غير مسجل" ? "—" : withdrawalDate)}</td>
        <td class="duration">${escapeHtml(studyDuration)}</td>
        <td class="status">${escapeHtml(academicStatus)}</td>
        <td class="amount">${money(totalDue)}</td>
        <td class="amount">${money(totalPaid)}</td>
        <td class="amount">${money(remaining)}</td>
      </tr>`;
      })
      .join("");
    const title = `كشف المتدربين حسب الحالة الأكاديمية — ${statusLabels[academicReportStatus] || academicReportStatus}`;
    const body = `${reportLetterheadHtml()}<main class="exam-report academic-status-report">
      <div class="report-kicker">إدارة شؤون المتدربين والامتحانات</div>
      <h1>كشف تفصيلي بالمتدربين حسب الحالة الأكاديمية</h1>
      <p class="report-subtitle">${escapeHtml(statusLabels[academicReportStatus] || academicReportStatus)}</p>
      <div class="report-summary"><span>الحالة الأكاديمية</span><strong>${escapeHtml(statusLabels[academicReportStatus] || academicReportStatus)}</strong><span>عدد المتدربين</span><strong>${rows.length}</strong><span>تاريخ الإصدار</span><strong>${new Date().toLocaleDateString("ar-YE")}</strong></div>
      <table class="exam-schedule-table academic-status-table"><thead><tr><th>م</th><th>اسم المتدرب</th><th>الدفعة</th><th>التخصص</th><th>المستوى</th><th>بداية الدراسة</th><th>تاريخ الحالة / آخر قسط</th><th>مدة الدراسة</th><th>الحالة الأكاديمية</th><th>إجمالي المستحق</th><th>إجمالي المسدد</th><th>المتبقي</th></tr></thead><tbody>${bodyRows}</tbody></table>
      <footer class="report-footer"><span>كشف مستخرج من قاعدة بيانات المتدربين بحسب الحالة الأكاديمية المسجلة.</span><span>تاريخ الإصدار: ${new Date().toLocaleDateString("ar-YE")}</span></footer>
      <div class="signatures"><div>مسؤول شؤون المتدربين<br/><i></i></div><div>مسؤول الامتحانات<br/><i></i></div><div>رئيس الفرع<br/><i></i></div></div>
    </main>`;
    const contentCss = `
      * { box-sizing:border-box; }
      .report-letterhead-block { margin-bottom:4mm!important; }
      .exam-report { direction:rtl; color:#172b3b; font-family:"Cairo","IBM Plex Sans Arabic",Tahoma,sans-serif; }
      .report-kicker { text-align:center; color:#8b6a34; font-weight:900; font-size:11px; letter-spacing:.3px; }
      .exam-report h1 { text-align:center; margin:2mm 0 1mm; color:#17324d; font-size:21px; font-weight:900; }
      .report-subtitle { text-align:center; margin:0 0 5mm; color:#51677a; font-size:13px; font-weight:800; }
      .report-summary { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); align-items:center; margin-bottom:4mm; padding:3mm; border:1px solid #cad4df; border-top:3px solid #b18c4e; background:#f3f6f9; text-align:center; }
      .report-summary span { color:#53677a; font-size:10px; font-weight:800; }
      .report-summary strong { color:#17324d; font-size:12px; font-weight:900; }
      .exam-schedule-table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:8px; border:1px solid #000!important; }
      .exam-schedule-table th,.exam-schedule-table td { border:1px solid #000!important; padding:1.5mm .7mm; text-align:center; vertical-align:middle; overflow-wrap:anywhere; }
      .exam-schedule-table thead th { background:#17324d!important; color:#fff!important; border-color:#000!important; font-weight:900; print-color-adjust:exact; -webkit-print-color-adjust:exact; }
      .exam-schedule-table tbody tr:nth-child(even) td { background:#f3f6f9; }
      .exam-schedule-table td.name { text-align:center!important; font-weight:900; }
      .exam-schedule-table td.serial { color:#68798a; }
      .exam-schedule-table td.date { direction:ltr; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .exam-schedule-table td.amount { direction:ltr; white-space:nowrap; font-variant-numeric:tabular-nums; font-weight:900; }
      .exam-schedule-table td.status { font-weight:900; }
       .academic-status-table td.duration { font-weight:900; white-space:nowrap; }
      .report-footer { display:flex; justify-content:space-between; gap:8mm; margin-top:4mm; padding-top:2mm; border-top:1px solid #cbd5df; color:#5b6875; font-size:9px; font-weight:700; }
      .signatures { display:grid; grid-template-columns:repeat(3,1fr); gap:10mm; margin-top:10mm; text-align:center; color:#17324d; font-size:11px; font-weight:900; }
      .signatures i { display:block; width:70%; height:9mm; margin:2mm auto 0; border-bottom:1px solid #526170; }
      .exam-schedule-table tr { break-inside:avoid; page-break-inside:avoid; }
      @media print { @page { size:A4 landscape; margin:8mm; } thead { display:table-header-group; } }
    `;
    const opened = openBrowserPrintPreview({
      title,
      tableHtml: body,
      contentCss,
      finalCss: `
        #tableContainer .exam-report { direction:rtl!important; color:#172b3b!important; }
        #tableContainer .exam-report h1 { color:#17324d!important; font-size:21px!important; text-align:center!important; }
        #tableContainer .report-kicker { color:#8b6a34!important; }
        #tableContainer .report-subtitle { color:#51677a!important; text-align:center!important; }
        #tableContainer .report-summary { display:grid!important; grid-template-columns:repeat(6,minmax(0,1fr))!important; border:1px solid #cad4df!important; border-top:3px solid #b18c4e!important; background:#f3f6f9!important; }
        #tableContainer table.academic-status-table { width:100%!important; min-width:0!important; max-width:100%!important; table-layout:fixed!important; border-collapse:collapse!important; }
        #tableContainer table.academic-status-table th,#tableContainer table.academic-status-table td { border:1px solid #000!important; padding:1.5mm .7mm!important; text-align:center!important; vertical-align:middle!important; white-space:normal!important; overflow-wrap:anywhere!important; font-size:8px!important; }
        #tableContainer table.academic-status-table thead th { background:#17324d!important; color:#fff!important; border-color:#000!important; font-weight:900!important; }
        #tableContainer table.academic-status-table tbody tr:nth-child(even) td { background:#f3f6f9!important; }
        #tableContainer table.academic-status-table tbody td.name { text-align:center!important; font-weight:900!important; }
        #tableContainer table.academic-status-table tbody td.amount { direction:ltr!important; white-space:nowrap!important; font-variant-numeric:tabular-nums!important; }
        #tableContainer .report-footer { border-top:1px solid #cbd5df!important; color:#5b6875!important; }
      `,
      defaultOrientation: "landscape",
      defaultPageSize: "A4",
      defaultMarginMm: 8,
    });
    if (opened) setShowAcademicStatusReport(false);
    else toast.error("تعذر فتح معاينة الكشف؛ اسمح بالنوافذ المنبثقة في المتصفح");
  };

  const importBusy = useRef(false);
  const importExcel = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    if (importBusy.current) {
      toast.error("هناك عملية استيراد أخرى قيد التنفيذ.");
      return;
    }
    importBusy.current = true;
    const loadingToast = toast.loading("جارٍ قراءة ملف المتدربين في الخلفية…");
    try {
      const result = await importTraineeFinancialsInWorker(file);
      if (
        !window.confirm(
          `سيتم استبدال ${records.length} صفًا بـ ${result.records.length} صفًا من ${result.sourceSheets} ورقة صالحة. هل تريد المتابعة؟`,
        )
      )
        return;
      const nextCustomColumns = [...new Set([...customColumns, ...result.customColumns])];
      setCustomColumns(nextCustomColumns);
      setRecords(result.records);
      setEditingIndex(null);
      toast.success(
        `تم استيراد ${result.records.length} سجلًا من ${result.sourceSheets} ورقة إلى بيانات المتدربين`,
      );
    } catch (error) {
      console.error("Trainee database import failed", error);
      toast.error(excelImportErrorMessage(error));
    } finally {
      toast.dismiss(loadingToast);
      importBusy.current = false;
      input.value = "";
    }
  };

  const totals = useMemo(
    () =>
      Object.fromEntries(
        [...CURRENCY_COLUMNS].map((header) => [
          header,
          records.reduce((sum, row) => sum + parseAmount(getDisplayValue(row, header)), 0),
        ]),
      ),
    [records, hafiza, batchStudyStartDates, feePaymentSummaryByTrainee],
  );

  return (
    <div
      className="mizan-trainee-financial-tab min-h-[calc(100dvh-140px)] bg-[#f4f9fd] p-2 text-slate-900 sm:p-4"
      dir="rtl"
    >
      <section className="trainee-page-header mb-3 rounded-2xl border border-[#b8d4e8] bg-gradient-to-l from-[#e8f0f8] to-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="trainee-page-icon grid h-14 w-14 place-items-center rounded-xl bg-[#2e6b8a] text-white">
              <FileSpreadsheet className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-lg font-black text-[#17324d]">بيانات المتدربين</h1>
              <p className="text-xs font-semibold text-slate-600">
                قاعدة بيانات قابلة للتحرير والاستيراد والتصدير — {records.length} سجلًا
              </p>
            </div>
          </div>

          <div className="trainee-actions-grid grid w-full grid-cols-3 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={addRow}
              className="trainee-toolbar-button flex min-h-[58px] w-full min-w-0 shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-sky-500 via-blue-600 to-blue-800 px-3 py-1 text-[10px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.45),0_3px_0_#173575,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>إضافة صف</span>
            </button>
            <button
              type="button"
              onClick={addColumn}
              className="trainee-toolbar-button flex min-h-[58px] w-full min-w-0 shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-violet-500 via-purple-600 to-purple-800 px-3 py-1 text-[10px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.45),0_3px_0_#4c1d95,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>إضافة عمود</span>
            </button>
            {hiddenColumns.length > 0 && (
              <button
                type="button"
                onClick={restoreHiddenColumns}
                className="trainee-toolbar-button flex min-h-[58px] w-full min-w-0 shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-slate-500 via-slate-600 to-slate-800 px-3 py-1 text-[10px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.35),0_3px_0_#334155,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>استعادة الأعمدة ({hiddenColumns.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}

              className="trainee-toolbar-button flex min-h-auto w-full min-w-auto shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-teal-400 via-teal-600 to-teal-800 px-3 py-1 text-[14px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.45),0_3px_0_#115e59,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
            >
              <Upload className="h-10 w-10 shrink-0" />
              <span>استيراد Excel</span>
            </button>
            <button
              type="button"
              onClick={exportExcel}
              className="trainee-toolbar-button flex min-h-[58px] w-full min-w-0 shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-emerald-400 via-emerald-600 to-emerald-800 px-3 py-1 text-[15px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.45),0_3px_0_#065f46,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
            >
              <Download className="h-10 w-10 shrink-0" />
              <span>تصدير Excel</span>
            </button>

            <button
              type="button"
              onClick={printTraineeDataTable}
              className="trainee-toolbar-button flex min-h-auto w-full min-w-auto shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-amber-400 via-orange-500 to-orange-700 px-3 py-1 text-[14px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.45),0_3px_0_#9a3412,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
            >
              <Printer className="h-11 w-11 shrink-0" />
              <span>طباعة الجدول</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAcademicReportStatus("withdrawn");
                setShowAcademicStatusReport(true);
              }}

              className="trainee-toolbar-button flex min-h-auto w-full min-w-auto shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-rose-500 via-rose-700 to-slate-900 px-3 py-1 text-[14px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.4),0_3px_0_#881337,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>كشف حسب الحالة الأكاديمية</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setExamScheduleYear(
                  availableExamYears.includes(new Date().getFullYear())
                    ? new Date().getFullYear()
                    : (availableExamYears[0] ?? new Date().getFullYear()),
                );
                setShowExamScheduleReport(true);
              }}
              className="trainee-toolbar-button flex min-h-[58px] w-full min-w-0 shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-white/70 bg-gradient-to-br from-indigo-500 via-indigo-700 to-slate-900 px-3 py-1 text-[10px] font-black leading-tight text-white shadow-[inset_0_2px_0_rgba(255,255,255,.4),0_3px_0_#312e81,0_5px_9px_rgba(15,23,42,.16)] active:translate-y-0.5"
            >
              <CalendarDays className="h-4 w-4 shrink-0" />
              <span>كشف مواعيد الامتحانات</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={importExcel}
            />
          </div>
        </div>
        <div className="trainee-search-row mt-3 flex flex-wrap items-end gap-2">
          <div className="trainee-search-box relative min-w-[220px] flex-1">
            <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="بحث في جميع بيانات المتدربين..."
              className="trainee-search-input w-full rounded-lg border border-slate-300 bg-white py-2 pe-9 ps-3 text-sm outline-none focus:border-sky-600"
            />
          </div>
          <span className="pb-2 text-xs font-bold text-slate-600">
            المعروض {visibleRows.length} من {records.length} — التصفية من رأس عمود رقم الدفعة
          </span>
        </div>
      </section>

      <section className="trainee-batch-panel mb-3 rounded-2xl border border-[#b8d4e8] bg-gradient-to-br from-white via-[#f5fbff] to-[#e3f0fa] p-3 shadow-[inset_0_1px_0_white,0_5px_15px_rgba(15,23,42,.08)] sm:p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-black text-[#17324d]">بداية الدراسة حسب الدفعة</h2>
          <span className="rounded-lg bg-[#2e6b8a] px-2 py-1 text-[10px] font-extrabold text-white">
            من 2021 فصاعداً
          </span>
        </div>
        <div className="trainee-batch-date-grid grid grid-cols-3 gap-2">
          {batchOptions.map(([key, label]) => (
            <label
              key={key}
              className="trainee-batch-date-field flex min-w-0 flex-col gap-1 rounded-xl border border-[#c4d9e8] bg-white/90 p-2 text-xs font-extrabold text-slate-700 shadow-sm"
            >
              <span>{label}</span>
              <input
                type="date"
                min="2021-01-01"
                value={batchStudyStartDates[key] || ""}
                onChange={(event) => {
                  const next = { ...batchStudyStartDates };
                  if (event.target.value) next[key] = event.target.value;
                  else delete next[key];
                  setBatchStudyStartDates(next);
                }}
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-bold text-slate-900 outline-none focus:border-sky-600"
              />
            </label>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-[#b8d4e8] bg-white/90 p-3 shadow-sm">
          <h3 className="mb-2 font-black text-[#17324d]">ملخص المتدربين حسب الدفعة</h3>
          <div className="trainee-batch-summary-grid grid grid-cols-3 gap-2">
            {batchOptions.map(([key, label], batchIndex) => {
              const batchRecords = (records || []).filter(
                (record) => normalizeBatchKey(record[HEADERS[3]]) === key,
              );
              const counts = {
                optionalWithdrawals: 0,
                interruptions: 0,
                graduates: 0,
                dismissed: 0,
                active: 0,
              };
              batchRecords.forEach((record) => {
                const status = record["الحالة الأكاديمية"];
                if (isOptionalWithdrawalStatus(status)) counts.optionalWithdrawals += 1;
                else if (isTrainingInterruptionStatus(status)) counts.interruptions += 1;
                else if (
                  ["متخرج", "متخرجه", "خريج", "خريجه"].includes(normalizeAcademicStatus(status))
                )
                  counts.graduates += 1;
                else if (
                  ["مفصول", "مفصوله", "فصل", "راسب", "راسبه"].includes(
                    normalizeAcademicStatus(status),
                  )
                )
                  counts.dismissed += 1;
                else if (
                  !normalizeAcademicStatus(status) ||
                  ["مستمر", "مستمره", "منتظم", "منتظمه", "على راس العمل"].includes(
                    normalizeAcademicStatus(status),
                  )
                )
                  counts.active += 1;
              });
              return (
                <div
                  key={key}
                  className={
                    "trainee-batch-summary-card trainee-batch-summary-card-" +
                    (batchIndex % 6) +
                    " min-w-0 rounded-xl border p-2"
                  }
                >
                  <div className="mb-2 flex min-w-0 flex-col items-center gap-1 text-center">
                    <span className="w-full break-words text-[11px] font-black leading-tight">
                      {label}
                    </span>
                    <span className="trainee-batch-summary-count rounded-lg px-2 py-1 text-[10px] font-black">
                      {batchRecords.length} متدرب
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[9px] font-extrabold leading-tight">
                    <span className="min-w-0 break-words rounded-md bg-red-100 px-1 py-1.5 text-center text-red-800">
                      انسحاب اختياري: {counts.optionalWithdrawals}
                    </span>
                    <span className="min-w-0 break-words rounded-md bg-rose-100 px-1 py-1.5 text-center text-rose-900">
                      انقطاع عن التدريب: {counts.interruptions}
                    </span>
                    <span className="min-w-0 break-words rounded-md bg-green-100 px-1 py-1.5 text-center text-green-800">
                      متخرج: {counts.graduates}
                    </span>
                    <span className="min-w-0 break-words rounded-md bg-yellow-100 px-1 py-1.5 text-center text-yellow-900">
                      مفصول: {counts.dismissed}
                    </span>
                    <span className="min-w-0 break-words rounded-md bg-emerald-100 px-1 py-1.5 text-center text-emerald-900">
                      مستمر: {counts.active}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {editingIndex !== null && (
        <section className="trainee-edit-panel mb-3 rounded-xl border border-sky-300 bg-white p-3 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-extrabold">
              تحرير بيانات الصف {normalize(draft[HEADERS[0]]) || "الجديد"}
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={saveEdit}
                className="trainee-edit-action-button flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white"
              >
                <Save className="h-4 w-4" /> حفظ التغييرات
              </button>
              <button
                type="button"
                onClick={() => setEditingIndex(null)}
                className="trainee-edit-action-button flex items-center gap-1 rounded-lg bg-slate-600 px-3 py-2 text-sm font-bold text-white"
              >
                <X className="h-4 w-4" /> إلغاء
              </button>
            </div>
          </div>

          <p className="mb-2 text-xs font-semibold leading-6 text-slate-600">
            تُحسب الرسوم الدراسية تلقائيًا بمبلغ 300,000 ريال عن كل سنة دراسة، مع إعفاء الدفعة الأولى
            من رسوم القيد والتسجيل والأقساط الدراسية. وتُحدّث حالات مراحل الامتحانات والإجماليات عند
            تعديل المستوى.
          </p>
          <div className="trainee-edit-fields-grid grid grid-cols-3 gap-2">
            {columns.map((header) => (
              <label
                key={header}
                className="trainee-edit-field flex min-w-0 flex-col gap-1 text-xs font-bold text-slate-700"
              >
                {displayColumnHeader(header)}
                {header === "الحالة الأكاديمية" ? (
                  <select
                    value={String(draft[header] ?? "")}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, [header]: event.target.value }))
                    }
                    className="min-w-0 rounded-md border border-violet-300 bg-white px-2 py-2 text-sm font-semibold text-black outline-none focus:border-violet-600"
                  >
                    {String(draft[header] ?? "").trim() &&
                      !ACADEMIC_STATUS_OPTIONS.some(
                        (option) => option.value === String(draft[header]).trim(),
                      ) && <option value={String(draft[header])}>{String(draft[header])}</option>}
                    <option value="">غير محدد</option>
                    {ACADEMIC_STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : EXAM_RESULT_HEADER_SET.has(header) ? (
                  <select
                    value={String(draft[header] ?? "")}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, [header]: event.target.value }))
                    }
                    className="min-w-0 rounded-md border border-slate-300 bg-white px-2 py-2 text-sm font-semibold text-black outline-none focus:border-sky-600"
                  >
                    <option value="">غير محدد</option>
                    <option value="ناجح">ناجح</option>
                    <option value="راسب">راسب</option>
                    <option value="غايب">غايب</option>
                    <option value="رافض">رافض</option>
                    <option value="تأجيل">تأجيل</option>
                  </select>
                ) : (
                  <input
                    value={String(draft[header] ?? "")}
                    type={
                      EXAM_DATE_HEADER_SET.has(header) || header === WITHDRAWAL_DATE_HEADER
                        ? "date"
                        : header === STUDY_YEARS_HEADER
                          ? "number"
                          : "text"
                    }
                    min={header === STUDY_YEARS_HEADER ? 1 : undefined}
                    step={header === STUDY_YEARS_HEADER ? 1 : undefined}
                    onChange={(event) =>
                      setDraft((current) =>
                        EXAM_DATE_HEADER_SET.has(header) || header === WITHDRAWAL_DATE_HEADER
                          ? { ...current, [header]: event.target.value }
                          : recalculateTraineeFinancialRecord({
                              ...current,
                              [header]:
                                (CURRENCY_COLUMNS.has(header) || header === STUDY_YEARS_HEADER) &&
                                event.target.value !== "" &&
                                Number.isFinite(Number(event.target.value.replace(/[,٬\s]/g, "")))
                                  ? Number(event.target.value.replace(/[,٬\s]/g, ""))
                                  : event.target.value,
                            }),
                      )
                    }
                    className="min-w-0 rounded-md border border-slate-300 px-2 py-2 text-sm font-semibold text-black outline-none focus:border-sky-600"
                  />
                )}
              </label>
            ))}
          </div>
        </section>
      )}

      <div
        className="trainee-data-table-wrap overflow-auto rounded-xl border border-slate-400 bg-white shadow-sm"
        style={{ maxHeight: "calc(100dvh - 205px)" }}
      >
        <table
          className="trainee-data-table w-max min-w-full table-fixed border-collapse text-center text-sm text-black"
          dir="rtl"
          style={
            {
              width: "max-content",
              minWidth: "100%",
              tableLayout: "fixed",
              "--trainee-serial-column-width": `${serialColumnWidth}px`,
            } as React.CSSProperties
          }
        >
          <colgroup>
            {tableColumns.map((header) => (
              <col
                key={header}
                className={
                  header === HEADERS[0]
                    ? "trainee-serial-column"
                    : header === HEADERS[2]
                      ? "trainee-name-column"
                      : undefined
                }
                style={{ width: getTraineeColumnWidth(header, serialColumnWidth) }}
              />
            ))}
            <col style={{ width: TRAINEE_ACTIONS_COLUMN_WIDTH }} />
          </colgroup>
          <thead className="sticky top-0 z-10 text-white">
            <tr className="trainee-data-group-header-row">
              {visibleMetaHeaders.map((header) => (
                <th
                  key={header}
                  rowSpan={2}
                  className={`table-header-cell min-w-[100px] max-w-[240px] border border-slate-500 px-2 py-2 text-[15px] font-black leading-6 text-white ${header === HEADERS[0] ? "trainee-serial-header" : ""} ${header === HEADERS[2] ? "trainee-name-header" : ""} ${header === HEADERS[3] ? "trainee-batch-header" : ""} ${displayColumnHeader(header).length > 18 ? "table-header-cell-long" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort((current) =>
                        current?.key === header
                          ? { key: header, desc: !current.desc }
                          : { key: header, desc: false },
                      )
                    }
                    className="trainee-header-sort-button whitespace-normal break-words"
                  >
                    {displayColumnHeader(header)}
                    {sort?.key === header ? (sort.desc ? " ↓" : " ↑") : " ↕"}
                  </button>
                  {header === HEADERS[3] && (
                    <select
                      aria-label="تصفية جدول بيانات المتدربين حسب رقم الدفعة"
                      title="اختر دفعة لعرض متدربيها فقط في الجدول والطباعة وملف PDF"
                      value={selectedBatch}
                      onChange={(event) => setSelectedBatch(event.target.value)}
                      className="trainee-batch-filter-control mt-1 block w-full min-w-0 max-w-full rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs font-bold text-slate-900"
                    >
                      <option value="all">كل الدفعات</option>
                      {batchFilterOptions.map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    title={`إزالة العمود ${header} من الجدول`}
                    onClick={() => hideColumn(header)}
                    className={`trainee-column-remove-button mr-1 rounded bg-rose-100 px-1 text-rose-800 ${header === HEADERS[2] ? "trainee-name-header-remove-button" : ""}`}
                  >
                    ×
                  </button>
                </th>
              ))}
              {visibleFeeGroups.map((group) => (
                <th
                  key={group.title}
                  colSpan={group.columns.length}
                  className={`table-header-cell fee-category-group ${group.className} fee-group-start border border-slate-500 px-2 py-2 text-[14px] font-black leading-5 text-white`}
                >
                  {group.title}
                </th>
              ))}
              {visibleSummaryHeaders.length > 0 && (
                <th
                  colSpan={visibleSummaryHeaders.length}
                  className="table-header-cell fee-category-group fee-group-summary fee-group-start border border-slate-500 px-2 py-2 text-[14px] font-black leading-5 text-white"
                >
                  ملخص السداد والإجماليات
                </th>
              )}
              {visibleCustomColumns.length > 0 && (
                <th
                  colSpan={visibleCustomColumns.length}
                  className="table-header-cell fee-category-group fee-group-custom fee-group-start border border-slate-500 px-2 py-2 text-[14px] font-black leading-5 text-white"
                >
                  حقول إضافية
                </th>
              )}
              <th
                rowSpan={2}
                className="trainee-actions-header table-header-cell min-w-[100px] max-w-[220px] border border-slate-500 bg-[#126c8e] px-2 py-2 text-[15px] font-black leading-6 text-white"
              >
                إجراءات
              </th>
            </tr>
            <tr className="trainee-data-subheader-row">
              {visibleFeeGroups
                .flatMap((group) =>
                  group.columns.map((column, index) => ({
                    ...column,
                    groupClassName: group.className,
                    groupStart: index === 0,
                  })),
                )
                .map((column) => (
                  <th
                    key={column.header}
                    className={`table-header-cell fee-subcolumn ${column.groupClassName}-sub ${column.groupStart ? "fee-group-start" : ""} min-w-[92px] max-w-[170px] border border-slate-400 px-2 py-2 text-[12px] font-extrabold text-slate-900 ${column.label.length > 18 ? "table-header-cell-long" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort((current) =>
                          current?.key === column.header
                            ? { key: column.header, desc: !current.desc }
                            : { key: column.header, desc: false },
                        )
                      }
                      className="trainee-header-sort-button whitespace-normal break-words"
                    >
                      {column.label}
                      {sort?.key === column.header ? (sort.desc ? " ↓" : " ↑") : " ↕"}
                    </button>
                    <button
                      type="button"
                      title={`إزالة العمود ${column.header} من الجدول`}
                      onClick={() => hideColumn(column.header)}
                      className="trainee-column-remove-button mr-1 rounded bg-rose-100 px-1 text-rose-800"
                    >
                      ×
                    </button>
                  </th>
                ))}
              {visibleSummaryHeaders.map((header, index) => (
                <th
                  key={header}
                  className={`table-header-cell fee-subcolumn fee-group-summary-sub ${index === 0 ? "fee-group-start" : ""} min-w-[100px] max-w-[190px] border border-slate-400 px-2 py-2 text-[12px] font-extrabold text-slate-900 ${displayColumnHeader(header).length > 18 ? "table-header-cell-long" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort((current) =>
                        current?.key === header
                          ? { key: header, desc: !current.desc }
                          : { key: header, desc: false },
                      )
                    }
                    className="trainee-header-sort-button whitespace-normal break-words"
                  >
                    {displayColumnHeader(header)}
                    {sort?.key === header ? (sort.desc ? " ↓" : " ↑") : " ↕"}
                  </button>
                  <button
                    type="button"
                    title={`إزالة العمود ${header} من الجدول`}
                    onClick={() => hideColumn(header)}
                    className="trainee-column-remove-button mr-1 rounded bg-rose-100 px-1 text-rose-800"
                  >
                    ×
                  </button>
                </th>
              ))}
              {visibleCustomColumns.map((header, index) => (
                <th
                  key={header}
                  className={`table-header-cell fee-subcolumn fee-group-custom-sub ${index === 0 ? "fee-group-start" : ""} min-w-[100px] max-w-[190px] border border-slate-400 px-2 py-2 text-[12px] font-extrabold text-slate-900 ${header.length > 18 ? "table-header-cell-long" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort((current) =>
                        current?.key === header
                          ? { key: header, desc: !current.desc }
                          : { key: header, desc: false },
                      )
                    }
                    className="trainee-header-sort-button whitespace-normal break-words"
                  >
                    {header}
                    {sort?.key === header ? (sort.desc ? " ↓" : " ↑") : " ↕"}
                  </button>
                  <button
                    type="button"
                    title={`حذف العمود ${header}`}
                    onClick={() => hideColumn(header)}
                    className="mr-1 rounded bg-rose-100 px-1 text-rose-800"
                  >
                    ×
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map(({ row, index }) => (
              <tr
                key={`${index}-${String(row[HEADERS[2]] ?? "")}`}
                className={
                  getAcademicStatusRowClass(row["الحالة الأكاديمية"]) ||
                  (index % 2 ? "bg-slate-50" : "bg-white")
                }
              >
                {tableColumns.map((header) => {
                  const group = getFeeGroupForColumn(header);
                  const groupClass = group
                    ? group.className
                    : visibleSummaryHeaders.includes(header)
                      ? "fee-group-summary"
                      : visibleCustomColumns.includes(header)
                        ? "fee-group-custom"
                        : "";
                  const groupStart =
                    isFirstColumnInFeeGroup(header) ||
                    visibleSummaryHeaders[0] === header ||
                    visibleCustomColumns[0] === header;
                  return (
                    <td
                      key={header}
                      className={`max-w-[280px] border border-slate-300 px-2 py-1.5 text-[14px] font-bold leading-6 text-black ${header === HEADERS[0] ? "trainee-serial-cell" : ""} ${header === HEADERS[2] ? "trainee-name-cell text-center font-semibold text-black bg-sky-50/70 !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap [overflow-wrap:normal]" : "whitespace-normal [overflow-wrap:normal] [word-break:normal]"} ${EXAM_RESULT_HEADER_SET.has(header) || EXAM_DATE_HEADER_SET.has(header) || header === WITHDRAWAL_DATE_HEADER ? "trainee-exam-cell" : ""} ${header === WITHDRAWAL_DATE_HEADER ? "trainee-withdrawal-date-cell" : ""} ${groupClass}-cell ${groupStart ? "fee-group-start" : ""}`}
                    >
                      {header === "الحالة الأكاديمية" ? (
                        (() => {
                          const currentStatus = canonicalAcademicStatusLabel(row[header]);
                          const isKnownStatus = ACADEMIC_STATUS_OPTIONS.some(
                            (option) => option.value === currentStatus,
                          );
                          return (
                            <select
                              aria-label={`الحالة الأكاديمية للمتدرب ${normalize(row[HEADERS[2]])}`}
                              title="اختر الحالة الأكاديمية لهذا المتدرب؛ يتغير لون الصف تلقائياً بحسب الحالة"
                              value={currentStatus}
                              onChange={(event) =>
                                updateExamField(index, header, event.target.value)
                              }
                              className="min-w-[142px] max-w-[190px] rounded-md border border-slate-400 bg-white/70 px-2 py-1 text-xs font-black text-slate-900 shadow-sm outline-none focus:border-violet-600 focus:ring-1 focus:ring-violet-300 sm:text-sm"
                            >
                              {currentStatus && !isKnownStatus && (
                                <option value={currentStatus}>{currentStatus}</option>
                              )}
                              <option value="">غير محدد</option>
                              {ACADEMIC_STATUS_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          );
                        })()
                      ) : EXAM_RESULT_HEADER_SET.has(header) ? (
                        <select
                          aria-label={`${displayColumnHeader(header)} للمتدرب ${normalize(row[HEADERS[2]])}`}
                          value={String(row[header] ?? "")}
                          onChange={(event) => updateExamField(index, header, event.target.value)}
                          className={`min-w-[92px] rounded-md border px-2 py-1 text-sm font-black ${row[header] === "ناجح" ? "border-emerald-400 bg-emerald-50 text-emerald-800" : normalize(row[header]) === "لم يختبر" ? "border-slate-400 bg-slate-100 text-slate-700" : requiresExamRetake(row[header]) ? "border-rose-400 bg-rose-50 text-rose-800" : "border-slate-300 bg-white text-slate-800"}`}
                        >
                          <option value="">غير محدد</option>
                          <option value="ناجح">ناجح</option>
                          <option value="راسب">راسب</option>
                          <option value="غايب">غايب</option>
                          <option value="رافض">رافض</option>
                          <option value="تأجيل">تأجيل</option>
                          <option value="لم يختبر">لم يختبر</option>
                        </select>
                      ) : EXAM_RESULT_COLUMNS.some((column) => column.actualDate === header) ? (
                        <input
                          type="date"
                          aria-label={`تاريخ الامتحان الفعلي لـ ${normalize(row[HEADERS[2]])}`}
                          value={String(row[header] ?? "")}
                          onChange={(event) => updateExamField(index, header, event.target.value)}
                          className="block w-full min-w-0 max-w-full rounded-md border border-slate-300 bg-white px-1 py-1 text-xs font-bold text-slate-800"
                        />
                      ) : EXAM_RESULT_COLUMNS.some((column) => column.retake === header) ? (
                        (() => {
                          const exam = EXAM_RESULT_COLUMNS.find(
                            (column) => column.retake === header,
                          )!;
                          const needsRetake = requiresExamRetake(row[exam.result]);
                          const savedDate = String(row[header] ?? "");
                          const suggestedDate = calculateRetakeDate(row[exam.actualDate]);
                          const inputDate = savedDate || suggestedDate;
                          return (
                            <div className="trainee-retake-control-stack mx-auto flex min-w-0 max-w-full flex-col items-center gap-1 whitespace-normal">
                              <input
                                type="date"
                                aria-label={`موعد إعادة ${exam.exam} للمتدرب ${normalize(row[HEADERS[2]])}`}
                                title={
                                  needsRetake
                                    ? "أدخل أو عدّل تاريخ الإعادة؛ يُقترح بعد سنة من تاريخ الامتحان"
                                    : "اختر حالة تستلزم الإعادة لتفعيل هذا الحقل"
                                }
                                value={inputDate}
                                disabled={!needsRetake}
                                onChange={(event) =>
                                  updateExamField(index, header, event.target.value)
                                }
                                className={`block w-full min-w-0 max-w-full rounded-md border px-1 py-1 text-xs font-bold ${needsRetake ? "border-amber-400 bg-amber-50 text-slate-900" : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"}`}
                              />
                              <span
                                className={`trainee-retake-note max-w-full text-center text-[10px] font-extrabold leading-4 ${needsRetake ? "text-rose-700" : "text-slate-500"}`}
                              >
                                {needsRetake
                                  ? inputDate
                                    ? "تستحق رسوم الامتحان مجددًا"
                                    : "أدخل تاريخ الامتحان الفعلي أو موعد الإعادة"
                                  : "تُفعّل عند اختيار راسب أو غايب أو رافض أو تأجيل"}
                              </span>
                            </div>
                          );
                        })()
                      ) : header === WITHDRAWAL_DATE_HEADER ? (
                        <div className="trainee-withdrawal-date-control flex min-w-0 items-center gap-1">
                          <input
                            type="date"
                            aria-label={`تاريخ الحالة الأكاديمية للمتدرب ${normalize(row[HEADERS[2]])}`}
                            title="أدخل تاريخ الحالة الأكاديمية؛ وعند مسحه يعود الاحتساب إلى آخر قسط مسدد"
                            value={String(row[header] ?? "")}
                            onChange={(event) => updateExamField(index, header, event.target.value)}
                            className="trainee-withdrawal-date-input min-w-0 rounded-md border border-slate-300 bg-white px-1 py-1 text-xs font-bold text-slate-800"
                          />
                          <button
                            type="button"
                            title="مسح تاريخ الحالة والعودة إلى تاريخ آخر قسط مسدد"
                            aria-label={`مسح تاريخ الحالة للمتدرب ${normalize(row[HEADERS[2]])}`}
                            disabled={!String(row[header] ?? "").trim()}
                            onClick={() => updateExamField(index, header, "")}
                            className="trainee-withdrawal-date-clear grid h-7 w-6 shrink-0 place-items-center rounded border border-rose-200 bg-rose-50 text-sm font-black text-rose-700 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            ×
                          </button>
                        </div>
                      ) : header === HEADERS[2] ? (
                        <span className="trainee-name-content">
                          <span>{formatValue(getDisplayValue(row, header), header)}</span>
                          {(() => {
                            const audit = nameAuditByName.get(normalize(row[HEADERS[2]]));
                            if (!audit || audit.status === "exact") return null;
                            const badgeText =
                              audit.status === "missing"
                                ? "غير موجود"
                                : audit.status === "spacing"
                                  ? "مسافات"
                                  : audit.status === "typo"
                                    ? "اختلاف حرف"
                                    : "اختلاف كتابة";
                            const detail =
                              audit.status === "missing"
                                ? "لا يوجد اسم مطابق لهذا المتدرب في حوافظ التوريد."
                                : `الاسم يحتاج مراجعة. الاسم الأقرب المسجل في الحوافظ: ${audit.candidate}`;
                            return (
                              <span
                                className={`trainee-name-audit-badge inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-black leading-4 ${audit.status === "missing" ? "border-rose-300 bg-rose-100 text-rose-800" : "border-amber-300 bg-amber-100 text-amber-900"}`}
                                title={detail}
                                aria-label={detail}
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                {badgeText}
                              </span>
                            );
                          })()}
                        </span>
                      ) : header === HEADERS[3] || header === HEADERS[5] ? (
                        <span className="trainee-name-content">
                          <span>{formatValue(getDisplayValue(row, header), header)}</span>
                          {(() => {
                            const audit = hafizaFieldAuditByName.get(normalize(row[HEADERS[2]]));
                            const fieldAudit =
                              header === HEADERS[3] ? audit?.batch : audit?.specialty;
                            if (!fieldAudit) return null;
                            const fieldLabel = header === HEADERS[3] ? "الدفعة" : "التخصص";
                            const badgeText =
                              fieldAudit.status === "missing"
                                ? `${fieldLabel} غير مسجل`
                                : `اختلاف ${fieldLabel}`;
                            const detail =
                              fieldAudit.status === "missing"
                                ? `قيمة ${fieldLabel} غير مسجلة هنا، بينما تظهر في حوافظ التوريد: ${fieldAudit.candidates.join("، ")}`
                                : `قيمة ${fieldLabel} لا تطابق المسجل في حوافظ التوريد. القيم الموجودة هناك: ${fieldAudit.candidates.join("، ")}`;
                            return (
                              <span
                                className="trainee-name-audit-badge inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-black leading-4 text-amber-900"
                                title={detail}
                                aria-label={detail}
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                {badgeText}
                              </span>
                            );
                          })()}
                        </span>
                      ) : (
                        formatValue(getDisplayValue(row, header), header)
                      )}
                    </td>
                  );
                })}
                <td className="trainee-actions-cell border border-slate-300 bg-white px-1 py-1 text-black">
                  <button
                    type="button"
                    title="تحرير الصف"
                    onClick={() => startEdit(index)}
                    className="mx-0.5 rounded bg-amber-100 p-1.5 text-amber-900"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="حذف الصف"
                    onClick={() => deleteRow(index)}
                    className="mx-0.5 rounded bg-rose-100 p-1.5 text-rose-800"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="إصدار سند قبض مؤقت للمتدرب"
                    onClick={() => openTemporaryReceipt(row)}
                    className="mx-0.5 inline-flex items-center gap-1 rounded bg-sky-700 px-2 py-1.5 font-extrabold !text-white"
                  >
                    <Receipt className="h-4 w-4" /> سند قبض
                  </button>
                  <button
                    type="button"
                    title="طباعة إقرار وتفويض بالخصم من المرتب"
                    onClick={() => printFinancialAuthorization(row)}
                    className="mx-0.5 inline-flex items-center gap-1 rounded bg-[#17324d] px-2 py-1.5 font-extrabold !text-white"
                  >
                    <Printer className="h-4 w-4" /> تفويض مالي
                  </button>
                  <button
                    type="button"
                    title="طباعة المذكرة المالية وفق نوع الحالة الأكاديمية"
                    onClick={() => printAcademicFinancialMemo(row)}
                    className="mx-0.5 inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1.5 font-extrabold !text-white"
                  >
                    <FileText className="h-4 w-4" /> {getTraineeMemoButtonLabel(row)}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-[#e2eef5] font-extrabold text-black">
            <tr>
              <td
                colSpan={
                  visibleFeeGroups[0]?.columns[0]?.header
                    ? tableColumns.indexOf(visibleFeeGroups[0].columns[0].header)
                    : visibleSummaryHeaders[0] || visibleCustomColumns[0]
                      ? tableColumns.indexOf(visibleSummaryHeaders[0] || visibleCustomColumns[0])
                      : tableColumns.length
                }
                className="border border-slate-500 px-2 py-2 text-center text-[14px] font-black text-black"
              >
                الإجمالي العام ({records.length} متدربًا)
              </td>
              {tableColumns
                .slice(
                  visibleFeeGroups[0]?.columns[0]?.header
                    ? tableColumns.indexOf(visibleFeeGroups[0].columns[0].header)
                    : visibleSummaryHeaders[0] || visibleCustomColumns[0]
                      ? tableColumns.indexOf(visibleSummaryHeaders[0] || visibleCustomColumns[0])
                      : tableColumns.length,
                )
                .map((header) => (
                  <td
                    key={header}
                    className="max-w-[280px] border border-slate-500 px-2 py-2 text-[14px] font-black text-black [overflow-wrap:anywhere]"
                  >
                    {totals[header] !== undefined
                      ? Number(totals[header]).toLocaleString("en-US")
                      : ""}
                  </td>
                ))}
              <td className="border border-slate-500" />
            </tr>
          </tfoot>
        </table>
        {!visibleRows.length && (
          <p className="p-8 text-center font-bold text-slate-500">لا توجد صفوف مطابقة للبحث.</p>
        )}
      </div>
      {receiptTrainee && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/65 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="إعداد سند قبض مؤقت"
        >
          <section className="max-h-[94dvh] w-full max-w-2xl overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-2xl">
            <header className="flex items-center justify-between gap-3 bg-gradient-to-l from-[#17324d] to-[#315c78] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <Receipt className="h-6 w-6" />
                <div>
                  <h2 className="font-black">إعداد سند قبض مؤقت</h2>
                  <p className="text-xs font-bold text-white/80">
                    {normalize(receiptTrainee[HEADERS[2]])}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptTrainee(null)}
                aria-label="إغلاق"
                className="rounded-lg bg-white/15 p-2"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="max-h-[calc(94dvh-68px)] space-y-4 overflow-y-auto p-4" dir="rtl">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-sm font-black text-slate-700">
                  رقم السند / التسلسل
                  <div className="mt-1 flex items-center gap-2">
                    <span className="whitespace-nowrap rounded-lg bg-slate-100 px-2 py-3 text-xs font-black text-slate-700">
                      ص / ص / {receiptDate.slice(0, 4) || new Date().getFullYear()} /
                    </span>
                    <input
                      value={receiptSerial}
                      onChange={(event) => setReceiptSerial(event.target.value)}
                      placeholder="رقم السند"
                      className="min-w-0 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base font-bold text-slate-900"
                    />
                  </div>
                </label>
                <label className="block text-sm font-black text-slate-700">
                  تاريخ السند
                  <input
                    type="date"
                    value={receiptDate}
                    onChange={(event) => setReceiptDate(event.target.value)}
                    className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-bold text-slate-900"
                  />
                </label>
                <label className="block text-sm font-black text-slate-700 sm:col-span-2">
                  نوع الرسم المستلم
                  <select
                    value={receiptFeeKey}
                    onChange={(event) => {
                      const option = receiptFeeOptions.find(
                        (item) => item.key === event.target.value,
                      );
                      setReceiptFeeKey(event.target.value);
                      if (option) setReceiptAmount(String(option.amount));
                    }}
                    className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-bold text-slate-900"
                  >
                    {receiptFeeOptions.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label} — {option.amount.toLocaleString("en-US")} ريال
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-black text-slate-700 sm:col-span-2">
                  مبلغ السند (ريال يمني)
                  <input
                    type="number"
                    min="1"
                    max={receiptFeeOptions.find((item) => item.key === receiptFeeKey)?.amount}
                    step="1"
                    value={receiptAmount}
                    onChange={(event) => setReceiptAmount(event.target.value)}
                    className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base font-black text-slate-900"
                  />
                  <span className="mt-1 block text-xs font-bold text-slate-500">
                    القيمة الافتراضية هي كامل الرسم المحدد من جدول المتدرب، ويمكن تعديلها عند استلام
                    جزء من المبلغ.
                  </span>
                </label>
              </div>
              <div className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm font-bold text-sky-950">
                <p>اسم المتدرب: {normalize(receiptTrainee[HEADERS[2]])}</p>
                <p>
                  الدفعة: {normalize(receiptTrainee[HEADERS[3]]) || "غير محدد"} — التخصص:{" "}
                  {normalize(receiptTrainee[HEADERS[5]]) || "غير محدد"}
                </p>
                <p>المستوى: {normalize(receiptTrainee[HEADERS[4]]) || "غير محدد"}</p>
                <p className="mt-2 border-t border-sky-200 pt-2">
                  المبلغ كتابةً:{" "}
                  {receiptAmount && parseAmount(receiptAmount) > 0
                    ? amountInArabicWords(parseAmount(receiptAmount))
                    : "—"}
                </p>
              </div>
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-bold leading-6 text-amber-900">
                هذا سند قبض مؤقت للأمانات، ولا يُعد سند توريد نهائياً، ولا يثبت إبراء ذمة المتدرب إلا
                بعد التوريد للبنك المركزي واستبداله بسند التوريد الرسمي المعتمد.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReceiptTrainee(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-extrabold text-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={printTemporaryReceipt}
                  disabled={
                    !receiptFeeKey ||
                    parseAmount(receiptAmount) <= 0 ||
                    parseAmount(receiptAmount) >
                      (receiptFeeOptions.find((item) => item.key === receiptFeeKey)?.amount || 0)
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-[#17324d] px-4 py-2 text-sm font-extrabold text-white shadow disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" /> معاينة وطباعة السند
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
      {showExamScheduleReport && (
        <div
          className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-950/60 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="كشف مواعيد الامتحانات"
        >
          <section className="w-full max-w-auto overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-2xl">
            <header className="flex items-center justify-between bg-gradient-to-l from-[#17324d] to-[#315c78] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-8 w-8" />
                <div>
                  <h2 className="font-black">كشف مواعيد الامتحانات</h2>
                  <p className="text-xs font-bold text-white/80">
                    اختر السنة لفرز المواعيد وطباعتها أو حفظها PDF
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExamScheduleReport(false)}
                aria-label="إغلاق"
                className="rounded-lg bg-white/15 p-2"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="space-y-4 p-4">
              <label className="block text-sm font-black text-slate-700">
                السنة الامتحانية
                <select
                  value={examScheduleYear}
                  onChange={(event) => setExamScheduleYear(Number(event.target.value))}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-bold text-slate-900 outline-none focus:border-indigo-600"
                >
                  {availableExamYears.map((year) => (
                    <option key={year} value={year}>
                      {year}م — {examYearLabel(year)}
                    </option>
                  ))}
                  {!availableExamYears.length && (
                    <option value={examScheduleYear}>
                      {examScheduleYear}م — لا توجد مواعيد مسجلة
                    </option>
                  )}
                </select>
              </label>
              <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-sm font-bold text-indigo-950">
                {examScheduleRows.filter((row) => row.year === examScheduleYear).length
                  ? `سيشمل الكشف ${examScheduleRows.filter((row) => row.year === examScheduleYear).length} موعدًا امتحانيًا لـ ${new Set(examScheduleRows.filter((row) => row.year === examScheduleYear).map((row) => row.trainee)).size} متدربًا.`
                  : `لا توجد مواعيد امتحانات مسجلة لعام ${examScheduleYear}.`}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowExamScheduleReport(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-extrabold text-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={!examScheduleRows.some((row) => row.year === examScheduleYear)}
                  onClick={printExamScheduleReport}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#17324d] px-4 py-2 text-sm font-extrabold text-white shadow disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" /> معاينة / حفظ PDF
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {showAcademicStatusReport && (
        <div
          className="fixed inset-0 z-[126] flex items-center justify-center bg-slate-950/60 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="كشف المتدربين حسب الحالة الأكاديمية"
        >
          <section className="w-full max-w-lg overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl">
            <header className="flex items-center justify-between bg-gradient-to-l from-[#17324d] to-[#315c78] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <FileText className="h-8 w-8" />
                <div>
                  <h2 className="font-black">كشف المتدربين حسب الحالة الأكاديمية</h2>
                  <p className="text-xl font-bold text-white/80">
                    اختر الحالة لإعداد كشف تفصيلي ومعاينته أو حفظه PDF
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAcademicStatusReport(false)}
                aria-label="إغلاق"
                className="rounded-lg bg-white/15 p-2"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="space-y-4 p-4">
              <label className="block text-sm font-black text-slate-700">
                الحالة الأكاديمية
                <select
                  value={academicReportStatus}
                  onChange={(event) => setAcademicReportStatus(event.target.value)}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-bold text-slate-900 outline-none focus:border-rose-600"
                >
                  <option value="all">جميع الحالات الأكاديمية</option>
                  <option value="withdrawalGroup">الانسحاب والانقطاع ووقف القيد المؤقت</option>
                  <option value="dismissed">مفصول</option>
                  <option value="graduate">متخرج</option>
                  <option value="active">مستمر</option>
                  <option value="paused">موقوف</option>
                  <option value="postponed">مؤجل</option>
                  <option value="other">حالات أخرى</option>
                </select>
              </label>
              <div className="rounded-xl border border-rose-100 bg-rose-50 p-3 text-sm font-bold text-rose-950">
                سيتم تضمين{" "}
                {
                  records.filter((row) => {
                    const status = normalizeAcademicStatus(
                      row["الحالة الأكاديمية"] ?? row["حالة أكاديمية"] ?? row["حالة المتدرب"],
                    );
                    const category = isOptionalWithdrawalStatus(status) || isTrainingInterruptionStatus(status) || isTemporarySuspensionStatus(status)
                       ? "withdrawalGroup"
                        : [
                              "مفصول",
                              "مفصوله",
                              "مفصولين",
                              "مفصولون",
                              "فصل",
                              "راسب",
                              "راسبه",
                            ].includes(status)
                          ? "dismissed"
                          : [
                                "متخرج",
                                "متخرجه",
                                "متخرجين",
                                "متخرجون",
                                "خريج",
                                "خريجه",
                                "خريجين",
                                "خريجون",
                              ].includes(status)
                            ? "graduate"
                            : [
                                    "موقوف",
                                    "موقوفه",
                                    "موقوفين",
                                    "موقوفون",
                                    "معتذر",
                                    "معتذره",
                                  ].includes(status)
                                ? "paused"
                                : ["مؤجل", "مؤجله"].includes(status)
                                  ? "postponed"
                                  : !status ||
                                      [
                                        "مستمر",
                                        "مستمره",
                                        "منتظم",
                                        "منتظمه",
                                        "على راس العمل",
                                      ].includes(status)
                                    ? "active"
                                    : "other";
                    return academicReportStatus === "all" || category === academicReportStatus;
                  }).length
                }{" "}
                متدربًا في الكشف.
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAcademicStatusReport(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-extrabold text-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={printAcademicStatusReport}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#17324d] px-4 py-2 text-sm font-extrabold text-white shadow"
                >
                  <Printer className="h-4 w-4" /> معاينة / حفظ PDF
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
      {cardTrainee !== null && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-2 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="بطاقة حساب المتدرب"
        >
          <section className="max-h-[92dvh] w-full max-w-5xl overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-2xl">
            <header className="flex items-center justify-between gap-3 bg-[#176db1] px-4 py-3 text-white">
              <div>
                <h2 className="text-lg font-black">بطاقة حساب متدرب</h2>
                <p className="text-sm font-bold">{String(cardTrainee[HEADERS[2]] ?? "")}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={printTraineeAccountCard}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-sm font-extrabold text-[#176db1]"
                >
                  <Printer className="h-4 w-4" /> طباعة كشف البطاقة
                </button>
                <button
                  type="button"
                  onClick={() => setCardTrainee(null)}
                  aria-label="إغلاق"
                  className="rounded-lg bg-white/15 p-2"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </header>
            <div className="max-h-[calc(92dvh-90px)] overflow-auto p-3">
              <p className="mb-2 text-xs font-bold text-slate-600">
                تُعرض حركات رسوم القيد والتسجيل والامتحانات/الاختبارات فقط إذا توفر رقم الحافظة ورقم
                الإشعار ومبلغ توريد موجب.
              </p>
              <div className="overflow-auto rounded-lg border border-slate-300">
                <table className="w-full border-collapse text-center text-xs" dir="rtl">
                  <thead className="sticky top-0 bg-[#126c8e] text-white">
                    <tr>
                      {[
                        "نوع الرسم",
                        "التاريخ",
                        "رقم الحافظة",
                        "رقم الإشعار",
                        "البيان",
                        "مبلغ التوريد",
                      ].map((header) => (
                        <th
                          key={header}
                          className="whitespace-nowrap border border-slate-400 px-0 py-2"
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {accountCardRows.map((item, index) => {
                      const description = String(item.description || "");
                      const category = isRegistrationFeeDescription(description)
                        ? "رسوم القيد والتسجيل"
                        : "رسوم الامتحانات/الاختبارات";
                      const amount = parseAmount(item.notifyAmount);
                      return (
                        <tr
                          key={`${item.id}-${index}`}
                          className={index % 2 ? "bg-slate-50" : "bg-white"}
                        >
                          <td className="whitespace-nowrap border border-slate-300 px-0 py-2">
                            {category}
                          </td>
                          <td className="whitespace-nowrap border border-slate-300 px-0 py-2">
                            {item.notifyDate || item.date || "—"}
                          </td>
                          <td className="whitespace-nowrap border border-slate-300 px-0 py-2">
                            {item.hafizaNo}
                          </td>
                          <td className="whitespace-nowrap border border-slate-300 px-0 py-2">
                            {item.notifyNo}
                          </td>
                          <td className="whitespace-nowrap border border-slate-300 px-0 py-2">
                            {description}
                          </td>
                          <td className="whitespace-nowrap border border-slate-300 px-0 py-2 font-bold">
                            {amount.toLocaleString("en-US")}
                          </td>
                        </tr>
                      );
                    })}
                    {!accountCardRows.length && (
                      <tr>
                        <td colSpan={6} className="p-8 text-center font-bold text-slate-500">
                          لا توجد حركات مطابقة ببيانات الحوافظ المتاحة.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {accountCardRows.length > 0 && (
                    <tfoot className="bg-[#e2eef5] font-black">
                      <tr>
                        <td colSpan={5} className="border border-slate-400 px-2 py-2 text-right">
                          إجمالي المبالغ المسددة
                        </td>
                        <td className="whitespace-nowrap border border-slate-400 px-0 py-2">
                          {accountCardRows
                            .reduce((sum, item) => sum + parseAmount(item.notifyAmount), 0)
                            .toLocaleString("en-US")}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </section>
        </div>
      )}
      <p className="mt-2 text-[11px] font-semibold text-slate-600">
        البيانات محفوظة تلقائيًا على هذا الجهاز. استيراد ملف Excel يستبدل الجدول الحالي بعد التأكيد.
      </p>
    </div>
  );
}
