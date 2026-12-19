import type { TraineeFinancialRecord } from "@/lib/store";

export const STUDY_YEARS_HEADER = "عدد سنوات الدراسة";
export const ANNUAL_TUITION_FEE = 300_000;

const REGISTRATION_FEE = "رسوم القيد والتسجيل";
const TUITION_FEES = "الأقساط الدراسية المستحقة";
const FIRST_WRITTEN_STATUS = "موعد الكتابي الأول";
const FINAL_WRITTEN_STATUS = "موعد الكتابي النهائي";
const CLINICAL_STATUS = "موعد السريري الشفوي";
const EXAM_TOTAL = "إجمالي رسوم الامتحانات";
const GRAND_TOTAL = "إجمالي المستحق الكلي (ريال)";

export type TrainingFeePeriod = {
  startDate: Date;
  endDate: Date;
} | null;

export type FeeBalanceInput = {
  tuitionDue: number;
  tuitionPaid: number;
  registrationDue: number;
  registrationPaid: number;
  examsDue: number;
  examsPaid: number;
  examFeeBalances?: Array<{ due: number; paid: number }>;
  graduationDocumentsDue?: number;
  graduationDocumentsPaid?: number;
  graduationDocumentBalances?: Array<{ due: number; paid: number }>;
};

/**
 * قواعد السنة المالية للتدريب:
 * أقل من 30 يوماً = لا رسوم سنوية؛ ومن 30 يوماً فأكثر
 * تُحتسب سنة كاملة لكل 360 يوماً أو جزء منها.
 */
export const calculateBillableStudyYears = (durationDays: number | null | undefined): number | null => {
  if (durationDays === null || durationDays === undefined || !Number.isFinite(durationDays) || durationDays < 0) {
    return null;
  }
  if (durationDays < 30) return 0;
  return Math.ceil(durationDays / 360);
};

/** مطابقة كل بند مع مدفوعاته الخاصة ومنع نقل الفائض بين البنود. */
export const calculateFeeBalances = (input: FeeBalanceInput) => {
  const nonNegative = (value: number) => Math.max(0, Number.isFinite(value) ? value : 0);
  const tuitionDue = nonNegative(input.tuitionDue);
  const tuitionPaid = nonNegative(input.tuitionPaid);
  const registrationDue = nonNegative(input.registrationDue);
  const registrationPaid = nonNegative(input.registrationPaid);
  const examsDue = nonNegative(input.examsDue);
  const examsPaid = nonNegative(input.examsPaid);
  const graduationDocumentsDue = nonNegative(input.graduationDocumentsDue ?? 0);
  const graduationDocumentsPaid = nonNegative(input.graduationDocumentsPaid ?? 0);
  const tuitionRemaining = Math.max(0, tuitionDue - Math.min(tuitionDue, tuitionPaid));
  const registrationRemaining = Math.max(0, registrationDue - Math.min(registrationDue, registrationPaid));
  const examsRemaining = input.examFeeBalances?.length
    ? input.examFeeBalances.reduce((sum, item) => {
        const due = nonNegative(item.due);
        const paid = nonNegative(item.paid);
        return sum + Math.max(0, due - Math.min(due, paid));
      }, 0)
    : Math.max(0, examsDue - Math.min(examsDue, examsPaid));
  const graduationDocumentsRemaining = input.graduationDocumentBalances?.length
    ? input.graduationDocumentBalances.reduce((sum, item) => {
        const due = nonNegative(item.due);
        const paid = nonNegative(item.paid);
        return sum + Math.max(0, due - Math.min(due, paid));
      }, 0)
    : Math.max(0, graduationDocumentsDue - Math.min(graduationDocumentsDue, graduationDocumentsPaid));

  return {
    tuitionRemaining,
    registrationRemaining,
    examsRemaining,
    graduationDocumentsRemaining,
    totalDue: tuitionDue + registrationDue + examsDue + graduationDocumentsDue,
    totalPaid: tuitionPaid + registrationPaid + examsPaid + graduationDocumentsPaid,
    remaining: tuitionRemaining + registrationRemaining + examsRemaining + graduationDocumentsRemaining,
  };
};

