/**
 * مصدر موحد لاحتساب الالتزامات المالية في مذكرات المتدربين وإفادات الإخلاء.
 * لا يغيّر حركات السداد الأصلية؛ ويطابق المدفوعات مع كل بند على حدة.
 */
export const ANNUAL_TUITION_FEE = 300_000;
export const REGISTRATION_FEE = 10_000;

/**
 * تحتسب السنوات الدراسية وفق الذكرى السنوية لتاريخ بداية التدريب.
 * السنة الأولى من تاريخ البداية حتى اليوم السابق للذكرى السنوية التالية،
 * وتبدأ كل سنة لاحقة بالطريقة نفسها. تبقى مدة أقل من 30 يوماً معفاة.
 */
export const calculateBillableStudyYears = (
  startDate: Date | null,
  endDate: Date | null,
): number => {
  if (
    !(startDate instanceof Date) ||
    !(endDate instanceof Date) ||
    !Number.isFinite(startDate.getTime()) ||
    !Number.isFinite(endDate.getTime()) ||
    endDate.getTime() < startDate.getTime()
  ) return 0;

  const startUtc = Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const endUtc = Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  const durationDays = Math.floor((endUtc - startUtc) / 86_400_000);
  if (durationDays < 30) return 0;

  // تستحق سنة دراسية عند إكمال 30 يوماً من بداية كل سنة تدريبية:
  // 30 يوماً = سنة واحدة، وسنة + 29 يوماً = سنة واحدة،
  // وسنة + 30 يوماً = سنتان، ويتكرر ذلك لبقية السنوات.
  let years = 0;
  while (years < 100) {
    const anniversaryYear = startDate.getFullYear() + years;
    const anniversaryDay = Math.min(
      startDate.getDate(),
      new Date(anniversaryYear, startDate.getMonth() + 1, 0).getDate(),
    );
    const annualStart = new Date(
      anniversaryYear,
      startDate.getMonth(),
      anniversaryDay,
    );
    const billingThreshold = new Date(
      annualStart.getFullYear(),
      annualStart.getMonth(),
      annualStart.getDate() + 30,
    );
    if (endDate.getTime() < billingThreshold.getTime()) break;
    years += 1;
  }
  return years;
};

export interface PassedExamFeePaymentInput {
  firstWrittenDue: number;
  finalWrittenDue: number;
  clinicalDue: number;
  firstWrittenPaid: number;
  finalWrittenPaid: number;
  clinicalPaid: number;
  examsPaid: number;
  firstWrittenPassed: boolean;
  finalWrittenPassed: boolean;
  clinicalPassed: boolean;
}

/**
 * يعامل رسم الامتحان الناجح كسداد كامل لذلك الامتحان في حساب المذكرات،
 * مع الاحتفاظ بمدفوعات الحوافظ وعدم مضاعفتها أو نقل الفائض بين أنواع الرسوم.
 */
export const includePassedExamFeesAsPaid = (input: PassedExamFeePaymentInput) => {
  const firstWrittenPaid = input.firstWrittenPassed
    ? Math.max(input.firstWrittenPaid, amount(input.firstWrittenDue))
    : amount(input.firstWrittenPaid);
  const finalWrittenPaid = input.finalWrittenPassed
    ? Math.max(input.finalWrittenPaid, amount(input.finalWrittenDue))
    : amount(input.finalWrittenPaid);
  const clinicalPaid = input.clinicalPassed
    ? Math.max(input.clinicalPaid, amount(input.clinicalDue))
    : amount(input.clinicalPaid);
  const categorizedReceiptPayments =
    amount(input.firstWrittenPaid) + amount(input.finalWrittenPaid) + amount(input.clinicalPaid);
  const uncategorizedPaid = Math.max(0, amount(input.examsPaid) - categorizedReceiptPayments);
  return {
    firstWrittenPaid,
    finalWrittenPaid,
    clinicalPaid,
    examsPaid: uncategorizedPaid + firstWrittenPaid + finalWrittenPaid + clinicalPaid,
  };
};

export interface UnifiedTraineeFinancialInput {
  batch: unknown;
  startDate: Date | null;
  endDate: Date | null;
  registrationDue?: number;
  registrationPaid?: number;
  installmentPaid?: number;
  examDue?: number;
  examPaid?: number;
}

export interface FeeLineBalance {
  due: number;
  paid: number;
  appliedPaid: number;
  remaining: number;
}

export interface UnifiedTraineeFinancialResult {
  calculated: boolean;
  reason: string | null;
  durationDays: number | null;
  billableStudyYears: number | null;
  registration: FeeLineBalance;
  tuition: FeeLineBalance;
  exams: FeeLineBalance;
  totalDue: number | null;
  totalPaid: number;
  totalRemaining: number | null;
}

const amount = (value: unknown): number => {
  const parsed = Number(String(value ?? 0).replace(/[,٬\s]/g, ""));
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

const isFirstBatch = (value: unknown): boolean => {
  const batch = String(value ?? "")
    .trim()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/^الدفعة\s*|^دفعة\s*/, "")
    .replace(/\s+/g, "");
  return ["الاولى", "اولى", "الاول", "اول", "1", "١"].includes(batch);
};

const line = (dueValue: unknown, paidValue: unknown): FeeLineBalance => {
  const due = amount(dueValue);
  const paid = amount(paidValue);
  const appliedPaid = Math.min(due, paid);
  return { due, paid, appliedPaid, remaining: Math.max(0, due - appliedPaid) };
};

/**
 * مدة الفوترة وفق السنوات التقويمية المرتبطة بتاريخ بداية التدريب.
 * لا يستنتج المدة من المستوى التدريبي إذا كانت التواريخ ناقصة أو غير صالحة.
 */
export const calculateUnifiedTraineeFinancials = (
  input: UnifiedTraineeFinancialInput,
): UnifiedTraineeFinancialResult => {
  const { startDate, endDate } = input;
  const validDates =
    startDate instanceof Date &&
    endDate instanceof Date &&
    Number.isFinite(startDate.getTime()) &&
    Number.isFinite(endDate.getTime()) &&
    endDate.getTime() >= startDate.getTime();

  const registration = line(
    isFirstBatch(input.batch) ? 0 : (input.registrationDue ?? REGISTRATION_FEE),
    input.registrationPaid,
  );
  const exams = line(input.examDue, input.examPaid);

  if (!validDates) {
    return {
      calculated: false,
      reason: "تاريخ بداية التدريب أو تاريخ نهايته غير متوفر أو غير صالح",
      durationDays: null,
      billableStudyYears: null,
      registration,
      tuition: line(0, input.installmentPaid),
      exams,
      totalDue: null,
      totalPaid: registration.paid + amount(input.installmentPaid) + exams.paid,
      totalRemaining: null,
    };
  }

  const durationDays = Math.floor(
    (Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()) -
      Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())) /
      86_400_000,
  );
  const billableStudyYears = calculateBillableStudyYears(startDate, endDate);
  const tuition = line(isFirstBatch(input.batch) ? 0 : billableStudyYears * ANNUAL_TUITION_FEE, input.installmentPaid);
  const totalDue = registration.due + tuition.due + exams.due;
  const totalPaid = registration.paid + tuition.paid + exams.paid;
  const totalRemaining = registration.remaining + tuition.remaining + exams.remaining;

  return {
    calculated: true,
    reason: null,
    durationDays,
    billableStudyYears,
    registration,
    tuition,
    exams,
    totalDue,
    totalPaid,
    totalRemaining,
  };
};
