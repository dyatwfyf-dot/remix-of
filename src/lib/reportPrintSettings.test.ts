import { describe, expect, it } from "vitest";
import { resolveReportPrintSettings } from "./reportPrintSettings";

describe("shared report paper settings", () => {
  it("uses portrait through seven columns and landscape above seven", () => {
    expect(resolveReportPrintSettings({}, 7).orientation).toBe("portrait");
    expect(resolveReportPrintSettings({}, 8).orientation).toBe("landscape");
  });

  it("preserves the user's orientation, paper and exact margin", () => {
    expect(
      resolveReportPrintSettings({ pageSize: "A3", orientation: "portrait", marginMm: 6 }, 12),
    ).toEqual({ pageSize: "A3", orientation: "portrait", marginMm: 6 });
    expect(resolveReportPrintSettings({ pageSize: "Letter", marginMm: 5 }, 4).marginMm).toBe(5);
    expect(resolveReportPrintSettings({ marginMm: 0 }, 4).marginMm).toBe(0);
  });

  it("falls back to safe margins for invalid input", () => {
    expect(resolveReportPrintSettings({ marginMm: Number.NaN }, 4).marginMm).toBe(3);
    expect(resolveReportPrintSettings({ marginMm: -2 }, 4).marginMm).toBe(0);
    expect(resolveReportPrintSettings({ marginMm: 45 }, 4).marginMm).toBe(30);
  });
});
