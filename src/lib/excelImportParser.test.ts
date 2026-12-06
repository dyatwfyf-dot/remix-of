import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { importFromExcel } from "./exportImport";
import { parseInstallmentsExcel } from "./parseInstallmentsExcel";
import { parseTraineeFinancialExcel } from "./parseTraineeFinancialExcel";
import { parseUsageExcel } from "./parseUsageExcel";

function workbook(sheets: [string, unknown[][]][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

describe("Excel parser regressions", () => {
  it("imports hafiza headers below introductory rows", async () => {
    const result = await importFromExcel(workbook([["حوافظ", [
      ...Array.from({ length: 20 }, (_, i) => [`عنوان ${i}`]),
      ["الاسم", "رقم الحافظة", "التاريخ", "مبلغ الحافظة", "مبلغ التوريد"],
      ["أحمد", "123", "2026-12-06", 1234, 1000],
    ]]]), "hafiza");
    expect(result.hafiza).toHaveLength(1);
    expect(result.hafiza[0]).toMatchObject({ name: "أحمد", hafizaNo: "123", hafizaAmount: 1234, notifyAmount: 1000, date: "2026-12-06" });
  });

  it("normalizes account headings and keeps income and expense separate", async () => {
    const result = await importFromExcel(workbook([["الحساب الجاري", [
      ["اسم المتدرب", "البيان", "التاريخ", "الإيرادات", "المصروفات"],
      ["أحمد", "اختبار", "2026-12-06", 1500, 200],
    ]]]), "account");
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({ name: "أحمد", income: 1500, expense: 200 });
  });

  it("classifies a current-account sheet named 'كشف الحساب الجاري' by its account headings", async () => {
    const result = await importFromExcel(workbook([["كشف الحساب الجاري", [
      ["اسم المتدرب", "البيان", "التاريخ", "الإيرادات", "المصروفات"],
      ["أحمد", "إيراد رسوم", "2026-12-06", 1500, 200],
    ]]]), "account");
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({ name: "أحمد", income: 1500, expense: 200 });
  });

  it("does not send daily journal sheets named 'كشف الحساب الجاري' to the monthly parser", async () => {
    const result = await importFromExcel(workbook([["كشف الحساب الجاري", [
      ["رقم الاستمارة", "التاريخ", "البيان", "الحساب المدين", "الحساب الدائن", "مدين", "دائن"],
      ["145", "2026-12-06", "قيد اختبار", "الصندوق", "البنك", 500, 500],
    ]]]), "journal");
    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({ description: "قيد اختبار", debit: 500, credit: 500 });
  });

  it("maps English debit and credit headings", async () => {
    const result = await importFromExcel(workbook([["Journal", [
      ["description", "date", "debit", "credit"],
      ["Opening transaction", "2026-12-06", 1700, 1700],
    ]]]), "journal");
    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({ description: "Opening transaction", debit: 1700, credit: 1700 });
  });

  it("skips covers and merges installment sheets", () => {
    const rows = parseInstallmentsExcel(workbook([
      ["غلاف", [["غلاف الملف"], ["تعليمات الاستيراد"]]],
      ["أقساط 1", [["اسم المتدرب", "رسوم الدراسة", "يناير"], ["أحمد", 3000, 500]]],
      ["أقساط 2", [["اسم الطالب", "الرسوم الدراسية", "فبراير"], ["سارة", 2000, 700]]],
    ]), 2026);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.name)).toEqual(["أحمد", "سارة"]);
    expect(rows[0]).toMatchObject({ fees: 3000, payments: { يناير: 500 } });
    expect(rows[1]).toMatchObject({ fees: 2000, payments: { فبراير: 700 } });
  });

  it("imports all rows of multi-sheet hafiza workbooks", async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => [`اسم ${i}`, String(i + 1), "2026-12-06", 1234, 1000]);
    const result = await importFromExcel(workbook([
      ["غلاف", [["غلاف"]]],
      ["حوافظ", [["الاسم", "رقم الحافظة", "التاريخ", "مبلغ الحافظة", "مبلغ التوريد"], ...rows]],
    ]), "hafiza");
    expect(result.hafiza).toHaveLength(1200);
    expect(result.hafiza[1199]?.hafizaNo).toBe("1200");
    expect(result.hafiza.reduce((sum, row) => sum + row.hafizaAmount, 0)).toBe(1480800);
  });

  it("imports usage values without confusing date and description", () => {
    const rows = parseUsageExcel(workbook([["استخدامات", [
      ["رقم الاستمارة", "كشف التسوية", "التاريخ", "البيان", "مياه"],
      ["100", "1", "2026-12-06", "اختبار استخدامات", 125],
    ]]]), 11);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ البيان: "اختبار استخدامات", مياه: 125 });
  });

  it("merges valid usage sheets and skips instruction sheets", () => {
    const rows = parseUsageExcel(workbook([
      ["تعليمات", [["يرجى إدخال البيانات في الصفحات التالية"]]],
      ["الصفحة 1", [["رقم الاستمارة", "كشف التسوية", "التاريخ", "البيان", "مياه"], ["1", "1", "2026-11-01", "ماء أول", 25]]],
      ["الصفحة 2", [["رقم الاستمارة", "كشف التسوية", "التاريخ", "البيان", "مياه"], ["2", "2", "2026-11-02", "ماء ثان", 35]]],
    ]), 11);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row["مياه"])).toEqual([25, 35]);
  });

  it("resolves trainee aliases, skips a cover sheet, and preserves registry number", () => {
    const result = parseTraineeFinancialExcel(workbook([
      ["تعليمات", [["هذا الملف يحتوي على قاعدة بيانات المتدربين"]]],
      ["البيانات", [
        ["معلومات المجلس"],
        ["رقم التسجيل", "اسم الطالب", "رقم الدفعة", "المساق", "رسوم التسجيل", "ملاحظة مخصصة"],
        ["R-9021", "أحمد", "السادسة", "باطنة", 10000, "تم التحقق"],
      ]],
    ]));
    expect(result.sourceSheets).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ "رقم السجل": "R-9021", "اسم المتدرب حسب الشهادة": "أحمد", "رسوم القيد والتسجيل": 10000 });
    expect(result.customColumns).toContain("ملاحظة مخصصة");
  });
});
