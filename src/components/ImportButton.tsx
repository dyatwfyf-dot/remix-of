import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { ImportKind } from "@/lib/exportImport";
import { importExcelInWorker } from "@/lib/excelImportWorkerClient";
import { excelImportErrorMessage } from "@/lib/excelImportError";

const LABELS: Record<ImportKind, string> = {
  hafiza: "حافظة",
  account: "حساب",
  journal: "قيد",
  installments: "قسط",
  revenue: "إيراد",
  monthly: "كشف",
};

export default function ImportButton({ kind }: { kind: ImportKind }) {
  const ref = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const [importing, setImporting] = useState(false);
  const importData = useStore((s) => s.importData);

  const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    if (kind === "journal") {
      try {
        const data = await importExcelInWorker(file, kind);
        const count = data.journal.length;
        if (!count) toast.error("لم يتم العثور على بيانات قيد في الملف");
        else { importData(data); toast.success(`تم استيراد ${count} قيد`); }
      } catch (error) {
        console.error("[Excel] Journal import failed", error);
        toast.error("فشل قراءة الملف");
      }
      if (ref.current) ref.current.value = "";
      return;
    }
    if (busy.current) {
      input.value = "";
      return;
    }

    busy.current = true;
    setImporting(true);
    const loadingToast = toast.loading(
      kind === "journal" ? "جارٍ تحليل قيود اليومية…" : "جارٍ قراءة ملف Excel…",
    );

    try {
      const data = await importExcelInWorker(file, kind);
      const count =
        kind === "account" ? data.accounts.length :
        kind === "revenue" ? Object.keys(data.revenue).length :
        kind === "monthly" ? data.journal.length :
        kind === "hafiza" ? data.hafiza.length :
        kind === "journal" ? data.journal.length :
        data.installments.length;

      if (!count) {
        if (kind === "journal") {
          throw new Error(
            "لم يتم العثور على قيود قابلة للاستيراد. تحقق من وجود أعمدة التاريخ والبيان والمدين والدائن، وأن صف العناوين يحتوي على هذه الحقول.",
          );
        }
        toast.error(`لم يتم العثور على بيانات ${LABELS[kind]} في الملف`);
        return;
      }

      importData(data);
      toast.success(
        kind === "journal"
          ? `تم استيراد ${count} قيد يومية بنجاح`
          : `تم استيراد ${count} ${LABELS[kind]}`,
      );
    } catch (error) {
      console.error(`[Excel] ${kind} import failed`, error);
      toast.error(excelImportErrorMessage(error));
    } finally {
      toast.dismiss(loadingToast);
      busy.current = false;
      setImporting(false);
      input.value = "";
    }
  };

  // Keep the legacy label/input mounted for menu-based actions so the native
  // file picker can deliver its selection even when the surrounding menu closes.
  if (kind === "account" || kind === "journal" || kind === "hafiza") {
    return (
      <label
        aria-busy={importing}
        className="px-3 py-1.5 border-2 border-primary text-White rounded-lg text-sm font-semibold cursor-pointer hover:bg-primary/5 inline-flex items-center gap-1"
      >
        {importing ? "جارٍ الاستيراد…" : "استيراد Excel"}
        <input
          ref={ref}
          type="file"
          accept=".xlsx,.xls"
          onChange={onFile}
          disabled={importing}
          className="hidden"
        />
      </label>
    );
  }

  return (
    <span className="inline-flex">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={importing}
        onClick={() => ref.current?.click()}
      >
        <FileSpreadsheet aria-hidden="true" />
        {importing ? "جارٍ الاستيراد…" : "استيراد Excel"}
      </Button>
      <input
        ref={ref}
        type="file"
        accept=".xlsx,.xls"
        onChange={onFile}
        disabled={importing}
        className="hidden"
      />
    </span>
  );
}
