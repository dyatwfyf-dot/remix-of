import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { importFromExcel } from "./exportImport";
import { parseInstallmentsExcel } from "./parseInstallmentsExcel";
import { parseTraineeFinancialExcel } from "./parseTraineeFinancialExcel";
import { parseUsageExcel } from "./parseUsageExcel";

function workbook(sheets: [string, unknown[][]][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

describe("Excel parser regressions", () => {
  it("uses the legacy journal-tab header flow without merging the first data row into the header", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "قيود اليومية",
          [
            ["التاريخ", "البيان", "اسم الحساب", "مدين", "دائن"],
            ["2026-12-06", "قيد أول", "الصندوق", 1250, 0],
            ["2026-12-06", "", "", "", ""],
            ["2026-12-07", "قيد ثان", "البنك", 0, 1250],
          ],
        ],
      ]),
      "journal",
      "journal.xlsx",
      { journalMode: "legacy" },
    );
    expect(result.journal).toHaveLength(2);
    expect(result.journal[0]).toMatchObject({
      date: "2026-12-06",
      description: "قيد أول",
      debitAccount: "الصندوق",
      debit: 1250,
      credit: 0,
    });
    expect(result.journal[1]).toMatchObject({
      date: "2026-12-07",
      description: "قيد ثان",
      creditAccount: "البنك",
      debit: 0,
      credit: 1250,
    });
  });

  it("compacts an inflated XFD worksheet dimension before reading hafiza rows", async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [
        "م",
        "الاسم",
        "الدفعة",
        "التخصص",
        "التاريخ",
        "رقم الحافظة",
        "البيان",
        "مبلغ الحافظة",
        "تاريخ التوريد",
        "رقم الاشعار",
        "مبلغ التوريد",
      ],
      [
        "",
        "سارة",
        "السادسة",
        "باطنة",
        "2026-12-06",
        "H-2026",
        "رسوم دراسية",
        1250,
        "2026-12-06",
        "N-2026",
        1000,
      ],
    ]);
    // Simulate Excel's XFD dimension caused by formatting-only cells.
    ws["!ref"] = "A1:XFD40";
    XLSX.utils.book_append_sheet(wb, ws, "الحوافظ");
    const result = await importFromExcel(
      XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
      "hafiza",
    );

    expect(result.hafiza).toHaveLength(1);
    expect(result.hafiza[0]).toMatchObject({
      name: "سارة",
      batch: "السادسة",
      specialty: "باطنة",
      hafizaNo: "H-2026",
      hafizaAmount: 1250,
      notifyNo: "N-2026",
      notifyAmount: 1000,
    });
  });

  it("ignores formula-generated zeroes filled to XFD while preserving cached journal values", async () => {
    const wb = XLSX.utils.book_new();
    const rows: unknown[][] = Array.from({ length: 5 }, () => []);
    rows[0][5] = "دفتر اليومية العامة - العام المالي 2026م";
    rows[2][0] = "رقم الاستمارة";
    rows[2][1] = "كشف التسوية";
    rows[2][2] = "التاريخ";
    rows[2][3] = "البيان";
    rows[2][51] = "المبلغ الكلي";
    rows[2][100] = "عمود ختامي";
    rows[3][5] = "حساب النقدية";
    rows[3][52] = "حساب البنك حسابات جارية";
    rows[4][0] = "001";
    rows[4][1] = "1";
    rows[4][2] = "2026-01-01";
    rows[4][3] = "قيد تجريبي";
    rows[4][5] = 300;
    rows[4][52] = 300;

    const ws = XLSX.utils.aoa_to_sheet(rows);
    // Cached formula results are available for real ledger values.
    ws["C5"] = { f: "DATE(2026,1,1)", v: 46023, t: "n" };
    ws["D5"] = { f: '"قيد تجريبي"', v: "قيد تجريبي", t: "str" };
    ws["F5"] = { f: "300", v: 300, t: "n" };
    ws["BA5"] = { f: "300", v: 300, t: "n" };

    // Reproduce the source workbook's formula fill-down into XFD. These
    // zero-valued cells must not force sheet_to_json to scan 16,384 columns.
    ws["XFD137"] = { f: "XFD130", v: 0, t: "n" };
    ws["XFD148"] = { f: "XFD141", v: 0, t: "n" };
    ws["XFD149"] = { f: "XFD142", t: "n" };
    ws["G5"] = { v: 0, t: "n" };
    ws["!ref"] = "A1:XFD149";
    XLSX.utils.book_append_sheet(wb, ws, "المجلس الطبي يومية");

    const result = await importFromExcel(
      XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
      "journal",
    );

    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "001",
      settlement: "1",
      date: "2026-01-01",
      description: "قيد تجريبي",
      debit: 300,
      credit: 300,
    });
  });

  it("preserves the full wide journal template while compacting trailing formatted columns", async () => {
    const wb = XLSX.utils.book_new();
    const rows: unknown[][] = Array.from({ length: 5 }, () => []);
    rows[0][5] = "دفتر اليومية العامة - العام المالي 2026م";
    rows[2][1] = "رقم الاستمارة";
    rows[2][2] = "كشف التسوية";
    rows[2][3] = "التاريخ";
    rows[2][4] = "البيان";
    rows[2][51] = "المبلغ الكلي";
    rows[2][100] = "عمود ختامي";
    rows[3][5] = "حساب النقدية";
    rows[3][52] = "حساب البنك حسابات جارية";
    rows[4][1] = "001";
    rows[4][2] = "1";
    rows[4][3] = "2026-01-01";
    rows[4][4] = "قيد تجريبي";
    rows[4][5] = 300;
    rows[4][52] = 300;
    const ws = XLSX.utils.aoa_to_sheet(rows);
    // The actual content reaches column CW; XFD is only a formatting tail.
    ws["!ref"] = "A1:XFD8";
    XLSX.utils.book_append_sheet(wb, ws, "المجلس الطبي يومية");

    const result = await importFromExcel(
      XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
      "journal",
    );

    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "001",
      settlement: "1",
      date: "2026-01-01",
      description: "قيد تجريبي",
      debit: 300,
      credit: 300,
    });
  });

  it("uses the November 21 legacy journal template parser as the primary path when legacy mode is selected", async () => {
    const wb = XLSX.utils.book_new();
    const rows: unknown[][] = Array.from({ length: 5 }, () => []);
    // قالب اليومية المستخدم قبل 30 نوفمبر: عناوين الحقول الأساسية في A:D
    // وأسماء الحسابات والمبالغ في أعمدة القالب الثابتة، دون عنوان إجمالي موسع.
    rows[2][0] = "رقم الاستمارة";
    rows[2][1] = "كشف التسوية";
    rows[2][2] = "التاريخ";
    rows[2][3] = "البيان";
    rows[3][5] = "حساب النقدية";
    rows[3][52] = "حساب البنك حسابات جارية";
    rows[4][0] = "002";
    rows[4][1] = "2";
    rows[4][2] = "2026-02-03";
    rows[4][3] = "قيد بالطريقة السابقة";
    rows[4][5] = 250;
    rows[4][52] = 250;
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sheet1");

    const result = await importFromExcel(
      XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
      "journal",
      "journal.xlsx",
      { journalMode: "legacy" },
    );

    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "002",
      settlement: "2",
      date: "2026-02-03",
      description: "قيد بالطريقة السابقة",
      debitAccount: "حساب النقدية",
      creditAccount: "حساب البنك حسابات جارية",
      debitCol: "F",
      creditCol: "BA",
      debit: 250,
      credit: 250,
    });
  });

  it("compacts inflated current-account dimensions without dropping real transactions", async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [
        "م",
        "التاريخ",
        "رقم الحافظة",
        "رقم الاشعار",
        "تاريخ التوريد",
        "رقم الشيك",
        "تاريخ الشيك",
        "البيان",
        "التخصص",
        "الاسم",
        "مبلغ الحافظة",
        "الإيرادات",
        "المصروفات",
        "الرصيد",
      ],
      [
        1,
        "2026-01-01",
        "",
        "",
        "",
        "",
        "",
        "الرصيد الافتتاحي للعام 2026",
        "",
        "",
        "",
        1076264,
        "",
        1076264,
      ],
      [
        2,
        "2026-01-01",
        "",
        "",
        "",
        "",
        "",
        "مصروف شراء مستلزمات",
        "",
        "",
        43000,
        "",
        43000,
        1033264,
      ],
    ]);
    ws["!ref"] = "A1:XFD20";
    XLSX.utils.book_append_sheet(wb, ws, "الحساب");
    const result = await importFromExcel(
      XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
      "account",
    );

    // AccountTab reads this imported row to establish the year's opening balance.
    expect(result.accounts).toHaveLength(2);
    expect(result.accounts[0]).toMatchObject({
      date: "2026-01-01",
      description: "الرصيد الافتتاحي للعام 2026",
      income: 1076264,
    });
    // Opening balance is retained as a ledger row but never classified as revenue.
    expect(result.accounts[0].revenueKey).toBeUndefined();
    expect(result.accounts[1]).toMatchObject({
      date: "2026-01-01",
      description: "مصروف شراء مستلزمات",
      hafizaAmount: 43000,
      expense: 43000,
    });
  });

  it("imports hafiza headers below a short cover section", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "حوافظ",
          [
            ...Array.from({ length: 5 }, (_, i) => [`عنوان ${i}`]),
            ["الاسم", "رقم الحافظة", "التاريخ", "مبلغ الحافظة", "مبلغ التوريد"],
            ["أحمد", "123", "2026-12-06", 1234, 1000],
          ],
        ],
      ]),
      "hafiza",
    );
    expect(result.hafiza).toHaveLength(1);
    expect(result.hafiza[0]).toMatchObject({
      name: "أحمد",
      hafizaNo: "123",
      hafizaAmount: 1234,
      notifyAmount: 1000,
      date: "2026-12-06",
    });
  });

  it("finds hafiza headers after a long cover and normalizes common aliases and formatted amounts", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Import",
          [
            ...Array.from({ length: 22 }, (_, index) => [`Cover ${index + 1}`]),
            [
              "Student Name",
              "Batch Number",
              "Specialty",
              "Receipt Number",
              "Receipt Amount",
              "Supply Date",
              "Notice Number",
              "Supply Amount",
            ],
            ["سارة", "B-7", "باطنة", "R-22", "١٬٢٣٤٫٥٠", "2026/12/06", "N-9", "1,000.25"],
          ],
        ],
      ]),
      "hafiza",
    );
    expect(result.hafiza).toHaveLength(1);
    expect(result.hafiza[0]).toMatchObject({
      name: "سارة",
      batch: "B-7",
      specialty: "باطنة",
      hafizaNo: "R-22",
      hafizaAmount: 1234.5,
      notifyDate: "2026-12-06",
      notifyNo: "N-9",
      notifyAmount: 1000.25,
    });
  });

  it("restores legacy current-account import with a cover, ambiguous sheet name, and opening balance", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "كشف الحساب الجاري",
          [
            ...Array.from({ length: 8 }, (_, index) => [`تعليمات الاستيراد ${index + 1}`]),
            ["م", "التاريخ", "البيان", "الاسم", "الإيرادات", "المصروفات", "الرصيد"],
            [1, "2026-01-01", "الرصيد الافتتاحي للعام 2026", "", 250000, 0, 250000],
            [2, "2026-01-02", "توريد رسوم", "أحمد", 1500, 0, 251500],
          ],
        ],
      ]),
      "account",
    );
    expect(result.accounts).toHaveLength(2);
    expect(result.accounts[0]).toMatchObject({
      description: "الرصيد الافتتاحي للعام 2026",
      income: 250000,
    });
    expect(result.accounts[0].revenueKey).toBeUndefined();
    expect(result.accounts[1]).toMatchObject({
      description: "توريد رسوم",
      name: "أحمد",
      income: 1500,
    });
  });

  it("imports standard account headings and keeps income and expense separate", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "الحساب الجاري",
          [
            ["الاسم", "البيان", "التاريخ", "الإيرادات", "المصروفات"],
            ["أحمد", "اختبار", "2026-12-06", 1500, 200],
          ],
        ],
      ]),
      "account",
    );
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({ name: "أحمد", income: 1500, expense: 200 });
  });

  it("finds current-account headers after a long cover and supports English aliases", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Current Data",
          [
            ...Array.from({ length: 22 }, (_, index) => [`Instructions ${index + 1}`]),
            [
              "NAME",
              "DESCRIPTION",
              "DATE",
              "INCOME",
              "EXPENSE",
              "RECEIPT NUMBER",
              "RECEIPT AMOUNT",
              "NOTICE NUMBER",
              "SUPPLY DATE",
            ],
            [
              "سارة",
              "توريد رسوم",
              "2026/12/06",
              "١٬٥٠٠٫٥٠",
              "200.25",
              "R-22",
              "١٬٥٠٠٫٥٠",
              "N-9",
              "06/12/2026",
            ],
          ],
        ],
      ]),
      "account",
    );
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({
      name: "سارة",
      description: "توريد رسوم",
      date: "2026-12-06",
      income: 1500.5,
      expense: 200.25,
      hafizaNo: "R-22",
      hafizaAmount: 1500.5,
      notifyNo: "N-9",
      notifyDate: "2026-12-06",
    });
  });

  it("keeps ambiguous account and journal worksheet names eligible for structural detection", async () => {
    const accountResult = await importFromExcel(
      workbook([
        [
          "كشف حساب شهري",
          [
            ["الاسم", "البيان", "التاريخ", "الإيرادات", "المصروفات"],
            ["أحمد", "إيداع", "2026-12-06", 1500, 200],
          ],
        ],
      ]),
      "account",
    );
    expect(accountResult.accounts).toHaveLength(1);
    expect(accountResult.accounts[0]).toMatchObject({ name: "أحمد", income: 1500, expense: 200 });

    const journalResult = await importFromExcel(
      workbook([
        [
          "كشف الحساب الجاري - قيود اليومية",
          [
            ["رقم القيد", "التاريخ", "البيان", "الحساب المدين", "الحساب الدائن", "مدين", "دائن"],
            ["J-202", "2026-12-06", "قيد اختباري", "الصندوق", "البنك", 500, 500],
          ],
        ],
      ]),
      "journal",
    );
    expect(journalResult.journal).toHaveLength(1);
    expect(journalResult.journal[0]).toMatchObject({ formNo: "J-202", debit: 500, credit: 500 });

    const journalInAccountNamedSheet = await importFromExcel(
      workbook([
        [
          "الحساب الجاري",
          [
            ["رقم القيد", "التاريخ", "البيان", "الحساب المدين", "الحساب الدائن", "مدين", "دائن"],
            ["J-203", "2026-12-06", "قيد تحت اسم الحساب", "الصندوق", "البنك", 700, 700],
          ],
        ],
      ]),
      "journal",
    );
    expect(journalInAccountNamedSheet.journal).toHaveLength(1);
    expect(journalInAccountNamedSheet.journal[0]).toMatchObject({
      formNo: "J-203",
      debit: 700,
      credit: 700,
    });

    const accountInJournalNamedSheet = await importFromExcel(
      workbook([
        [
          "قيود اليومية",
          [
            ["الاسم", "البيان", "التاريخ", "الإيرادات", "المصروفات"],
            ["سارة", "توريد", "2026-12-06", 900, 100],
          ],
        ],
      ]),
      "account",
    );
    expect(accountInJournalNamedSheet.accounts).toHaveLength(1);
    expect(accountInJournalNamedSheet.accounts[0]).toMatchObject({
      name: "سارة",
      income: 900,
      expense: 100,
    });
  });

  it("imports account sheets named كشف الحساب الجاري with debit and credit aliases", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "كشف الحساب الجاري",
          [
            ["الاسم", "الوصف", "التاريخ", "دائن", "مدين", "رقم الحافظه", "المبلغ"],
            ["أحمد", "إيداع نقدي", "2026/12/06", "١٬٠٠٠٫٥٠", "200", "H-7", "١٬٠٠٠٫٥٠"],
          ],
        ],
      ]),
      "account",
    );
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({
      name: "أحمد",
      description: "إيداع نقدي",
      income: 1000.5,
      expense: 200,
      hafizaNo: "H-7",
      hafizaAmount: 1000.5,
    });
  });

  it("imports hafiza aliases from a sheet that looks like a monthly statement", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "كشف حوافظ 2026",
          [
            ["الاسم", "رقم الحافظه", "التاريخ", "المبلغ", "توريد"],
            ["سارة", "H-8", "06/12/2026", "١٬٢٥٠٫٧٥", "1,100.25"],
          ],
        ],
      ]),
      "hafiza",
    );
    expect(result.hafiza).toHaveLength(1);
    expect(result.hafiza[0]).toMatchObject({
      name: "سارة",
      hafizaNo: "H-8",
      date: "2026-12-06",
      hafizaAmount: 1250.75,
      notifyAmount: 1100.25,
    });
  });

  it("imports journal rows even when the worksheet name contains statement/account words", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "كشف الحساب",
          [
            ["المجلس الطبي - بيانات القيود"],
            ["ملاحظة تمهيدية"],
            ["رقم القيد", "التاريخ", "البيان", "الحساب المدين", "الحساب الدائن", "مدين", "دائن"],
            ["J-101", "2026-12-01", "إثبات إيراد", "الصندوق", "الإيرادات", 1500, 1500],
          ],
        ],
      ]),
      "journal",
    );

    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "J-101",
      date: "2026-12-01",
      description: "إثبات إيراد",
      debitAccount: "الصندوق",
      creditAccount: "الإيرادات",
      debit: 1500,
      credit: 1500,
    });
  });

  it("does not route a regular journal table through the wide template parser", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "كشف اليومية",
          [
            [
              "رقم الاستمارة",
              "كشف التسوية",
              "التاريخ",
              "البيان",
              "الحساب المدين",
              "الحساب الدائن",
              "مدين",
              "دائن",
            ],
            ["001", "01", "2026-12-01", "القيد الأول", "الصندوق", "البنك", 900, 900],
            ["002", "02", "2026-12-02", "القيد الثاني", "المصروفات", "الصندوق", 250, 250],
            ["003", "03", "2026-12-03", "القيد الثالث", "الصندوق", "الإيرادات", 700, 700],
            ["004", "04", "2026-12-04", "القيد الرابع", "البنك", "الصندوق", 400, 400],
          ],
        ],
      ]),
      "journal",
    );

    expect(result.journal).toHaveLength(4);
    expect(result.journal.map((entry) => entry.debit)).toEqual([900, 250, 700, 400]);
    expect(result.journal.map((entry) => entry.credit)).toEqual([900, 250, 700, 400]);
  });

  it("finds journal headers after long cover sections and supports English aliases", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Sheet1",
          [
            ...Array.from({ length: 24 }, (_, index) => [`Cover note ${index + 1}`]),
            [
              "Entry Number",
              "Date",
              "Description",
              "Debit Account",
              "Credit Account",
              "Debit Amount",
              "Credit Amount",
            ],
            ["EN-22", "2026-12-02", "Opening entry", "Cash", "Revenue", "1,200.50", "1,200.50"],
          ],
        ],
      ]),
      "journal",
    );

    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "EN-22",
      date: "2026-12-02",
      description: "Opening entry",
      debitAccount: "Cash",
      creditAccount: "Revenue",
      debit: 1200.5,
      credit: 1200.5,
    });
  });

  it("imports journal aliases with uppercase headers and formatted Arabic amounts", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Ledger",
          [
            ...Array.from({ length: 18 }, (_, index) => [`Cover ${index + 1}`]),
            [
              "ENTRY NUMBER",
              "POSTING DATE",
              "NARRATIVE",
              "DEBIT ACCOUNT NAME",
              "CREDIT ACCOUNT NAME",
              "DR",
              "CR",
            ],
            ["J-104", "06/12/2026", "تحويل بنكي", "الصندوق", "البنك", "١٬٢٠٠٫٧٥", "1,200.75"],
          ],
        ],
      ]),
      "journal",
    );
    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "J-104",
      date: "2026-12-06",
      description: "تحويل بنكي",
      debitAccount: "الصندوق",
      creditAccount: "البنك",
      debit: 1200.75,
      credit: 1200.75,
    });
  });

  it("imports a generic journal sheet with one account and one amount column", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Sheet1",
          [
            ["Entry Number", "Date", "Description", "Account", "Amount", "Type"],
            ["J-105", "2026/12/06", "إيداع بنكي", "البنك", "١٬٣٠٠٫٢٥", "دائن"],
          ],
        ],
      ]),
      "journal",
    );
    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "J-105",
      date: "2026-12-06",
      description: "إيداع بنكي",
      account: "البنك",
      credit: 1300.25,
    });
  });

  it("does not parse a journal-named sheet without recognizable amount columns", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Journal",
          [
            ["عنوان عام"],
            ["Entry Number", "Date", "Narrative", "Debit Account", "Credit Account"],
            ["001", "2026-12-03", "Narrative only", "Cash", "Bank"],
          ],
        ],
      ]),
      "journal",
    );

    expect(result.journal).toHaveLength(0);
  });

  it("does not treat debit and credit account-name columns as amount columns", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Transactions",
          [
            ["رقم", "Date", "Description", "Debit Account", "Credit Account"],
            ["001", "2026-12-03", "Narrative only", "Cash", "Bank"],
          ],
        ],
      ]),
      "journal",
    );

    expect(result.journal).toHaveLength(0);
  });

  it("parses Arabic-Indic digits and Arabic thousands separators in journal amounts", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "اليومية",
          [
            ["رقم القيد", "التاريخ", "البيان", "الحساب المدين", "الحساب الدائن", "مدين", "دائن"],
            ["J-103", "2026-12-03", "توريد نقدي", "الصندوق", "البنك", "١٬٢٣٤٫٥٠", "1,234.50"],
          ],
        ],
      ]),
      "journal",
    );

    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]?.debit).toBe(1234.5);
    expect(result.journal[0]?.credit).toBe(1234.5);
  });

  it("imports journal rows without a date column using today's local date", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "القيود",
          [
            ["اسم الحساب", "البيان", "مدين", "دائن"],
            ["الصندوق", "إثبات نقدية", 1250, 0],
          ],
        ],
      ]),
      "journal",
    );
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      date: today,
      description: "إثبات نقدية",
      debit: 1250,
    });
  });

  it("keeps compound journal lines when only the first line has a description", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "قيود",
          [
            ["التاريخ", "البيان", "اسم الحساب", "مدين", "دائن"],
            ["2026-12-06", "قيد مركب", "الصندوق", 900, 0],
            ["2026-12-06", "", "البنك", 0, 900],
          ],
        ],
      ]),
      "journal",
    );
    expect(result.journal).toHaveLength(2);
    expect(result.journal[0]).toMatchObject({ description: "قيد مركب", debit: 900 });
    expect(result.journal[1]).toMatchObject({ description: "البنك", credit: 900 });
  });

  it("detects a generic Sheet1 journal worksheet using account and amount headers", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "Sheet1",
          [
            ["اسم الحساب", "مدين", "دائن"],
            ["الصندوق", 1500, 0],
            ["البنك", 0, 1500],
          ],
        ],
      ]),
      "journal",
    );
    expect(result.journal).toHaveLength(2);
    expect(result.journal[0]).toMatchObject({ account: "الصندوق", debit: 1500 });
    expect(result.journal[1]).toMatchObject({ account: "البنك", credit: 1500 });
  });

  it("falls back to the first numeric journal data row when headers are absent", async () => {
    const result = await importFromExcel(
      workbook([["2026", [["2026-12-06", "الصندوق", 725]]]]),
      "journal",
    );
    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      date: "2026-12-06",
      account: "الصندوق",
      debit: 725,
      description: "الصندوق",
    });
  });

  it("skips covers and merges installment sheets", () => {
    const rows = parseInstallmentsExcel(
      workbook([
        ["غلاف", [["غلاف الملف"], ["تعليمات الاستيراد"]]],
        [
          "أقساط 1",
          [
            ["اسم المتدرب", "رسوم الدراسة", "يناير"],
            ["أحمد", 3000, 500],
          ],
        ],
        [
          "أقساط 2",
          [
            ["اسم الطالب", "الرسوم الدراسية", "فبراير"],
            ["سارة", 2000, 700],
          ],
        ],
      ]),
      2026,
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.name)).toEqual(["أحمد", "سارة"]);
    expect(rows[0]).toMatchObject({ fees: 3000, payments: { يناير: 500 } });
    expect(rows[1]).toMatchObject({ fees: 2000, payments: { فبراير: 700 } });
  });

  it("skips clearly unrelated sheets before parsing a targeted hafiza import", async () => {
    const result = await importFromExcel(
      workbook([
        [
          "قيود اليومية",
          [
            ["رقم القيد", "التاريخ", "البيان", "مدين", "دائن"],
            ["J-1", "2026-12-01", "قيد لا يجب استيراده", 100, 100],
          ],
        ],
        [
          "الحساب الجاري",
          [
            ["الاسم", "البيان", "التاريخ", "الإيرادات", "المصروفات"],
            ["أحمد", "حركة لا يجب استيرادها", "2026-12-01", 100, 0],
          ],
        ],
        [
          "حوافظ",
          [
            ["الاسم", "رقم الحافظة", "التاريخ", "مبلغ الحافظة"],
            ["سارة", "H-9", "2026-12-02", "١٬٢٥٠٫٥٠"],
          ],
        ],
      ]),
      "hafiza",
    );
    expect(result.hafiza).toHaveLength(1);
    expect(result.hafiza[0]).toMatchObject({ name: "سارة", hafizaNo: "H-9", hafizaAmount: 1250.5 });
    expect(result.accounts).toHaveLength(0);
    expect(result.journal).toHaveLength(0);
  });

  it("imports all rows of multi-sheet hafiza workbooks", async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => [
      `اسم ${i}`,
      String(i + 1),
      "2026-12-06",
      1234,
      1000,
    ]);
    const result = await importFromExcel(
      workbook([
        ["غلاف", [["غلاف"]]],
        ["حوافظ", [["الاسم", "رقم الحافظة", "التاريخ", "مبلغ الحافظة", "مبلغ التوريد"], ...rows]],
      ]),
      "hafiza",
    );
    expect(result.hafiza).toHaveLength(1200);
    expect(result.hafiza[1199]?.hafizaNo).toBe("1200");
    expect(result.hafiza.reduce((sum, row) => sum + row.hafizaAmount, 0)).toBe(1480800);
  });

  it("imports usage values without confusing date and description", () => {
    const rows = parseUsageExcel(
      workbook([
        [
          "استخدامات",
          [
            ["رقم الاستمارة", "كشف التسوية", "التاريخ", "البيان", "مياه"],
            ["100", "1", "2026-12-06", "اختبار استخدامات", 125],
          ],
        ],
      ]),
      11,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ البيان: "اختبار استخدامات", مياه: 125 });
  });

  it("merges valid usage sheets and skips instruction sheets", () => {
    const rows = parseUsageExcel(
      workbook([
        ["تعليمات", [["يرجى إدخال البيانات في الصفحات التالية"]]],
        [
          "الصفحة 1",
          [
            ["رقم الاستمارة", "كشف التسوية", "التاريخ", "البيان", "مياه"],
            ["1", "1", "2026-11-01", "ماء أول", 25],
          ],
        ],
        [
          "الصفحة 2",
          [
            ["رقم الاستمارة", "كشف التسوية", "التاريخ", "البيان", "مياه"],
            ["2", "2", "2026-11-02", "ماء ثان", 35],
          ],
        ],
      ]),
      11,
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row["مياه"])).toEqual([25, 35]);
  });

  it("resolves trainee aliases, skips a cover sheet, and preserves registry number", () => {
    const result = parseTraineeFinancialExcel(
      workbook([
        ["تعليمات", [["هذا الملف يحتوي على قاعدة بيانات المتدربين"]]],
        [
          "البيانات",
          [
            ["معلومات المجلس"],
            ["رقم التسجيل", "اسم الطالب", "رقم الدفعة", "المساق", "رسوم التسجيل", "ملاحظة مخصصة"],
            ["R-9021", "أحمد", "السادسة", "باطنة", 10000, "تم التحقق"],
          ],
        ],
      ]),
    );
    expect(result.sourceSheets).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      "رقم السجل": "R-9021",
      "اسم المتدرب حسب الشهادة": "أحمد",
      "رسوم القيد والتسجيل": 10000,
    });
    expect(result.customColumns).toContain("ملاحظة مخصصة");
  });

  it("imports wide journal templates with dynamically discovered debit and credit columns", async () => {
    const rows: unknown[][] = Array.from({ length: 6 }, () => []);
    rows[0][5] = "دفتر اليومية العامة - العام المالي 2026م";
    rows[1][9] = "الجانب الدائن";
    rows[2][0] = "رقم الاستمارة";
    rows[2][1] = "كشف التسوية";
    rows[2][2] = "التاريخ";
    rows[2][3] = "البيان";
    rows[2][7] = "المبلغ الكلي";
    rows[2][11] = "المبلغ الاجمالي";
    rows[3][5] = "حساب الصندوق";
    rows[3][8] = "حساب عهدة مضاف";
    rows[3][9] = "حساب البنك";
    rows[3][13] = "حساب بنك مضاف";
    rows[4][0] = "DYN-001";
    rows[4][1] = "1";
    rows[4][2] = "2026-12-06";
    rows[4][3] = "قيد بأعمدة متغيرة";
    rows[4][8] = 875;
    rows[4][13] = 875;
    rows[4][7] = 875;
    rows[4][11] = 875;

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!ref"] = "A1:N6";
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "المجلس الطبي يومية");
    const result = await importFromExcel(
      XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
      "journal",
    );

    expect(result.journal).toHaveLength(1);
    expect(result.journal[0]).toMatchObject({
      formNo: "DYN-001",
      date: "2026-12-06",
      description: "قيد بأعمدة متغيرة",
      debitAccount: "حساب عهدة مضاف",
      creditAccount: "حساب بنك مضاف",
      debit: 875,
      credit: 875,
    });
  });

  it("imports journal entries beyond the previous row count without a fixed row limit", async () => {
    const entries = Array.from({ length: 1500 }, (_, index) => [
      `J-${index + 1}`,
      "2026-12-06",
      `قيد رقم ${index + 1}`,
      "الصندوق",
      "البنك",
      index + 1,
      index + 1,
    ]);
    const result = await importFromExcel(
      workbook([
        [
          "قيود اليومية",
          [
            ["رقم القيد", "التاريخ", "البيان", "الحساب المدين", "الحساب الدائن", "مدين", "دائن"],
            ...entries,
          ],
        ],
      ]),
      "journal",
    );

    expect(result.journal).toHaveLength(1500);
    expect(result.journal[1499]).toMatchObject({
      formNo: "J-1500",
      description: "قيد رقم 1500",
      debit: 1500,
      credit: 1500,
    });
  });
});
