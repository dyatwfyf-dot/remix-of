import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveReportPrintSettings } from "./reportPrintSettings";

describe("shared report paper settings", () => {
  it("uses portrait through seven columns and landscape above seven", () => {
    assert.equal(resolveReportPrintSettings({}, 7).orientation, "portrait");
    assert.equal(resolveReportPrintSettings({}, 8).orientation, "landscape");
  });
  it("preserves the user's orientation, paper and exact margin", () => {
    assert.deepEqual(resolveReportPrintSettings({ pageSize: "A3", orientation: "portrait", marginMm: 6 }, 12),
      { pageSize: "A3", orientation: "portrait", marginMm: 6 });
    assert.equal(resolveReportPrintSettings({ pageSize: "Letter", marginMm: 5 }, 4).marginMm, 5);
    assert.equal(resolveReportPrintSettings({ marginMm: 0 }, 4).marginMm, 0);
  });
  it("falls back to safe margins for invalid input", () => {
    assert.equal(resolveReportPrintSettings({ marginMm: Number.NaN }, 4).marginMm, 3);
    assert.equal(resolveReportPrintSettings({ marginMm: -2 }, 4).marginMm, 0);
    assert.equal(resolveReportPrintSettings({ marginMm: 45 }, 4).marginMm, 30);
  });
});