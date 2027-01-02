import { describe, expect, it } from "vitest";
import { nextPdfPageEnd } from "./reportPdfPagination";

describe("PDF page boundaries", () => {
  it("keeps a normal row together", () => {
    expect(nextPdfPageEnd(0, 100, 300, [{ top: 80, bottom: 120 }])).toBe(80);
  });
  it("keeps short reports on one page", () => {
    expect(nextPdfPageEnd(0, 100, 50, [{ top: 20, bottom: 50 }])).toBe(50);
  });
  it("advances through a row taller than a page without losing content", () => {
    const rows = [{ top: 20, bottom: 250 }];
    expect(nextPdfPageEnd(0, 100, 250, rows)).toBe(100);
    expect(nextPdfPageEnd(100, 100, 250, rows)).toBe(200);
    expect(nextPdfPageEnd(200, 100, 250, rows)).toBe(250);
  });
});
