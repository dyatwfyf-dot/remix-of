export class WorkerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerUnavailableError";
  }
}

// File size remains trustworthy after the worker takes ownership of its buffer.
export async function runExcelWithFallback<T>(
  file: File,
  run: ((buffer: ArrayBuffer) => Promise<T>) | null,
  fallback: (buffer: ArrayBuffer) => Promise<T>,
  options: { maxFileBytes?: number; maxFallbackBytes?: number } = {},
): Promise<T> {
  const maxFallbackBytes = options.maxFallbackBytes ?? 256 * 1024;
  if (options.maxFileBytes !== undefined && file.size > options.maxFileBytes) {
    throw new Error(
      `حجم الملف يتجاوز الحد الآمن (${Math.round(options.maxFileBytes / (1024 * 1024))} ميجابايت). قسّم الملف ثم أعد الاستيراد.`,
    );
  }
  const buffer = await file.arrayBuffer();
  if (!buffer.byteLength) throw new Error("الملف فارغ أو تعذر قراءة محتواه.");
  if (!run) {
    if (file.size <= maxFallbackBytes) return fallback(buffer);
    throw new Error("متصفح الجهاز لا يدعم عامل Excel اللازم لاستيراد هذا الملف بأمان.");
  }
  try {
    return await run(buffer);
  } catch (error) {
    if (!(error instanceof WorkerUnavailableError)) throw error;
    if (file.size > maxFallbackBytes) {
      const detail = error instanceof Error ? error.message.trim() : "";
      throw new Error(
        detail
          ? `تعذر تشغيل محلل Excel بالخلفية: ${detail}. حدّث المتصفح أو Android System WebView ثم أعد المحاولة.`
          : "تعذر تشغيل محلل Excel بالخلفية. حدّث المتصفح أو Android System WebView ثم أعد المحاولة.",
      );
    }
    // Re-read only bounded small files when transfer detached the original buffer.
    const readableBuffer = buffer.byteLength ? buffer : await file.arrayBuffer();
    return fallback(readableBuffer);
  }
}
