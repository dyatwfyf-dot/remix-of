import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runExcelWithFallback, WorkerUnavailableError } from "./excelImportTransport";

describe("Excel worker fallback safety", () => {
  it("recovers the exact bytes after a worker takes ownership and fails", async () => {
    const file = new File([new Uint8Array([10, 20, 30])], "small.xlsx");
    const bytes = await runExcelWithFallback(file, async (buffer) => {
      structuredClone(buffer, { transfer: [buffer] });
      assert.equal(buffer.byteLength, 0);
      throw new WorkerUnavailableError("worker startup failed");
    }, async (buffer) => [...new Uint8Array(buffer)]);
    assert.deepEqual(bytes, [10, 20, 30]);
  });

  it("does not treat a detached large file as a small fallback file", async () => {
    const file = new File([new Uint8Array(256 * 1024 + 1)], "large.xlsx");
    let fallbackCalls = 0;
    await assert.rejects(runExcelWithFallback(file, async (buffer) => {
      structuredClone(buffer, { transfer: [buffer] });
      throw new WorkerUnavailableError("worker stopped");
    }, async () => { fallbackCalls++; return []; }));
    assert.equal(fallbackCalls, 0);
  });

  it("does not retry invalid-file errors on the main thread", async () => {
    let fallbackCalls = 0;
    const error = new Error("invalid workbook");
    await assert.rejects(runExcelWithFallback(new File(["data"], "bad.xlsx"), async () => {
      throw error;
    }, async () => { fallbackCalls++; return []; }), error);
    assert.equal(fallbackCalls, 0);
  });

  it("uses the fallback when a worker cannot be constructed without losing bytes", async () => {
    assert.deepEqual(await runExcelWithFallback(new File([new Uint8Array([7, 8])], "small.xlsx"),
      async () => { throw new WorkerUnavailableError("unavailable"); },
      async (buffer) => [...new Uint8Array(buffer)]), [7, 8]);
  });

  it("enforces the configured file limit before starting the worker", async () => {
    let started = false;
    await assert.rejects(runExcelWithFallback(new File([new Uint8Array(21)], "oversized.xlsx"),
      async () => { started = true; return []; }, async () => [], { maxFileBytes: 20 }));
    assert.equal(started, false);
  });
});