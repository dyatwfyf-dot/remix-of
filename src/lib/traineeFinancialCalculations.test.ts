import { describe, expect, it } from "vitest";
import type { TraineeFinancialRecord } from "@/lib/store";
import {
  calculateBillableStudyYears,
  calculateFeeBalances,
  calculateTraineeFeeSchedule,
  recalculateTraineeFinancialRecord,
} from "@/lib/traineeFinancialCalculations";

describe("actual-duration tuition rules", () => {
  it.each([
    [0, 0],
    [29, 0],
    [30, 1],
    [359, 1],
    [360, 1],
    [361, 2],
    [425, 2],
    [719, 2],
    [720, 2],
    [721, 3],
    [1080, 3],
    [1081, 4],
  ])("calculates %i actual days as %i billable years", (days, expected) => {
    expect(calculateBillableStudyYears(days)).toBe(expected);
  });

  it("schedules annual fee due dates using 30-day and 360-day periods", () => {
    const schedule = calculateTraineeFeeSchedule(
      "الثانية",
      "2025-01-01",
      new Date(2026, 11, 31),
      2,
    );

    expect(schedule["مواعيد استحقاق الأقساط السنوية"]).toBe(
      "31/01/2025، 28/12/2025، 23/12/2026",
    );
  });

  it("does not infer a billable period when its dates are missing", () => {
    expect(calculateBillableStudyYears(null)).toBeNull();
    expect(calculateBillableStudyYears(undefined)).toBeNull();
  });

  it("exempts the first batch from annual tuition and registration", () => {
    const record = {
      "رقم الدفعة": "الأولى",
      "رسوم القيد والتسجيل": 10_000,
      "الأقساط الدراسية المستحقة": 300_000,
      "رسم الكتابي الأول": 30_000,
      "تاريخ الكتابي الأول الفعلي": "2025-01-15",
      "نتيجة الكتابي الأول": "ناجح",
    } as TraineeFinancialRecord;

    const result = recalculateTraineeFinancialRecord(record, {
      startDate: new Date(2025, 0, 1),
      endDate: new Date(2026, 0, 1),
    });

    expect(result["الأقساط الدراسية المستحقة"]).toBe(0);
    expect(result["رسوم القيد والتسجيل"]).toBe(0);
    expect(result["إجمالي رسوم الامتحانات"]).toBe(30_000);
    expect(result["إجمالي المستحق الكلي (ريال)"]).toBe(30_000);
  });

  it("keeps first-batch tuition and registration exemptions when the period is not verified", () => {
    const record = {
      "رقم الدفعة": "الأولى",
      "رسوم القيد والتسجيل": 10_000,
      "الأقساط الدراسية المستحقة": 300_000,
    } as TraineeFinancialRecord;

    const result = recalculateTraineeFinancialRecord(record, null);

    expect(result["رسوم القيد والتسجيل"]).toBe(0);
    expect(result["الأقساط الدراسية المستحقة"]).toBe(0);
    expect(result["إجمالي رسوم الامتحانات"]).toBe("غير محسوب");
    expect(result["إجمالي المستحق الكلي (ريال)"]).toBe("غير محسوب");
  });

  it("counts annual tuition from actual days and only charges completed exams", () => {
    const record = {
      "رقم الدفعة": "الثانية",
      "رسم الكتابي الأول": 30_000,
      "تاريخ الكتابي الأول الفعلي": "2025-01-15",
      "نتيجة الكتابي الأول": "ناجح",
      "رسم الكتابي النهائي": 30_000,
      "تاريخ الكتابي النهائي الفعلي": "2026-01-10",
      "نتيجة الكتابي النهائي": "",
      "رسم السريري الشفوي": 30_000,
      "تاريخ الامتحان الشفوي الفعلي": "2025-01-20",
      "نتيجة الامتحان الشفوي": "لم يختبر",
    } as TraineeFinancialRecord;

    const result = recalculateTraineeFinancialRecord(record, {
      startDate: new Date(2025, 0, 1),
      endDate: new Date(2025, 11, 27),
    });

    expect(result["الأقساط الدراسية المستحقة"]).toBe(300_000);
    expect(result["رسوم القيد والتسجيل"]).toBe(10_000);
    expect(result["إجمالي رسوم الامتحانات"]).toBe(30_000);
    expect(result["إجمالي المستحق الكلي (ريال)"]).toBe(340_000);
  });

  it("excludes exams outside the training period", () => {
    const record = {
      "رقم الدفعة": "الثانية",
      "رسم الكتابي الأول": 30_000,
      "تاريخ الكتابي الأول الفعلي": "2026-02-01",
      "نتيجة الكتابي الأول": "ناجح",
    } as TraineeFinancialRecord;

    const result = recalculateTraineeFinancialRecord(record, {
      startDate: new Date(2025, 0, 1),
      endDate: new Date(2026, 0, 1),
    });

    expect(result["إجمالي رسوم الامتحانات"]).toBe(0);
  });
});


  it("marks annual and exam fees as uncalculated when no verified period exists", () => {
    const record = {
      "رقم الدفعة": "الثانية",
      "رسوم القيد والتسجيل": 10_000,
      "الأقساط الدراسية المستحقة": 600_000,
      "إجمالي رسوم الامتحانات": 30_000,
      "إجمالي المستحق الكلي (ريال)": 640_000,
    } as TraineeFinancialRecord;

    const result = recalculateTraineeFinancialRecord(record, null);

    expect(result["رسوم القيد والتسجيل"]).toBe(10_000);
    expect(result["الأقساط الدراسية المستحقة"]).toBe("غير محسوب");
    expect(result["إجمالي رسوم الامتحانات"]).toBe("غير محسوب");
    expect(result["إجمالي المستحق الكلي (ريال)"]).toBe("غير محسوب");
  });

