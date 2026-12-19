import type { Installment, TraineeFinancialRecord } from "./store";
import type { ImportKind } from "./exportImport";
import type { ExcelWorkerRequest } from "@/workers/excelImportWorker";
import ExcelImportWorker from "../workers/excelImportWorker?worker";
import { MAX_INSTALLMENT_IMPORT_BYTES } from "./installmentImportLimits";
import { runExcelWithFallback, WorkerUnavailableError } from "./excelImportTransport";

type WorkerSuccess<T> = { ok: true; data: T };
type WorkerFailure = { ok: false; error: string };
type WorkerResponse<T> = WorkerSuccess<T> | WorkerFailure;

const WORKER_TIMEOUT_MS = 60_000;

function runWorker<T>(
  request: ExcelWorkerRequest,
  transfer: ArrayBuffer,
  timeoutMessage = "استغرق تحليل ملف Excel وقتاً أطول من المتوقع. تم إيقاف المهمة لحماية التطبيق؛ جرّب حفظ الورقة المطلوبة فقط أو تقسيم الملف.",
): Promise<T> {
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
      finish(() => reject(new WorkerUnavailableError(timeoutMessage)));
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

async function runWithLegacyFallback<T>(
  file: File,
  request: (buffer: ArrayBuffer) => ExcelWorkerRequest,
  fallback: (buffer: ArrayBuffer) => Promise<T>,
  options: { maxFileBytes?: number; maxFallbackBytes?: number; timeoutMessage?: string } = {},
): Promise<T> {
  return runExcelWithFallback(
    file,
    typeof Worker === "undefined"
      ? null
      : (buffer) =>
          runWorker<T>(
            request(buffer),
            buffer,
            options.timeoutMessage || "استغرق تحليل ملف Excel وقتاً أطول من المتوقع.",
          ),
    fallback,
    {
      maxFileBytes: options.maxFileBytes,
      maxFallbackBytes: options.maxFallbackBytes ?? 256 * 1024,
    },
  );
}

function runWithFallback<T>(
  file: File,
  request: (buffer: ArrayBuffer) => ExcelWorkerRequest,
  fallback: (buffer: ArrayBuffer) => Promise<T>,
  options: { maxFileBytes?: number; maxFallbackBytes?: number } = {},
): Promise<T> {
  return runExcelWithFallback(
    file,
    typeof Worker === "undefined" ? null : (buffer) => runWorker<T>(request(buffer), buffer),
    fallback,
    { maxFileBytes: 20 * 1024 * 1024, maxFallbackBytes: 256 * 1024, ...options },
  );
}

export function importExcelInWorker(file: File, kind: ImportKind) {
  const run =
    kind === "account" || kind === "journal" || kind === "hafiza"
      ? runWithLegacyFallback
      : runWithFallback;
  return run(
    file,
    (buffer) => ({
      mode: "shared",
      buffer,
      name: file.name,
      kind,
      ...(kind === "journal" ? { journalImportMode: "legacy" as const } : {}),
    }),
    async (buffer) => {
      const { importFromExcel } = await import("./exportImport");
      return importFromExcel(buffer, kind, file.name, {
        journalMode: kind === "journal" ? "legacy" : "adaptive",
      });
    },
  );
}

export function importUsageInWorker(file: File, importMonthId: number) {
  return runWithFallback(
    file,
    (buffer) => ({ mode: "usage", buffer, importMonthId }),
    async (buffer) => {
      const { parseUsageExcel } = await import("./parseUsageExcel");
      return parseUsageExcel(buffer, importMonthId);
    },
  );
}

export function importInstallmentsInWorker(file: File, year: 2025 | 2026) {
  return runWithFallback(
    file,
    (buffer) => ({ mode: "installments", buffer, year }),
    async (buffer) => {
      const { parseInstallmentsExcel } = await import("./parseInstallmentsExcel");
      return parseInstallmentsExcel(buffer, year);
    },
    {
      maxFileBytes: MAX_INSTALLMENT_IMPORT_BYTES,
      maxFallbackBytes: 256 * 1024,
    },
  ) as Promise<Installment[]>;
}

export function importTraineeFinancialsInWorker(file: File) {
  return runWithFallback(
    file,
    (buffer) => ({ mode: "trainee-financials", buffer }),
    async (buffer) => {
      const { parseTraineeFinancialExcel } = await import("./parseTraineeFinancialExcel");
      return parseTraineeFinancialExcel(buffer);
    },
  ) as Promise<{
    records: TraineeFinancialRecord[];
    customColumns: string[];
    sourceSheets: number;
  }>;
}
