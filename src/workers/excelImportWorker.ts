import type { ImportKind } from "@/lib/exportImport";

export type ExcelWorkerRequest =
  | { mode: "shared"; buffer: ArrayBuffer; name: string; kind: ImportKind }
  | { mode: "installments"; buffer: ArrayBuffer; year: 2025 | 2026 }
  | { mode: "usage"; buffer: ArrayBuffer; importMonthId: number }
  | { mode: "trainee-financials"; buffer: ArrayBuffer };

self.onmessage = async (event: MessageEvent<ExcelWorkerRequest>) => {
  try {
    const request = event.data;
    if (request.mode === "installments") {
      const { parseInstallmentsExcel } = await import("@/lib/parseInstallmentsExcel");
      const installments = parseInstallmentsExcel(request.buffer, request.year);
      self.postMessage({ ok: true, data: installments });
      return;
    }

    if (request.mode === "trainee-financials") {
      const { parseTraineeFinancialExcel } = await import("@/lib/parseTraineeFinancialExcel");
      self.postMessage({ ok: true, data: parseTraineeFinancialExcel(request.buffer) });
      return;
    }

    if (request.mode === "usage") {
      const { parseUsageExcel } = await import("@/lib/parseUsageExcel");
      const rows = parseUsageExcel(request.buffer, request.importMonthId);
      self.postMessage({ ok: true, data: rows });
      return;
    }

    // ملاحظة: لا نستخدم `new File(...)` هنا — منشئ File غير موثوق داخل
    // Web Worker على بعض متصفحات أندرويد/شاومي ويفشل بصمت بدون أن
    // يصل الخطأ إلى catch. نمرر الـ ArrayBuffer مباشرة بدلاً من ذلك.
    const { importFromExcel } = await import("@/lib/exportImport");
    const data = await importFromExcel(request.buffer, request.kind, request.name);
    self.postMessage({ ok: true, data });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
