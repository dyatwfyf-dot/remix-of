import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { importFromExcel } from "./exportImport";
import { parseInstallmentsExcel } from "./parseInstallmentsExcel";
import { parseUsageExcel } from "./parseUsageExcel";

function workbook(sheets: [string, unknown[][]][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

describe("Excel parser regressions", () => {
  it("imports a hafiza header below twenty introductory rows without losing values", async () => {
    const result = await importFromExcel(workbook([["حوافظ", [
      ...Array.from({ length: 20 }, (_,i) => [`عنوان ${i}`]),
      ["الاسم", "رقم الحافظة", "التاريخ", "مبلغ الحافظة", "مبلغ التوريد"],
      ["أحمد", "123", "2026-12-06", 1234, 1000],
    ]]]), "hafiza");
    assert.equal(result.hafiza.length, 1);
    assert.equal(result.hafiza[0]?.name, "أحمد");
    assert.equal(result.hafiza[0]?.hafizaAmount, 1234);
    assert.equal(result.hafiza[0]?.notifyAmount, 1000);
    assert.equal(result.hafiza[0]?.date, "2026-12-06");
  });

  it("normalizes Arabic account headings and keeps income and expense separate", async () => {
    const result = await importFromExcel(workbook([["الحساب الجاري", [
      ["الاسم", "البيان", "التاريخ", "الايرادات", "المصروفات"],
      ["أحمد", "اختبار", "2026-12-06", 1500, 200],
    ]]]), "account");
    assert.equal(result.accounts.length, 1);
    assert.equal(result.accounts[0]?.income, 1500);
    assert.equal(result.accounts[0]?.expense, 200);
  });

  it("keeps journal debit and credit values", async () => {
    const result = await importFromExcel(workbook([["قيود", [
      ["البيان", "التاريخ", "الحساب المدين", "الحساب الدائن", "مدين", "دائن"],
      ["اختبار قيد", "2026-12-06", "نقدية", "ايرادات", 1700, 1700],
    ]]]), "journal");
    assert.equal(result.journal.length, 1);
    assert.equal(result.journal[0]?.debit, 1700);
    assert.equal(result.journal[0]?.credit, 1700);
  });

  it("reads installments from a compatible sheet after a cover sheet", () => {
    const rows = parseInstallmentsExcel(workbook([
      ["غلاف", [["غلاف الملف"]]],
      ["أقساط", [["اسم المتدرب", "رسوم الدراسة", "يناير"], ["أحمد", 3000, 500]]],
    ]), 2026);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.name, "أحمد");
    assert.equal(rows[0]?.fees, 3000);
    assert.equal(rows[0]?.payments["يناير"], 500);
  });

  it("imports all rows of a large multi-sheet hafiza workbook", async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => [`اسم ${i}`, String(i+1), "2026-12-06", 1234, 1000]);
    const result = await importFromExcel(workbook([
      ["غلاف", [["غلاف"]]],
      ["حوافظ", [["الاسم", "رقم الحافظة", "التاريخ", "مبلغ الحافظة", "مبلغ التوريد"], ...rows]],
    ]), "hafiza");
    assert.equal(result.hafiza.length, 1200);
    assert.equal(result.hafiza[1199]?.hafizaNo, "1200");
    assert.equal(result.hafiza.reduce((sum, row) => sum + row.hafizaAmount, 0), 1480800);
  });

  it("imports usage amounts without confusing the date and description", () => {
    const rows = parseUsageExcel(workbook([["استخدامات", [
      ["رقم الاستمارة", "كشف التسوية", "التاريخ", "البيان", "مياه"],
      ["100", "1", "2026-12-06", "اختبار استخدامات", 125],
    ]]]), 11);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.["البيان"], "اختبار استخدامات");
    assert.equal(rows[0]?.["مياه"], 125);
  });
});