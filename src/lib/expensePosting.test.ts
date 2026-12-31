import { describe, expect, it } from "vitest";
import { findExpensePostingRow, parseExpensePostingDate } from "./expensePosting";

const rows = [
  { n: "نفقات أخرى", lv: "type" },
  { n: "نفقات أخــرى", lv: "type" },
  { n: "مواصلات", lv: "type" },
  { n: "وقود", lv: "type" },
];
const codes = ["2.1.4.4", "2.1.8.3", "3.1.1.1", "3.1.1.2"];

describe("expense posting resolution", () => {
  it("resolves a unique account code even when the description has extra text", () => {
    expect(findExpensePostingRow("مصروف وقود رقم البند 3.1.1.2", rows, codes)).toBe(3);
  });

  it("resolves exact unique leaf names", () => {
    expect(findExpensePostingRow("مواصلات", rows, codes)).toBe(2);
  });

  it("does not guess between duplicate leaf names", () => {
    expect(findExpensePostingRow("نفقات أخرى", rows, codes)).toBe(-1);
  });

  it("does not guess when a description contains multiple leaf names", () => {
    expect(findExpensePostingRow("وقود ومواصلات", rows, codes)).toBe(-1);
  });

  it("does not map an unrelated description by partial text", () => {
    expect(findExpensePostingRow("مصروفات عامة غير مصنفة", rows, codes)).toBe(-1);
  });
});

describe("expense posting dates", () => {
  it("parses ISO dates", () => {
    expect(parseExpensePostingDate("2026-03-15")).toEqual({ year: 2026, monthIndex: 2 });
  });

  it("parses day-first dates", () => {
    expect(parseExpensePostingDate("15/03/2026")).toEqual({ year: 2026, monthIndex: 2 });
  });

  it("rejects invalid and ambiguous dates", () => {
    expect(parseExpensePostingDate("31/02/2026")).toBeNull();
    expect(parseExpensePostingDate("not a date")).toBeNull();
  });
});
