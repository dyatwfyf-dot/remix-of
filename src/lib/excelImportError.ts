export function excelImportErrorMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error ?? "");
  if (!detail) return "تعذر استيراد ملف Excel. أعد اختيار الملف ثم حاول مجدداً.";
  if (/password|encrypted|encrypt/i.test(detail))
    return "ملف Excel محمي بكلمة مرور. احفظ نسخة غير محمية ثم أعد الاستيراد.";
  if (/unsupported|invalid|zip|corrupt|unrecognized|CFB|Bad compressed/i.test(detail))
    return "تعذر قراءة محتوى الملف. افتحه في Excel واحفظ نسخة جديدة بصيغة XLSX ثم أعد الاستيراد.";
  return `تعذر الاستيراد: ${detail}`;
}