describe("fee balances", () => {
  it("does not transfer overpayment from one fee category to another", () => {
    const result = calculateFeeBalances({
      tuitionDue: 300_000,
      tuitionPaid: 350_000,
      registrationDue: 10_000,
      registrationPaid: 0,
      examsDue: 30_000,
      examsPaid: 40_000,
      examFeeBalances: [{ due: 30_000, paid: 30_000 }],
      graduationDocumentsDue: 40_000,
      graduationDocumentsPaid: 0,
      graduationDocumentBalances: [
        { due: 30_000, paid: 0 },
        { due: 10_000, paid: 0 },
      ],
    });

    expect(result.tuitionRemaining).toBe(0);
    expect(result.registrationRemaining).toBe(10_000);
    expect(result.examsRemaining).toBe(0);
    expect(result.graduationDocumentsRemaining).toBe(40_000);
    expect(result.remaining).toBe(50_000);
  });

  it("does not let one exam's overpayment cover a different exam", () => {
    const result = calculateFeeBalances({
      tuitionDue: 0,
      tuitionPaid: 0,
      registrationDue: 0,
      registrationPaid: 0,
      examsDue: 30_000,
      examsPaid: 30_000,
      examFeeBalances: [
        { due: 30_000, paid: 0 },
        { due: 0, paid: 30_000 },
      ],
    });

    expect(result.examsRemaining).toBe(30_000);
    expect(result.remaining).toBe(30_000);
  });

  it("does not let certificate overpayment cover the transcript fee", () => {
    const result = calculateFeeBalances({
      tuitionDue: 0,
      tuitionPaid: 0,
      registrationDue: 0,
      registrationPaid: 0,
      examsDue: 0,
      examsPaid: 0,
      graduationDocumentsDue: 40_000,
      graduationDocumentsPaid: 40_000,
      graduationDocumentBalances: [
        { due: 30_000, paid: 40_000 },
        { due: 10_000, paid: 0 },
      ],
    });

    expect(result.graduationDocumentsRemaining).toBe(10_000);
    expect(result.remaining).toBe(10_000);
  });
  it("ignores negative values rather than turning them into a credit", () => {
    const result = calculateFeeBalances({
      tuitionDue: 300_000,
      tuitionPaid: -50_000,
      registrationDue: 10_000,
      registrationPaid: 0,
      examsDue: 30_000,
      examsPaid: -5_000,
    });

    expect(result.tuitionRemaining).toBe(300_000);
    expect(result.examsRemaining).toBe(30_000);
    expect(result.remaining).toBe(340_000);
    expect(result.totalPaid).toBe(0);
  });

});