const normalize = (value: unknown) =>
  String(value ?? "")
    .trim()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/\s+/g, " ");

const parseAmount = (value: unknown) =>
  Number(String(value ?? 0).replace(/[,٬\s]/g, "")) || 0;

const parseTrainingFeeDate = (value: unknown): Date | null => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dayFirst = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  const year = iso ? Number(iso[1]) : dayFirst ? Number(dayFirst[3]) : NaN;
  const month = iso ? Number(iso[2]) : dayFirst ? Number(dayFirst[2]) : NaN;
  const day = iso ? Number(iso[3]) : dayFirst ? Number(dayFirst[1]) : NaN;
  if (![year, month, day].every(Number.isFinite)) return null;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
};

const actualExamResultExists = (value: unknown): boolean => {
  const result = normalize(value).toLowerCase();
  return Boolean(result) && ![
    "لم يختبر", "لم تختبر", "لم يتم الاختبار", "لم يتقدم", "لم تتقدم",
    "غير مختبر", "غير مختبرة", "not taken", "not attempted",
  ].includes(result);
};

const calculateEligibleExamFees = (
  record: TraineeFinancialRecord,
  period: TrainingFeePeriod,
): number => {
  if (!period) return 0;
  const start = period.startDate.getTime();
  const end = period.endDate.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;

  const examDefinitions = [
    { fee: "رسم الكتابي الأول", attempts: [["نتيجة الكتابي الأول", "تاريخ الكتابي الأول الفعلي"]] },
    { fee: "رسم الكتابي النهائي", attempts: [["نتيجة الكتابي النهائي", "تاريخ الكتابي النهائي الفعلي"]] },
    {
      fee: "رسم السريري الشفوي",
      attempts: [
        ["نتيجة الامتحان الشفوي", "تاريخ الامتحان الشفوي الفعلي"],
        ["نتيجة الامتحان العملي", "تاريخ الامتحان العملي الفعلي"],
      ],
    },
  ] as const;

  return examDefinitions.reduce((total, exam) => {
    const eligible = exam.attempts.some(([resultHeader, dateHeader]) => {
      const result = record[resultHeader];
      const actualDate = parseTrainingFeeDate(record[dateHeader]);
      return actualExamResultExists(result) && Boolean(actualDate) &&
        actualDate!.getTime() >= start && actualDate!.getTime() <= end;
    });
    return eligible ? total + parseAmount(record[exam.fee]) : total;
  }, 0);
};

export const isRegistrationFeeExemptBatch = (value: unknown) => {
  const batch = normalize(value).replace(/^الدفعة\s*/, "").replace(/^دفعة\s*/, "");
  return ["الاولى", "اولى", "الاول", "اول", "1", "١"].includes(batch);
};

const isFirstBatch = isRegistrationFeeExemptBatch;

const parseLevel = (value: unknown): number | null => {
  const level = normalize(value).replace(/^المستوى\s*/, "");
  const arabicDigits = level.replace(/[٠-٩]/g, (digit) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)),
  );
  const words: Record<string, number> = {
    "الاولى": 1, "اولى": 1, "الاول": 1, "اول": 1,
    "الثانية": 2, "ثانيه": 2, "الثاني": 2, "ثاني": 2,
    "الثالثة": 3, "ثالثه": 3, "الثالث": 3, "ثالث": 3,
    "الرابعة": 4, "رابعه": 4, "الرابع": 4, "رابع": 4,
  };
  const parts = arabicDigits.split(/[\/،,\s]+/).filter(Boolean);
  const values = parts.map((part) => words[part] ?? (/^[1-4]$/.test(part) ? Number(part) : null));
  const known = values.filter((part): part is number => part !== null);
  return known.length ? Math.max(...known) : null;
};

const nextStatus = (current: string | number | undefined, proposed: string): string | number => {
  // لا نلغي مرحلة سبق تسجيلها كمكتملة عند تعديل المستوى إلى مستوى أدنى.
  if (normalize(current) === "تم") return "تم";
  return proposed;
};

