import { describe, expect, it } from "vitest";
import { runExcelWithFallback, WorkerUnavailableError } from "./excelImportTransport";

describe("Excel worker fallback safety", () => {
  it("recovers exact bytes after a worker takes ownership and fails", async () => {
    const file = new File([new Uint8Array([10, 20, 30])], "small.xlsx");
    const bytes = await runExcelWithFallback(
      file,
      async (buffer) => {
        structuredClone(buffer, { transfer: [buffer] });
        expect(buffer.byteLength).toBe(0);
        throw new WorkerUnavailableError("worker startup failed");
      },
      async (buffer) => [...new Uint8Array(buffer)],
    );
    expect(bytes).toEqual([10, 20, 30]);
  });

  it("does not fall back for a large file after buffer transfer", async () => {
    const file = new File([new Uint8Array(256 * 1024 + 1)], "large.xlsx");
    let fallbackCalls = 0;
    await expect(
      runExcelWithFallback(
        file,
        async (buffer) => {
          structuredClone(buffer, { transfer: [buffer] });
          throw new WorkerUnavailableError("worker stopped");
        },
        async () => {
          fallbackCalls += 1;
          return [];
        },
      ),
    ).rejects.toThrow();
    expect(fallbackCalls).toBe(0);
  });

  it("does not retry invalid-file errors on the main thread", async () => {
    let fallbackCalls = 0;
    const error = new Error("invalid workbook");
    await expect(
      runExcelWithFallback(
        new File(["data"], "bad.xlsx"),
        async () => {
          throw error;
        },
        async () => {
          fallbackCalls += 1;
          return [];
        },
      ),
    ).rejects.toBe(error);
    expect(fallbackCalls).toBe(0);
  });

  it("uses fallback when worker construction is unavailable without losing bytes", async () => {
    const bytes = await runExcelWithFallback(
      new File([new Uint8Array([7, 8])], "small.xlsx"),
      async () => {
        throw new WorkerUnavailableError("unavailable");
      },
      async (buffer) => [...new Uint8Array(buffer)],
    );
    expect(bytes).toEqual([7, 8]);
  });

  it("enforces configured file limit before starting the worker", async () => {
    let started = false;
    await expect(
      runExcelWithFallback(
        new File([new Uint8Array(21)], "oversized.xlsx"),
        async () => {
          started = true;
          return [];
        },
        async () => [],
        { maxFileBytes: 20 },
      ),
    ).rejects.toThrow(/الحد الآمن/);
    expect(started).toBe(false);
  });
});
