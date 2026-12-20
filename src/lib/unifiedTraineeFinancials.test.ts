import { describe, expect, it } from "vitest";
import {
  calculateBillableStudyYears,
  calculateUnifiedTraineeFinancials,
  includePassedExamFeesAsPaid,
} from "./unifiedTraineeFinancials";

const date = (value: string) => new Date(`${value}T00:00:00`);

describe("calculateUnifiedTraineeFinancials", () => {
  it("uses calendar anniversaries and counts the day before each anniversary", () => {
    const start = date("2022-11-01");
    expect(calculateBillableStudyYears(start, date("2022-11-30"))).toBe(0);
    expect(calculateBillableStudyYears(start, date("2023-10-30"))).toBe(0);
    expect(calculateBillableStudyYears(start, date("2023-10-31"))).toBe(1);
    expect(calculateBillableStudyYears(start, date("2024-10-30"))).toBe(1);
    expect(calculateBillableStudyYears(start, date("2024-10-31"))).toBe(2);
    expect(calculateBillableStudyYears(start, date("2025-10-31"))).toBe(3);
  });

  it("uses the same calendar-year calculation for unified tuition dues", () => {
    const base = { batch: "الثانية", startDate: date("2022-11-01"), registrationDue: 10_000 };
    expect(
      calculateUnifiedTraineeFinancials({ ...base, endDate: date("2023-10-31") }).tuition.due,
    ).toBe(300_000);
    expect(
      calculateUnifiedTraineeFinancials({ ...base, endDate: date("2024-10-31") }).tuition.due,
    ).toBe(600_000);
  });

  it("exempts the first batch from both registration and annual tuition", () => {
    const result = calculateUnifiedTraineeFinancials({
      batch: "الأولى",
      startDate: date("2024-01-01"),
      endDate: date("2025-01-01"),
      registrationPaid: 5_000,
      installmentPaid: 25_000,
    });
    expect(result.registration.due).toBe(0);
    expect(result.tuition.due).toBe(0);
    expect(result.registration.remaining).toBe(0);
    expect(result.tuition.remaining).toBe(0);
  });

  it("deducts 2025/2026 installment payments only from annual tuition", () => {
    const result = calculateUnifiedTraineeFinancials({
      batch: "الثانية",
      startDate: date("2022-01-01"),
      endDate: date("2024-01-01"),
      registrationDue: 10_000,
      registrationPaid: 10_000,
      installmentPaid: 250_000,
      examDue: 30_000,
      examPaid: 30_000,
    });

    expect(result.tuition.due).toBe(600_000);
    expect(result.tuition.appliedPaid).toBe(250_000);
    expect(result.tuition.remaining).toBe(350_000);
    expect(result.registration.remaining).toBe(0);
    expect(result.exams.remaining).toBe(0);
    expect(result.totalRemaining).toBe(350_000);
  });

  it("keeps each payment category separate and does not transfer overpayments", () => {
    const result = calculateUnifiedTraineeFinancials({
      batch: "الثانية",
      startDate: date("2024-01-01"),
      endDate: date("2024-02-01"),
      registrationDue: 10_000,
      registrationPaid: 50_000,
      installmentPaid: 0,
      examDue: 30_000,
      examPaid: 10_000,
    });
    expect(result.registration.remaining).toBe(0);
    expect(result.exams.remaining).toBe(20_000);
    expect(result.totalRemaining).toBe(20_000);
  });

  it("calculates memo totals from tuition, registration and exams only", () => {
    const result = calculateUnifiedTraineeFinancials({
      batch: "الثانية",
      startDate: date("2022-01-01"),
      endDate: date("2024-01-01"),
      registrationDue: 10_000,
      registrationPaid: 10_000,
      installmentPaid: 250_000,
      examDue: 30_000,
      examPaid: 20_000,
    });

    expect(result.totalDue).toBe(640_000);
    expect(result.totalPaid).toBe(280_000);
    expect(result.totalRemaining).toBe(360_000);
    expect(result).not.toHaveProperty("graduationDocuments");
  });

  it("counts each passed exam fee as fully paid without double-counting receipts", () => {
    const result = includePassedExamFeesAsPaid({
      firstWrittenDue: 30_000,
      finalWrittenDue: 30_000,
      clinicalDue: 30_000,
      firstWrittenPaid: 5_000,
      finalWrittenPaid: 0,
      clinicalPaid: 10_000,
      examsPaid: 20_000,
      firstWrittenPassed: true,
      finalWrittenPassed: false,
      clinicalPassed: true,
    });

    expect(result.firstWrittenPaid).toBe(30_000);
    expect(result.finalWrittenPaid).toBe(0);
    expect(result.clinicalPaid).toBe(30_000);
    expect(result.examsPaid).toBe(65_000);
  });

  it("returns an uncalculated total when either date is missing or invalid", () => {
    const result = calculateUnifiedTraineeFinancials({
      batch: "الثانية",
      startDate: null,
      endDate: date("2025-01-01"),
      registrationDue: 10_000,
    });
    expect(result.calculated).toBe(false);
    expect(result.totalDue).toBeNull();
    expect(result.totalRemaining).toBeNull();
  });
});