/**
 * Recalculate derived financial columns from the confirmed academic rules.
 * Actual payment transactions are stored separately and are never modified here.
 */
export const recalculateTraineeFinancialRecord = (
  record: TraineeFinancialRecord,
  trainingPeriod: TrainingFeePeriod,
): TraineeFinancialRecord => {
  const next = { ...record };
  const batch = next["رقم الدفعة"];
  const firstBatch = isFirstBatch(batch);
  const durationDays = trainingPeriod
    ? Math.floor(
        (Date.UTC(
          trainingPeriod.endDate.getFullYear(),
          trainingPeriod.endDate.getMonth(),
          trainingPeriod.endDate.getDate(),
        ) -
          Date.UTC(
            trainingPeriod.startDate.getFullYear(),
            trainingPeriod.startDate.getMonth(),
            trainingPeriod.startDate.getDate(),
          )) /
          86400000,
      )
    : null;
  const billableStudyYears = calculateBillableStudyYears(durationDays);

  const level = parseLevel(next["المستوى الحالي"]);
  if (level !== null) {
    const firstStatus =
      level >= 3 ? "تم" : level === 2 ? "السنة الحالية" : "السنة القادمة";
    const laterStatus =
      level >= 4 ? "السنة الحالية" : level === 3 ? "السنة القادمة" : "مستقبلي";

    next[FIRST_WRITTEN_STATUS] = nextStatus(next[FIRST_WRITTEN_STATUS], firstStatus);
    next[FINAL_WRITTEN_STATUS] = nextStatus(next[FINAL_WRITTEN_STATUS], laterStatus);
    next[CLINICAL_STATUS] = nextStatus(next[CLINICAL_STATUS], laterStatus);
  }

  // عند غياب مدة تدريب موثقة لا نعيد كتابة الأرقام القديمة على أساس تخميني.
  // إعفاء الدفعة الأولى ثابت؛ ولا تُحمّل عليها رسوم امتحان دون فترة موثقة للتحقق من تاريخ التنفيذ.
  if (billableStudyYears === null) {
    if (firstBatch) {
      next[TUITION_FEES] = 0;
      next[REGISTRATION_FEE] = 0;
    } else {
      next[REGISTRATION_FEE] = parseAmount(next[REGISTRATION_FEE]) || 10_000;
      next[TUITION_FEES] = "غير محسوب";
    }
    // لا يمكن التحقق من استحقاق أي امتحان دون فترة تدريب موثقة.
    next[EXAM_TOTAL] = "غير محسوب";
    next[GRAND_TOTAL] = "غير محسوب";
    return next;
  }

  if (firstBatch) {
    next[TUITION_FEES] = 0;
    next[REGISTRATION_FEE] = 0;
  } else {
    next[TUITION_FEES] = billableStudyYears * ANNUAL_TUITION_FEE;
    if (!parseAmount(next[REGISTRATION_FEE])) next[REGISTRATION_FEE] = 10_000;
  }

  // لا تدخل رسوم أي امتحان في الإجمالي إلا بنتيجة وتاريخ فعليين داخل فترة التدريب.
  const examTotal = calculateEligibleExamFees(next, trainingPeriod);
  next[EXAM_TOTAL] = examTotal;
  const registrationDue = firstBatch
    ? 0
    : parseAmount(next[REGISTRATION_FEE]) || 10_000;
  next[REGISTRATION_FEE] = registrationDue;
  next[GRAND_TOTAL] =
    registrationDue +
    parseAmount(next[TUITION_FEES]) +
    examTotal;

  return next;
};

/**
 * تواريخ الاستحقاق المعروضة تقديرية ومبنية على تاريخ بداية الدفعة
 * ويُحسب موعد الكتابي النهائي من مدة الدراسة المسجلة لكل متدرب.
 * لا تستبدل هذه التواريخ تقويم الامتحانات الرسمي.
 */
