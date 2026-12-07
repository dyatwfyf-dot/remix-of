import type { ImportKind } from "@/lib/exportImport";

export type ExcelWorkerRequest =
  | {
      mode: "shared";
      buffer: ArrayBuffer;
      name: string;
      kind: ImportKind;
      journalImportMode?: "legacy" | "adaptive";
      hafizaImportMode?: "legacy";
    }
  | { mode: "installments"; buffer: ArrayBuffer; year: 2025 | 2026 }
  | { mode: "usage"; buffer: ArrayBuffer; importMonthId: number }
  | { mode: "trainee-financials"; buffer: ArrayBuffer };

self.onmessage = async (event: MessageEvent<ExcelWorkerRequest>) => {
  try {
    const request = event.data;
    const buffer = request.buffer;
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) {
      throw new Error("الملف فارغ أو تعذر قراءة محتواه.");
    }
    if (request.mode === "installments") {
      const { parseInstallmentsExcel } = await import("@/lib/parseInstallmentsExcel");
      const installments = parseInstallmentsExcel(buffer, request.year);
      self.postMessage({ ok: true, data: installments });
      return;
    }

    if (request.mode === "trainee-financials") {
      const { parseTraineeFinancialExcel } = await import("@/lib/parseTraineeFinancialExcel");
      self.postMessage({ ok: true, data: parseTraineeFinancialExcel(buffer) });
      return;
    }

    if (request.mode === "usage") {
      const { parseUsageExcel } = await import("@/lib/parseUsageExcel");
      const rows = parseUsageExcel(buffer, request.importMonthId);
      self.postMessage({ ok: true, data: rows });
      return;
    }

    // لا ننشئ File داخل العامل؛ نمرر ArrayBuffer مباشرة لدعم متصفحات أندرويد.
    if (request.hafizaImportMode === "legacy") {
      const { importLegacyHafizaExcel } = await import("@/lib/legacyHafizaImport");
      const data = await importLegacyHafizaExcel(buffer, request.name);
      self.postMessage({ ok: true, data });
      return;
    }
    const { importFromExcel } = await import("@/lib/exportImport");
    const data = await importFromExcel(buffer, request.kind, request.name, {
      journalMode: request.journalImportMode,
    });
    self.postMessage({ ok: true, data });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
