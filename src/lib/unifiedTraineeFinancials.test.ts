import { describe, expect, it } from "vitest";
import { calculateUnifiedTraineeFinancials } from "./unifiedTraineeFinancials";

const date = (value: string) => new Date(`${value}T00:00:00`);

describe("calculateUnifiedTraineeFinancials", () => {
  it("does not charge annual tuition for 29 days, but charges one year at 30 days", () => {
    const base = {
      batch: "الثانية",
      startDate: date("2025-01-01"),
      registrationDue: 10_000,
    };
    expect(
      calculateUnifiedTraineeFinancials({ ...base, endDate: date("2025-01-30") }).tuition.due,
    ).toBe(0);
    expect(
      calculateUnifiedTraineeFinancials({ ...base, endDate: date("2025-01-31") }).tuition.due,
    ).toBe(300_000);
  });

  it("adds another annual fee only when the remainder after each 360 days reaches 30 days", () => {
    const base = { batch: "الثانية", startDate: date("2024-01-01"), registrationDue: 10_000 };
    expect(
      calculateUnifiedTraineeFinancials({ ...base, endDate: date("2024-12-31") })
        .billableStudyYears,
    ).toBe(1);
    expect(
      calculateUnifiedTraineeFinancials({ ...base, endDate: date("2025-01-24") })
        .billableStudyYears,
    ).toBe(1);
    expect(
      calculateUnifiedTraineeFinancials({ ...base, endDate: date("2025-01-25") })
        .billableStudyYears,
    ).toBe(2);
  });

  it("exempts the first batch from registration and tuition", () => {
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