export const TRAINEE_FEE_SCHEDULE_HEADERS = [
  "بداية الدراسة",
  "موعد استحقاق القيد والتسجيل",
  "مواعيد استحقاق الأقساط السنوية",
  "موعد الكتابي الأول المتوقع",
  "موعد الكتابي النهائي المتوقع",
  "موعد السريري الشفوي المتوقع",
] as const;

const parseStudyStartDate = (value: string): Date | null => {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  date.setHours(0, 0, 0, 0);
  return date;
};

const addStudyYears = (date: Date, years: number): Date => {
  const year = date.getFullYear() + years;
  const month = date.getMonth();
  const day = Math.min(date.getDate(), new Date(year, month + 1, 0).getDate());
  return new Date(year, month, day);
};

const formatStudyDate = (date: Date): string =>
  String(date.getDate()).padStart(2, "0") + "/" +
  String(date.getMonth() + 1).padStart(2, "0") + "/" + date.getFullYear();

const isTuitionExemptBatch = (value: unknown): boolean => {
  const batch = normalize(value).replace(/^الدفعة\s*/, "").replace(/^دفعة\s*/, "");
  return ["الاولى", "اولى", "الاول", "اول", "1", "١"].includes(batch);
};

/** ينتج مواعيد القيد والرسوم السنوية ومراحل الاختبار دون تعديل أي حركة سداد. */
export const calculateTraineeFeeSchedule = (
  batch: unknown,
  startDateValue: string | undefined,
  referenceDate: Date = new Date(),
  studyYearsValue?: unknown,
): Record<(typeof TRAINEE_FEE_SCHEDULE_HEADERS)[number], string> => {
  const empty = Object.fromEntries(
    TRAINEE_FEE_SCHEDULE_HEADERS.map((header) => [header, "لم يحدد تاريخ بداية الدراسة"]),
  ) as Record<(typeof TRAINEE_FEE_SCHEDULE_HEADERS)[number], string>;
  if (isRegistrationFeeExemptBatch(batch)) {
    empty["موعد استحقاق القيد والتسجيل"] = "معفى من رسوم القيد والتسجيل";
  }
  const startDate = parseStudyStartDate(String(startDateValue || ""));
  if (!startDate) return empty;

  const firstWrittenDate = addStudyYears(startDate, 1);
  const studyYears = parseAmount(studyYearsValue);
  const finalWrittenDate = studyYears > 0 ? addStudyYears(startDate, studyYears) : null;
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const tuitionDates: string[] = [];
  if (isTuitionExemptBatch(batch)) {
    tuitionDates.push("معفى من الأقساط الدراسية");
  } else {
    // The first annual tuition becomes due after 30 actual training days.
    // Every additional annual fee becomes due after each further 360-day period.
    for (let yearIndex = 0; yearIndex <= 80; yearIndex += 1) {
      const elapsedDays = yearIndex === 0 ? 30 : yearIndex * 360 + 1;
      const dueDate = new Date(
        startDate.getFullYear(),
        startDate.getMonth(),
        startDate.getDate() + elapsedDays,
      );
      if (dueDate > today) break;
      tuitionDates.push(formatStudyDate(dueDate));
    }
    if (!tuitionDates.length) tuitionDates.push("لم يحل موعد القسط السنوي الأول بعد");
  }

  return {
    "بداية الدراسة": formatStudyDate(startDate),
    "موعد استحقاق القيد والتسجيل": isRegistrationFeeExemptBatch(batch)
      ? "معفى من رسوم القيد والتسجيل"
      : formatStudyDate(startDate),
    "مواعيد استحقاق الأقساط السنوية": tuitionDates.join("، "),
    "موعد الكتابي الأول المتوقع": formatStudyDate(firstWrittenDate),
    "موعد الكتابي النهائي المتوقع": finalWrittenDate
      ? formatStudyDate(finalWrittenDate)
      : "لم تحدد مدة الدراسة",
    "موعد السريري الشفوي المتوقع": finalWrittenDate
      ? formatStudyDate(finalWrittenDate)
      : "لم تحدد مدة الدراسة",
  };
};
