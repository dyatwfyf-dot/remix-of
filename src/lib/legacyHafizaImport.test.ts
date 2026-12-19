import { afterEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { importLegacyHafizaExcel } from "./legacyHafizaImport";
import { useStore, type Hafiza } from "./store";

function workbook(sheets: [string, unknown[][]][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

const headers = [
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
];

const originalHafiza = useStore.getState().hafiza;
afterEach(() => {
  useStore.setState({ hafiza: originalHafiza, hafizas: originalHafiza });
});

describe("November 4 legacy Hafiza Excel import", () => {
  it("imports the standard Hafiza template fields and skips rows without name and number", async () => {
    const result = await importLegacyHafizaExcel(
      workbook([
        [
          "حوافظ",
          [
            headers,
            [
              1,
              "سارة",
              "السادسة",
              "باطنة",
              "06/12/2026",
              "H-9",
              "رسوم دراسية",
              1250.5,
              "07/12/2026",
              "N-9",
              1100.25,
            ],
            [2, "", "", "", "", "", "", 500, "", "", 400],
          ],
        ],
      ]),
    );

    expect(result.hafiza).toHaveLength(1);
    expect(result.hafiza[0]).toMatchObject({
      name: "سارة",
      batch: "السادسة",
      specialty: "باطنة",
      date: "2026-12-06",
      hafizaNo: "H-9",
      description: "رسوم دراسية",
      hafizaAmount: 1250.5,
      notifyDate: "2026-12-07",
      notifyNo: "N-9",
      notifyAmount: 1100.25,
    });
    expect(result.accounts).toEqual([]);
    expect(result.journal).toEqual([]);
  });

  it("keeps old multi-sheet classification and monthly-name precedence", async () => {
    const result = await importLegacyHafizaExcel(
      workbook([
        ["كشف حوافظ 2026", [headers, [1, "مستبعد", "", "", "", "X-1", "", 10, "", "", 10]]],
        [
          "قيود اليومية",
          [
            ["التاريخ", "البيان", "مدين", "دائن"],
            ["2026-12-06", "قيد", 100, 100],
          ],
        ],
        ["حوافظ 2026", [headers, [1, "سارة", "", "", "", "H-1", "", 100, "", "", 90]]],
        ["Sheet1", [headers, [1, "أحمد", "", "", "", "H-2", "", 200, "", "", 180]]],
      ]),
    );

    expect(result.hafiza.map((row) => [row.name, row.hafizaNo, row.hafizaAmount])).toEqual([
      ["سارة", "H-1", 100],
      ["أحمد", "H-2", 200],
    ]);
  });

  it("finds headers only within the first fifteen rows", async () => {
    const withinLimit = Array.from({ length: 14 }, (_, index) => [`غلاف ${index + 1}`]);
    const beyondLimit = Array.from({ length: 15 }, (_, index) => [`غلاف ${index + 1}`]);
    const dataRow = [1, "سارة", "", "", "", "H-15", "", 300, "", "", 250];

    const accepted = await importLegacyHafizaExcel(
      workbook([["حوافظ", [...withinLimit, headers, dataRow]]]),
    );
    const rejected = await importLegacyHafizaExcel(
      workbook([["حوافظ", [...beyondLimit, headers, dataRow]]]),
    );

    expect(accepted.hafiza).toHaveLength(1);
    expect(accepted.hafiza[0]?.hafizaNo).toBe("H-15");
    expect(rejected.hafiza).toHaveLength(0);
  });

  it("uses the old Number conversion without normalized Arabic or grouped amounts", async () => {
    const result = await importLegacyHafizaExcel(
      workbook([
        [
          "حوافظ",
          [
            headers,
            [1, "منسق", "", "", "", "F-1", "", "١٬٢٥٠٫٥٠", "", "", "1,100.25"],
            [2, "عادي", "", "", "", "F-2", "", "1250.50", "", "", "1100.25"],
          ],
        ],
      ]),
    );

    expect(result.hafiza[0]).toMatchObject({ hafizaAmount: 0, notifyAmount: 0 });
    expect(result.hafiza[1]).toMatchObject({ hafizaAmount: 1250.5, notifyAmount: 1100.25 });
  });

  it("skips a non-empty legacy journal template before ordinary Hafiza parsing", async () => {
    const rows: unknown[][] = Array.from({ length: 5 }, () => []);
    rows[1]![5] = "دفتر اليومية العامة";
    rows[3]![5] = "حساب النقدية";
    rows[4]![2] = "2026-12-06";
    rows[4]![3] = "قيد قديم";
    rows[4]![5] = 100;

    const result = await importLegacyHafizaExcel(workbook([["حوافظ", rows]]));
    expect(result.hafiza).toHaveLength(0);
  });

  it("appends imported Hafiza rows without replacing existing records", () => {
    const existing: Hafiza = {
      id: "existing",
      name: "موجود",
      batch: "",
      specialty: "",
      date: "2026-12-01",
      hafizaNo: "OLD-1",
      description: "",
      hafizaAmount: 50,
    };
    const imported: Hafiza = {
      id: "imported",
      name: "مستورد",
      batch: "",
      specialty: "",
      date: "2026-12-06",
      hafizaNo: "NEW-1",
      description: "",
      hafizaAmount: 75,
      notifyAmount: 70,
    };
    useStore.setState({ hafiza: [existing], hafizas: [existing] });

    useStore.getState().importData({ hafiza: [imported] });

    const rows = useStore.getState().hafiza;
    expect(rows.map((row) => row.id)).toEqual(["existing", "imported"]);
    expect(rows[0]).toEqual(existing);
    expect(rows[1]).toMatchObject({ hafizaAmount: 75, notifyAmount: 70 });
    expect(useStore.getState().hafizas).toEqual(rows);
  });
});
