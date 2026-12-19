import type { ExcelWorkerRequest } from "@/workers/excelImportWorker";
import ExcelImportWorker from "../workers/excelImportWorker?worker";
import type { LegacyHafizaImportResult } from "./legacyHafizaImport";

type WorkerSuccess<T> = { ok: true; data: T };
type WorkerFailure = { ok: false; error: string };
type WorkerResponse<T> = WorkerSuccess<T> | WorkerFailure;

const WORKER_TIMEOUT_MS = 60_000;
const MAX_MAIN_THREAD_FALLBACK_BYTES = 256 * 1024;

class WorkerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerUnavailableError";
  }
}

function runWorker<T>(request: ExcelWorkerRequest, transfer: ArrayBuffer): Promise<T> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new ExcelImportWorker();
    } catch (error) {
      reject(
        new WorkerUnavailableError(
          error instanceof Error ? error.message : "تعذر تشغيل عامل استيراد Excel",
        ),
      );
      return;
    }

    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      worker.terminate();
      callback();
    };
    const timeoutId = setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            "استغرق تحليل ملف الأقساط وقتاً أطول من المتوقع. تم إيقاف المهمة لحماية التطبيق؛ جرّب حفظ الورقة المطلوبة فقط أو تقسيم الملف.",
          ),
        ),
      );
    }, WORKER_TIMEOUT_MS);

    worker.onmessage = (event: MessageEvent<WorkerResponse<T>>) => {
      finish(() => {
        if (event.data?.ok) resolve(event.data.data);
        else reject(new Error(event.data?.error || "تعذر تحليل ملف Excel"));
      });
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish(() =>
        reject(
          new WorkerUnavailableError(event.message || "توقف عامل قراءة Excel قبل إكمال المهمة"),
        ),
      );
    };
    worker.onmessageerror = () => {
      finish(() => reject(new Error("تعذر نقل نتيجة تحليل Excel إلى التطبيق")));
    };

    try {
      worker.postMessage(request, [transfer]);
    } catch (error) {
      finish(() => reject(error instanceof Error ? error : new Error(String(error))));
    }
  });
}

export function importLegacyHafizaExcelInWorker(file: File): Promise<LegacyHafizaImportResult> {
  return (async () => {
    const originalSize = file.size;
    const buffer = await file.arrayBuffer();
    const fallback = async (readableBuffer: ArrayBuffer) => {
      const { importLegacyHafizaExcel } = await import("./legacyHafizaImport");
      return importLegacyHafizaExcel(readableBuffer, file.name);
    };

    if (typeof Worker === "undefined") {
      if (originalSize <= MAX_MAIN_THREAD_FALLBACK_BYTES) return fallback(buffer);
      throw new Error("متصفح الجهاز لا يدعم عامل Excel اللازم لاستيراد هذا الملف بأمان.");
    }

    try {
      return await runWorker<LegacyHafizaImportResult>(
        {
          mode: "shared",
          buffer,
          name: file.name,
          kind: "hafiza",
          hafizaImportMode: "legacy",
        },
        buffer,
      );
    } catch (error) {
      if (
        error instanceof WorkerUnavailableError &&
        originalSize <= MAX_MAIN_THREAD_FALLBACK_BYTES
      ) {
        console.warn(
          "[Excel] Legacy Hafiza worker unavailable; using bounded small-file fallback",
          error,
        );
        // Transfer can detach the first buffer. Re-read only a bounded small file
        // so the historical fallback never loses the selected input data.
        const readableBuffer = buffer.byteLength ? buffer : await file.arrayBuffer();
        return fallback(readableBuffer);
      }
      if (error instanceof WorkerUnavailableError) {
        throw new Error(
          "تعذر تشغيل محلل Excel بالخلفية. حدّث Android System WebView ثم أعد المحاولة.",
        );
      }
      throw error;
    }
  })();
}
