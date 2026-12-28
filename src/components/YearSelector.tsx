import { useEffect, useRef } from "react";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { useAvailableYears, useStore } from "@/lib/store";
import { useFiscalYear } from "@/lib/fiscalYear";

// قائمة «السنة المالية»: تحفظ آخر اختيار، وتتيح إضافة السنة التالية بضغطة واحدة.
export default function YearSelector() {
  const years = useAvailableYears();
  const selectedYear = useFiscalYear((s) => s.year);
  const setFiscalYear = useFiscalYear((s) => s.setYear);
  const setSelectedYear = useStore((s) => s.setSelectedYear);
  const storedSelectedYear = useStore((s) => s.selectedYear);
  const previousStoredYear = useRef(storedSelectedYear);
  const startNewYear = useStore((s) => s.startNewYear);
  const initializeThroughYear = (year: number) => {
    for (let current = 2027; current <= year; current += 1) startNewYear(current);
  };

  const nextYear = Math.max(...years, selectedYear) + 1;

  useEffect(() => {
    setSelectedYear(selectedYear);
  }, [selectedYear, setSelectedYear]);

  useEffect(() => {
    if (previousStoredYear.current !== storedSelectedYear && storedSelectedYear !== selectedYear) {
      setFiscalYear(storedSelectedYear);
    }
    previousStoredYear.current = storedSelectedYear;
  }, [storedSelectedYear, selectedYear, setFiscalYear]);

  const handleAddYear = () => {
    if (
      !confirm(
        `إنشاء السنة المالية ${nextYear}؟\nسيتم نسخ المتدربين وترحيل المتبقي، وتبقى بيانات السنوات السابقة كما هي.`,
      )
    ) {
      return;
    }
    initializeThroughYear(nextYear);
    setFiscalYear(nextYear);
    toast.success(`تم إنشاء السنة المالية ${nextYear}`);
  };

  return (
    <div className="flex shrink-0 items-center gap-1" dir="rtl">
      <label className="whitespace-nowrap text-[10px] font-bold text-white/90 sm:text-[11px]">
        السنة
      </label>
      <select
        value={selectedYear}
        onChange={(e) => {
          const year = Number(e.target.value);
          if (year > 2026) initializeThroughYear(year);
          setFiscalYear(year);
          setSelectedYear(year);
        }}
        className="max-w-[4.2rem] rounded-md border border-white/40 bg-white/15 px-1.5 py-0.5 text-[11px] font-extrabold text-white outline-none focus:ring-2 focus:ring-white/60 sm:text-xs"
        aria-label="السنة المالية"
      >
        {years.map((y) => (
          <option key={y} value={y} className="text-slate-900">
            {y}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={handleAddYear}
        className="flex items-center gap-0.5 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#2e6b8a] shadow-sm active:scale-[0.97] sm:text-[11px]"
        title={`إضافة سنة ${nextYear}`}
      >
        <CalendarPlus className="h-3 w-3 shrink-0" />
        <span>{nextYear}</span>
      </button>
    </div>
  );
}
