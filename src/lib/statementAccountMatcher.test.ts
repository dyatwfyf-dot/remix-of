import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { DEBIT_ACCOUNTS, CREDIT_ACCOUNTS } from "@/lib/accounts";
import { TEMPLATE, findColByName } from "@/lib/journalTemplate";
import { matchStatementAccount, normForMatch } from "@/lib/statementAccountMatcher";
import {
  buildMonthlySheet,
  buildQuarterlySheet,
  buildMonthlyStatementRows,
} from "@/lib/exportImport";
import type { Journal } from "@/lib/store";

const entry = (overrides: Partial<Journal> = {}): Journal => ({
  id: "test-1",
  date: "2026-01-10",
  formNo: "1",
  description: "اختبار ترحيل",
  debit: 100,
  credit: 100,
  account: "حساب النقدية",
  ...overrides,
});

describe("statement account matcher", () => {
  it("normalizes common Arabic spelling variants", () => {
    expect(normForMatch("إِيرَادَات")).toBe(normForMatch("ايرادات"));
    expect(normForMatch("مدرسة")).toBe(normForMatch("مدرسه"));
    expect(normForMatch("على")).toBe(normForMatch("علي"));
    expect(normForMatch("ح/ النقدية")).toBe(normForMatch("حساب النقدية"));
    expect(normForMatch(" (حساب  النقدية) ")).toBe(normForMatch("حساب النقدية"));
    expect(normForMatch("مسؤولية")).toBe(normForMatch("مسووليه"));
  });

  it("routes chapter one and two by debit/credit side and template columns", () => {
    expect(matchStatementAccount("الباب الاول", { side: "debit" })).toBe("الاستخدامات");
    expect(matchStatementAccount("الباب الاول", { side: "credit" })).toBe("الموارد");
    expect(matchStatementAccount("الباب الثاني", { col: "G", side: "debit" })).toBe("الاستخدامات");
    expect(matchStatementAccount("الباب الثاني", { col: "BB", side: "credit" })).toBe("الموارد");
    expect(matchStatementAccount("الباب الاول", { col: "F", side: "debit" })).toBe("الاستخدامات");
    expect(matchStatementAccount("الباب الاول", { col: "BA", side: "credit" })).toBe("الموارد");
  });

  it("matches every official debit and credit account", () => {
    for (const account of DEBIT_ACCOUNTS) {
      expect(
        matchStatementAccount(account, {
          side: "debit",
          col: findColByName(account, "debit") || undefined,
        }),
        account,
      ).not.toBeNull();
    }
    for (const account of CREDIT_ACCOUNTS) {
      expect(
        matchStatementAccount(account, {
          side: "credit",
          col: findColByName(account, "credit") || undefined,
        }),
        account,
      ).not.toBeNull();
    }
  });

  it("does not route generic amount columns or confuse statistical control columns", () => {
    for (const col of ["AM", "AN", "AS", "AT", "AW", "AX", "CJ", "CK", "CP", "CQ", "CT", "CU"]) {
      expect(
        matchStatementAccount(col, {
          col,
          side:
            col.endsWith("N") ||
            col.endsWith("T") ||
            col.endsWith("X") ||
            col.endsWith("K") ||
            col.endsWith("Q") ||
            col.endsWith("U")
              ? "credit"
              : "debit",
        }),
      ).toBeNull();
    }
    expect(matchStatementAccount("الباب الرابع", { col: "H", side: "debit" })).toBe(
      "حساب اكتساب الأصول غير المالية",
    );
  });

  it("matches all named journal template columns unless they are generic amount columns", () => {
    for (const column of TEMPLATE.cols) {
      if (!column.name) continue;
      const expectedGeneric = ["مدينه", "داينه"].includes(normForMatch(column.name));
      const side = ["F", "G", "H", ...Array.from({ length: 0 }, () => "")].includes(column.col)
        ? "debit"
        : ["BA", "BB", "BC"].includes(column.col)
          ? "credit"
          : undefined;
      if (expectedGeneric) {
        expect(matchStatementAccount(column.col, { col: column.col, side })).toBeNull();
      } else {
        expect(matchStatementAccount(column.name, { col: column.col, side })).not.toBeNull();
      }
    }
  });
});

describe("monthly statement posting", () => {
  it("never reuses debit account as a credit fallback", () => {
    const result = buildMonthlyStatementRows(
      [
        entry({
          debitAccount: "حساب النقدية",
          creditAccount: undefined,
          account: "حساب النقدية",
          debit: 50,
          credit: 50,
        }),
      ],
      2026,
      1,
      1,
    );
    expect(result.map["حساب النقدية"].curD).toBe(50);
    expect(result.map["حساب النقدية"].curC).toBe(0);
    expect(result.unmatchedEntries).toEqual([
      expect.objectContaining({ side: "دائن", amount: 50 }),
    ]);
  });

  it("applies a user-selected account mapping to the same posting engine", () => {
    const journal = [
      entry({
        id: "manual-1",
        debitAccount: "اسم حساب غير معروف",
        creditAccount: "حساب الموارد العامة المشتركة",
        debit: 75,
        credit: 75,
      }),
    ];
    const result = buildMonthlyStatementRows(journal, 2026, 1, 1, {
      "manual-1:debit": "الاستخدامات",
    });
    expect(result.map["الاستخدامات"].curD).toBe(75);
    expect(result.unmatchedEntries).toHaveLength(0);
  });

  it("uses the same shared aggregation path for Excel monthly and quarterly exports", () => {
    const journal = [
      entry({
        debitAccount: "الباب الاول",
        debitCol: "F",
        creditAccount: "حساب الموارد العامة المشتركة",
        creditCol: "S",
        debit: 250,
        credit: 250,
      }),
    ];
    const result = buildMonthlyStatementRows(journal, 2026, 1, 1);
    expect(result.map["الاستخدامات"].curD).toBe(250);
    expect(result.map["حساب الموارد العامة المشتركة"].curC).toBe(250);
    const sheet = buildMonthlySheet(journal, 2026, 1, XLSX);
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1 });
    const usageRow = rows.find((row) => row[0] === "الاستخدامات");
    const resourceRow = rows.find((row) => row[0] === "حساب الموارد العامة المشتركة");
    expect(usageRow?.[3]).toBe(250);
    expect(resourceRow?.[4]).toBe(250);
    const quarterSheet = buildQuarterlySheet(journal, 2026, 1, XLSX);
    const quarterRows = XLSX.utils.sheet_to_json<(string | number)[]>(quarterSheet, { header: 1 });
    expect(quarterRows.find((row) => row[0] === "الاستخدامات")?.[3]).toBe(250);
    expect(quarterRows.find((row) => row[0] === "حساب الموارد العامة المشتركة")?.[4]).toBe(250);
  });
});
