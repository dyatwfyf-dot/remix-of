/**
 * مصدر موحد لاحتساب الالتزامات المالية في مذكرات المتدربين وإفادات الإخلاء.
 * لا يغيّر حركات السداد الأصلية؛ ويطابق المدفوعات مع كل بند على حدة.
 */
export const ANNUAL_TUITION_FEE = 300_000;
export const REGISTRATION_FEE = 10_000;

/** تحسب سنة عن كل 360 يوماً مكتملة، ولا تحتسب سنة إضافية إلا إذا بلغ المتبقي 30 يوماً. */
export const calculateBillableStudyYears = (durationDays: number): number => {
  if (!Number.isFinite(durationDays) || durationDays < 30) return 0;
  const fullYears = Math.floor(durationDays / 360);
  const remainingDays = durationDays % 360;
  return fullYears + (remainingDays >= 30 ? 1 : 0);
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
  graduationDocumentsDue?: number;
  graduationDocumentsPaid?: number;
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
  graduationDocuments: FeeLineBalance;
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
 * مدة الفوترة: أقل من 30 يوماً = صفر؛ وتضاف سنة جديدة بعد كل 360 يوماً فقط إذا بلغ الجزء الزائد 30 يوماً على الأقل.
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
  const graduationDocuments = line(input.graduationDocumentsDue, input.graduationDocumentsPaid);

  if (!validDates) {
    return {
      calculated: false,
      reason: "تاريخ بداية التدريب أو تاريخ نهايته غير متوفر أو غير صالح",
      durationDays: null,
      billableStudyYears: null,
      registration,
      tuition: line(0, input.installmentPaid),
      exams,
      graduationDocuments,
      totalDue: null,
      totalPaid: registration.paid + amount(input.installmentPaid) + exams.paid + graduationDocuments.paid,
      totalRemaining: null,
    };
  }

  const durationDays = Math.floor(
    (Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()) -
      Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())) /
      86_400_000,
  );
  const billableStudyYears = calculateBillableStudyYears(durationDays);
  const tuition = line(isFirstBatch(input.batch) ? 0 : billableStudyYears * ANNUAL_TUITION_FEE, input.installmentPaid);
  const totalDue = registration.due + tuition.due + exams.due + graduationDocuments.due;
  const totalPaid = registration.paid + tuition.paid + exams.paid + graduationDocuments.paid;
  const totalRemaining =
    registration.remaining + tuition.remaining + exams.remaining + graduationDocuments.remaining;

  return {
    calculated: true,
    reason: null,
    durationDays,
    billableStudyYears,
    registration,
    tuition,
    exams,
    graduationDocuments,
    totalDue,
    totalPaid,
    totalRemaining,
  };
};
