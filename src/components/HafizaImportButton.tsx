import { useRef } from "react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { importLegacyHafizaExcelInWorker } from "@/lib/legacyHafizaExcelWorkerClient";

// Restores the November 4 Hafiza file-control behavior and messages exactly.
export default function HafizaImportButton() {
  const ref = useRef<HTMLInputElement>(null);
  const importData = useStore((state) => state.importData);

  const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = await importLegacyHafizaExcelInWorker(file);
      const count = data.hafiza.length;
      if (!count) {
        toast.error("لم يتم العثور على بيانات حافظة في الملف");
      } else {
        importData(data);
        toast.success(`تم استيراد ${count} حافظة`);
      }
    } catch (error) {
      console.error(error);
      toast.error("فشل قراءة الملف");
    }
    if (ref.current) ref.current.value = "";
  };

  return (
    <label className="px-3 py-1.5 border-2 border-primary text-White rounded-lg text-sm font-semibold cursor-pointer hover:bg-primary/5 inline-flex items-center gap-1">
      استيراد Excel
      <input ref={ref} type="file" accept=".xlsx,.xls" onChange={onFile} className="hidden" />
    </label>
  );
}
