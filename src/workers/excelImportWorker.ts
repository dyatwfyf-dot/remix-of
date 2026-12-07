import { importFromExcel, type ImportKind } from "@/lib/exportImport";
import { parseInstallmentsExcel } from "@/lib/parseInstallmentsExcel";
import { parseUsageExcel } from "@/lib/parseUsageExcel";
import { parseTraineeFinancialExcel } from "@/lib/parseTraineeFinancialExcel";

export type ExcelWorkerRequest =
  | { mode: "shared"; buffer: ArrayBuffer; name: string; kind: ImportKind; journalImportMode?: "legacy" | "adaptive" }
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
      const installments = parseInstallmentsExcel(buffer, request.year);
      self.postMessage({ ok: true, data: installments });
      return;
    }

    if (request.mode === "trainee-financials") {
      self.postMessage({ ok: true, data: parseTraineeFinancialExcel(buffer) });
      return;
    }

    if (request.mode === "usage") {
      const rows = parseUsageExcel(buffer, request.importMonthId);
      self.postMessage({ ok: true, data: rows });
      return;
    }

    // ملاحظة: لا نستخدم `new File(...)` هنا — منشئ File غير موثوق داخل
    // Web Worker على بعض متصفحات أندرويد/شاومي ويفشل بصمت بدون أن
    // يصل الخطأ إلى catch. نمرر الـ ArrayBuffer مباشرة بدلاً من ذلك.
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