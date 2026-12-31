import "./ReportsTab.css";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BarChart3,
  ClipboardList,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  DollarSign,
  FileText,
  Printer,
  Plus,
  Trash2,
  TrendingUp,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { useStore, type Account, type Installment, type TraineeFinancialRecord } from "@/lib/store";
import { isRegistrationFeeDescription } from "@/lib/feeClassification";
import { isInactiveTraineeStatus } from "@/lib/traineeFeeNotifications";
import { readYearNumber, writeYearNumber } from "@/lib/fiscalYear";
import TabActions, { type TabCol } from "./TabActions";
import PrintSettingsModal, { type InstallmentsPrintSettings } from "./PrintSettingsModal";
import { toast } from "sonner";
import { useReportDate } from "@/lib/reportDate";
import {
  openBrowserPrintPreview,
  reserveBrowserPrintPreviewWindow,
} from "@/lib/browserPrintPreview";
import { isNativePrintingAvailable } from "@/lib/nativePrinter";
import { downloadReportPdf, reportDocumentCss } from "@/lib/reportPdf";
import { escapeHtml } from "@/lib/printTableHtml";
import { formatMoney } from "@/lib/format";
import {
  reportArabicFontFacesCss,
  reportArabicFontStack,
  reportHeadingFontStack,
  reportDataFontStack,
} from "@/lib/reportArabicFonts";
import revenueSchema from "@/data/revenueTemplate.json";

type ReportSource =
  | "youssefLoan"
  | "tawfiqCustody"
  | "account"
  | "hafiza"
  | "expenses"
  | "revenue"
  | "combined"
  | "trainee"
  | "feeTotals"
  | "traineeFeeStatus";

type PeriodType = "all" | "month" | "quarter" | "half" | "year";
type TraineeGrouping = "month" | "year";
type TraineeDisplayMode = "detail" | "summary" | "both";

const REPORT_SOURCE_STORAGE_KEY = "reports-last-selected-source-v1";
const REPORT_SOURCES: readonly ReportSource[] = [
  "youssefLoan",
  "tawfiqCustody",
  "account",
  "hafiza",
  "expenses",
  "revenue",
  "combined",
  "trainee",
  "feeTotals",
  "traineeFeeStatus",
];

type ReportPickerOption = { value: string; label: string };

function ReportOptionPicker({
  label,
  options,
  value,
  onChange,
  multiple = false,
  allLabel,
  placeholder,
  helperText,
}: {
  label: string;
  options: ReportPickerOption[];
  value: string | string[];
  onChange: (value: string | string[]) => void;
  multiple?: boolean;
  allLabel?: string;
  placeholder?: string;
  helperText?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const selectedValues = Array.isArray(value) ? value : value ? [value] : [];
  const isAllSelected = multiple && selectedValues.length === 0;
  const selectedLabel = multiple
    ? isAllSelected
      ? allLabel || "كل " + label
      : "تم اختيار " + selectedValues.length + " من " + options.length
    : options.find((option) => option.value === selectedValues[0])?.label ||
      placeholder ||
      "اختر " + label;

  useEffect(() => {
    if (!open) return;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousBodyOverflow;
      triggerRef.current?.focus();
    };
  }, [open]);

  const choose = (optionValue: string) => {
    if (!multiple) {
      onChange(optionValue);
      setOpen(false);
      return;
    }
    const next = isAllSelected
      ? options.map((option) => option.value).filter((item) => item !== optionValue)
      : selectedValues.includes(optionValue)
        ? selectedValues.filter((item) => item !== optionValue)
        : [...selectedValues, optionValue];
    onChange(next.length === options.length ? [] : next);
  };

  const closePicker = () => setOpen(false);

  return (
    <div className={"report-option-picker " + (multiple ? "is-multiple" : "is-single")}>
      <span className="report-option-picker-label">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        className="report-option-picker-trigger"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label + ": " + selectedLabel}
      >
        <span className="report-option-picker-trigger-text">{selectedLabel}</span>
        {multiple && (
          <span className="report-option-picker-count">
            {isAllSelected ? "الكل" : selectedValues.length}
          </span>
        )}
        <ChevronDown
          className={"report-option-picker-chevron " + (open ? "is-open" : "")}
          aria-hidden="true"
        />
      </button>
      {helperText && <span className="report-option-picker-help">{helperText}</span>}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="report-option-picker-overlay"
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget) closePicker();
            }}
          >
            <section
              className="report-option-picker-panel"
              role="dialog"
              aria-modal="true"
              aria-label={"خيارات " + label}
              dir="rtl"
            >
              <div className="report-option-picker-panel-header">
                <div className="report-option-picker-heading">
                  <h2>{label}</h2>
                  <p>{multiple ? selectedLabel : "اختر أحد الخيارات التالية"}</p>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  className="report-option-picker-close"
                  onClick={closePicker}
                  aria-label="إغلاق"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="report-option-picker-meta">
                <span>{options.length} خيار متاح</span>
                {multiple && (
                  <button type="button" onClick={() => onChange([])}>
                    {allLabel || "كل " + label}
                  </button>
                )}
              </div>
              <div className="report-option-picker-list">
                {options.length === 0 ? (
                  <p className="report-option-picker-empty">لا توجد خيارات متاحة</p>
                ) : (
                  options.map((option, index) => {
                    const selected = isAllSelected || selectedValues.includes(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={"report-option-picker-option " + (selected ? "is-selected" : "")}
                        onClick={() => choose(option.value)}
                        aria-pressed={selected}
                      >
                        {multiple ? (
                          <span className="report-option-picker-check" aria-hidden="true">
                            {selected ? "✓" : ""}
                          </span>
                        ) : (
                          <span className="report-option-picker-index">{index + 1}</span>
                        )}
                        <span className="report-option-picker-option-label">{option.label}</span>
                        {selected && !multiple && (
                          <span className="report-option-picker-selected-mark">✓</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
              {multiple && (
                <div className="report-option-picker-footer">
                  <span>
                    {isAllSelected
                      ? "سيتم عرض جميع الخيارات"
                      : "تم تحديد " + selectedValues.length + " خيار"}
                  </span>
                  <button type="button" onClick={closePicker}>
                    تم
                  </button>
                </div>
              )}
            </section>
          </div>,
          document.body,
        )}
    </div>
  );
}

type CustomCustodyColumn = TabCol & { positionAfter?: string };

const buildCustomCustodyColumns = (
  baseColumns: TabCol[],
  customColumns: CustomCustodyColumn[],
): TabCol[] => {
  const ordered = [...baseColumns];
  const lastInsertedAfter = new Map<string, string>();
  customColumns.forEach((column) => {
    const anchor = column.positionAfter || baseColumns[baseColumns.length - 1]?.key || "";
    const lastInsertedKey = lastInsertedAfter.get(anchor);
    const anchorIndex = ordered.findIndex((item) => item.key === (lastInsertedKey || anchor));
    if (anchor === "__start__") {
      ordered.unshift(column);
    } else if (anchorIndex >= 0) {
      ordered.splice(anchorIndex + 1, 0, column);
    } else {
      ordered.push(column);
    }
    lastInsertedAfter.set(anchor, column.key);
  });
  return ordered;
};

const getCustomCustodyCellStorageKey = (rowKey: string, columnKey: string) =>
  `${rowKey}::${columnKey}`;

const CUSTOM_CUSTODY_CELL_DATA_STORAGE_KEY = "reports-custom-custody-cell-data-v1";

export interface ReportRow {
  id?: string;
  date?: string;
  description?: string;
  trainee?: string;
  name?: string;
  specialty?: string;
  year?: string | number;
  amount?: number;
  income?: number;
  expense?: number;
  hafizaAmount?: number;
  hafizaNo?: string;
  notifyNo?: string;
  notifyDate?: string;
  checkNo?: string;
  category?: string;
  period?: string;
  source?: string;
  displayType?: string;
  notes?: string;
  settlementNo?: string;
  item?: string;
  summaryLevel?:
    | "opening"
    | "total"
    | "fee"
    | "trainee-fee-total"
    | "trainee-name-total"
    | "trainee-fee-roster"
    | "fee-unpaid-heading"
    | "fee-unpaid-name"
    | "period"
    | "signature"
    | "detail"
    | "status-summary"
    | "unpaid";
  total?: string;
  [key: string]: any;
}

const getReportRowKey = (row: ReportRow, source: ReportSource): string => {
  if (row.id !== undefined && row.id !== null && String(row.id).trim()) {
    return `${source}|id|${String(row.id)}`;
  }
  const identity = [
    row.summaryLevel,
    row.trainee ?? row.name,
    row.batch,
    row.year,
    row.period,
    row.category,
    row.notifyDate ?? row.date,
    row.notifyNo,
    row.hafizaNo,
    row.description ?? row.item,
    row.source,
    row.displayType,
  ]
    .map((value) => String(value ?? "").trim())
    .join("\u001f");
  return `${source}|row|${identity}`;
};

const TRAINEE_FEE_STATUS_DELETED_ROWS_KEY = "reports-trainee-fee-status-deleted-rows-v1";
const TRAINEE_FEE_UNPAID_NAMES_DELETED_KEY = "reports-trainee-fee-unpaid-names-deleted-v1";

interface SignaturesMeta {
  sig1Dept: string;
  sig1Name: string;
  sig2Dept: string;
  sig2Name: string;
  sig3Dept: string;
  sig3Name: string;
}

const MONTHS: string[] = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

const TRAINEE_REPORT_START_YEAR = 2021;

// دفعات محددة مسجلة في جدول أقساط العام 2025 ولا توجد لها حوافظ توريد.
const TRAINEE_REPORT_EXTRA_INSTALLMENT_MONTHS_2025 = [
  { key: "يوليو 2024", monthLabel: "يوليو", monthIndex: 6, year: 2024, date: "2024-07-01" },
  { key: "أغسطس 2024", monthLabel: "أغسطس", monthIndex: 7, year: 2024, date: "2024-08-01" },
  { key: "مارس 2025", monthLabel: "مارس", monthIndex: 2, year: 2025, date: "2025-03-01" },
] as const;

const PERIODS: Array<{ value: PeriodType; label: string }> = [
  { value: "all", label: "كامل السنة المحددة" },
  { value: "year", label: "سنوي" },
  { value: "half", label: "نصف سنوي" },
  { value: "quarter", label: "ربع سنوي" },
  { value: "month", label: "شهري" },
];

const SOURCES: Array<{ value: ReportSource; label: string }> = [
  { value: "youssefLoan", label: "سلفة د/يوسف" },
  { value: "tawfiqCustody", label: "عهدة توفيق الداعي" },
  { value: "account", label: "الحساب الجاري" },
  { value: "hafiza", label: "حوافظ التوريد" },
  { value: "expenses", label: "المصروفات" },
  { value: "revenue", label: "الإيرادات" },
  { value: "combined", label: "تقرير مجمّع لكل التبويبات" },
  { value: "trainee", label: "كشف مدفوعات المتدربين" },
  { value: "feeTotals", label: "إجماليات الرسوم حسب النوع" },
  { value: "traineeFeeStatus", label: "حالة سداد رسوم القيد والتسجيل والامتحانات منذ 2022" },
];

const normalizeDate = (value: unknown): Date | null => {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

const periodMonths = (period: PeriodType, month: number) => {
  if (period === "all" || period === "year") return Array.from({ length: 12 }, (_, i) => i);
  if (period === "quarter")
    return [
      Math.floor(month / 3) * 3,
      Math.floor(month / 3) * 3 + 1,
      Math.floor(month / 3) * 3 + 2,
    ];
  if (period === "half") return month < 6 ? [0, 1, 2, 3, 4, 5] : [6, 7, 8, 9, 10, 11];
  return [month];
};

const periodLabel = (period: PeriodType, month: number, year: number) => {
  if (period === "all") return `من 1/1/${year} حتى 31/12/${year}`;
  if (period === "year") return `السنة المالية ${year}`;
  if (period === "half") return `${month < 6 ? "النصف الأول" : "النصف الثاني"} لعام ${year}`;
  if (period === "quarter") return `الربع ${Math.floor(month / 3) + 1} لعام ${year}`;
  return `شهر ${MONTHS[month]} ${year}`;
};

const getYearOptions = (values: unknown[], selectedYear?: number) => {
  const years = new Set<number>([2025, 2026]);
  if (selectedYear) years.add(selectedYear);
  values.forEach((value) => {
    const date = normalizeDate(value);
    if (date) years.add(date.getFullYear());
  });
  return Array.from(years).sort((a, b) => b - a);
};

const revenueItemNames = (() => {
  const names = new Map<string, string>();
  const schema = revenueSchema as any;
  (schema.chapters || []).forEach((chapter: any) =>
    (chapter.sections || []).forEach((section: any) =>
      (section.items || []).forEach((item: any) =>
        (item.types || []).forEach((type: any) => {
          names.set(`${chapter.no}-${section.no}-${item.no}-${type.no}`, type.title);
          names.set(String(type.no), type.title);
        }),
      ),
    ),
  );
  return names;
})();

const revenueName = (key: string) => {
  const itemKey = key.split("-").slice(2).join("-");
  return (
    revenueItemNames.get(itemKey) ||
    revenueItemNames.get(itemKey.split("-").at(-1) || "") ||
    itemKey ||
    "—"
  );
};

const amountValue = (value: unknown): number => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (!value) return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

const findTraineeInstallments2025 = (
  rows: Installment[],
  traineeName: string,
  batches: string[] = [],
): Installment[] => {
  const wantedName = String(traineeName || "").trim();
  const wantedBatches = new Set(batches.map((batch) => String(batch || "").trim()).filter(Boolean));
  return (rows || []).filter(
    (row) =>
      String(row.name || "").trim() === wantedName &&
      (wantedBatches.size === 0 || wantedBatches.has(String(row.batch || "").trim())),
  );
};

const buildTraineeInstallmentReportRows2025 = (
  installments: Installment[],
  trainee: { name: string; specialty: string },
  grouping: TraineeGrouping,
): ReportRow[] =>
  (installments || []).flatMap((installment) =>
    TRAINEE_REPORT_EXTRA_INSTALLMENT_MONTHS_2025.flatMap(
      ({ key, monthLabel, monthIndex, year, date }) => {
        const amount = amountValue(installment.payments?.[key]);
        if (amount <= 0) return [];
        const batch = String(installment.batch || "").trim();
        return [
          {
            id: `trainee-installment-2025-${trainee.name}-${batch}-${key}`,
            notifyDate: date,
            hafizaNo: "",
            notifyNo: "",
            year,
            period: grouping === "year" ? String(year) : `${monthLabel} ${year}`,
            trainee: trainee.name,
            batch,
            specialty: trainee.specialty || installment.specialty || "",
            category: "قسط الرسوم الدراسية السنوية",
            description: `قسط شهر ${monthLabel} ${year}`,
            source: "تبويب الأقساط للعام 2025",
            amount,
            amountDisplay: "",
            hafizaAmount: 0,
            monthIndex,
          },
        ];
      },
    ),
  );

const buildTraineeInstallmentReportRowsForYear = (
  installments: Installment[],
  trainee: { name: string; specialty: string },
  grouping: TraineeGrouping,
  year: number,
): ReportRow[] => {
  const monthNames = [
    "يناير",
    "فبراير",
    "مارس",
    "أبريل",
    "مايو",
    "يونيو",
    "يوليو",
    "أغسطس",
    "سبتمبر",
    "أكتوبر",
    "نوفمبر",
    "ديسمبر",
  ];
  return (installments || []).flatMap((installment) =>
    Object.entries(installment.payments || {}).flatMap(([key, value]) => {
      const amount = amountValue(value);
      const normalizedKey = key.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي");
      const monthIndex = monthNames.findIndex((month) =>
        normalizedKey.includes(month.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي")),
      );
      if (amount <= 0 || monthIndex < 0) return [];
      const monthLabel = monthNames[monthIndex];
      const batch = String(installment.batch || "").trim();
      return [
        {
          id: "trainee-installment-" + year + "-" + trainee.name + "-" + batch + "-" + key,
          notifyDate: year + "-" + String(monthIndex + 1).padStart(2, "0") + "-01",
          hafizaNo: "",
          notifyNo: "",
          year,
          period: grouping === "year" ? String(year) : monthLabel + " " + year,
          trainee: trainee.name,
          batch,
          specialty: trainee.specialty || installment.specialty || "",
          category: "قسط الرسوم الدراسية السنوية",
          description: "قسط شهر " + monthLabel + " " + year,
          source: "تبويب الأقساط للعام " + year,
          amount,
          amountDisplay: "",
          hafizaAmount: 0,
          monthIndex,
        },
      ];
    }),
  );
};
// Parse both raw amounts (8000) and already-formatted values (8.000).
// In these reports, a dot between three-digit groups is a thousands separator,
// not a decimal point. This also keeps the browser print clone from turning
// "8.000" back into 8 when it normalizes an input value a second time.
const parseCustodyCurrencyValue = (value?: number | string | null): number => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value === undefined || value === null) return 0;

  const normalized = String(value)
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٬,\s\u00a0]/g, "")
    .replace(/٫/g, ".");

  if (!normalized) return 0;

  const isDotGroupedThousands = /^[-+]?\d{1,3}(?:\.\d{3})+$/.test(normalized);
  const numericText = isDotGroupedThousands ? normalized.replace(/\./g, "") : normalized;
  const parsed = Number(numericText);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCustodyCurrency = (val?: number | string | null): string => {
  return parseCustodyCurrencyValue(val).toLocaleString("de-DE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    useGrouping: true,
  });
};

const normalizeFeeDescription = (value: unknown) =>
  String(value || "")
    .trim()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/\s+/g, " ");
const isExamFeeDescription = (value: unknown) =>
  /(امتحان|اختبار)/.test(normalizeFeeDescription(value));
const isNewTraineeRegistrationDescription = isRegistrationFeeDescription;
const isTuitionFeeDescription = (value: unknown) => {
  const text = normalizeFeeDescription(value);
  return /(رسوم\s*(?:ال)?(?:دراس|دراسه|دراسي)|(?:قسط|اقساط)\s*(?:ال)?(?:دراس|دراسه|دراسي)|تسجيل|قيد)/.test(
    text,
  );
};
const canonicalFeeCategory = (value: unknown) => {
  const text = normalizeFeeDescription(value);
  if (!text) return "رسوم أخرى";
  if (isExamFeeDescription(text)) return "رسوم الامتحانات";
  if (isNewTraineeRegistrationDescription(text)) return "رسوم القيد والتسجيل";
  if (isTuitionFeeDescription(text)) return "الأقساط الدراسية السنوية";
  return String(value).trim() || "رسوم أخرى";
};

const TRAINEE_PAYMENT_FEE_CATEGORIES = [
  "قسط الرسوم الدراسية السنوية",
  "رسوم قيد وتسجيل",
  "رسوم امتحان الكتابي الأول",
  "رسوم امتحان الكتابي النهائي",
  "رسوم الامتحان السريري الشفوي",
  "رسوم البحث العلمي والرسالة",
] as const;

const TRAINEE_REPORT_SELECTION_STORAGE_KEY = "reports-trainee-payment-selection-v1";

interface TraineeReportSelection {
  selectedTrainee: string;
  selectedFees: string[];
  selectedBatches: string[];
  traineeGrouping: TraineeGrouping;
  traineeDisplayMode: TraineeDisplayMode;
  traineeSortColumn: string;
  traineeSortDirection: "asc" | "desc";
  traineeHasUserSorted: boolean;
}

const readSavedTraineeReportSelection = (): TraineeReportSelection => {
  const defaults: TraineeReportSelection = {
    selectedTrainee: "all",
    selectedFees: [],
    selectedBatches: [],
    traineeGrouping: "month",
    traineeDisplayMode: "both",
    traineeSortColumn: "notifyDate",
    traineeSortDirection: "asc",
    traineeHasUserSorted: false,
  };

  try {
    const saved = window.localStorage.getItem(TRAINEE_REPORT_SELECTION_STORAGE_KEY);
    const parsed: unknown = saved ? JSON.parse(saved) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaults;

    const value = parsed as Record<string, unknown>;
    return {
      selectedTrainee:
        typeof value.selectedTrainee === "string" && value.selectedTrainee.trim()
          ? value.selectedTrainee
          : defaults.selectedTrainee,
      selectedFees: Array.isArray(value.selectedFees)
        ? value.selectedFees.filter(
            (fee): fee is string =>
              typeof fee === "string" &&
              TRAINEE_PAYMENT_FEE_CATEGORIES.includes(
                fee as (typeof TRAINEE_PAYMENT_FEE_CATEGORIES)[number],
              ),
          )
        : defaults.selectedFees,
      selectedBatches: Array.isArray(value.selectedBatches)
        ? value.selectedBatches.filter(
            (batch): batch is string => typeof batch === "string" && batch.trim().length > 0,
          )
        : defaults.selectedBatches,
      traineeGrouping: value.traineeGrouping === "year" ? "year" : defaults.traineeGrouping,
      traineeDisplayMode:
        value.traineeDisplayMode === "detail" || value.traineeDisplayMode === "summary"
          ? value.traineeDisplayMode
          : defaults.traineeDisplayMode,
      traineeSortColumn:
        typeof value.traineeSortColumn === "string" && value.traineeSortColumn.trim()
          ? value.traineeSortColumn
          : defaults.traineeSortColumn,
      traineeSortDirection:
        value.traineeSortDirection === "desc" ? "desc" : defaults.traineeSortDirection,
      traineeHasUserSorted: value.traineeHasUserSorted === true,
    };
  } catch {
    return defaults;
  }
};

const canonicalTraineePaymentFeeCategory = (value: unknown): string | null => {
  const text = normalizeFeeDescription(value);
  if (!text) return null;
  if (isNewTraineeRegistrationDescription(text)) return "رسوم قيد وتسجيل";
  if (/(بحث\s*علمي|رسالة|الرسالة|اطروحة|الأطروحة)/.test(text)) return "رسوم البحث العلمي والرسالة";
  const isWritten = /(كتابي|كتابه|تحريري)/.test(text);
  const isFinal = /(نهائي|الاخير|ختامي)/.test(text);
  const isFirst = /(الاول|اول|1)/.test(text);
  if (isWritten && isFinal) return "رسوم امتحان الكتابي النهائي";
  if (isWritten && isFirst) return "رسوم امتحان الكتابي الأول";
  if (/(سريري|شفوي|شفهي|كلينيكي|clinical|oral)/i.test(text)) return "رسوم الامتحان السريري الشفوي";
  if (isTuitionFeeDescription(text)) return "قسط الرسوم الدراسية السنوية";
  return null;
};

const annualTraineeFeeCategory = (value: unknown): string | null => {
  const category = canonicalTraineePaymentFeeCategory(value);
  if (category === "قسط الرسوم الدراسية السنوية") return "الأقساط الدراسية";
  if (category === "رسوم امتحان الكتابي الأول") return category;
  if (category === "رسوم امتحان الكتابي النهائي") return category;
  if (category === "رسوم الامتحان السريري الشفوي") return category;
  if (category === "رسوم البحث العلمي والرسالة") return category;
  if (category === "رسوم قيد وتسجيل") return "رسوم القيد والتسجيل";
  return null;
};

const TRAINEE_FEE_SUMMARY_CARDS = [
  { category: "قسط الرسوم الدراسية السنوية", label: "إجمالي الأقساط الدراسية", color: "tuition" },
  {
    category: "رسوم امتحان الكتابي الأول",
    label: "رسوم الامتحان الكتابي الأول",
    color: "written-first",
  },
  {
    category: "رسوم امتحان الكتابي النهائي",
    label: "رسوم الامتحان الكتابي النهائي",
    color: "written-final",
  },
  {
    category: "رسوم الامتحان السريري الشفوي",
    label: "رسوم الامتحان الشفوي السريري",
    color: "clinical",
  },
  { category: "رسوم البحث العلمي والرسالة", label: "رسوم البحث العلمي", color: "research" },
  { category: "رسوم قيد وتسجيل", label: "رسوم القيد والتسجيل", color: "registration" },
] as const;

const normalizeTraineeNameText = (value: unknown): string =>
  String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("ar")
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/[ىیۍ]/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[\u0640\u200B-\u200F\uFEFF]/g, "");
const traineeNameKey = (value: unknown): string =>
  normalizeTraineeNameText(value).replace(/[^\p{L}\p{N}]/gu, "");
const traineeNameTokenKey = (value: unknown): string =>
  normalizeTraineeNameText(value)
    .split(/[^\p{L}\p{N}]+/gu)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "ar"))
    .join("|");

const classifyCustodyRecord = (description: unknown): "youssef" | "tawfiq" | "other" => {
  const text = String(description || "").trim();
  if (!text) return "other";
  if (/(عهدة\s*الداعي|توفيق\s*الداعي)/.test(text)) return "tawfiq";
  if (/(عهدة\s*د\s*\/?\s*يوسف|العهدة|عهدة)/.test(text)) return "youssef";
  return "other";
};

const tawfiqCustodySignaturesPrintCss = `
/* Tawfiq custody signatures: three balanced columns, with each field kept on one line. */
/* Tawfiq custody report: add vertical breathing room between wrapped Arabic lines. */
#tableContainer table.reports-tawfiq-custody-table tbody tr:not(.total-row):not(.report-grand-total-row) > td {
  padding-top:10px!important;
  padding-bottom:10px!important;
  line-height:1.7!important;
  vertical-align:middle!important;
}
#tableContainer table.reports-tawfiq-custody-table tbody tr:not(.total-row):not(.report-grand-total-row) > td:not([data-col-key="amount"]) * {
  line-height:inherit!important;
}
#tableContainer table.reports-tawfiq-custody-table thead tr.reports-column-header-row > th {
  padding-top:11px!important;
  padding-bottom:11px!important;
  line-height:1.65!important;
  vertical-align:middle!important;
}
#tableContainer table.reports-tawfiq-custody-table thead tr.reports-column-header-row > th .reports-header-label {
  line-height:inherit!important;
}
/* Formal government-style emphasis for the Tawfiq custody grand total. */
#tableContainer table.reports-custody-print-table.reports-tawfiq-custody-table tbody tr.total-row > td,
#tableContainer table.reports-custody-print-table.reports-tawfiq-custody-table tbody tr.report-grand-total-row > td {
  padding:12px 10px!important;
  min-height:15mm!important;
  height:auto!important;
  border:2px solid #17212b!important;
  font-size:19px!important;
  line-height:1.5!important;
  font-weight:1000!important;
  vertical-align:middle!important;
  text-align:center!important;
  -webkit-print-color-adjust:exact!important;
  print-color-adjust:exact!important;
}
#tableContainer table.reports-custody-print-table.reports-tawfiq-custody-table tbody tr.total-row > td[data-col-key="amount"],
#tableContainer table.reports-custody-print-table.reports-tawfiq-custody-table tbody tr.report-grand-total-row > td[data-col-key="amount"],
#tableContainer table.reports-custody-print-table.reports-tawfiq-custody-table tbody tr.total-row > td .reports-grand-total-amount,
#tableContainer table.reports-custody-print-table.reports-tawfiq-custody-table tbody tr.report-grand-total-row > td .reports-grand-total-amount {
  font-size:22px!important;
  line-height:1.4!important;
  font-weight:1000!important;
  letter-spacing:.2px!important;
  font-variant-numeric:tabular-nums!important;
  font-feature-settings:"tnum" 1!important;
}
#tableContainer .reports-tawfiq-custody-signatures .signature-block-grid {
  grid-template-columns:repeat(3,minmax(0,1fr))!important;
  gap:3mm!important;
  width:100%!important;
  direction:rtl!important;
  align-items:start!important;
}
#tableContainer .reports-tawfiq-custody-signatures .signature-person {
  width:100%!important;
  min-width:0!important;
  gap:2mm!important;
  align-items:center!important;
}
#tableContainer .reports-tawfiq-custody-signatures .signature-dept-field {
  display:block!important;
  width:100%!important;
  min-width:0!important;
  font-family:${reportHeadingFontStack}!important;
  font-size:8pt!important;
  line-height:1.25!important;
  font-weight:900!important;
  text-align:center!important;
  white-space:nowrap!important;
  word-break:keep-all!important;
  overflow-wrap:normal!important;
  text-overflow:clip!important;
}
#tableContainer .reports-tawfiq-custody-signatures .signature-name-field {
  display:block!important;
  width:100%!important;
  min-width:0!important;
  font-family:${reportDataFontStack}!important;
  font-size:9pt!important;
  line-height:1.25!important;
  font-weight:700!important;
  text-align:center!important;
  white-space:nowrap!important;
  word-break:keep-all!important;
  overflow-wrap:normal!important;
  text-overflow:clip!important;
}
#tableContainer .reports-tawfiq-custody-signatures .signature-dotted-line {
  display:block!important;
  width:84%!important;
  min-width:68%!important;
  height:2mm!important;
  margin:0 auto!important;
  background-image:radial-gradient(circle,#222 .45px,transparent .65px)!important;
  background-size:3px 2px!important;
  background-repeat:repeat-x!important;
  background-position:center bottom!important;
}
`;

const tawfiqCustodyAmountPrintCss = `
/* Keep the amount column compact but legible across preview, print and PDF. */
#tableContainer table.reports-tawfiq-custody-table tbody > tr > td[data-col-key="amount"],
#tableContainer table.reports-tawfiq-custody-table tbody > tr > td[data-col-key="amount"] .reports-custody-amount-value {
  font-size:14px!important;
  font-weight:900!important;
  line-height:1.25!important;
  font-variant-numeric:tabular-nums!important;
  font-feature-settings:"tnum" 1!important;
}
`;

const reportsTabPrintTypographyCss = `
/* One print typography system for every ReportsTab report table. */
#tableContainer .reports-print-heading,
#tableContainer .reports-print-heading * {
  color:#000000!important;
  font-family:${reportHeadingFontStack}!important;
  font-weight:900!important;
}
#tableContainer table.reports-data-table,
#tableContainer table.reports-fee-status-table,
#tableContainer table.reports-custody-print-table,
#tableContainer table.reports-trainee-payment-table {
  color:#000000!important;
  font-family:${reportArabicFontStack}!important;
}
#tableContainer table.reports-data-table th,
#tableContainer table.reports-data-table td,
#tableContainer table.reports-fee-status-table th,
#tableContainer table.reports-fee-status-table td,
#tableContainer table.reports-custody-print-table th,
#tableContainer table.reports-custody-print-table td,
#tableContainer table.reports-trainee-payment-table th,
#tableContainer table.reports-trainee-payment-table td {
  box-sizing:border-box!important;
  border:1px solid #000000!important;
  color:#000000!important;
  font-family:${reportArabicFontStack}!important;
  font-size:var(--print-cell-font-size,16px)!important;
  font-weight:800!important;
  line-height:var(--print-cell-line-height,1.45)!important;
}
#tableContainer table.reports-data-table thead th,
#tableContainer table.reports-fee-status-table thead th,
#tableContainer table.reports-custody-print-table thead th,
#tableContainer table.reports-trainee-payment-table thead th {
  color:#000000!important;
  font-family:${reportHeadingFontStack}!important;
  font-size:var(--print-header-font-size,16px)!important;
  font-weight:900!important;
}
#tableContainer table.reports-data-table thead th *,
#tableContainer table.reports-fee-status-table thead th *,
#tableContainer table.reports-custody-print-table thead th *,
#tableContainer table.reports-trainee-payment-table thead th * {
  color:#000000!important;
  font-family:${reportHeadingFontStack}!important;
  font-weight:900!important;
  font-size:inherit!important;
  line-height:inherit!important;
}
#tableContainer table.reports-data-table tbody td *,
#tableContainer table.reports-fee-status-table tbody td *,
#tableContainer table.reports-custody-print-table tbody td *,
#tableContainer table.reports-trainee-payment-table tbody td * {
  color:#000000!important;
  font-family:${reportArabicFontStack}!important;
  font-weight:800!important;
  font-size:inherit!important;
  line-height:inherit!important;
}
#tableContainer table.reports-data-table th.rc-num,
#tableContainer table.reports-data-table td.rc-num,
#tableContainer table.reports-data-table td.reports-numeric-cell,
#tableContainer table.reports-data-table td.reports-no-wrap-cell,
#tableContainer table.reports-data-table td.date-cell,
#tableContainer table.reports-data-table td[data-col-key="idx"],
#tableContainer table.reports-fee-status-table td.reports-numeric-cell,
#tableContainer table.reports-fee-status-table td.rc-num,
#tableContainer table.reports-fee-status-table td.date-cell,
#tableContainer table.reports-custody-print-table td.reports-numeric-cell,
#tableContainer table.reports-custody-print-table td.rc-num,
#tableContainer table.reports-custody-print-table td.date-cell,
#tableContainer table.reports-trainee-payment-table td.reports-numeric-cell,
#tableContainer table.reports-trainee-payment-table td.rc-num,
#tableContainer table.reports-trainee-payment-table td.date-cell {
  color:#000000!important;
  font-family:${reportArabicFontStack}!important;
  font-variant-numeric:tabular-nums!important;
  font-feature-settings:"tnum" 1!important;
  font-weight:800!important;
}
#tableContainer table.reports-custody-print-table td.reports-custody-amount-cell,
#tableContainer table.reports-custody-print-table td.reports-custody-amount-cell * {
  font-size:20px!important;
  font-weight:1000!important;
  font-variant-numeric:tabular-nums!important;
  font-feature-settings:"tnum" 1!important;
}
#tableContainer table.reports-custody-print-table td.reports-custody-amount-cell .reports-custody-amount-value {
  font-size:22px!important;
  font-weight:1000!important;
}
/* The total-row background is blue, so keep both cells and their nested text white. */
#tableContainer table.reports-data-table tbody tr.total-row>td,
#tableContainer table.reports-data-table tbody tr.report-grand-total-row>td,
#tableContainer table.reports-fee-status-table tbody tr.total-row>td,
#tableContainer table.reports-fee-status-table tbody tr.report-grand-total-row>td,
#tableContainer table.reports-custody-print-table tbody tr.total-row>td,
#tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row>td,
#tableContainer table.reports-trainee-payment-table tbody tr.total-row>td,
#tableContainer table.reports-trainee-payment-table tbody tr.report-grand-total-row>td {
  background:#0871ce!important;
  background-color:#0871ce!important;
  color:#ffffff!important;
  font-weight:900!important;
}
#tableContainer table.reports-data-table tbody tr.total-row>td *,
#tableContainer table.reports-data-table tbody tr.report-grand-total-row>td *,
#tableContainer table.reports-fee-status-table tbody tr.total-row>td *,
#tableContainer table.reports-fee-status-table tbody tr.report-grand-total-row>td *,
#tableContainer table.reports-custody-print-table tbody tr.total-row>td *,
#tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row>td *,
#tableContainer table.reports-trainee-payment-table tbody tr.total-row>td *,
#tableContainer table.reports-trainee-payment-table tbody tr.report-grand-total-row>td * {
  background:transparent!important;
  color:#ffffff!important;
  font-weight:900!important;
}
`;

const reportsTabPrintCss = `
${reportArabicFontFacesCss}
#tableContainer .reports-print-heading{margin:0 auto 4mm!important;padding:2mm 0!important;text-align:center!important;direction:rtl!important;color:#000000!important;font-family:${reportHeadingFontStack}!important;font-weight:900!important;page-break-after:avoid!important}
#tableContainer .reports-print-heading h1{margin:0!important;color:#000000!important;font-weight:900!important;font-size:18px!important;font-family:${reportHeadingFontStack}!important}
#tableContainer .reports-print-heading .reports-print-sub{margin-top:1.5mm!important;color:#000000!important;font:900 15px/1.4 ${reportHeadingFontStack}!important;font-family:${reportHeadingFontStack}!important}
#tableContainer table.reports-data-table{width:100%!important;min-width:0!important;max-width:100%!important;margin:0 auto!important;border-collapse:collapse!important;table-layout:auto!important;direction:rtl!important;text-align:center!important;color:#000000!important;font-family:${reportArabicFontStack}!important}
#tableContainer table.reports-data-table th,#tableContainer table.reports-data-table td{box-sizing:border-box!important;border:1px solid #000000!important;padding:5px!important;text-align:center!important;vertical-align:middle!important;color:#000000!important;font-family:${reportArabicFontStack}!important;font-size:var(--print-cell-font-size,16px)!important;font-weight:800!important;line-height:var(--print-cell-line-height,1.45)!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
#tableContainer table.reports-data-table thead th{font-family:${reportHeadingFontStack}!important;color:#000000!important;font-weight:900!important}
#tableContainer table.reports-data-table thead tr.reports-column-header-row>th{font-family:${reportHeadingFontStack}!important;color:#000000!important;font-weight:900!important}
#tableContainer table.reports-data-table tbody td{font-family:${reportArabicFontStack}!important;color:#000000!important;font-weight:800!important}
#tableContainer table.reports-data-table tbody td.reports-numeric-cell,#tableContainer table.reports-data-table tbody td.rc-num,#tableContainer table.reports-data-table tbody td[data-col-key="idx"],#tableContainer table.reports-data-table tbody td.reports-no-wrap-cell,#tableContainer table.reports-data-table tbody td.date-cell{font-family:${reportArabicFontStack}!important;color:#000000!important;font-variant-numeric:tabular-nums!important;font-feature-settings:"tnum" 1!important;font-weight:800!important}
#tableContainer table.reports-fee-status-table thead th{font-family:${reportHeadingFontStack}!important;color:#000000!important;font-weight:900!important}
#tableContainer table.reports-fee-status-table tbody td{font-family:${reportArabicFontStack}!important;color:#000000!important;font-weight:800!important}
#tableContainer table.reports-data-table thead{display:table-header-group!important}
#tableContainer table.reports-data-table thead tr.reports-column-header-row>th{background:linear-gradient(180deg,#fff8d9,#f5d978 48%,#d7a92e)!important;color:#000000!important;font-size:var(--print-header-font-size,16px)!important;font-weight:900!important;white-space:normal!important;overflow-wrap:anywhere!important}
#tableContainer table.reports-data-table tbody>tr>td{background:#fff!important;color:#000000!important;font-weight:800!important;white-space:normal!important;overflow-wrap:anywhere!important}
#tableContainer table.reports-data-table tbody tr.total-row>td,#tableContainer table.reports-data-table tbody tr.report-grand-total-row>td{background:#0871ce!important;color:#fff!important;font-weight:900!important}
#tableContainer table.reports-data-table tbody tr.total-row>td *,#tableContainer table.reports-data-table tbody tr.report-grand-total-row>td *{background:transparent!important;color:#fff!important}
#tableContainer table.reports-data-table tbody tr.reports-trainee-total-row:not(.total-row):not(.report-grand-total-row)>td{background:#d9f0ec!important;color:#000000!important;font-weight:900!important}
#tableContainer table.reports-data-table tbody tr.reports-trainee-summary-row:not(.total-row):not(.report-grand-total-row)>td{background:#fff4d9!important;color:#000000!important;font-weight:800!important}
#tableContainer table.reports-data-table tbody tr.reports-fee-row:not(.total-row):not(.report-grand-total-row)>td{background:#e8f1f7!important;color:#000000!important;font-weight:800!important}
#tableContainer table.reports-data-table tbody tr.reports-period-row:not(.total-row):not(.report-grand-total-row)>td{background:#e9eef3!important;color:#000000!important;font-weight:800!important}
#tableContainer table.reports-data-table tbody tr.reports-trainee-annual-total-row.reports-exam-fee-total-row>td{background:#e2f0d9!important;background-color:#e2f0d9!important;color:#172033!important;font-weight:900!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
#tableContainer table.reports-data-table tbody tr.reports-trainee-annual-total-row.reports-tuition-fee-total-row>td{background:#ede7f6!important;background-color:#ede7f6!important;color:#172033!important;font-weight:900!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
#tableContainer table.reports-data-table tbody tr.reports-trainee-annual-total-row.reports-registration-fee-total-row>td{background:#dcebfa!important;background-color:#dcebfa!important;color:#172033!important;font-weight:900!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
#tableContainer table.reports-data-table tbody tr.reports-trainee-annual-total-row:not(.reports-exam-fee-total-row):not(.reports-tuition-fee-total-row):not(.reports-registration-fee-total-row)>td{background:#fce8d5!important;background-color:#fce8d5!important;color:#172033!important;font-weight:900!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
#tableContainer table.reports-data-table thead tr.reports-custody-title-row>th,#tableContainer table.reports-data-table thead tr.reports-custody-date-row>th{position:static!important;background:#fff!important;color:#000000!important;font-family:${reportHeadingFontStack}!important;font-weight:900!important}
#tableContainer table.reports-data-table thead tr.reports-custody-title-row>th{font-size:18px!important;font-weight:900!important}
#tableContainer caption.report-first-page-heading>div.reports-custody-title-row{display:block!important;font-family:${reportHeadingFontStack}!important;font-size:18px!important;line-height:1.4!important;font-weight:900!important;text-align:center!important;color:#000000!important;white-space:pre-line!important}
#tableContainer table.reports-data-table thead tr.reports-custody-date-row>th{font-size:var(--print-header-font-size,16px)!important;font-weight:900!important;color:#000000!important}
#tableContainer caption.report-first-page-heading>div.reports-custody-date-row{display:block!important;font-family:${reportHeadingFontStack}!important;font-size:var(--print-header-font-size,16px)!important;line-height:1.4!important;font-weight:900!important;text-align:center!important;color:#000000!important}
#tableContainer table.reports-data-table th.rc-num,#tableContainer table.reports-data-table td.rc-num,#tableContainer table.reports-data-table td.reports-numeric-cell,#tableContainer table.reports-data-table td.reports-no-wrap-cell,#tableContainer table.reports-data-table td[data-col-key="idx"]{white-space:nowrap!important;word-break:keep-all!important;overflow-wrap:normal!important}
#tableContainer table.reports-data-table th.rc-text,#tableContainer table.reports-data-table td.rc-text,#tableContainer table.reports-data-table td.reports-description-cell,#tableContainer table.reports-data-table td.reports-text-cell{white-space:normal!important;word-break:normal!important;overflow-wrap:anywhere!important}
#tableContainer table.reports-data-table tr.signature-spacer-row>td{height:3mm!important;padding:0!important;border:0!important;background:#fff!important}
#tableContainer table.reports-data-table tr.reports-bank-pending-row>td{background:#fff4cc!important;background-color:#fff4cc!important;color:#000000!important;font-weight:800!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
#tableContainer .reports-unpaid-name-grid{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;justify-items:center!important;gap:8px 10px!important;width:100%!important;direction:rtl!important;align-items:center!important}
#tableContainer .reports-unpaid-name-item{display:inline-flex!important;align-items:center!important;justify-content:center!important;justify-self:center!important;width:fit-content!important;max-width:100%!important;min-width:0!important;min-height:auto!important;padding:4px 12px!important;border:1px solid #d6b95f!important;border-radius:4px!important;background-color:#fff8df!important;color:#000000!important;font-family:${reportArabicFontStack}!important;font-weight:800!important;text-align:center!important;box-sizing:border-box!important;break-inside:avoid!important;page-break-inside:avoid!important}
#tableContainer .reports-unpaid-name-text{display:block!important;width:auto!important;max-width:100%!important;min-width:0!important;text-align:center!important;color:#000000!important;font-family:${reportArabicFontStack}!important;white-space:normal!important;overflow-wrap:anywhere!important;word-break:normal!important;font-weight:800!important}
#tableContainer .reports-unpaid-name-grid[data-fee-category=" اجمالي اقساط الرسوم الدراسية السنوية"] .reports-unpaid-name-item{background-color:#edf7ed!important;border-color:#7aa985!important}
#tableContainer .reports-unpaid-name-grid[data-fee-category="رسوم قيد وتسجيل"] .reports-unpaid-name-item{background-color:#fff5dc!important;border-color:#d4a94b!important}
#tableContainer .reports-unpaid-name-grid[data-fee-category="رسوم امتحان الكتابي الأول"] .reports-unpaid-name-item{background-color:#eaf2ff!important;border-color:#7c9ecb!important}
#tableContainer .reports-unpaid-name-grid[data-fee-category="رسوم امتحان الكتابي النهائي"] .reports-unpaid-name-item{background-color:#f2ecfb!important;border-color:#9b83c4!important}
#tableContainer .reports-unpaid-name-grid[data-fee-category="رسوم الامتحان السريري الشفوي"] .reports-unpaid-name-item{background-color:#fff0eb!important;border-color:#d78a72!important}
#tableContainer .reports-unpaid-name-grid[data-fee-category="رسوم البحث العلمي والرسالة"] .reports-unpaid-name-item{background-color:#e8f6f5!important;border-color:#68a6a2!important}
#tableContainer table.reports-data-table tbody tr.reports-unpaid-heading-row{break-after:avoid!important;page-break-after:avoid!important}
#tableContainer table.reports-data-table tbody tr.reports-unpaid-name-row{break-before:avoid!important;page-break-before:avoid!important;break-inside:avoid!important;page-break-inside:avoid!important}
#tableContainer .reports-unpaid-name-actions,#tableContainer .reports-unpaid-name-claim,#tableContainer .reports-unpaid-name-delete{display:none!important}
#tableContainer table.reports-data-table tr.signature-block-row,#tableContainer table.reports-data-table tr.signature-block-row>td{background:#fff!important;color:#000!important;page-break-inside:avoid!important;break-inside:avoid!important}
#tableContainer table.reports-data-table tr.signature-block-row>td{padding:5px 8px!important;border:0!important}
#tableContainer .reports-custody-signatures{display:block!important;width:100%!important;margin-top:8mm!important;padding:0 8px 2mm!important;border:0!important;background:#fff!important;color:#000!important;page-break-inside:avoid!important;break-inside:avoid!important}
#tableContainer .reports-custody-signatures .signature-block-grid{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:4mm!important;width:100%!important;direction:rtl!important;align-items:start!important}
#tableContainer .reports-custody-signatures .signature-person{display:flex!important;flex-direction:column!important;align-items:center!important;min-width:0!important;gap:2.5mm!important}
#tableContainer .reports-custody-signatures .signature-dept-field,#tableContainer .reports-custody-signatures .signature-name-field{display:block!important;width:100%!important;min-height:6mm!important;padding:1px 2px!important;border:0!important;color:#000!important;text-align:center!important;font-size:10pt!important;line-height:1.5!important;font-weight:850!important}
#tableContainer .reports-custody-signatures .signature-dotted-line{display:block!important;width:72%!important;height:2mm!important;margin:0 auto!important;background-image:radial-gradient(circle,#222 .45px,transparent .65px)!important;background-size:3px 2px!important;background-repeat:repeat-x!important;background-position:center bottom!important}
#tableContainer table.reports-data-table tbody td.text-cell,#tableContainer table.reports-data-table tbody td.name-cell,#tableContainer table.reports-data-table tbody td.specialty-cell,#tableContainer table.reports-data-table tbody td.batch-cell,#tableContainer table.reports-data-table tbody td.desc-cell,#tableContainer table.reports-data-table tbody td.details-cell,#tableContainer table.reports-data-table tbody td.description-cell,#tableContainer table.reports-fee-status-table tbody td{white-space:normal!important;word-break:normal!important;overflow-wrap:anywhere!important;font-size:var(--print-cell-font-size,16px)!important;line-height:var(--print-cell-line-height,1.45)!important}
#tableContainer table.reports-data-table tbody td .pdf-cell-text{font-size:var(--print-cell-font-size,16px)!important;line-height:var(--print-cell-line-height,1.45)!important}
#tableContainer .signature-block-grid{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:4mm!important;width:100%!important;direction:rtl!important;align-items:start!important}
#tableContainer .signature-person{display:flex!important;flex-direction:column!important;align-items:center!important;min-width:0!important;gap:2.5mm!important}
#tableContainer .signature-person .signature-dept-field,#tableContainer .signature-person .signature-name-field{display:block!important;width:100%!important;min-height:6mm!important;padding:1px 2px!important;border:0!important;color:#000!important;text-align:center!important;font-size:10pt!important;line-height:1.5!important;font-weight:850!important}

/* Trainee fee summary cards: shared rules for the isolated preview and printed page. */
#tableContainer .reports-trainee-fee-cards,
#tableContainer .reports-trainee-fee-cards-print {
  display:grid!important;
  grid-template-columns:repeat(3,minmax(0,1fr))!important;
  gap:12px!important;
  margin-top:18px!important;
  direction:rtl!important;
  width:100%!important;
  min-width:0!important;
  box-sizing:border-box!important;
  page-break-inside:avoid!important;
  break-inside:avoid!important;
}
#tableContainer .reports-trainee-fee-card {
  display:flex!important;
  width:100%!important;
  min-width:0!important;
  max-width:100%!important;
  min-height:92px!important;
  flex-direction:column!important;
  align-items:center!important;
  justify-content:center!important;
  gap:10px!important;
  padding:14px 12px!important;
  border:1px solid #000000!important;
  border-radius:14px!important;
  color:#172033!important;
  text-align:center!important;
  overflow-wrap:anywhere!important;
  word-break:normal!important;
  box-sizing:border-box!important;
  box-shadow:0 3px 9px rgba(0,0,0,.16)!important;
  -webkit-print-color-adjust:exact!important;
  print-color-adjust:exact!important;
}
#tableContainer .reports-trainee-fee-card span {
  display:block!important;
  width:100%!important;
  min-width:0!important;
  max-width:100%!important;
  font-size:13px!important;
  font-weight:850!important;
  line-height:1.45!important;
  white-space:normal!important;
  overflow-wrap:anywhere!important;
  word-break:normal!important;
}
#tableContainer .reports-trainee-fee-card strong {
  display:block!important;
  width:100%!important;
  min-width:0!important;
  max-width:100%!important;
  font-size:17px!important;
  font-weight:950!important;
  line-height:1.2!important;
  white-space:normal!important;
  overflow-wrap:anywhere!important;
  word-break:normal!important;
  font-variant-numeric:tabular-nums!important;
}
#tableContainer .reports-trainee-fee-card--tuition {background-color:#EDE7F6!important}
#tableContainer .reports-trainee-fee-card--written-first {background-color:#E2F0D9!important}
#tableContainer .reports-trainee-fee-card--written-final {background-color:#D8E9F7!important}
#tableContainer .reports-trainee-fee-card--clinical {background-color:#FFEDCC!important}
#tableContainer .reports-trainee-fee-card--research {background-color:#FCE8D5!important}
#tableContainer .reports-trainee-fee-card--registration {background-color:#DCEBFA!important}
${reportsTabPrintTypographyCss}
/* Tawfiq custody amount only: compact 12px numerals in isolated preview/print. */
#tableContainer table.reports-tawfiq-custody-table tbody td[data-col-key="amount"],
#tableContainer table.reports-tawfiq-custody-table tbody td[data-col-key="amount"] .reports-custody-amount-value {
  font-size:12px!important;
  font-weight:900!important;
  line-height:1.25!important;
  font-variant-numeric:tabular-nums!important;
  font-feature-settings:"tnum" 1!important;
}
#tableContainer .signature-person .signature-dotted-line{display:block!important;width:72%!important;height:2mm!important;margin:0 auto!important;background-image:radial-gradient(circle,#222 .45px,transparent .65px)!important;background-size:3px 2px!important;background-repeat:repeat-x!important;background-position:center bottom!important}
`;

const custodyPortraitPrintCss = `
  /* Page size, orientation and margins are controlled by the preview toolbar. */
  #tableContainer .reports-print-table-shell { width:100%!important; min-width:0!important; max-width:100%!important; overflow:visible!important; }
  #paperContainer #tableContainer .reports-print-table-shell.reports-custody-short-report-shell {
    display:block!important;
    break-inside:auto!important;
    page-break-inside:auto!important;
  }
  #tableContainer table.reports-custody-print-table {
    width:100%!important;
    min-width:0!important;
    max-width:100%!important;
    table-layout:auto!important;
    border-collapse:collapse!important;
  }
  #tableContainer table.reports-custody-print-table th,
  #tableContainer table.reports-custody-print-table td {
    box-sizing:border-box!important;
    min-width:0!important;
    max-width:100%!important;
    padding:var(--print-cell-padding, 3px 4px)!important;
    text-align:center!important;
    vertical-align:middle!important;
    white-space:normal!important;
    word-break:normal!important;
    overflow-wrap:anywhere!important;
    overflow:visible!important;
    font-size:var(--print-cell-font-size, 16px)!important;
    line-height:var(--print-cell-line-height, 1.45)!important;
  }

  #tableContainer table.reports-custody-print-table thead tr.reports-column-header-row > th {
    min-width:10mm!important;
    max-width:none!important;
    padding:5px 4px!important;
    font-size:13px!important;
    line-height:1.25!important;
    white-space:normal!important;
    word-break:normal!important;
    overflow-wrap:normal!important;
    hyphens:none!important;
  }
  #tableContainer table.reports-custody-print-table tbody > tr > td {
    width:auto!important;
    min-width:0!important;
    white-space:normal!important;
    word-break:normal!important;
    overflow-wrap:anywhere!important;
    height:auto!important;
    min-height:8mm!important;
  }
  #tableContainer table.reports-custody-print-table tbody > tr > td.reports-custody-amount-cell {
    font-size:22px!important;
    font-weight:1000!important;
  }
  #tableContainer table.reports-custody-print-table tbody > tr > td.reports-custody-amount-cell .reports-custody-amount-value {
    font-size:24px!important;
    font-weight:1000!important;
  }
  #tableContainer table.reports-custody-print-table tbody > tr > td.reports-numeric-cell,
  #tableContainer table.reports-custody-print-table tbody > tr > td.reports-no-wrap-cell,
  #tableContainer table.reports-custody-print-table tbody > tr > td.rc-num,
  #tableContainer table.reports-custody-print-table tbody > tr > td.date-cell {
    white-space:nowrap!important;
    word-break:keep-all!important;
    overflow-wrap:normal!important;
  }

  /* Short custody/loan reports use a balanced two-thirds-page layout on A4 portrait. */
  #tableContainer table.reports-custody-print-table.reports-custody-short-report {
  width:100%!important;
min-width:0!important;
white-space:normal!important;
    flex:none!important;
    height:auto!important;
    min-height:190mm!important;
 table-layout:auto!important;
  color:#000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report thead tr.reports-custody-title-row > th {
    padding:11mm 8px 7mm!important;
    font-size:22px!important;
    line-height:1.5!important;
    font-weight:1000!important;
    color:#000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report thead tr.reports-custody-date-row > th {
    padding:5mm 8px 11mm!important;
    font-size:19px!important;
    line-height:1.5!important;
    font-weight:900!important;
    color:#000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report thead tr.reports-column-header-row > th {
    padding:6mm 4px!important;
    font-size:18px!important;
    line-height:1.5!important;
    font-weight:1000!important;
    color:#000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report tbody tr:not(.total-row):not(.report-grand-total-row):not(.signature-spacer-row):not(.signature-block-row) > td {
    padding:8mm 4px!important;
    font-size:20px!important;
    line-height:1.55!important;
    font-weight:1000!important;
    color:#000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report tbody tr.total-row > td,
  #tableContainer table.reports-custody-print-table.reports-custody-short-report tbody tr.report-grand-total-row > td {
    padding:6mm 4px!important;
    font-size:20px!important;
    line-height:1.5!important;
    font-weight:1000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report tbody tr.signature-spacer-row > td {
    height:20mm!important;
    min-height:20mm!important;
    padding:0!important;
    border:0!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report tbody tr.signature-block-row > td {
    padding:9mm 8px 10mm!important;
    color:#000!important;
    font-weight:1000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report .signature-person {
    gap:4mm!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report .signature-dept-field {
    min-height:9mm!important;
    font-size:18px!important;
    line-height:1.5!important;
    font-weight:1000!important;
    color:#000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report .signature-name-field {
    min-height:9mm!important;
    font-size:18px!important;
    line-height:1.5!important;
    font-weight:1000!important;
    color:#000!important;
  }
  #tableContainer table.reports-custody-print-table.reports-custody-short-report .signature-dotted-line {
    height:3mm!important;
  }
  #tableContainer .reports-print-table-shell.reports-custody-short-report-shell .reports-custody-signatures {
    margin-top:12mm!important;
    padding-top:0!important;
  }
  #tableContainer .reports-print-table-shell.reports-custody-short-report-shell .reports-custody-signatures .signature-person {
    gap:4mm!important;
  }
  #tableContainer .reports-print-table-shell.reports-custody-short-report-shell .reports-custody-signatures .signature-dept-field,
  #tableContainer .reports-print-table-shell.reports-custody-short-report-shell .reports-custody-signatures .signature-name-field {
    min-height:9mm!important;
    font-size:18px!important;
    line-height:1.5!important;
    font-weight:1000!important;
    color:#000!important;
  }
  #tableContainer .reports-print-table-shell.reports-custody-short-report-shell .reports-custody-signatures .signature-dotted-line {
    height:3mm!important;
  }

  /* Arabic column headings wrap at spaces, never in the middle of a word. */
  #tableContainer table.reports-custody-print-table thead tr.reports-column-header-row > th {
    min-width:10mm!important;
    max-width:none!important;
    white-space:normal!important;
    word-break:normal!important;
    overflow-wrap:normal!important;
    hyphens:none!important;
  }
  #tableContainer table.reports-custody-print-table thead tr.reports-column-header-row > th .reports-header-label {
    display:block!important;
    min-width:0!important;
    max-width:100%!important;
    white-space:normal!important;
    word-break:normal!important;
    overflow-wrap:normal!important;
    hyphens:none!important;
  }
  #tableContainer .reports-trainee-fee-cards-print {
    display:grid!important;
    grid-template-columns:repeat(3,minmax(0,1fr))!important;
    gap:12px!important;
    margin-top:18px!important;
    width:100%!important;
    min-width:0!important;
    box-sizing:border-box!important;
    page-break-inside:avoid!important;
    break-inside:avoid!important;
  }
  #tableContainer .reports-trainee-fee-card {
    display:flex!important;
    width:100%!important;
    min-width:0!important;
    max-width:100%!important;
    min-height:92px!important;
    flex-direction:column!important;
    align-items:center!important;
    justify-content:center!important;
    gap:10px!important;
    padding:14px 12px!important;
    border:1px solid #000000!important;
    border-radius:14px!important;
    color:#172033!important;
    text-align:center!important;
    overflow-wrap:anywhere!important;
    word-break:normal!important;
    box-sizing:border-box!important;
    box-shadow:0 3px 9px rgba(0,0,0,.16)!important;
    -webkit-print-color-adjust:exact!important;
    print-color-adjust:exact!important;
  }
  #tableContainer .reports-trainee-fee-card span {
    display:block!important;
    width:100%!important;
    min-width:0!important;
    max-width:100%!important;
    font-size:13px!important;
    font-weight:850!important;
    line-height:1.45!important;
    white-space:normal!important;
    overflow-wrap:anywhere!important;
    word-break:normal!important;
  }
  #tableContainer .reports-trainee-fee-card strong {
    display:block!important;
    width:100%!important;
    min-width:0!important;
    max-width:100%!important;
    font-size:17px!important;
    font-weight:950!important;
    white-space:normal!important;
    overflow-wrap:anywhere!important;
    word-break:normal!important;
    line-height:1.25!important;
  }
  #tableContainer .reports-trainee-fee-card--tuition {background-color:#EDE7F6!important}
  #tableContainer .reports-trainee-fee-card--written-first {background-color:#E2F0D9!important}
  #tableContainer .reports-trainee-fee-card--written-final {background-color:#D8E9F7!important}
  #tableContainer .reports-trainee-fee-card--clinical {background-color:#FFEDCC!important}
  #tableContainer .reports-trainee-fee-card--research {background-color:#FCE8D5!important}
  #tableContainer .reports-trainee-fee-card--registration {background-color:#DCEBFA!important}
`;

/** Clone the rendered table so print preserves its real structure and styling. */
const buildReportsScreenPrintHtml = (
  source: ReportSource,
  reportDateLabel: string,
  recordCount: number,
  settings?: InstallmentsPrintSettings,
  traineeFeeCards?: readonly { label: string; color: string; amount: number }[],
) => {
  const sourceTable = document.getElementById("reports-table") as HTMLTableElement | null;
  if (!sourceTable) throw new Error("تعذر العثور على جدول التقرير الحالي");
  const table = sourceTable.cloneNode(true) as HTMLTableElement;
  const isCustodyReport = source === "youssefLoan" || source === "tawfiqCustody";
  const actionHeader = Array.from(table.querySelectorAll<HTMLTableRowElement>("thead tr")).find(
    (row) => row.querySelector(':scope > [data-col-key="actions"]'),
  );
  const originalColumnCount: number = actionHeader
    ? Array.from(actionHeader.cells).reduce<number>((sum, cell) => sum + cell.colSpan, 0)
    : 0;

  Array.from(table.querySelectorAll<HTMLTableRowElement>("tr")).forEach((row) => {
    const actionCell = Array.from(row.cells).find((cell) => cell.dataset.colKey === "actions");
    if (actionCell) {
      actionCell.remove();
      return;
    }
    const rowColumnCount = Array.from(row.cells).reduce((sum, cell) => sum + cell.colSpan, 0);
    if (originalColumnCount > 0 && rowColumnCount >= originalColumnCount) {
      const spanningCell = Array.from(row.cells)
        .reverse()
        .find((cell) => cell.colSpan > 1);
      if (spanningCell) spanningCell.colSpan = Math.max(1, spanningCell.colSpan - 1);
    }
  });

  // انسخ التنسيق المرئي من الشاشة قبل تطبيق إعدادات إخفاء الصفوف والأعمدة؛
  // بذلك تبقى مطابقة الصفوف صحيحة حتى عند إخفاء الإجماليات.
  const sourceRows = Array.from(sourceTable.rows);
  const printRows = Array.from(table.rows);
  const dateColumnKeys = new Set(
    Array.from(sourceTable.querySelectorAll<HTMLTableCellElement>("thead th[data-col-key]"))
      .filter((header) =>
        /(date|period|month|year|تاريخ|فترة|شهر|سنة)/i.test(
          `${header.dataset.colKey || ""} ${header.textContent || ""}`,
        ),
      )
      .map((header) => header.dataset.colKey || "")
      .filter(Boolean),
  );
  printRows.forEach((printRow, rowIndex) => {
    const sourceRow = sourceRows[rowIndex];
    if (!sourceRow) return;
    const sourceCells = Array.from(sourceRow.cells).filter(
      (cell) => cell.dataset.colKey !== "actions",
    );
    Array.from(printRow.cells).forEach((printCell, cellIndex) => {
      const sourceCell = printCell.dataset.colKey
        ? sourceCells.find((cell) => cell.dataset.colKey === printCell.dataset.colKey)
        : sourceCells[cellIndex];
      if (!sourceCell) return;
      const screenStyle = window.getComputedStyle(sourceCell);
      [
        ["background-color", screenStyle.backgroundColor],
        ["color", screenStyle.color],
        ["border-color", screenStyle.borderColor],
        ["text-align", screenStyle.textAlign],
        ["vertical-align", screenStyle.verticalAlign],
      ].forEach(([property, value]) => printCell.style.setProperty(property, value, "important"));
      // The preview toolbar owns typography; preserve colors/alignment but do
      // not freeze font family, weight, style, or line-height on cloned cells.
      const isDateCell = Boolean(
        printCell.dataset.colKey && dateColumnKeys.has(printCell.dataset.colKey),
      );
      const isTextCell =
        !isDateCell &&
        (printCell.classList.contains("rc-text") ||
          printCell.classList.contains("reports-text-cell") ||
          printCell.classList.contains("reports-description-cell"));
      const isNumericCell =
        printCell.classList.contains("rc-num") ||
        printCell.classList.contains("reports-numeric-cell") ||
        printCell.classList.contains("reports-no-wrap-cell") ||
        printCell.dataset.colKey === "idx" ||
        (isCustodyReport && printCell.dataset.colKey === "amount");
      const isCustodyHeaderCell =
        isCustodyReport &&
        printCell.tagName === "TH" &&
        printCell.parentElement?.classList.contains("reports-column-header-row");
      // Classify from the already-rendered semantic column data while building
      // the print clone; the print engine no longer rescans the finished DOM.
      if (isDateCell) printCell.classList.add("date-cell", "numeric-cell", "reports-numeric-cell");
      else if (isNumericCell) printCell.classList.add("numeric-cell", "reports-numeric-cell");
      else if (isTextCell) printCell.classList.add("reports-text-cell");
      if (isCustodyHeaderCell) {
        // Keep Arabic header words intact; allow wrapping only at natural spaces.
        printCell.style.setProperty("white-space", "normal", "important");
        printCell.style.setProperty("word-break", "normal", "important");
        printCell.style.setProperty("overflow-wrap", "normal", "important");
        printCell.style.setProperty("hyphens", "none", "important");
        printCell.style.setProperty("min-width", "10mm", "important");
        printCell.style.setProperty("max-width", "none", "important");
        printCell.querySelectorAll<HTMLElement>(".reports-header-label").forEach((element) => {
          element.style.setProperty("display", "block", "important");
          element.style.setProperty("min-width", "0", "important");
          element.style.setProperty("max-width", "100%", "important");
          element.style.setProperty("white-space", "normal", "important");
          element.style.setProperty("word-break", "normal", "important");
          element.style.setProperty("overflow-wrap", "normal", "important");
          element.style.setProperty("hyphens", "none", "important");
        });
      }
      if (
        source === "traineeFeeStatus" &&
        printCell.tagName === "TH" &&
        printCell.parentElement?.classList.contains("reports-column-header-row")
      ) {
        // رؤوس تقرير حالة السداد تلتف داخل عرض العمود بدلاً من وراثة منع الالتفاف.
        printCell.style.setProperty("white-space", "normal", "important");
        printCell.style.setProperty("word-break", "normal", "important");
        printCell.style.setProperty("overflow-wrap", "anywhere", "important");
        printCell.style.setProperty("min-width", "0", "important");
        printCell.style.setProperty("max-width", "100%", "important");
        printCell.querySelectorAll<HTMLElement>("div, span").forEach((element) => {
          element.style.setProperty("display", "block", "important");
          element.style.setProperty("width", "100%", "important");
          element.style.setProperty("min-width", "0", "important");
          element.style.setProperty("white-space", "normal", "important");
          element.style.setProperty("overflow-wrap", "anywhere", "important");
        });
      }
      if (isCustodyReport && !isNumericCell && !isDateCell && !isCustodyHeaderCell) {
        // Allow text to wrap naturally instead of shrinking or clipping it.
        printCell.style.setProperty("white-space", "normal", "important");
        printCell.style.setProperty("word-break", "normal", "important");
        printCell.style.setProperty("overflow-wrap", "anywhere", "important");
        printCell.style.setProperty("overflow", "visible", "important");
      } else if (isTextCell) {
        printCell.style.setProperty("white-space", "normal", "important");
        printCell.style.setProperty("word-break", "normal", "important");
        printCell.style.setProperty("overflow-wrap", "anywhere", "important");
      } else if (isDateCell || isNumericCell) {
        printCell.style.setProperty("white-space", "nowrap", "important");
        printCell.style.setProperty("word-break", "keep-all", "important");
        printCell.style.setProperty("overflow-wrap", "normal", "important");
      }
      printCell.style.setProperty("-webkit-print-color-adjust", "exact", "important");
      printCell.style.setProperty("print-color-adjust", "exact", "important");
    });
  });

  if (settings) {
    if (!settings.showHeader) {
      table
        .querySelectorAll("thead .reports-custody-title-row, thead .reports-custody-date-row")
        .forEach((row) => row.remove());
    }
    if (!settings.showTotals) {
      table
        .querySelectorAll(
          "tbody tr.total-row, tbody tr.report-grand-total-row, tbody tr.reports-trainee-total-row, tbody tr.reports-trainee-annual-total-row, tbody tr.reports-trainee-summary-row, tbody tr.reports-fee-row, tbody tr.reports-period-row",
        )
        .forEach((row) => row.remove());
    }
    const hidden = new Set(settings.hiddenColumns || []);
    if (hidden.size) {
      const header = table.querySelector<HTMLTableRowElement>("thead tr.reports-column-header-row");
      const keys = header ? Array.from(header.cells).map((cell) => cell.dataset.colKey || "") : [];
      const hiddenIndexes = new Set(keys.flatMap((key, index) => (hidden.has(key) ? [index] : [])));
      Array.from(table.rows).forEach((row) => {
        let logicalIndex = 0;
        Array.from(row.cells).forEach((cell) => {
          const start = logicalIndex;
          const span = cell.colSpan;
          logicalIndex += span;
          const hiddenInSpan = Array.from(hiddenIndexes).filter(
            (index) => index >= start && index < start + span,
          ).length;
          if (cell.colSpan > 1 && hiddenInSpan > 0) {
            cell.colSpan = Math.max(1, cell.colSpan - hiddenInSpan);
          } else if (cell.dataset.colKey && hidden.has(cell.dataset.colKey)) {
            cell.remove();
          }
        });
      });
    }
    if (!settings.colored) {
      table.querySelectorAll<HTMLTableCellElement>("th, td").forEach((cell) => {
        cell.style.setProperty("background", "#ffffff", "important");
        cell.style.setProperty("background-color", "#ffffff", "important");
        cell.style.setProperty("color", "#000000", "important");
        cell.style.setProperty("border-color", "#000000", "important");
      });
    }
  }

  // Keep the grand-total text white in colored browser previews and printouts
  // for both the Youssef loan and Tawfiq custody reports. The cloned cells above
  // receive inline computed colors, so override both cells and nested text nodes here.
  if (isCustodyReport && settings?.colored !== false) {
    table
      .querySelectorAll<HTMLTableRowElement>("tbody tr.total-row, tbody tr.report-grand-total-row")
      .forEach((row) => {
        Array.from(row.cells).forEach((cell) => {
          cell.style.setProperty("color", "#ffffff", "important");
          cell.querySelectorAll<HTMLElement>("*").forEach((element) => {
            element.style.setProperty("color", "#ffffff", "important");
          });
        });
      });
  }

  // Preserve the exact screen colors for the two categorized fee totals in print/PDF.
  if (settings?.colored !== false) {
    [
      "reports-exam-fee-total-row",
      "reports-tuition-fee-total-row",
      "reports-registration-fee-total-row",
    ].forEach((rowClass) => {
      const sourceRows = Array.from(
        sourceTable.querySelectorAll<HTMLTableRowElement>(`tbody tr.${rowClass}`),
      );
      const printRows = Array.from(
        table.querySelectorAll<HTMLTableRowElement>(`tbody tr.${rowClass}`),
      );
      sourceRows.forEach((sourceRow, rowIndex) => {
        const printRow = printRows[rowIndex];
        if (!printRow) return;
        Array.from(sourceRow.cells).forEach((sourceCell, cellIndex) => {
          const printCell = sourceCell.dataset.colKey
            ? Array.from(printRow.cells).find(
                (cell) => cell.dataset.colKey === sourceCell.dataset.colKey,
              )
            : printRow.cells[cellIndex];
          if (!printCell) return;
          const screenStyle = window.getComputedStyle(sourceCell);
          printCell.style.setProperty("background-color", screenStyle.backgroundColor, "important");
          printCell.style.setProperty("color", screenStyle.color, "important");
          printCell.style.setProperty("border-color", screenStyle.borderColor, "important");
          printCell.style.setProperty("-webkit-print-color-adjust", "exact", "important");
          printCell.style.setProperty("print-color-adjust", "exact", "important");
        });
      });
    });
  }

  table.querySelectorAll("button, svg, script, style").forEach((element) => element.remove());
  table.querySelectorAll("input, textarea, select").forEach((control) => {
    const isCustomCustodyCell = control.hasAttribute("data-custom-custody-cell");
    let value = "";
    if (control instanceof HTMLSelectElement) {
      value = control.selectedOptions[0]?.textContent?.trim() || "";
    } else if (control instanceof HTMLInputElement) {
      value = isCustomCustodyCell
        ? (control.getAttribute("data-print-value") ?? "")
        : control.value ||
          (source === "tawfiqCustody" && control.closest("td")
            ? "—"
            : isCustodyReport
              ? ""
              : control.placeholder || "");
      if (
        isCustodyReport &&
        control.closest("td")?.getAttribute("data-col-key") === "amount" &&
        value !== ""
      ) {
        value = formatCustodyCurrency(value);
      }
    } else if (control instanceof HTMLTextAreaElement) {
      value =
        control.value ||
        (source === "tawfiqCustody" && control.closest("td")
          ? "—"
          : isCustodyReport
            ? ""
            : control.placeholder || "");
    }
    const printableValue = document.createElement("span");
    printableValue.className = "reports-print-control-value";
    if (isCustodyReport && control.closest("td")?.getAttribute("data-col-key") === "amount") {
      printableValue.classList.add("reports-custody-amount-value");
    }
    const printClass = control.getAttribute("data-print-class");
    if (printClass) printableValue.classList.add(printClass);
    if (isCustomCustodyCell) {
      printableValue.classList.add("reports-custom-custody-print-value");
      printableValue.style.setProperty("display", "inline-block", "important");
      printableValue.style.setProperty("width", "100%", "important");
      printableValue.style.setProperty("white-space", "pre-wrap", "important");
      printableValue.style.setProperty("overflow-wrap", "anywhere", "important");
      printableValue.style.setProperty("word-break", "normal", "important");
      printableValue.style.setProperty("vertical-align", "middle", "important");
    }
    printableValue.textContent = value;
    control.replaceWith(printableValue);
  });

  if (isCustodyReport) {
    table.classList.add("reports-custody-print-table");
    const custodyDataRowCount = Array.from(table.tBodies[0]?.rows || []).filter(
      (row) =>
        !row.matches(
          ".reports-opening-row, .total-row, .report-grand-total-row, .signature-spacer-row, .signature-block-row",
        ),
    ).length;
    // Apply the expanded layout only when the actual detail section is short.
    if (custodyDataRowCount <= 4) table.classList.add("reports-custody-short-report");
  }
  if (!isCustodyReport) {
    const dateCell = table.querySelector<HTMLTableCellElement>(
      "thead tr.reports-custody-date-row th",
    );
    if (dateCell) {
      dateCell.textContent =
        "المجلس اليمني للاختصاصات الطبية - صعدة • تاريخ التقرير: " +
        reportDateLabel +
        " • عدد السجلات: " +
        String(recordCount);
    }
  }
  const shortCustodyShellClass = table.classList.contains("reports-custody-short-report")
    ? " reports-custody-short-report-shell"
    : "";
  const printShell = document.createElement("div");
  printShell.className = "reports-print-table-shell" + shortCustodyShellClass;
  printShell.appendChild(table);

  if (source === "trainee" && traineeFeeCards?.length) {
    const cards = document.createElement("section");
    cards.className = "reports-trainee-fee-cards reports-trainee-fee-cards-print";
    cards.setAttribute("dir", "rtl");
    cards.setAttribute("aria-label", "إجماليات الرسوم لجميع الأعوام");
    cards.innerHTML = traineeFeeCards
      .map(
        ({ label, color, amount }) =>
          `<article class="reports-trainee-fee-card reports-trainee-fee-card--${color}"><span>${label}</span><strong>${formatMoney(amount)} ريال</strong></article>`,
      )
      .join("");
    printShell.appendChild(cards);
  }

  if (isCustodyReport) {
    const sourceSignatures = sourceTable
      .closest(".reports-table-panel")
      ?.querySelector(".reports-custody-signatures");
    if (sourceSignatures) {
      const signatures = sourceSignatures.cloneNode(true) as HTMLElement;
      signatures.querySelectorAll<HTMLInputElement>("input").forEach((input) => {
        const printableValue = document.createElement("span");
        printableValue.className = input.classList.contains("signature-dept-field")
          ? "signature-dept-field"
          : "signature-name-field";
        printableValue.textContent = input.value;
        input.replaceWith(printableValue);
      });
      printShell.appendChild(signatures);
    }
  }

  return printShell.outerHTML;
};

export default function ReportsTab() {
  const fiscalYear = useStore((state) => state.selectedYear);
  const setFiscalYear = useStore((state) => state.setSelectedYear);
  const { reportDate, reportDateLabel } = useReportDate();
  const [printSettingsOpen, setPrintSettingsOpen] = useState(false);
  const [printSettingsIntent, setPrintSettingsIntent] = useState<"print" | "pdf">("print");
  const hafiza = useStore((state) => state.hafiza);
  const installments2025 = useStore((state) => state.installments2025);
  const installmentsForSelectedYear = useStore((state) => state.getInstallmentsForYear(fiscalYear));
  const trainees = useStore((state) => state.trainees);
  const traineeFinancialRecords = useStore((state) => state.traineeFinancialRecords);
  const accounts = useStore((state) => state.accounts);
  const revenue = useStore((state) => state.revenue);

  const [source, setSource] = useState<ReportSource>(() => {
    try {
      const saved = localStorage.getItem(REPORT_SOURCE_STORAGE_KEY);
      return saved && REPORT_SOURCES.includes(saved as ReportSource)
        ? (saved as ReportSource)
        : "youssefLoan";
    } catch {
      return "youssefLoan";
    }
  });
  const [period, setPeriod] = useState<PeriodType>("all");
  const [customCustodyColumnLabel, setCustomCustodyColumnLabel] = useState("");
  const [customCustodyColumnPosition, setCustomCustodyColumnPosition] = useState("amount");
  const [editingCustodyAmountKey, setEditingCustodyAmountKey] = useState<string | null>(null);
  const [customCustodyColumns, setCustomCustodyColumns] = useState<CustomCustodyColumn[]>(() => {
    try {
      const saved = localStorage.getItem("reports-custom-custody-columns-v1");
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed)
        ? parsed
            .filter(
              (column): column is CustomCustodyColumn =>
                !!column &&
                typeof column.key === "string" &&
                typeof column.label === "string" &&
                column.key.startsWith("customCustody_") &&
                column.label.trim().length > 0,
            )
            .map((column) => ({
              ...column,
              positionAfter:
                typeof column.positionAfter === "string" ? column.positionAfter : "amount",
            }))
        : [];
    } catch {
      return [];
    }
  });

  const [customCustodyCellData, setCustomCustodyCellData] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_CUSTODY_CELL_DATA_STORAGE_KEY);
      const parsed: unknown = saved ? JSON.parse(saved) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      return Object.fromEntries(
        Object.entries(parsed).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      );
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        "reports-custom-custody-columns-v1",
        JSON.stringify(customCustodyColumns),
      );
    } catch (error) {
      console.error("تعذر حفظ أعمدة كشف العهدة والسلف:", error);
    }
  }, [customCustodyColumns]);

  useEffect(() => {
    try {
      localStorage.setItem(
        CUSTOM_CUSTODY_CELL_DATA_STORAGE_KEY,
        JSON.stringify(customCustodyCellData),
      );
    } catch (error) {
      console.error("تعذر حفظ بيانات خلايا الأعمدة المخصصة:", error);
    }
  }, [customCustodyCellData]);

  const addCustomCustodyColumn = () => {
    const label = customCustodyColumnLabel.trim();
    if (!label) {
      toast.error("أدخل عنوان العمود أولاً");
      return;
    }
    if (customCustodyColumns.some((column) => column.label.trim() === label)) {
      toast.error("هذا العمود موجود بالفعل");
      return;
    }
    setCustomCustodyColumns((current) => [
      ...current,
      {
        key: `customCustody_${Date.now()}_${current.length}`,
        label,
        positionAfter: customCustodyColumnPosition,
      },
    ]);
    setCustomCustodyColumnLabel("");
    toast.success("تمت إضافة العمود إلى كشف العهدة والسلف");
  };

  const removeCustomCustodyColumn = (key: string) => {
    setCustomCustodyColumns((current) => current.filter((column) => column.key !== key));
    setCustomCustodyCellData((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([cellKey]) => !cellKey.endsWith(`::${key}`)),
      ),
    );
  };

  useEffect(() => {
    try {
      localStorage.setItem(REPORT_SOURCE_STORAGE_KEY, source);
    } catch (error) {
      console.error("تعذر حفظ آخر نافذة تقرير:", error);
    }
  }, [source]);
  const [year, setYear] = useState<number>(fiscalYear);
  useEffect(() => setYear(fiscalYear), [fiscalYear]);
  const [month, setMonth] = useState<number>(new Date().getMonth());

  const [savedTraineeReportSelection] = useState<TraineeReportSelection>(() =>
    readSavedTraineeReportSelection(),
  );
  const [selectedTrainee, setSelectedTrainee] = useState<string>(
    () => savedTraineeReportSelection.selectedTrainee,
  );
  const [selectedFees, setSelectedFees] = useState<string[]>(
    () => savedTraineeReportSelection.selectedFees,
  );
  const [selectedBatches, setSelectedBatches] = useState<string[]>(
    () => savedTraineeReportSelection.selectedBatches,
  );
  const [selectedTraineeFeeStatus, setSelectedTraineeFeeStatus] = useState<string>("all");
  const [feeDemandTrainee, setFeeDemandTrainee] = useState<ReportRow | null>(null);
  const [feeDemandIncludeRegistration, setFeeDemandIncludeRegistration] = useState(false);
  const [feeDemandIncludeExam, setFeeDemandIncludeExam] = useState(true);
  const [feeDemandIncludeFinalWritten, setFeeDemandIncludeFinalWritten] = useState(false);
  const [feeDemandIncludeOralScientific, setFeeDemandIncludeOralScientific] = useState(false);
  const [feeDemandIncludeOralClinical, setFeeDemandIncludeOralClinical] = useState(false);
  const [feeDemandIncludeResearch, setFeeDemandIncludeResearch] = useState(false);
  const [feeDemandResearchAmount, setFeeDemandResearchAmount] = useState(0);
  const [feeDemandRegistrationAmount, setFeeDemandRegistrationAmount] = useState(10000);
  const [feeDemandExamAmount, setFeeDemandExamAmount] = useState(30000);
  const [feeDemandSignatures, setFeeDemandSignatures] = useState<{
    department: string;
    director: string;
    signer: string;
  }>(() => {
    try {
      const saved = localStorage.getItem("reports-fee-demand-signatures-v1");
      if (saved)
        return { department: "الشؤون المالية", director: "", signer: "", ...JSON.parse(saved) };
    } catch {}
    return { department: "الشؤون المالية", director: "", signer: "" };
  });
  const [traineeGrouping, setTraineeGrouping] = useState<TraineeGrouping>(
    () => savedTraineeReportSelection.traineeGrouping,
  );
  const [traineeDisplayMode, setTraineeDisplayMode] = useState<TraineeDisplayMode>(
    () => savedTraineeReportSelection.traineeDisplayMode,
  );

  const [sortColumn, setSortColumn] = useState<string>("date");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [traineeSortColumn, setTraineeSortColumn] = useState<string>(
    () => savedTraineeReportSelection.traineeSortColumn,
  );
  const [traineeSortDirection, setTraineeSortDirection] = useState<"asc" | "desc">(
    () => savedTraineeReportSelection.traineeSortDirection,
  );
  const [traineeHasUserSorted, setTraineeHasUserSorted] = useState(
    () => savedTraineeReportSelection.traineeHasUserSorted,
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        TRAINEE_REPORT_SELECTION_STORAGE_KEY,
        JSON.stringify({
          selectedTrainee,
          selectedFees,
          selectedBatches,
          traineeGrouping,
          traineeDisplayMode,
          traineeSortColumn,
          traineeSortDirection,
          traineeHasUserSorted,
        } satisfies TraineeReportSelection),
      );
    } catch (error) {
      console.error("تعذر حفظ اختيارات كشف مدفوعات المتدربين:", error);
    }
  }, [
    selectedTrainee,
    selectedFees,
    selectedBatches,
    traineeGrouping,
    traineeDisplayMode,
    traineeSortColumn,
    traineeSortDirection,
    traineeHasUserSorted,
  ]);
  const [deletedRows, setDeletedRows] = useState<Set<string>>(new Set());
  const [deletedFeeStatusRows, setDeletedFeeStatusRows] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(TRAINEE_FEE_STATUS_DELETED_ROWS_KEY);
      const keys: unknown = saved ? JSON.parse(saved) : [];
      return new Set(
        Array.isArray(keys) ? keys.filter((key): key is string => typeof key === "string") : [],
      );
    } catch {
      return new Set();
    }
  });

  const [youssefOpeningBalance, setYoussefOpeningBalance] = useState<number>(() => {
    try {
      return readYearNumber("youssef-loan-opening-balance", fiscalYear);
    } catch {
      return 0;
    }
  });

  const [tawfiqOpeningBalance, setTawfiqOpeningBalance] = useState<number>(() => {
    try {
      return readYearNumber("tawfiq-custody-opening-balance", fiscalYear);
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    setYoussefOpeningBalance(readYearNumber("youssef-loan-opening-balance", fiscalYear));
    setTawfiqOpeningBalance(readYearNumber("tawfiq-custody-opening-balance", fiscalYear));
  }, [fiscalYear]);

  const [loanManualData, setLoanManualData] = useState<
    Record<string, { settlementNo?: string; notes?: string; amount?: number }>
  >(() => {
    try {
      const saved = localStorage.getItem("reports-loan-manual-data-v1");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [deletedUnpaidFeeNames, setDeletedUnpaidFeeNames] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(TRAINEE_FEE_UNPAID_NAMES_DELETED_KEY);
      const keys: unknown = saved ? JSON.parse(saved) : [];
      return new Set(
        Array.isArray(keys) ? keys.filter((key): key is string => typeof key === "string") : [],
      );
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        TRAINEE_FEE_UNPAID_NAMES_DELETED_KEY,
        JSON.stringify([...deletedUnpaidFeeNames]),
      );
    } catch (error) {
      console.error("تعذر حفظ أسماء المتدربين المحذوفة من قائمة غير المسددين:", error);
    }
  }, [deletedUnpaidFeeNames]);

  useEffect(() => {
    try {
      localStorage.setItem(
        TRAINEE_FEE_STATUS_DELETED_ROWS_KEY,
        JSON.stringify([...deletedFeeStatusRows]),
      );
    } catch (error) {
      console.error("تعذر حفظ الصفوف المحذوفة من تقرير السداد محلياً:", error);
    }
  }, [deletedFeeStatusRows]);

  useEffect(() => {
    try {
      localStorage.setItem("reports-fee-demand-signatures-v1", JSON.stringify(feeDemandSignatures));
    } catch {}
  }, [feeDemandSignatures]);

  const [signaturesMeta, setSignaturesMeta] = useState<SignaturesMeta>(() => {
    try {
      const saved = localStorage.getItem("reports-custody-signatures-meta-v1");
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      sig1Dept: "الشؤون المالية",
      sig1Name: "أ/ صالح الشعبي",
      sig2Dept: "نائب رئيس المجلس",
      sig2Name: "أ.د/ عبدالرب المروني",
      sig3Dept: "رئيس المجلس اليمني للاختصاصات الطبية",
      sig3Name: "أ.د/ كمال الحوثي  ",
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem("reports-custody-signatures-meta-v1", JSON.stringify(signaturesMeta));
    } catch (error) {
      console.error("تعذر حفظ التوقيعات محلياً:", error);
    }
  }, [signaturesMeta]);

  const handleYoussefOpeningChange = (val: number) => {
    setYoussefOpeningBalance(val);
    try {
      writeYearNumber("youssef-loan-opening-balance", fiscalYear, val);
    } catch {}
  };

  const handleTawfiqOpeningChange = (val: number) => {
    setTawfiqOpeningBalance(val);
    try {
      writeYearNumber("tawfiq-custody-opening-balance", fiscalYear, val);
    } catch {}
  };

  const handleManualFieldChange = (
    rowKey: string,
    field: "settlementNo" | "notes" | "amount",
    value: string | number,
  ) => {
    setLoanManualData((prev) => {
      const current = prev[rowKey] || {};
      const updated = {
        ...prev,
        [rowKey]: {
          ...current,
          [field]: field === "amount" ? (value === "" ? 0 : Number(value) || 0) : value,
        },
      };
      try {
        localStorage.setItem("reports-loan-manual-data-v1", JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const yearOptions = useMemo(
    () =>
      getYearOptions(
        [...hafiza.map((row) => row.date), ...accounts.map((row) => row.date)],
        fiscalYear,
      ),
    [hafiza, accounts, fiscalYear],
  );

  const selectedMonthSet = useMemo(() => new Set(periodMonths(period, month)), [period, month]);

  const inPeriod = (dateVal: unknown) => {
    const d = normalizeDate(dateVal);
    if (!d) return false;
    if (period === "all") return d.getFullYear() === year;
    return d.getFullYear() === year && selectedMonthSet.has(d.getMonth());
  };

  const youssefRows = useMemo<ReportRow[]>(() => {
    if (source !== "youssefLoan") return [];
    const matched = accounts
      .filter((row) => {
        const d = normalizeDate(row.date);
        if (!d) return false;
        const inTime =
          period === "all"
            ? d.getFullYear() === year
            : d.getFullYear() === year && selectedMonthSet.has(d.getMonth());
        if (!inTime) return false;
        return classifyCustodyRecord(row.description) === "youssef";
      })
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));

    const result: ReportRow[] = [];
    let sumAmount = 0;

    matched.forEach((row, index) => {
      const rowKey = `youssef-${index}-${row.date}`;
      const defaultAmt = amountValue(row.income || row.hafizaAmount || row.expense);
      const manual = loanManualData[rowKey];
      const amt = manual?.amount ?? defaultAmt;
      sumAmount += amt;

      const docNo = row.checkNo
        ? `شيك: ${row.checkNo}`
        : row.notifyNo
          ? `إشعار: ${row.notifyNo}`
          : row.hafizaNo
            ? `حافظة: ${row.hafizaNo}`
            : "—";

      result.push({
        id: rowKey,
        sourceRowId: row.id,
        date: row.date || "—",
        docNo,
        description: row.description || "سلفة د/يوسف",
        name: row.name || "د/ يوسف",
        settlementNo: manual?.settlementNo ?? "",
        notes: manual?.notes ?? "",
        amount: amt,
      });
    });

    result.push({
      id: "y-total",
      date: "—",
      docNo: "—",
      description: "الإجمالي الكلي",
      name: "—",
      settlementNo: "—",
      notes: "—",
      amount: sumAmount,
      summaryLevel: "total",
    });

    result.push({
      id: "sig-1",
      description: signaturesMeta.sig1Dept,
      name: signaturesMeta.sig1Name,
      summaryLevel: "signature",
    });
    result.push({
      id: "sig-2",
      description: signaturesMeta.sig2Dept,
      name: signaturesMeta.sig2Name,
      summaryLevel: "signature",
    });
    result.push({
      id: "sig-3",
      description: signaturesMeta.sig3Dept,
      name: signaturesMeta.sig3Name,
      summaryLevel: "signature",
    });

    return result;
  }, [
    source,
    accounts,
    youssefOpeningBalance,
    period,
    year,
    selectedMonthSet,
    loanManualData,
    signaturesMeta,
  ]);

  const tawfiqRows = useMemo<ReportRow[]>(() => {
    if (source !== "tawfiqCustody") return [];
    const matched = accounts
      .filter((row) => {
        const d = normalizeDate(row.date);
        if (!d) return false;
        const inTime =
          period === "all"
            ? d.getFullYear() === year
            : d.getFullYear() === year && selectedMonthSet.has(d.getMonth());
        if (!inTime) return false;
        return classifyCustodyRecord(row.description) === "tawfiq";
      })
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));

    const result: ReportRow[] = [];
    let sumAmount = 0;

    matched.forEach((row, index) => {
      const rowKey = `tawfiq-${index}-${row.date}`;
      const defaultAmt = amountValue(row.income || row.hafizaAmount || row.expense);
      const manual = loanManualData[rowKey];
      const amt = manual?.amount ?? defaultAmt;
      sumAmount += amt;

      const docNo = row.checkNo
        ? `شيك: ${row.checkNo}`
        : row.notifyNo
          ? `إشعار: ${row.notifyNo}`
          : row.hafizaNo
            ? `حافظة: ${row.hafizaNo}`
            : "";

      result.push({
        id: rowKey,
        sourceRowId: row.id,
        date: row.date || "",
        docNo,
        description: row.description || "عهدة توفيق الداعي",
        name: row.name || "توفيق الداعي",
        settlementNo: manual?.settlementNo ?? "",
        notes: manual?.notes ?? "",
        amount: amt,
      });
    });

    result.push({
      id: "t-total",
      date: "",
      docNo: "",
      description: "الإجمالي الكلي",
      name: "",
      settlementNo: "",
      notes: "",
      amount: sumAmount,
      summaryLevel: "total",
    });

    result.push({
      id: "sig-1",
      description: signaturesMeta.sig1Dept,
      name: signaturesMeta.sig1Name,
      summaryLevel: "signature",
    });
    result.push({
      id: "sig-2",
      description: signaturesMeta.sig2Dept,
      name: signaturesMeta.sig2Name,
      summaryLevel: "signature",
    });
    result.push({
      id: "sig-3",
      description: signaturesMeta.sig3Dept,
      name: signaturesMeta.sig3Name,
      summaryLevel: "signature",
    });

    return result;
  }, [
    source,
    accounts,
    tawfiqOpeningBalance,
    period,
    year,
    selectedMonthSet,
    loanManualData,
    signaturesMeta,
  ]);

  const hafizaRows = useMemo<ReportRow[]>(
    () =>
      source !== "hafiza" && source !== "combined"
        ? []
        : hafiza
            .filter((row) => inPeriod(row.date))
            .map((row) => ({
              date: row.date,
              description: row.description || "—",
              name: row.name || "—",
              hafizaNo: row.hafizaNo || "—",
              amount: amountValue(row.hafizaAmount),
              income: amountValue(row.income ?? row.notifyAmount),
            })),
    [source, hafiza, year, selectedMonthSet, period],
  );

  const accountRows = useMemo<ReportRow[]>(
    () =>
      source !== "account" && source !== "expenses" && source !== "combined"
        ? []
        : accounts
            .filter((row) => inPeriod(row.date))
            .sort((a, b) => String(a.date).localeCompare(String(b.date)))
            .map((row) => ({
              date: row.date,
              description: row.description || "—",
              name: row.name || "—",
              income: amountValue(row.income),
              expense: amountValue(row.expense),
              docNo: row.checkNo
                ? `شيك: ${row.checkNo}`
                : row.notifyNo
                  ? `إشعار: ${row.notifyNo}`
                  : row.hafizaNo
                    ? `حافظة: ${row.hafizaNo}`
                    : "—",
            })),
    [source, accounts, year, selectedMonthSet, period],
  );

  const expenseRows = useMemo<ReportRow[]>(
    () =>
      source !== "expenses" && source !== "combined"
        ? []
        : accountRows
            .filter((row) => Number(row.expense) > 0)
            .map((row) => ({
              date: row.date,
              item: row.description,
              name: row.name,
              expense: amountValue(row.expense),
            })),
    [source, accountRows],
  );

  const revenueRows = useMemo<ReportRow[]>(
    () =>
      source !== "revenue" && source !== "combined"
        ? []
        : Object.entries(revenue)
            .map(([key, amount]) => {
              const parts = key.split("-");
              const rowYear = Number(parts[0]);
              const rowMonth = Number(parts[1]) - 1;
              return {
                date: `${MONTHS[rowMonth] || parts[1]} ${rowYear}`,
                item: revenueName(key),
                amount: amountValue(amount),
                _year: rowYear,
                _month: rowMonth,
              };
            })
            .filter((row) =>
              period === "all"
                ? row._year === year
                : row._year === year && selectedMonthSet.has(row._month as number),
            )
            .map(({ _year, _month, ...row }) => row),
    [source, revenue, year, selectedMonthSet, period],
  );

  // قائمة الأسماء مصدرها تبويب بيانات المتدربين، مع استخدام الحوافظ لجلب سجلات الدفع المطابقة فقط.
  const traineeRoster = useMemo(() => {
    if (source !== "trainee" && source !== "feeTotals" && source !== "traineeFeeStatus") return [];
    const financialNameHeaders = [
      "اسم المتدرب حسب الشهادة",
      "اسم المتدرب",
      "اسم الطالب",
      "الاسم الكامل",
      "الاسم",
    ].map(traineeNameKey);
    const financialRoster = (traineeFinancialRecords || []).flatMap(
      (record: TraineeFinancialRecord) => {
        const fields = new Map(
          Object.entries(record).map(([header, value]) => [traineeNameKey(header), value]),
        );
        const name = financialNameHeaders
          .map((header) => fields.get(header))
          .find((value) => String(value ?? "").trim());
        if (!name) return [];
        const batch = String(fields.get(traineeNameKey("رقم الدفعة")) ?? "").trim();
        return [
          {
            name: String(name).trim(),
            batch,
            specialty: String(fields.get(traineeNameKey("المساق الطبي")) ?? "").trim(),
          },
        ];
      },
    );
    return financialRoster.length ? financialRoster : trainees || [];
  }, [source, traineeFinancialRecords, trainees]);

  const traineeRosterByName = useMemo(() => {
    const roster = new Map<string, { name: string; batch: string; specialty: string }>();
    traineeRoster.forEach((record) => {
      const name = String(record.name || "").trim();
      if (!name) return;
      roster.set(name, {
        name,
        batch: String(record.batch || "").trim(),
        specialty: String(record.specialty || "").trim(),
      });
    });
    return roster;
  }, [traineeRoster]);

  const matchedTraineeHafiza = useMemo(
    () =>
      hafiza.flatMap((row) => {
        const name = String(row.name || "").trim();
        if (!name || !traineeRosterByName.has(name)) return [];
        const rowBatch = String(row.batch || "").trim();
        const matchingRosterEntries = traineeRoster.filter(
          (entry) => String(entry.name || "").trim() === name,
        );
        const matchingRosterEntry = rowBatch
          ? matchingRosterEntries.find((entry) => String(entry.batch || "").trim() === rowBatch)
          : matchingRosterEntries.length === 1
            ? matchingRosterEntries[0]
            : undefined;
        const trainee = {
          name,
          batch: rowBatch || String(matchingRosterEntry?.batch || "").trim(),
          specialty: String(matchingRosterEntry?.specialty || row.specialty || "").trim(),
        };
        return [{ row, trainee }];
      }),
    [hafiza, traineeRoster, traineeRosterByName],
  );

  const traineeFeeCardTotals = useMemo(() => {
    const totals = new Map<string, number>(
      TRAINEE_FEE_SUMMARY_CARDS.map(({ category }) => [category, 0]),
    );
    if (source !== "trainee")
      return TRAINEE_FEE_SUMMARY_CARDS.map((card) => ({ ...card, amount: 0 }));
    matchedTraineeHafiza.forEach(({ row, trainee }) => {
      const date = normalizeDate(row.notifyDate || row.date);
      if (
        !date ||
        date.getFullYear() < TRAINEE_REPORT_START_YEAR ||
        (selectedTrainee !== "all" && trainee.name !== selectedTrainee) ||
        (selectedBatches.length > 0 &&
          !selectedBatches.includes(trainee.batch || String(row.batch || "").trim()))
      )
        return;
      const category = canonicalTraineePaymentFeeCategory(row.description);
      if (category && totals.has(category))
        totals.set(category, (totals.get(category) || 0) + amountValue(row.notifyAmount));
    });

    // اجمع الأقساط المسجلة لكل دفعة للمتدرب، مع منع تكرار الشهر داخل الدفعة نفسها إذا ظهر في الحوافظ.
    if (selectedTrainee !== "all") {
      const traineeInstallments = findTraineeInstallments2025(
        installments2025 || [],
        selectedTrainee,
        selectedBatches,
      );
      const existingTuitionMonths = new Set(
        matchedTraineeHafiza.flatMap(({ row, trainee }) => {
          if (
            trainee.name !== selectedTrainee ||
            canonicalTraineePaymentFeeCategory(row.description) !== "قسط الرسوم الدراسية السنوية"
          )
            return [];
          const date = normalizeDate(row.notifyDate || row.date);
          return date
            ? [
                `${String(trainee.name || "").trim()}|${String(trainee.batch || "").trim()}|${date.getFullYear()}-${date.getMonth()}`,
              ]
            : [];
        }),
      );
      traineeInstallments.forEach((installment) => {
        const batch = String(installment.batch || "").trim();
        TRAINEE_REPORT_EXTRA_INSTALLMENT_MONTHS_2025.forEach(({ key, year, monthIndex }) => {
          if (existingTuitionMonths.has(`${batch}|${year}-${monthIndex}`)) return;
          const amount = amountValue(installment.payments?.[key]);
          if (amount > 0) {
            const category = "قسط الرسوم الدراسية السنوية";
            totals.set(category, (totals.get(category) || 0) + amount);
          }
        });
      });
      if (fiscalYear >= 2027) {
        const currentYearInstallments = findTraineeInstallments2025(
          installmentsForSelectedYear || [],
          selectedTrainee,
          selectedBatches,
        );
        const currentYearPayments = buildTraineeInstallmentReportRowsForYear(
          currentYearInstallments,
          {
            name: selectedTrainee,
            specialty:
              traineeRoster.find((entry) => entry.name === selectedTrainee)?.specialty || "",
          },
          traineeGrouping,
          fiscalYear,
        );
        currentYearPayments.forEach((payment) => {
          const date = normalizeDate(payment.notifyDate);
          const key = date
            ? String(payment.trainee || selectedTrainee).trim() +
              "|" +
              String(payment.batch || "").trim() +
              "|" +
              date.getFullYear() +
              "-" +
              date.getMonth()
            : "";
          if (key && existingTuitionMonths.has(key)) return;
          const category = "قسط الرسوم الدراسية السنوية";
          totals.set(category, (totals.get(category) || 0) + amountValue(payment.amount));
        });
      }
    } else if (fiscalYear >= 2027) {
      const existingMonths = new Set(
        matchedTraineeHafiza.flatMap(({ row, trainee }) => {
          if (canonicalTraineePaymentFeeCategory(row.description) !== "قسط الرسوم الدراسية السنوية")
            return [];
          const date = normalizeDate(row.notifyDate || row.date);
          return date
            ? [
                String(trainee.name || "").trim() +
                  "|" +
                  String(trainee.batch || "").trim() +
                  "|" +
                  date.getFullYear() +
                  "-" +
                  date.getMonth(),
              ]
            : [];
        }),
      );
      (installmentsForSelectedYear || []).forEach((installment) => {
        const traineeName = String(installment.name || "").trim();
        if (
          selectedBatches.length > 0 &&
          !selectedBatches.includes(String(installment.batch || "").trim())
        )
          return;
        const traineeEntry = traineeRoster.find((entry) => entry.name === traineeName);
        const rows = buildTraineeInstallmentReportRowsForYear(
          [installment],
          {
            name: traineeName,
            specialty: traineeEntry?.specialty || installment.specialty || "",
          },
          traineeGrouping,
          fiscalYear,
        );
        rows.forEach((payment) => {
          const date = normalizeDate(payment.notifyDate);
          const key = date
            ? String(payment.trainee || selectedTrainee).trim() +
              "|" +
              String(payment.batch || "").trim() +
              "|" +
              date.getFullYear() +
              "-" +
              date.getMonth()
            : "";
          if (key && existingMonths.has(key)) return;
          const category = "قسط الرسوم الدراسية السنوية";
          totals.set(category, (totals.get(category) || 0) + amountValue(payment.amount));
        });
      });
    }

    return TRAINEE_FEE_SUMMARY_CARDS.map((card) => ({
      ...card,
      amount: totals.get(card.category) || 0,
    }));
  }, [
    source,
    matchedTraineeHafiza,
    selectedTrainee,
    selectedBatches,
    installments2025,
    installmentsForSelectedYear,
    fiscalYear,
    traineeRosterByName,
    traineeRoster,
  ]);

  const traineeOptions = useMemo(
    () => Array.from(traineeRosterByName.keys()).sort((a, b) => a.localeCompare(b, "ar")),
    [traineeRosterByName],
  );

  const feeCategoryOptions = useMemo(() => [...TRAINEE_PAYMENT_FEE_CATEGORIES], []);

  // عند اختيار متدرب بعينه، اعرض أرقام الدفعات المسجل فيها فقط.
  // وعند اختيار "كل المتدربين" تبقى جميع الدفعات متاحة.
  const batchOptions = useMemo(() => {
    const rosterBatches = (traineeRoster || [])
      .filter(
        (trainee) =>
          selectedTrainee === "all" || String(trainee.name || "").trim() === selectedTrainee,
      )
      .map((trainee) => String(trainee.batch || "").trim());
    const installmentBatches =
      selectedTrainee === "all"
        ? []
        : (installments2025 || [])
            .filter((installment) => String(installment.name || "").trim() === selectedTrainee)
            .map((installment) => String(installment.batch || "").trim());
    return Array.from(new Set([...rosterBatches, ...installmentBatches].filter(Boolean))).sort(
      (a, b) => a.localeCompare(b, "ar", { numeric: true }),
    );
  }, [traineeRoster, installments2025, selectedTrainee]);

  const traineeRows = useMemo<ReportRow[]>(() => {
    if (source !== "trainee") return [];
    const hafizaPayments = matchedTraineeHafiza.flatMap(({ row, trainee: rosterTrainee }) => {
      const date = normalizeDate(row.notifyDate || row.date);
      const trainee = rosterTrainee.name;
      const batch = rosterTrainee.batch || String(row.batch || "").trim();
      const specialty = rosterTrainee.specialty || String(row.specialty || "").trim();
      const category = canonicalTraineePaymentFeeCategory(row.description);
      const amount = amountValue(row.notifyAmount);
      const hasHafizaReceipt =
        Boolean(String(row.hafizaNo || "").trim()) && amountValue(row.hafizaAmount) > 0;
      if (!category) return [];
      if (
        !date ||
        date.getFullYear() < TRAINEE_REPORT_START_YEAR ||
        !trainee ||
        (selectedTrainee !== "all" && trainee !== selectedTrainee) ||
        (selectedFees.length > 0 && !selectedFees.includes(category)) ||
        (selectedBatches.length > 0 && !selectedBatches.includes(batch))
      ) {
        return [];
      }
      const p =
        traineeGrouping === "year"
          ? String(date.getFullYear())
          : `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
      return [
        {
          id: `trainee-payment-${row.id}`,
          notifyDate: row.notifyDate || row.date,
          hafizaNo: row.hafizaNo || "",
          notifyNo: row.notifyNo || "",
          year: date.getFullYear(),
          period: p,
          trainee,
          batch,
          specialty,
          category,
          description: String(row.description || "رسوم أخرى").trim(),
          source: "حوافظ التوريد",
          amount,
          amountDisplay: amount > 0 ? "" : hasHafizaReceipt ? "لم تورد إلى البنك" : "",
          hafizaAmount: amountValue(row.hafizaAmount),
        },
      ];
    });
    const allFutureInstallmentPayments =
      selectedTrainee === "all" && fiscalYear >= 2027
        ? (installmentsForSelectedYear || []).flatMap((installment) => {
            const traineeName = String(installment.name || "").trim();
            const rosterEntry = traineeRoster.find((entry) => entry.name === traineeName);
            if (
              !traineeName ||
              (selectedBatches.length > 0 &&
                !selectedBatches.includes(String(installment.batch || "").trim()))
            )
              return [];
            return buildTraineeInstallmentReportRowsForYear(
              [installment],
              {
                name: traineeName,
                specialty: rosterEntry?.specialty || installment.specialty || "",
              },
              traineeGrouping,
              fiscalYear,
            ).filter(
              (payment) =>
                selectedFees.length === 0 || selectedFees.includes("قسط الرسوم الدراسية السنوية"),
            );
          })
        : [];
    const existingHafizaTuitionMonths = new Set(
      hafizaPayments.flatMap((payment) => {
        if (annualTraineeFeeCategory(payment.category) !== "الأقساط الدراسية") return [];
        const date = normalizeDate(payment.notifyDate);
        return date
          ? [
              String(payment.trainee || "").trim() +
                "|" +
                String(payment.batch || "").trim() +
                "|" +
                date.getFullYear() +
                "-" +
                date.getMonth(),
            ]
          : [];
      }),
    );
    const payments = [
      ...hafizaPayments,
      ...allFutureInstallmentPayments.filter((payment) => {
        const date = normalizeDate(payment.notifyDate);
        return (
          !date ||
          !existingHafizaTuitionMonths.has(
            String(payment.trainee || "").trim() +
              "|" +
              String(payment.batch || "").trim() +
              "|" +
              date.getFullYear() +
              "-" +
              date.getMonth(),
          )
        );
      }),
    ];

    // عند اختيار متدرب بعينه، اعرض مدفوعات جميع دفعاته من الحوافظ والأقساط.
    if (selectedTrainee !== "all") {
      const traineeInstallments = findTraineeInstallments2025(
        installments2025 || [],
        selectedTrainee,
        selectedBatches,
      );
      const installmentPayments =
        selectedFees.length === 0 || selectedFees.includes("قسط الرسوم الدراسية السنوية")
          ? buildTraineeInstallmentReportRows2025(
              traineeInstallments,
              {
                name: selectedTrainee,
                specialty:
                  traineeRoster.find((entry) => entry.name === selectedTrainee)?.specialty || "",
              },
              traineeGrouping,
            )
          : [];
      const futureInstallmentPayments =
        fiscalYear >= 2027 &&
        (selectedFees.length === 0 || selectedFees.includes("قسط الرسوم الدراسية السنوية"))
          ? buildTraineeInstallmentReportRowsForYear(
              findTraineeInstallments2025(
                installmentsForSelectedYear || [],
                selectedTrainee,
                selectedBatches,
              ),
              {
                name: selectedTrainee,
                specialty:
                  traineeRoster.find((entry) => entry.name === selectedTrainee)?.specialty || "",
              },
              traineeGrouping,
              fiscalYear,
            )
          : [];

      // منع تكرار القسط يعتمد على الدفعة والشهر، لا على الشهر وحده.
      const existingTuitionMonths = new Set(
        payments.flatMap((row) => {
          if (annualTraineeFeeCategory(row.category) !== "الأقساط الدراسية") return [];
          const date = normalizeDate(row.notifyDate);
          return date
            ? [
                `${String(row.trainee || "").trim()}|${String(row.batch || "").trim()}|${date.getFullYear()}-${date.getMonth()}`,
              ]
            : [];
        }),
      );
      const selectedPayments = [
        ...payments,
        ...installmentPayments.filter((row) => {
          const date = normalizeDate(row.notifyDate);
          return (
            !date ||
            !existingTuitionMonths.has(
              `${String(row.trainee || "").trim()}|${String(row.batch || "").trim()}|${date.getFullYear()}-${date.getMonth()}`,
            )
          );
        }),
        ...futureInstallmentPayments.filter((row) => {
          const date = normalizeDate(row.notifyDate);
          return (
            !date ||
            !existingTuitionMonths.has(
              String(row.trainee || "").trim() +
                "|" +
                String(row.batch || "").trim() +
                "|" +
                date.getFullYear() +
                "-" +
                date.getMonth(),
            )
          );
        }),
      ];

      const detailRows: ReportRow[] = selectedPayments
        .slice()
        .sort((a, b) => String(a.notifyDate).localeCompare(String(b.notifyDate)))
        .map((row) => ({ ...row, displayType: "تفصيلي", summaryLevel: "detail" }));

      const annualTotals = new Map<
        string,
        { year: number; batch: string; category: string; amount: number }
      >();
      selectedPayments.forEach((row) => {
        const totalCategory = annualTraineeFeeCategory(row.category);
        if (!totalCategory) return;
        const batch = String(row.batch || "").trim();
        const key = `${row.year}|${batch}|${totalCategory}`;
        const current = annualTotals.get(key);
        if (current) current.amount += amountValue(row.amount);
        else
          annualTotals.set(key, {
            year: Number(row.year),
            batch,
            category: totalCategory,
            amount: amountValue(row.amount),
          });
      });

      const installmentSource = selectedPayments.find((row) =>
        String(row.source || "").startsWith("تبويب الأقساط للعام "),
      );
      const paymentSource = installmentSource
        ? "حوافظ التوريد وجدول أقساط العام " + installmentSource.year
        : "حوافظ التوريد";
      const totalRows: ReportRow[] = Array.from(annualTotals.values())
        .sort(
          (a, b) =>
            a.year - b.year ||
            a.batch.localeCompare(b.batch, "ar", { numeric: true }) ||
            a.category.localeCompare(b.category, "ar"),
        )
        .map(({ year, batch, category, amount }) => ({
          id: `selected-trainee-annual-total-${year}-${batch}-${category}`,
          year,
          period: `إجمالي عام ${year}`,
          trainee: selectedTrainee,
          batch: batch || "—",
          category,
          description: `إجمالي ${category} لعام ${year} — الدفعة ${batch || "غير محددة"}`,
          source: paymentSource,
          amount,
          displayType: "الإجمالي السنوي",
          notes: "الإجمالي السنوي",
          summaryLevel: "trainee-fee-total",
        }));
      return [...detailRows, ...totalRows];
    }

    const buildUnpaidFeeSections = (categories: readonly string[]): ReportRow[] =>
      categories.flatMap<ReportRow>((category) => {
        const paidNames = new Set(
          payments
            .filter((row) => row.category === category)
            .map((row) => String(row.trainee || "").trim()),
        );
        const unpaidNames = Array.from(traineeRosterByName.values())
          .filter(
            (trainee) =>
              !paidNames.has(trainee.name) &&
              (selectedBatches.length === 0 || selectedBatches.includes(trainee.batch)) &&
              !deletedUnpaidFeeNames.has(`${category}|${traineeNameKey(trainee.name)}`),
          )
          .map((trainee) => trainee.name)
          .sort((x, y) => x.localeCompare(y, "ar"));
        const unpaidNameRows: ReportRow[] = Array.from(
          { length: Math.ceil(unpaidNames.length / 3) },
          (_, index) => ({
            id: `unpaid-fee-name-${category}-${selectedBatches.join("-") || "all"}-${index}`,
            trainee: unpaidNames[index * 3],
            unpaidTrainee2: unpaidNames[index * 3 + 1] || "",
            unpaidTrainee3: unpaidNames[index * 3 + 2] || "",
            category,
            summaryLevel: "fee-unpaid-name",
          }),
        );
        return [
          {
            id: `unpaid-fee-heading-${category}`,
            trainee: `المتدربون الذين لم يسددوا: ${category}`,
            category,
            summaryLevel: "fee-unpaid-heading",
          },
          ...(unpaidNames.length
            ? unpaidNameRows
            : [
                {
                  id: `unpaid-fee-empty-${category}`,
                  trainee: "لا يوجد متدربون غير مسددين لهذا الرسم",
                  unpaidTrainee2: "",
                  category,
                  summaryLevel: "fee-unpaid-name",
                },
              ]),
        ];
      });

    // عند اختيار رسم واحد أو أكثر، تُعرض قوائم غير المسددين لهذه الرسوم.
    if (selectedFees.length > 0) {
      const paidRows = payments.map<ReportRow>((row) => ({
        ...row,
        displayType: "تفصيلي",
        summaryLevel: "detail",
      }));
      if (selectedTrainee !== "all") return paidRows;
      return [...paidRows, ...buildUnpaidFeeSections(selectedFees)];
    }

    // إظهار كل متدرب من القائمة الأساسية لم يظهر اسمه مطلقاً في حوافظ التوريد كغير مسدد.
    const traineesWithAnyHafizaData = new Set(
      matchedTraineeHafiza.map(({ trainee }) => trainee.name),
    );
    const unpaidTraineeRows: ReportRow[] =
      selectedTrainee === "all"
        ? Array.from(traineeRosterByName.values())
            .filter(
              (trainee) =>
                !traineesWithAnyHafizaData.has(trainee.name) &&
                (selectedBatches.length === 0 || selectedBatches.includes(trainee.batch)),
            )
            .map((trainee) => ({
              id: `trainee-no-fees-${trainee.name}`,
              trainee: trainee.name,
              batch: trainee.batch,
              specialty: trainee.specialty,
              category: "—",
              description: "لم يسدد أي رسوم",
              source: "بيانات المتدربين",
              amount: 0,
              displayType: "لم يسدد أي رسوم",
              notes: "لا توجد أي بيانات لهذا المتدرب في حوافظ التوريد",
              summaryLevel: "unpaid",
            }))
        : [];

    const categories = Array.from(new Set(payments.map((row) => String(row.category)))).sort(
      (a, b) => a.localeCompare(b, "ar"),
    );
    const result: ReportRow[] = [...unpaidTraineeRows];

    categories.forEach((category) => {
      const categoryPayments = payments
        .filter((row) => row.category === category)
        .sort((a, b) => String(a.notifyDate).localeCompare(String(b.notifyDate)));
      if (traineeDisplayMode === "detail" || traineeDisplayMode === "both") {
        result.push(
          ...categoryPayments.map<ReportRow>((row) => ({
            ...row,
            displayType: "تفصيلي",
            summaryLevel: "detail",
          })),
        );
      }
      if (traineeDisplayMode === "summary" || traineeDisplayMode === "both") {
        const grouped = new Map<string, ReportRow>();
        categoryPayments.forEach((row) => {
          const key = `${row.year}|${row.period}`;
          const current = grouped.get(key);
          if (current) {
            current.amount = amountValue(current.amount) + amountValue(row.amount);
          } else {
            grouped.set(key, {
              id: `trainee-period-${category}-${row.year}-${row.period}`,
              year: row.year,
              period: row.period,
              trainee: row.trainee,
              batch: row.batch,
              category,
              description: "إجمالي الفترة",
              source: "حوافظ التوريد",
              amount: row.amount,
              displayType: "إجمالي الفترة",
              notes: "إجمالي الفترة",
              summaryLevel: "period",
            });
          }
        });
        result.push(...Array.from(grouped.values()));
      }
      result.push({
        id: `trainee-fee-category-${category}`,
        period: `إجمالي ${category}`,
        trainee: selectedTrainee === "all" ? "جميع المتدربين" : selectedTrainee,
        batch: selectedBatches.length ? selectedBatches.join("، ") : "—",
        category,
        description: "إجمالي الرسم",
        source: "حوافظ التوريد",
        amount: categoryPayments.reduce((sum, row) => sum + amountValue(row.amount), 0),
        displayType: "إجمالي الرسم",
        notes: "إجمالي الرسم",
        summaryLevel: "fee",
      });
    });

    // إجماليات مستقلة لرسوم الامتحانات والرسوم الدراسية لكل متدرب
    // ضمن فترة التجميع المختارة، وتظهر حتى في وضع التفاصيل فقط.
    const traineeFeeTotals = new Map<string, ReportRow>();
    payments.forEach((row) => {
      const isExamFee = row.category === "رسوم الامتحانات";
      const isTuitionFee = row.category === "الأقساط الدراسية السنوية";
      const isRegistrationFee = row.category === "رسوم القيد والتسجيل";
      const isSelectedFee = selectedFees.includes(row.category);
      if (!isExamFee && !isTuitionFee && !isRegistrationFee && !isSelectedFee) return;
      const key = `${row.trainee}|${row.batch}|${row.year}|${row.period}|${row.category}`;
      const existing = traineeFeeTotals.get(key);
      if (existing) {
        existing.amount = amountValue(existing.amount) + amountValue(row.amount);
        return;
      }
      const totalLabel = isExamFee
        ? "إجمالي رسوم الامتحانات"
        : isTuitionFee
          ? "إجمالي الرسوم الدراسية"
          : isRegistrationFee
            ? "إجمالي رسوم القيد والتسجيل"
            : `إجمالي ${row.category}`;
      traineeFeeTotals.set(key, {
        id: `trainee-fee-total-${key}`,
        year: row.year,
        period: row.period,
        notifyDate: row.period,
        trainee: row.trainee,
        batch: row.batch,
        category: row.category,
        description: totalLabel,
        source: "حوافظ التوريد",
        amount: amountValue(row.amount),
        displayType: totalLabel,
        notes: totalLabel,
        summaryLevel: "trainee-fee-total",
      });
    });
    result.push(...Array.from(traineeFeeTotals.values()));

    if (traineeDisplayMode === "summary" || traineeDisplayMode === "both") {
      const nameYearMap = new Map<string, { trainee: string; year: number; amount: number }>();
      payments.forEach((row) => {
        const key = `${row.trainee}|${row.year}`;
        const existing = nameYearMap.get(key);
        if (existing) {
          existing.amount += amountValue(row.amount);
        } else {
          nameYearMap.set(key, {
            trainee: row.trainee,
            year: row.year,
            amount: amountValue(row.amount),
          });
        }
      });
      const nameYearRows: ReportRow[] = Array.from(nameYearMap.values())
        .sort((a, b) => {
          const cmp = a.trainee.localeCompare(b.trainee, "ar");
          return cmp !== 0 ? cmp : a.year - b.year;
        })
        .map(({ trainee, year, amount }) => ({
          id: `trainee-name-total-${trainee}-${year}`,
          year,
          trainee,
          batch: selectedBatches.length ? selectedBatches.join("، ") : "—",
          category: "—",
          description: `إجمالي ${trainee} لعام ${year}`,
          source: "حوافظ التوريد",
          amount,
          displayType: "إجمالي المتدرب / السنة",
          notes: "إجمالي المتدرب / السنة",
          summaryLevel: "trainee-name-total",
        }));
      result.push(...nameYearRows);
    }

    // عند اختيار كل الرسوم، تظهر قوائم غير المسددين لكل فئة على حدة،
    // وتشمل جميع الدفعات ما لم يحدد المستخدم دفعات بعينها.
    if (selectedTrainee === "all") {
      result.push(...buildUnpaidFeeSections(TRAINEE_PAYMENT_FEE_CATEGORIES));
    }

    // قائمة ختامية لكل نوع رسم، والأسماء من قاعدة بيانات المتدربين
    // مع إثبات السداد من سجلات حوافظ التوريد المطابقة.
    const feeRosterCategories =
      selectedFees.length === 0 ? TRAINEE_PAYMENT_FEE_CATEGORIES : selectedFees;
    feeRosterCategories.forEach((category, index) => {
      const categoryPayments = payments.filter((row) => row.category === category);
      const paidNames = Array.from(
        new Set(categoryPayments.map((row) => String(row.trainee || "").trim()).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b, "ar"));
      result.push({
        id: `trainee-fee-roster-${index}-${category}`,
        trainee: paidNames.length ? paidNames.join("، ") : "لا يوجد متدربون مسددون لهذا الرسم",
        category,
        description: `أسماء المتدربين الذين سددوا ${category}`,
        displayType: "قائمة المتدربين المسددين",
        source: "حوافظ التوريد",
        summaryLevel: "trainee-fee-roster",
      });
    });

    return result;
  }, [
    source,
    matchedTraineeHafiza,
    selectedTrainee,
    selectedFees,
    selectedBatches,
    traineeGrouping,
    traineeDisplayMode,
    traineeRosterByName,
    deletedUnpaidFeeNames,
    installments2025,
    installmentsForSelectedYear,
    fiscalYear,
    traineeRoster,
  ]);

  const feeTotalsRows = useMemo<ReportRow[]>(() => {
    if (source !== "feeTotals") return [];
    const totals = new Map<string, number>();
    hafiza.forEach((row) => {
      const name = String(row.name || "").trim();
      const amount = amountValue(row.notifyAmount);
      const date = normalizeDate(row.notifyDate);
      if (amount <= 0 || !date || date.getFullYear() < TRAINEE_REPORT_START_YEAR) return;
      if (selectedTrainee !== "all" && name !== selectedTrainee) return;
      const category = canonicalFeeCategory(row.description);
      totals.set(category, (totals.get(category) || 0) + amount);
    });
    const rows = Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([category, amount]) => ({ category, source: "حوافظ التوريد", amount }));
    const grandTotal = rows.reduce((sum, row) => sum + amountValue(row.amount), 0);
    return grandTotal > 0
      ? [
          ...rows,
          {
            category: "الإجمالي الكلي لجميع الرسوم",
            source: "حوافظ التوريد",
            amount: grandTotal,
            total: "نعم",
          },
        ]
      : rows;
  }, [source, hafiza, selectedTrainee]);

  const traineeFeeStatusRows = useMemo<ReportRow[]>(() => {
    if (source !== "traineeFeeStatus") return [];
    type HafizaTraineeSummary = {
      trainee: string;
      batches: Set<string>;
      specialties: Set<string>;
    };
    type PaymentSummary = {
      registrationPaid: number;
      examPaid: number;
      registrationLastDate: Date | null;
      examLastDate: Date | null;
      registrationAwaitingNotice: boolean;
      examAwaitingNotice: boolean;
      registrationPayments: Array<{
        date: string;
        hafizaNo: string;
        notifyNo: string;
        amount: number;
      }>;
      examPayments: Array<{ date: string; hafizaNo: string; notifyNo: string; amount: number }>;
    };

    // بطاقة بيانات المتدرب هي المصدر الأساسي لأسماء التقرير وبياناته الأكاديمية.
    const hafizaTrainees = new Map<string, HafizaTraineeSummary>();
    const traineeNameSignatures = new Map<string, Set<string>>();
    const financialNameHeaders = [
      "اسم المتدرب حسب الشهادة",
      "اسم المتدرب",
      "اسم الطالب",
      "الاسم الكامل",
      "الاسم",
    ].map(traineeNameKey);
    const financialRoster: { name: string; batch: string; specialty: string }[] = (
      traineeFinancialRecords || []
    ).flatMap((record: TraineeFinancialRecord) => {
      const fields = new Map(
        Object.entries(record).map(([header, value]) => [traineeNameKey(header), value]),
      );
      const name = financialNameHeaders
        .map((header) => fields.get(header))
        .find((value) => String(value ?? "").trim());
      if (!name) return [];
      return [
        {
          name: String(name).trim(),
          batch: String(fields.get(traineeNameKey("رقم الدفعة")) ?? "").trim(),
          specialty: String(fields.get(traineeNameKey("المساق الطبي")) ?? "").trim(),
        },
      ];
    });
    // التوافق مع النسخ التي لم تستورد بعد بيانات المتدربين المالية.
    const roster = financialRoster.length ? financialRoster : trainees || [];
    roster.forEach((record) => {
      const trainee = String(record.name || "").trim();
      const key = traineeNameKey(trainee);
      if (!key) return;
      const existing = hafizaTrainees.get(key) || {
        trainee,
        batches: new Set<string>(),
        specialties: new Set<string>(),
      };
      if (String(record.batch ?? "").trim()) existing.batches.add(String(record.batch).trim());
      if (String(record.specialty ?? "").trim())
        existing.specialties.add(String(record.specialty).trim());
      hafizaTrainees.set(key, existing);
      const signature = traineeNameTokenKey(trainee);
      if (signature) {
        const matchingKeys = traineeNameSignatures.get(signature) || new Set<string>();
        matchingKeys.add(key);
        traineeNameSignatures.set(signature, matchingKeys);
      }
    });

    // وجود سجل واحد على الأقل في حوافظ التوريد يُحدد ما إذا كان للمتدرب أي بيانات هناك.
    // المتدرب الذي لا يملك أي سجل مطابق بالاسم يُصنف دائماً ضمن غير المسدد للرسومين.
    const traineesWithHafizaRecords = new Set<string>();
    const paymentsByTrainee = new Map<string, PaymentSummary>();
    (hafiza || []).forEach((record) => {
      const receiptName = record.name;
      let key = traineeNameKey(receiptName);
      if (!key) return;
      if (!hafizaTrainees.has(key)) {
        const candidates = traineeNameSignatures.get(traineeNameTokenKey(receiptName));
        // اختلاف ترتيب الاسم مقبول فقط حين ينتج مرشح واحد؛ نتجنب إسناد السداد إلى اسم ملتبس.
        if (!candidates || candidates.size !== 1) return;
        key = candidates.values().next().value as string;
      }
      traineesWithHafizaRecords.add(key);
      const date = normalizeDate(record.notifyDate || record.date);
      const notifyAmount = amountValue(record.notifyAmount);
      const hafizaAmount = amountValue(record.hafizaAmount);
      const hasHafizaReceipt = Boolean(String(record.hafizaNo || "").trim()) && hafizaAmount > 0;
      // إذا لم يُسجل مبلغ التوريد البنكي، يُحتسب مبلغ الحافظة كسداد مؤكد مع تمييزه بأنه لم يورد للبنك.
      const amount = notifyAmount > 0 ? notifyAmount : hasHafizaReceipt ? hafizaAmount : 0;
      if (!key || !date || date.getFullYear() < 2022 || amount <= 0) return;

      // تُستبعد الأقساط الدراسية وأي رسوم أخرى؛ المطلوب القيد والتسجيل والامتحانات فقط.
      const isRegistration = isNewTraineeRegistrationDescription(record.description);
      const isExam = isExamFeeDescription(record.description);
      if (!isRegistration && !isExam) return;

      const awaitingNoticeNumber = hasHafizaReceipt && !String(record.notifyNo || "").trim();
      const payment = paymentsByTrainee.get(key) || {
        registrationPaid: 0,
        examPaid: 0,
        registrationLastDate: null,
        examLastDate: null,
        registrationAwaitingNotice: false,
        examAwaitingNotice: false,
        registrationPayments: [],
        examPayments: [],
      };
      const paymentDetail = {
        date: String(record.notifyDate || record.date || ""),
        hafizaNo: String(record.hafizaNo || ""),
        notifyNo: String(record.notifyNo || ""),
        amount,
      };
      if (isRegistration) {
        payment.registrationPaid += amount;
        payment.registrationPayments.push(paymentDetail);
        payment.registrationAwaitingNotice ||= awaitingNoticeNumber;
        if (!payment.registrationLastDate || date > payment.registrationLastDate)
          payment.registrationLastDate = date;
      }
      if (isExam) {
        payment.examPaid += amount;
        payment.examPayments.push(paymentDetail);
        payment.examAwaitingNotice ||= awaitingNoticeNumber;
        if (!payment.examLastDate || date > payment.examLastDate) payment.examLastDate = date;
      }
      paymentsByTrainee.set(key, payment);
    });

    const statusDefinitions = [
      {
        key: "registration-only",
        label: "سدد رسوم القيد والتسجيل ولم يسدد رسوم الامتحانات",
        tone: "#FEF3C7",
      },
      {
        key: "exam-only",
        label: "سدد رسوم الامتحانات ولم يسدد رسوم القيد والتسجيل",
        tone: "#E0E7FF",
      },
      { key: "neither", label: "لم يسدد رسوم القيد والتسجيل ولا رسوم الامتحانات", tone: "#FEE2E2" },
      { key: "both", label: "سدد رسوم القيد والتسجيل ورسوم الامتحانات معاً", tone: "#DCFCE7" },
    ];

    const paidStatus = (paid: number) => (paid > 0 ? "مسدد" : "غير مسدد");
    const formatStatusDate = (date: Date | null) => (date ? date.toLocaleDateString("ar-YE") : "—");

    const detailRows: ReportRow[] = Array.from(hafizaTrainees.entries())
      .map(([key, traineeData]) => {
        const payment = paymentsByTrainee.get(key) || {
          registrationPaid: 0,
          examPaid: 0,
          registrationLastDate: null,
          examLastDate: null,
          registrationAwaitingNotice: false,
          examAwaitingNotice: false,
          registrationPayments: [],
          examPayments: [],
        };
        const hasAnyHafizaRecord = traineesWithHafizaRecords.has(key);
        // لا يُعتد بأي بيانات أخرى خارج حوافظ التوريد: غياب سجل المتدرب فيها يعني عدم سداد الرسمين.
        const hasRegistrationPayment = hasAnyHafizaRecord && payment.registrationPaid > 0;
        const hasExamPayment = hasAnyHafizaRecord && payment.examPaid > 0;
        const traineeFinancialRows = (traineeFinancialRecords || []).filter(
          (record: TraineeFinancialRecord) => {
            const fields = new Map(
              Object.entries(record).map(([header, value]) => [traineeNameKey(header), value]),
            );
            const recordName = financialNameHeaders
              .map((header) => fields.get(header))
              .find((value) => String(value ?? "").trim());
            return recordName && traineeNameKey(recordName) === key;
          },
        );
        const financialAmount = (fieldLabel: string) =>
          traineeFinancialRows.reduce((sum, record) => {
            const value = Object.entries(record).find(
              ([header]) => traineeNameKey(header) === traineeNameKey(fieldLabel),
            )?.[1];
            const parsed =
              typeof value === "string" ? Number(value.replace(/[,،\s]/g, "")) : amountValue(value);
            return sum + (Number.isFinite(parsed) ? parsed : 0);
          }, 0);
        const registrationDue = financialAmount("رسوم القيد والتسجيل");
        const examDue = financialAmount("إجمالي رسوم الامتحانات");
        const statusKey = hasRegistrationPayment
          ? hasExamPayment
            ? "both"
            : "registration-only"
          : hasExamPayment
            ? "exam-only"
            : "neither";
        const status = statusDefinitions.find((item) => item.key === statusKey)!;
        const baseRow = {
          trainee: traineeData.trainee,
          batch: Array.from(traineeData.batches).join("، ") || "—",
          specialty: Array.from(traineeData.specialties).join("، ") || "—",
          registrationPaid: payment.registrationPaid,
          registrationDue,
          examPaid: payment.examPaid,
          examDue,
          registrationLastDate: formatStatusDate(payment.registrationLastDate),
          examLastDate: formatStatusDate(payment.examLastDate),
          bankPending: payment.registrationAwaitingNotice || payment.examAwaitingNotice,
          bankPendingNote:
            [
              payment.registrationAwaitingNotice
                ? "رسوم القيد والتسجيل: مسدد بموجب الحافظة ولم يورد إلى البنك (بانتظار رقم الإشعار)"
                : "",
              payment.examAwaitingNotice
                ? "رسوم الامتحانات: مسدد بموجب الحافظة ولم يورد إلى البنك (بانتظار رقم الإشعار)"
                : "",
            ]
              .filter(Boolean)
              .join("؛ ") || "—",
          overallStatus: status.label,
          statusGroup: status.label,
          statusKey,
        };
        const feeRows: ReportRow[] = [];
        const appendFeeRows = (
          feeType: string,
          paid: number,
          due: number,
          payments: PaymentSummary["registrationPayments"] | PaymentSummary["examPayments"],
          awaitingNotice: boolean,
        ) => {
          payments.forEach((receipt, index) =>
            feeRows.push({
              ...baseRow,
              id: `trainee-fee-payment-${key}-${feeType}-${index}-${receipt.hafizaNo}-${receipt.notifyNo}`,
              feeType,
              notifyDate: formatStatusDate(normalizeDate(receipt.date)),
              hafizaNo: receipt.hafizaNo || "—",
              notifyNo: receipt.notifyNo || "—",
              paidAmount: receipt.amount,
              unpaidAmount: "—",
              feeStatus:
                awaitingNotice && !receipt.notifyNo ? "مسدد بالحافظة - بانتظار الإشعار" : "مسدد",
              rowKind: "payment",
            }),
          );
          const remaining = due > 0 ? Math.max(0, due - paid) : paid > 0 ? 0 : null;
          if (remaining === null || remaining > 0) {
            const lastReceipt = payments[payments.length - 1];
            feeRows.push({
              ...baseRow,
              id: `trainee-fee-unpaid-${key}-${feeType}`,
              feeType,
              notifyDate: lastReceipt ? formatStatusDate(normalizeDate(lastReceipt.date)) : "—",
              hafizaNo: lastReceipt?.hafizaNo || "—",
              notifyNo: lastReceipt?.notifyNo || "—",
              paidAmount: 0,
              unpaidAmount: remaining === null ? "غير محدد" : remaining,
              feeStatus: paid > 0 ? "سداد جزئي - متبقي" : "غير مسدد",
              rowKind: "unpaid",
            });
          }
        };
        appendFeeRows(
          "رسوم القيد والتسجيل",
          payment.registrationPaid,
          registrationDue,
          payment.registrationPayments,
          payment.registrationAwaitingNotice,
        );
        appendFeeRows(
          "رسوم الامتحانات",
          payment.examPaid,
          examDue,
          payment.examPayments,
          payment.examAwaitingNotice,
        );
        return feeRows;
      })
      .flat()
      .sort((a, b) => {
        const rank = (key: string) => statusDefinitions.findIndex((item) => item.key === key);
        const groupOrder = rank(String(a.statusKey)) - rank(String(b.statusKey));
        return (
          groupOrder ||
          String(a.trainee).localeCompare(String(b.trainee), "ar") ||
          String(a.feeType).localeCompare(String(b.feeType), "ar") ||
          String(a.notifyDate).localeCompare(String(b.notifyDate))
        );
      });

    const summaryRows: ReportRow[] = statusDefinitions.map((status) => ({
      id: `trainee-fee-status-summary-${status.key}`,
      summaryLevel: "status-summary",
      statusSummaryLabel: status.label,
      statusSummaryCount: detailRows.filter((row) => row.statusKey === status.key).length,
      statusSummaryTone: status.tone,
      statusKey: status.key,
    }));
    return [...summaryRows, ...detailRows];
  }, [source, hafiza, trainees, traineeFinancialRecords]);
  const sourceConfig = useMemo<{ title: string; columns: TabCol[] }>(() => {
    if (source === "youssefLoan") {
      return {
        title: "مسير إخلاء العهدة",
        columns: buildCustomCustodyColumns(
          [
            { key: "date", label: "التاريخ" },
            { key: "description", label: "البيان" },
            { key: "settlementNo", label: "رقم كشف التسوية" },
            { key: "notes", label: "الملاحظات" },
            { key: "amount", label: "المبلغ" },
          ],
          customCustodyColumns,
        ),
      };
    }
    if (source === "tawfiqCustody") {
      return {
        title: "مسير إخلاء العهدة",
        columns: buildCustomCustodyColumns(
          [
            { key: "date", label: "التاريخ" },
            { key: "description", label: "البيان" },
            { key: "settlementNo", label: "رقم كشف التسوية" },
            { key: "notes", label: "الملاحظات" },
            { key: "amount", label: "المبلغ" },
          ],
          customCustodyColumns,
        ),
      };
    }
    if (source === "traineeFeeStatus") {
      return {
        title: "تقرير حالة سداد رسوم القيد والتسجيل والامتحانات منذ 2022",
        columns: [
          { key: "trainee", label: "اسم المتدرب" },
          { key: "batch", label: "الدفعة" },
          { key: "specialty", label: "التخصص" },
          { key: "feeType", label: "نوع الرسم" },
          { key: "notifyDate", label: "تاريخ التوريد" },
          { key: "hafizaNo", label: "رقم الحافظة" },
          { key: "notifyNo", label: "رقم إشعار التوريد" },
          { key: "paidAmount", label: "المبلغ المسدد في هذه العملية" },
          { key: "unpaidAmount", label: "المبلغ المتبقي غير المسدد" },
          { key: "feeStatus", label: "حالة الرسم" },
          { key: "overallStatus", label: "حالة السداد الإجمالية" },
        ],
      };
    }
    if (source === "trainee") {
      return {
        title: "كشف مدفوعات المتدربين من حوافظ التوريد",
        columns: [
          { key: "year", label: "السنة" },
          { key: "notifyDate", label: "تاريخ التوريد / الفترة" },
          { key: "trainee", label: "اسم المتدرب" },
          { key: "batch", label: "رقم الدفعة" },
          { key: "specialty", label: "التخصص" },
          { key: "hafizaNo", label: "رقم الحافظة" },
          { key: "notifyNo", label: "رقم الإشعار" },
          { key: "description", label: "البيان الأصلي" },
          { key: "category", label: "نوع الرسم" },
          { key: "displayType", label: "نوع السجل" },
          { key: "amount", label: "مبلغ التوريد" },
        ],
      };
    }
    if (source === "feeTotals") {
      return {
        title: "إجماليات الرسوم حسب النوع",
        columns: [
          { key: "category", label: "نوع الرسم" },
          { key: "source", label: "المصدر" },
          { key: "amount", label: "الإجمالي" },
        ],
      };
    }
    if (source === "hafiza") {
      return {
        title: "تقرير حوافظ التوريد",
        columns: [
          { key: "date", label: "التاريخ" },
          { key: "hafizaNo", label: "رقم الحافظة" },
          { key: "description", label: "البيان" },
          { key: "name", label: "الاسم" },
          { key: "amount", label: "المبلغ" },
          { key: "income", label: "الإيرادات" },
        ],
      };
    }
    if (source === "account") {
      return {
        title: "تقرير الحساب الجاري",
        columns: [
          { key: "date", label: "التاريخ" },
          { key: "docNo", label: "رقم المستند" },
          { key: "description", label: "البيان" },
          { key: "name", label: "الاسم" },
          { key: "income", label: "الإيرادات" },
          { key: "expense", label: "المصروفات" },
        ],
      };
    }
    if (source === "expenses") {
      return {
        title: "تقرير المصروفات",
        columns: [
          { key: "date", label: "التاريخ" },
          { key: "item", label: "بند المصروف" },
          { key: "name", label: "الاسم" },
          { key: "expense", label: "المبلغ" },
        ],
      };
    }
    if (source === "revenue") {
      return {
        title: "تقرير الإيرادات",
        columns: [
          { key: "date", label: "الشهر" },
          { key: "item", label: "اسم بند الإيراد" },
          { key: "amount", label: "المبلغ" },
        ],
      };
    }
    return {
      title: "تقرير مالي مجمّع",
      columns: [
        { key: "source", label: "المصدر" },
        { key: "date", label: "التاريخ / الفترة" },
        { key: "description", label: "البيان / البند" },
        { key: "income", label: "الإيرادات" },
        { key: "expense", label: "المصروفات" },
        { key: "amount", label: "المبلغ" },
      ],
    };
  }, [source, customCustodyColumns]);

  const reportRows = useMemo<ReportRow[]>(() => {
    if (source === "youssefLoan") return youssefRows;
    if (source === "tawfiqCustody") return tawfiqRows;
    if (source === "trainee") return traineeRows;
    if (source === "traineeFeeStatus") return traineeFeeStatusRows;
    if (source === "feeTotals") return feeTotalsRows;
    if (source === "hafiza") return hafizaRows;
    if (source === "account") return accountRows;
    if (source === "expenses") return expenseRows;
    if (source === "revenue") return revenueRows;
    return [
      ...hafizaRows.map((row) => ({
        source: "حوافظ التوريد",
        date: row.date,
        description: row.description,
        income: row.income,
        amount: row.amount,
      })),
      ...accountRows.map((row) => ({
        source: "الحساب الجاري",
        date: row.date,
        description: row.description,
        income: row.income,
        expense: row.expense,
      })),
      ...expenseRows.map((row) => ({
        source: "المصروفات",
        date: row.date,
        description: row.item,
        expense: row.expense,
      })),
      ...revenueRows.map((row) => ({
        source: "الإيرادات",
        date: row.date,
        description: row.item,
        amount: row.amount,
      })),
    ];
  }, [
    source,
    youssefRows,
    tawfiqRows,
    traineeRows,
    feeTotalsRows,
    traineeFeeStatusRows,
    hafizaRows,
    accountRows,
    expenseRows,
    revenueRows,
  ]);
  const processedRows = useMemo<ReportRow[]>(() => {
    const activeSortCol = source === "trainee" ? traineeSortColumn : sortColumn;
    const activeSortDir = source === "trainee" ? traineeSortDirection : sortDirection;
    const activeDeletedRows = source === "traineeFeeStatus" ? deletedFeeStatusRows : deletedRows;
    const filtered = reportRows.filter(
      (row) => !activeDeletedRows.has(getReportRowKey(row, source)),
    );
    if (source === "traineeFeeStatus") {
      const summaryRows = filtered.filter((row) => row.summaryLevel === "status-summary");
      const allTraineeRows = filtered.filter((row) => row.summaryLevel !== "status-summary");
      const traineeRows =
        selectedTraineeFeeStatus === "all"
          ? allTraineeRows
          : allTraineeRows.filter((row) => row.statusKey === selectedTraineeFeeStatus);
      const visibleSummaryRows =
        selectedTraineeFeeStatus === "all"
          ? summaryRows
          : summaryRows.filter((row) => row.statusKey === selectedTraineeFeeStatus);
      const sortedTraineeRows = [...traineeRows].sort((a, b) => {
        const aValue = a[activeSortCol];
        const bValue = b[activeSortCol];
        const aMissing = aValue === undefined || aValue === null || aValue === "";
        const bMissing = bValue === undefined || bValue === null || bValue === "";
        if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
        const aNumber = Number(aValue);
        const bNumber = Number(bValue);
        const bothNumeric =
          String(aValue).trim() !== "" &&
          String(bValue).trim() !== "" &&
          Number.isFinite(aNumber) &&
          Number.isFinite(bNumber);
        const comparison = bothNumeric
          ? aNumber - bNumber
          : String(aValue).localeCompare(String(bValue), "ar", {
              numeric: true,
              sensitivity: "base",
            });
        return activeSortDir === "asc" ? comparison : -comparison;
      });
      const feeStatusTotalRow: ReportRow = {
        id: "trainee-fee-status-grand-total",
        trainee: "الإجمالي الكلي",
        paidAmount: sortedTraineeRows.reduce((sum, row) => sum + amountValue(row.paidAmount), 0),
        unpaidAmount: sortedTraineeRows.reduce(
          (sum, row) => sum + amountValue(row.unpaidAmount),
          0,
        ),
        summaryLevel: "total",
        total: "نعم",
      };
      return [
        ...visibleSummaryRows.map((summary) => ({
          ...summary,
          statusSummaryCount: allTraineeRows.filter((row) => row.statusKey === summary.statusKey)
            .length,
        })),
        ...sortedTraineeRows,
        ...(sortedTraineeRows.length ? [feeStatusTotalRow] : []),
      ];
    }

    const isCustodySource = source === "youssefLoan" || source === "tawfiqCustody";
    const compareRowsByActiveColumn = (a: ReportRow, b: ReportRow) => {
      const aVal = a[activeSortCol];
      const bVal = b[activeSortCol];
      const aMissing = aVal === undefined || aVal === null;
      const bMissing = bVal === undefined || bVal === null;
      if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
      const numA = Number(aVal);
      const numB = Number(bVal);
      if (!isNaN(numA) && !isNaN(numB)) {
        return activeSortDir === "asc" ? numA - numB : numB - numA;
      }
      const strA = String(aVal);
      const strB = String(bVal);
      return activeSortDir === "asc"
        ? strA.localeCompare(strB, "ar")
        : strB.localeCompare(strA, "ar");
    };

    const orderedRows =
      isCustodySource || (source === "trainee" && !traineeHasUserSorted)
        ? filtered
        : source === "trainee"
          ? (() => {
              // في كشف مدفوعات المتدربين: تُفرز عمليات السداد التفصيلية فقط.
              // تبقى جميع صفوف الملخص وعناوين الرسوم ومجموعات غير المسددين في مواضعها الأصلية،
              // وبذلك يظل عنوان كل رسم متبوعاً بأسماء غير المسددين الخاصة به دون فصل أو خلط.
              const sortedDetailRows = filtered
                .filter((row) => row.summaryLevel === "detail")
                .sort(compareRowsByActiveColumn);
              let detailIndex = 0;
              return filtered.map((row) =>
                row.summaryLevel === "detail" ? sortedDetailRows[detailIndex++] : row,
              );
            })()
          : [...filtered].sort(compareRowsByActiveColumn);

    // احتساب إجمالي المبلغ من السجلات الظاهرة فقط، مع منع جمع صفوف الملخص
    // مع تفاصيلها مرة أخرى في كشف المتدربين.
    const detailRows = orderedRows.filter((row) => row.summaryLevel === "detail");
    const feeRows = orderedRows.filter((row) => row.summaryLevel === "fee");
    const periodRows = orderedRows.filter((row) => row.summaryLevel === "period");
    const totalSourceRows = detailRows.length
      ? detailRows
      : feeRows.length
        ? feeRows
        : periodRows.length
          ? periodRows
          : orderedRows.filter(
              (row) =>
                row.summaryLevel !== "opening" &&
                row.summaryLevel !== "total" &&
                row.summaryLevel !== "signature" &&
                row.total !== "نعم",
            );
    const visibleAmountTotal = totalSourceRows.reduce(
      (sum, row) => sum + amountValue(row.amount),
      0,
    );

    const normalizedRows = orderedRows.map((row) => {
      if (row.summaryLevel === "total" || row.total === "نعم") {
        return {
          ...row,
          amount: visibleAmountTotal,
          income:
            row.income === undefined
              ? row.income
              : filtered.reduce((sum, item) => sum + amountValue(item.income), 0),
          expense:
            row.expense === undefined
              ? row.expense
              : filtered.reduce((sum, item) => sum + amountValue(item.expense), 0),
        };
      }

      // عند وجود التفاصيل، حدّث المجاميع الفرعية التابعة لها أيضاً بعد الحذف.
      if (source === "trainee" && detailRows.length > 0) {
        let matchingDetails: ReportRow[] | null = null;
        if (row.summaryLevel === "fee") {
          matchingDetails = detailRows.filter((item) => item.category === row.category);
        } else if (row.summaryLevel === "period") {
          matchingDetails = detailRows.filter(
            (item) => item.category === row.category && item.period === row.period,
          );
        } else if (row.summaryLevel === "trainee-name-total") {
          matchingDetails = detailRows.filter(
            (item) => item.trainee === row.trainee && Number(item.year) === Number(row.year),
          );
        } else if (row.summaryLevel === "trainee-fee-total") {
          const isAnnualTraineeTotal = row.displayType === "الإجمالي السنوي";
          const annualCategory = isAnnualTraineeTotal
            ? annualTraineeFeeCategory(row.category)
            : null;
          matchingDetails = detailRows.filter(
            (item) =>
              item.trainee === row.trainee &&
              (isAnnualTraineeTotal
                ? annualCategory !== null &&
                  annualTraineeFeeCategory(item.category) === annualCategory
                : item.category === row.category) &&
              Number(item.year) === Number(row.year) &&
              (isAnnualTraineeTotal || (item.batch === row.batch && item.period === row.period)),
          );
        }
        if (matchingDetails) {
          return {
            ...row,
            amount: matchingDetails.reduce((sum, item) => sum + amountValue(item.amount), 0),
          };
        }
      }
      return row;
    });

    // أضف إجمالياً مالياً عاماً للتقارير التي تحتوي على مبالغ ولا تملك صف إجمالي أصلياً.
    // يُحتسب من الصفوف الظاهرة بعد التصفية والحذف، ويستبعد الرصيد الافتتاحي والصفوف الملخصة.
    const financialDetailRows = filtered.filter(
      (row) =>
        row.summaryLevel !== "opening" &&
        !String(row.description || "").includes("الرصيد الافتتاحي") &&
        row.summaryLevel !== "total" &&
        row.summaryLevel !== "signature" &&
        row.total !== "نعم" &&
        row.summaryLevel !== "status-summary" &&
        row.summaryLevel !== "fee" &&
        row.summaryLevel !== "period" &&
        row.summaryLevel !== "trainee-name-total" &&
        row.summaryLevel !== "trainee-fee-total" &&
        row.summaryLevel !== "trainee-fee-roster",
    );
    const sumField = (field: "amount" | "income" | "expense") =>
      financialDetailRows.reduce((sum, row) => sum + amountValue(row[field]), 0);
    let generatedTotal: ReportRow | null = null;

    if (
      ["hafiza", "account", "expenses", "revenue", "combined"].includes(source) &&
      financialDetailRows.length > 0
    ) {
      generatedTotal = {
        id: `financial-grand-total-${source}`,
        description: "الإجمالي الكلي",
        item: "الإجمالي الكلي",
        category: "الإجمالي الكلي",
        amount: ["hafiza", "revenue", "combined"].includes(source) ? sumField("amount") : undefined,
        income: ["hafiza", "account", "combined"].includes(source) ? sumField("income") : undefined,
        expense: ["account", "expenses", "combined"].includes(source)
          ? sumField("expense")
          : undefined,
        summaryLevel: "total",
        total: "نعم",
      };
    } else if (source === "trainee" && selectedTrainee === "all" && totalSourceRows.length > 0) {
      generatedTotal = {
        id: "trainee-payments-grand-total",
        description: "الإجمالي الكلي",
        amount: visibleAmountTotal,
        summaryLevel: "total",
        total: "نعم",
      };
    }

    return generatedTotal ? [...normalizedRows, generatedTotal] : normalizedRows;
  }, [
    reportRows,
    sortColumn,
    sortDirection,
    source,
    selectedTrainee,
    traineeSortColumn,
    traineeSortDirection,
    deletedRows,
    deletedFeeStatusRows,
    selectedTraineeFeeStatus,
  ]);

  const reportIssuedAt = new Date();
  const reportYearStart = new Date(reportIssuedAt.getFullYear(), 0, 1);
  const formatReportDate = (date: Date) =>
    date.toLocaleDateString("ar-EG-u-nu-latn", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  const custodyDateRange = `من تاريخ ${formatReportDate(reportYearStart)} وحتى تاريخ ${formatReportDate(reportIssuedAt)}`;

  const title =
    source === "trainee"
      ? `كشف مدفوعات ${selectedTrainee === "all" ? "جميع المتدربين" : selectedTrainee} — ${selectedFees.length === 0 ? "كل الرسوم" : selectedFees.join("، ")}${selectedBatches.length ? ` — الدفعات ${selectedBatches.join("، ")}` : " — كل الدفعات"} — ${traineeDisplayMode === "detail" ? "تفصيلي" : traineeDisplayMode === "summary" ? "إجمالي" : "تفصيلي وإجمالي"} — تجميع ${traineeGrouping === "month" ? "شهري" : "سنوي"}`
      : source === "feeTotals"
        ? `إجماليات الرسوم حسب النوع — ${selectedTrainee === "all" ? "جميع المتدربين" : selectedTrainee} — من ${TRAINEE_REPORT_START_YEAR}`
        : source === "traineeFeeStatus"
          ? `تقرير حالة سداد رسوم القيد والتسجيل والامتحانات منذ 2022 — ${selectedTraineeFeeStatus === "all" ? "كل الحالات" : String(traineeFeeStatusRows.find((row) => row.summaryLevel === "status-summary" && row.statusKey === selectedTraineeFeeStatus)?.statusSummaryLabel || "الحالة المختارة")}`
          : source === "youssefLoan" || source === "tawfiqCustody"
            ? `مسير إخلاء - عهدة - ${source === "youssefLoan" ? "د/ يوسف" : "توفيق الداعي"}\n${custodyDateRange}`
            : `${sourceConfig.title} — ${periodLabel(period, month, year)}`;

  const numericKeys =
    source === "youssefLoan" || source === "tawfiqCustody"
      ? ["amount"]
      : source === "hafiza"
        ? ["amount", "income"]
        : source === "account"
          ? ["income", "expense"]
          : source === "expenses"
            ? ["expense"]
            : source === "revenue"
              ? ["amount"]
              : source === "traineeFeeStatus"
                ? ["paidAmount", "unpaidAmount"]
                : source === "trainee" || source === "feeTotals"
                  ? ["amount"]
                  : ["income", "expense", "amount"];

  const noWrapKeys = sourceConfig.columns
    .filter(
      (col) =>
        numericKeys.includes(col.key) ||
        /(date|year|period|month|تاريخ|السنة|الشهر)/i.test(`${col.key} ${col.label}`) ||
        /(ref|reference|number|code|key|id|check|notify|hafiza|doc|settlement|no$)/i.test(
          col.key,
        ) ||
        /^(رقم|رمز|كود|شيك|إشعار|اشعار|حافظة)/.test(col.label.trim()),
    )
    .map((col) => col.key);
  const isLoanOrCustody = source === "youssefLoan" || source === "tawfiqCustody";
  const actionRows =
    source === "traineeFeeStatus"
      ? processedRows.filter(
          (row) => row.summaryLevel !== "status-summary" && row.summaryLevel !== "total",
        )
      : processedRows.filter(
          (row) =>
            row.summaryLevel !== "opening" &&
            row.summaryLevel !== "total" &&
            row.summaryLevel !== "signature" &&
            row.total !== "نعم",
        );

  const displayRows = useMemo(() => processedRows, [processedRows]);
  const reportRecordCount = displayRows.filter(
    (row) =>
      row.summaryLevel !== "status-summary" &&
      row.summaryLevel !== "total" &&
      row.summaryLevel !== "signature" &&
      row.total !== "نعم",
  ).length;

  const activeSortColumn = source === "trainee" ? traineeSortColumn : sortColumn;
  const activeSortDirection = source === "trainee" ? traineeSortDirection : sortDirection;
  const colCount = sourceConfig.columns.length + 2;
  const amountColumnIndex = sourceConfig.columns.findIndex((col) => col.key === "amount");

  const deleteRow = (row: ReportRow) => {
    const rowKey = getReportRowKey(row, source);
    if (source === "traineeFeeStatus") {
      const nextDeletedRows = new Set(deletedFeeStatusRows);
      nextDeletedRows.add(rowKey);
      setDeletedFeeStatusRows(nextDeletedRows);
      try {
        localStorage.setItem(
          TRAINEE_FEE_STATUS_DELETED_ROWS_KEY,
          JSON.stringify([...nextDeletedRows]),
        );
      } catch {}
      return;
    }
    setDeletedRows((prev) => new Set([...prev, rowKey]));
  };
  const openReportsPrintSettings = (intent: "print" | "pdf" = "print") => {
    if (!displayRows.length) {
      toast.error(intent === "pdf" ? "لا توجد بيانات للتصدير" : "لا توجد بيانات للطباعة");
      return;
    }
    setPrintSettingsIntent(intent);
    setPrintSettingsOpen(true);
  };

  const printReportWithSettings = async (settings: InstallmentsPrintSettings) => {
    // Reserve the preview tab while the confirmation button still has
    // a user gesture. Preparing a large report can take long enough for
    // Chromium to block a later window.open() call as an unsolicited popup.
    const nativePrinting = isNativePrintingAvailable();
    const preopenedWindow = nativePrinting ? null : reserveBrowserPrintPreviewWindow();
    if (!nativePrinting && (!preopenedWindow || preopenedWindow.closed)) {
      toast.error(
        "تعذر فتح نافذة معاينة التقرير. اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة",
      );
      return;
    }

    try {
      const isCustodyReport = source === "youssefLoan" || source === "tawfiqCustody";
      const printOrientation =
        settings.orientation || (source === "traineeFeeStatus" ? "landscape" : "portrait");
      const printPageSize = settings.pageSize || "A4";
      const marginMm =
        settings.margin === "narrow"
          ? 2
          : settings.margin === "wide"
            ? 10
            : settings.margin === "normal"
              ? 6
              : isCustodyReport
                ? 5
                : 6;
      const tableHtml = buildReportsScreenPrintHtml(
        source,
        settings.showHeader ? reportDateLabel : "",
        reportRecordCount,
        settings,
        traineeFeeCardTotals,
      );
      const finalCss = `
   #tableContainer .reports-print-table-shell { width:100%!important; min-width:0!important;
   max-width: auto!important; overflow:visible!important; }
   #tableContainer table.reports-data-table { width:100%!important; min-width:0!important; }
   /* Keep each record together without forbidding browsers from fragmenting an unusually tall cell. */
   #tableContainer table.reports-data-table tbody > tr { page-break-inside:avoid!important; break-inside:avoid-page!important; }
   #tableContainer table.reports-data-table th,
   #tableContainer table.reports-data-table td,
   #tableContainer table.reports-data-table .pdf-cell-text { font-size:var(--print-cell-font-size,16px)!important; line-height:var(--print-cell-line-height,1.45)!important; }

   #tableContainer table.reports-data-table thead { display:table-header-group!important; }
   #tableContainer table.reports-data-table tbody { display:table-row-group!important; }
   #tableContainer table.reports-data-table th, #tableContainer table.reports-data-table td { min-width:0!important; max-width:100%!important; overflow-wrap:anywhere!important; }
   #tableContainer table.reports-data-table tr.reports-bank-pending-row>td { background:#fff4cc!important; background-color:#fff4cc!important; color:#000000!important; font-weight:800!important; -webkit-print-color-adjust:exact!important; print-color-adjust:exact!important; }
   #tableContainer .reports-unpaid-name-grid { display:grid!important; grid-template-columns:repeat(3,minmax(0,1fr))!important; justify-items:center!important; align-items:center!important; gap:3mm 4mm!important; width:100%!important; direction:rtl!important; }
   #tableContainer .reports-unpaid-name-item { display:inline-flex!important; align-items:center!important; justify-content:center!important; justify-self:center!important; width:fit-content!important; max-width:100%!important; min-width:0!important; min-height:auto!important; padding:4px 12px!important; border:1px solid #d6b95f!important; border-radius:4px!important; background-color:#fff8df!important; color:#000000!important; font-family:${reportArabicFontStack}!important; font-weight:800!important; text-align:center!important; box-sizing:border-box!important; break-inside:avoid!important; page-break-inside:avoid!important; }
   #tableContainer .reports-unpaid-name-text { display:block!important; width:100%!important; min-width:0!important; text-align:center!important; white-space:normal!important; overflow-wrap:anywhere!important; word-break:normal!important; color:#000000!important; font-family:${reportArabicFontStack}!important; font-weight:800!important; }
    #tableContainer .reports-unpaid-name-actions,
    #tableContainer .reports-unpaid-name-claim,
    #tableContainer .reports-unpaid-name-delete { display:none!important; }
   ${source === "traineeFeeStatus" ? `#tableContainer table.reports-fee-status-table { width:100%!important; min-width:0!important; max-width:auto!important; table-layout:auto!important; border-collapse:collapse!important; } #tableContainer table.reports-fee-status-table th, #tableContainer table.reports-fee-status-table td { box-sizing:border-box!important; min-width:0!important; max-width:100%!important; font-size:var(--print-cell-font-size,16px)!important; color:#000000!important; font-weight:800!important; border:1px solid #000000!important; white-space:normal!important; word-break:normal!important; overflow-wrap:anywhere!important; padding-left:3px!important; padding-right:3px!important; vertical-align:middle!important; } #tableContainer table.reports-fee-status-table thead tr.reports-column-header-row th { white-space:normal!important; word-break:normal!important; overflow-wrap:anywhere!important; line-height:1.25!important; } #tableContainer table.reports-fee-status-table thead tr.reports-column-header-row th > div, #tableContainer table.reports-fee-status-table thead tr.reports-column-header-row th > div > span { display:block!important; width:100%!important; min-width:0!important; white-space:normal!important; overflow-wrap:anywhere!important; }` : ""}
   ${source === "trainee" ? `#tableContainer table.reports-trainee-payment-table { width:100%!important; min-width:0!important; max-width:100%!important; table-layout:auto!important; } #tableContainer table.reports-trainee-payment-table thead tr.reports-column-header-row th { font-size:var(--print-header-font-size,16px)!important; white-space:normal!important; overflow-wrap:anywhere!important; } #tableContainer table.reports-trainee-payment-table tbody tr > td { font-size:var(--print-cell-font-size,16px)!important; white-space:normal!important; overflow-wrap:anywhere!important; word-break:normal!important; } #tableContainer table.reports-trainee-payment-table tbody td.reports-numeric-cell { white-space:nowrap!important; overflow-wrap:normal!important; }` : ""}
   ${source === "traineeFeeStatus" ? `#tableContainer table.reports-fee-status-table { width:100%!important; min-width:0!important; max-width:100%!important; table-layout:fixed!important; border-collapse:collapse!important; direction:rtl!important; text-align:center!important; font-family:${reportDataFontStack}!important; } #tableContainer table.reports-fee-status-table thead th { font-family:${reportHeadingFontStack}!important; background:linear-gradient(180deg,#fff7d7 0%,#f3d778 100%)!important; background-color:#f3d778!important; color:#000000!important; border:1px solid #000000!important; font-size:var(--print-header-font-size,16px)!important; font-weight:900!important; line-height:1.4!important; padding:6px 4px!important; text-align:center!important; vertical-align:middle!important; white-space:normal!important; overflow-wrap:anywhere!important; -webkit-print-color-adjust:exact!important; print-color-adjust:exact!important; } #tableContainer table.reports-fee-status-table tbody td { background:#fff!important; background-color:#fff!important; color:#000000!important; border:1px solid #000000!important; font-family:${reportArabicFontStack}!important; font-size:var(--print-cell-font-size,16px)!important; font-weight:800!important; line-height:1.45!important; padding:5px 4px!important; text-align:center!important; vertical-align:middle!important; white-space:normal!important; word-break:normal!important; overflow-wrap:anywhere!important; } #tableContainer table.reports-fee-status-table tbody tr:hover td { background:inherit!important; }` : ""}
   ${isCustodyReport ? custodyPortraitPrintCss : ""}
   ${
     isCustodyReport
       ? `
     /* Keep the grand-total amount intact on one line in preview and printed output. */
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td.reports-numeric-cell,
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td.reports-numeric-cell,
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td.numeric-cell,
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td.numeric-cell,
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td[data-col-key="amount"],
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td[data-col-key="amount"],
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td.financial-amount-cell,
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td.financial-amount-cell {
       white-space:nowrap!important;
       word-break:keep-all!important;
       overflow-wrap:normal!important;
       hyphens:none!important;
       font-variant-numeric:tabular-nums!important;
     }
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td.reports-numeric-cell *,
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td.reports-numeric-cell *,
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td.numeric-cell *,
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td.numeric-cell *,
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td[data-col-key="amount"] *,
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td[data-col-key="amount"] *,
     #tableContainer table.reports-custody-print-table tbody tr.total-row > td.financial-amount-cell *,
     #tableContainer table.reports-custody-print-table tbody tr.report-grand-total-row > td.financial-amount-cell * {
       display:inline-block!important;
       width:max-content!important;
       min-width:max-content!important;
       max-width:none!important;
       white-space:nowrap!important;
       word-break:keep-all!important;
       overflow-wrap:normal!important;
       hyphens:none!important;
       font-variant-numeric:tabular-nums!important;
     }
   `
       : ""
   }
   #tableContainer table.reports-data-table tr.signature-block-row, #tableContainer table.reports-data-table tr.signature-block-row td { page-break-inside:avoid!important; break-inside:avoid!important; }
   #tableContainer .reports-print-heading h1,
   #tableContainer .reports-print-heading .reports-print-sub { font-family:${reportHeadingFontStack}!important; color:#000000!important; font-weight:900!important; }
   #tableContainer table.reports-data-table thead th,
   #tableContainer table.reports-fee-status-table thead th { font-family:${reportHeadingFontStack}!important; color:#000000!important; font-weight:900!important; }
   #tableContainer table.reports-data-table tbody td,
   #tableContainer table.reports-fee-status-table tbody td { color:#000000!important; font-family:${reportArabicFontStack}!important; font-weight:800!important; }
   #tableContainer table.reports-data-table tbody td.reports-numeric-cell,
   #tableContainer table.reports-data-table tbody td.rc-num,
   #tableContainer table.reports-data-table tbody td[data-col-key="idx"],
   #tableContainer table.reports-data-table tbody td.reports-no-wrap-cell { color:#000000!important; font-family:${reportArabicFontStack}!important; font-variant-numeric:tabular-nums!important; font-feature-settings:"tnum" 1!important; font-weight:800!important; }
  `;
      const pdfFileDate = String(reportDate || new Date().toISOString().slice(0, 10))
        .replace(/[^0-9-]/g, "")
        .slice(0, 10);
      const pdfFileBaseName =
        source === "youssefLoan"
          ? "loan-yousef"
          : source === "tawfiqCustody"
            ? "custody-tawfiq"
            : source === "account"
              ? "current-account"
              : source === "hafiza"
                ? "supply-vouchers"
                : source === "expenses"
                  ? "expenses"
                  : source === "revenue"
                    ? "revenue"
                    : source === "combined"
                      ? "combined-financial-report"
                      : source === "trainee"
                        ? "trainee-payments"
                        : source === "feeTotals"
                          ? "trainee-fee-totals"
                          : "trainee-fee-payment-status";
      const reportPdfCss = `${reportsTabPrintCss}\n${finalCss}\n${reportsTabPrintTypographyCss}\n${source === "tawfiqCustody" ? tawfiqCustodyAmountPrintCss : ""}\n${source === "tawfiqCustody" ? tawfiqCustodySignaturesPrintCss : ""}`;
      let opened = true;
      if (printSettingsIntent === "pdf") {
        opened = await downloadReportPdf({
          title,
          body: tableHtml,
          css: reportPdfCss,
          fileName: `${pdfFileBaseName}-${pdfFileDate}.pdf`,
          orientation: printOrientation,
          pageSize: printPageSize,
          marginMm,
          preopenedWindow,
        });
      } else {
        opened = openBrowserPrintPreview({
          title,
          reportDateLabel: settings.showHeader ? reportDateLabel : "",
          tableHtml,
          contentCss: reportDocumentCss,
          finalCss: reportPdfCss,
          defaultOrientation: printOrientation,
          defaultPageSize: printPageSize,
          defaultMarginMm: marginMm,
          preopenedWindow,
        });
      }
      if (!opened) {
        try {
          preopenedWindow?.close();
        } catch {}
        toast.error("تعذر فتح معاينة التقرير. تحقق من خدمة الطباعة أو إعدادات النوافذ المنبثقة");
        return;
      }
      if (printSettingsIntent === "pdf") {
        toast.success(
          nativePrinting
            ? "تم إرسال التقرير إلى خدمة الطباعة في Android؛ اختر «حفظ كملف PDF» من خيارات الطباعة"
            : "تم فتح نافذة تصدير التقرير؛ اختر «حفظ كملف PDF» من نافذة الطباعة",
        );
      }
    } catch (error) {
      try {
        preopenedWindow?.close();
      } catch {}
      console.error("[Reports] Failed to prepare report preview:", error);
      toast.error("تعذر تجهيز التقرير للتصدير. أعد المحاولة، وإذا استمرت المشكلة راجع وحدة التحكم");
    }
  };

  const openUnpaidTraineeFeeDemand = (traineeName: string, category: string) => {
    setFeeDemandIncludeRegistration(category === "رسوم قيد وتسجيل");
    setFeeDemandIncludeExam(category === "رسوم امتحان الكتابي الأول");
    setFeeDemandIncludeFinalWritten(category === "رسوم امتحان الكتابي النهائي");
    setFeeDemandIncludeOralScientific(false);
    setFeeDemandIncludeOralClinical(category === "رسوم الامتحان السريري الشفوي");
    setFeeDemandIncludeResearch(category === "رسوم البحث العلمي والرسالة");
    setFeeDemandTrainee({
      trainee: traineeName,
      registrationPaid: 0,
      examPaid: 0,
      claimFeeCategory: category,
    });
  };

  const printFeeDemand = async () => {
    if (!feeDemandTrainee) return;
    const traineeName = String(feeDemandTrainee.trainee || feeDemandTrainee.name || "").trim();
    const selectedFeeCategory = String(feeDemandTrainee.claimFeeCategory || "");
    const clinicalFeeLabel =
      selectedFeeCategory === "رسوم الامتحان السريري الشفوي"
        ? selectedFeeCategory
        : "رسوم امتحان شفوي/سريري";
    const outstandingFees = [
      {
        label: "رسوم القيد والتسجيل",
        amount:
          feeDemandIncludeRegistration && amountValue(feeDemandTrainee.registrationPaid) <= 0
            ? Math.max(0, amountValue(feeDemandRegistrationAmount))
            : 0,
      },
      {
        label: "رسوم امتحان الكتابي الأول",
        amount:
          feeDemandIncludeExam && amountValue(feeDemandTrainee.examPaid) <= 0
            ? Math.max(0, amountValue(feeDemandExamAmount))
            : 0,
      },
      { label: "رسوم امتحان الكتابي النهائي", amount: feeDemandIncludeFinalWritten ? 30000 : 0 },
      { label: "رسوم امتحان العلمي الشفوي", amount: feeDemandIncludeOralScientific ? 100000 : 0 },
      { label: clinicalFeeLabel, amount: feeDemandIncludeOralClinical ? 30000 : 0 },
      {
        label: "رسوم البحث العلمي والرسالة",
        amount: feeDemandIncludeResearch ? Math.max(0, amountValue(feeDemandResearchAmount)) : 0,
      },
    ].filter((fee) => fee.amount > 0);
    if (!outstandingFees.length) {
      toast.info("لا توجد رسوم مستحقة غير مسددة لهذا المتدرب");
      return;
    }
    const nativePrinting = isNativePrintingAvailable();
    const preopenedWindow = nativePrinting ? null : reserveBrowserPrintPreviewWindow();
    if (!nativePrinting && !preopenedWindow) {
      toast.error("تعذر فتح معاينة المطالبة؛ اسمح بالنوافذ المنبثقة ثم أعد المحاولة");
      return;
    }
    const outstandingFeeText = outstandingFees
      .map(
        (fee) =>
          `${fee.label} (${fee.amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0, useGrouping: true })} ريال)`,
      )
      .join(" و");
    const title = `مطالبة مالية بسداد الرسوم - ${traineeName}`;
    const tableHtml = `<article class="fee-demand-letter" dir="rtl">
   <header class="letter-heading">
    <h1 class="letter-title">مطالبة مالية بسداد الرسوم</h1>
   </header>
   <p class="letter-date"><span class="date-label">التاريخ:</span><strong class="date-value">${escapeHtml(reportDateLabel)}</strong></p>
   <p class="letter-recipient">
    <span class="recipient-identity"><span>الأخ الدكتور/</span><strong class="recipient-name">${escapeHtml(traineeName)}</strong></span>
    <span class="recipient-honorific">المحترم</span>
   </p>
   <p class="letter-greeting">تحية طيبة وبعد،</p>
   <p class="letter-subject"><strong class="subject-label">الموضوع:</strong> مطالبة بسداد ${escapeHtml(outstandingFeeText)}</p>
   <p class="letter-body">بالإشارة إلى الموضوع أعلاه، نرجو منكم المبادرة إلى سداد الرسوم المحددة في هذه المطالبة وغير المسددة، ومراجعة الإدارة المالية لإتمام إجراءات السداد وتوثيقه.</p>
   <p class="letter-warning">نأمل منكم سرعة سداد المستحقات المالية التي عليكم. وفي حال عدم السداد، سيتم اتخاذ الإجراءات اللازمة وفق الأنظمة واللوائح المعمول بها.</p>
   <p class="letter-thanks">شاكرين لكم حسن تعاونكم، وتفضلوا بقبول خالص الشكر والتقدير،،،،</p>
   <footer class="letter-signatures">
    <div class="signature-block">
     <span class="signature-role">الصندوق</span>
     <strong class="signature-name">${escapeHtml(feeDemandSignatures.department)}</strong>
     <span class="signature-line"></span>
    </div>
    <div class="signature-block">
     <span class="signature-role">الشؤون المالية</span>
     <strong class="signature-name">${escapeHtml(feeDemandSignatures.director)}</strong>
     <span class="signature-line"></span>
    </div>
    <div class="signature-block">
     <span class="signature-role">رئيس فرع المجلس</span>
     <strong class="signature-name">${escapeHtml(feeDemandSignatures.signer)}</strong>
     <span class="signature-line"></span>
    </div>
   </footer>
  </article>`;

    const finalCss = `
   @page { size:A4 portrait; margin:10mm; }
   #tableContainer .fee-demand-letter {
    position:relative;
    isolation:isolate;
    box-sizing:border-box;
    width:100%;
    max-width:100%;
    /* The official letterhead is rendered before this frame in the same
       A4 page. Reserve its measured layout allowance (24mm) before sizing
       the frame, then keep a 6mm safety inset above the page footer.
       This prevents the frame itself from being pushed onto a second PDF page. */
    min-height:calc(297mm - var(--print-page-margin, 10mm) - 24mm - 6mm);
    height:auto;
    margin:0 auto;
    padding:9mm 12mm 10mm;
    border:2px solid #1d3a52;
    border-bottom:2px solid #1d3a52;
    background:#ffffff;
    color:#151515;
    direction:rtl;
    text-align:right;
    font-family:${reportDataFontStack};
    font-size:15px;
    font-weight:400;
    line-height:2.05;
    overflow-wrap:anywhere;
    print-color-adjust:exact;
    -webkit-print-color-adjust:exact;
    break-inside:avoid;
    page-break-inside:avoid;
   }
   #tableContainer .fee-demand-letter::before {
    content:"";
    position:absolute;
    inset:3mm;
    z-index:0;
    border:1px solid #b18c4e;
    border-bottom:1px solid #b18c4e;
    pointer-events:none;
   }
   #tableContainer .fee-demand-letter > * {
    position:relative;
    z-index:1;
    box-sizing:border-box;
   }
   #tableContainer .letter-heading { margin:0; text-align:center; }
   #tableContainer .letter-title {
    margin:0;
    padding:0 0 5mm;
    border-bottom:3px solid #b18c4e;
    color:#1d3a52;
    text-align:center;
    font-family:${reportHeadingFontStack};
    font-size:19px;
    font-weight:900;
    line-height:1.55;
   }
   #tableContainer .letter-date {
    display:flex;
    align-items:center;
    gap:2mm;
    margin:4mm 0 6mm;
    color:#34495a;
    font-family:${reportDataFontStack};
    font-size:13px;
    font-weight:500;
    line-height:1.7;
    text-align:left;
   }
   #tableContainer .letter-date .date-label { font-family:${reportDataFontStack}; font-weight:600; }
   #tableContainer .letter-date .date-value { font-family:${reportDataFontStack}; font-weight:500; }
   #tableContainer .letter-recipient {
    display:flex;
    align-items:baseline;
    justify-content:space-between;
    gap:12mm;
    width:100%;
    margin:0 0 5mm;
    color:#151515;
    font-family:${reportDataFontStack};
    font-size:16px;
    font-weight:500;
    line-height:2;
    text-align:right;
   }
   #tableContainer .recipient-identity {
    display:inline-flex;
    flex:0 1 auto;
    align-items:baseline;
    gap:2mm;
    min-width:0;
    white-space:nowrap;
   }
   #tableContainer .recipient-name {
    display:inline-block;
    margin:0;
    padding:0 1mm 1mm;
    border-bottom:1px dotted #778899;
    font-family:${reportDataFontStack};
    font-weight:700;
   }
   #tableContainer .recipient-honorific {
    flex:0 0 auto;
    font-family:${reportDataFontStack};
    font-weight:500;
    margin-inline-start:auto;
    text-align:left;
    white-space:nowrap;
   }
   #tableContainer .letter-greeting {
    margin:2mm 0 4mm;
    color:#1d3a52;
    font-family:${reportDataFontStack};
    font-size:15px;
    font-weight:600;
    line-height:1.9;
    text-align:center;
   }
   #tableContainer .letter-subject {
    margin:0 0 4mm;
    padding:2mm 4mm;
    border-top:1px solid #dfd6c5;
    border-right:4px solid #b18c4e;
    border-bottom:1px solid #dfd6c5;
    background:#f8f6f0;
    color:#1d3042;
    font-family:${reportDataFontStack};
    font-size:15.5px;
    font-weight:700;
    line-height:1.9;
    text-align:center;
   }
   #tableContainer .letter-subject .subject-label {
    color:#775a2c;
    font-family:${reportHeadingFontStack};
    font-weight:800;
   }
   #tableContainer .letter-body {
    margin:0 0 4mm;
    color:#151515;
    font-family:${reportDataFontStack};
    font-size:15px;
    font-weight:400;
    line-height:2.2;
    text-align:justify;
    text-justify:inter-word;
    orphans:3;
    widows:3;
   }
   #tableContainer .letter-warning {
    margin:0 0 4mm;
    padding:1.5mm 3mm;
    border-right:3px solid #8c7042;
    background:#fbfaf6;
    color:#151515;
    font-family:${reportDataFontStack};
    font-size:14.5px;
    font-weight:600;
    line-height:2.1;
    text-align:justify;
   }
   #tableContainer .letter-thanks {
    margin:5mm 0 0;
    color:#1d3a52;
    font-family:${reportHeadingFontStack};
    font-size:14.5px;
    font-weight:700;
    line-height:2;
    text-align:center;
   }
   #tableContainer .letter-signatures {
    display:grid;
    grid-template-columns:repeat(3,minmax(0,1fr));
    align-items:stretch;
    gap:5mm;
    margin-top:9mm;
    text-align:center;
    break-inside:avoid;
    page-break-inside:avoid;
   }
   #tableContainer .letter-signatures .signature-block {
    display:flex;
    min-width:0;
    min-height:20mm;
    flex-direction:column;
    align-items:center;
    gap:1.5mm;
    break-inside:avoid;
    page-break-inside:avoid;
   }
   #tableContainer .signature-role {
    display:block;
    color:#1d3a52;
    font-family:${reportHeadingFontStack};
    font-size:13.5px;
    font-weight:700;
    line-height:1.6;
   }
   #tableContainer .signature-name {
    display:flex;
    min-height:7mm;
    align-items:center;
    justify-content:center;
    color:#151515;
    font-family:${reportDataFontStack};
    font-size:13px;
    font-weight:600;
    line-height:1.65;
   }
   #tableContainer .signature-line {
    display:block;
    width:78%;
    height:5mm;
    margin:auto auto 0;
    border-bottom:1px solid #263746;
   }
   /* The browser preview adds page padding for tables; this letter already
      owns its A4 inset, so remove the wrapper padding to prevent a false overflow. */
   @media print {
    #paperContainer.sheet-paper { padding:0 !important; }
    #tableContainer { padding:0 !important; }
    #tableContainer .fee-demand-letter {
     color:#000000!important;
     background:#ffffff!important;
     -webkit-print-color-adjust:exact!important;
     print-color-adjust:exact!important;
    }
    #tableContainer .fee-demand-letter .letter-title,
    #tableContainer .fee-demand-letter .letter-greeting,
    #tableContainer .fee-demand-letter .letter-thanks,
    #tableContainer .fee-demand-letter .signature-role {
     color:#1d3a52!important;
    }
   }
  `;

    try {
      const opened = await downloadReportPdf({
        title,
        body: tableHtml,
        css: finalCss,
        fileName: `fee-demand-${new Date().toISOString().slice(0, 10)}.pdf`,
        orientation: "portrait",
        pageSize: "A4",
        marginMm: 10,
        defaultBottomMarginMm: 0,
        // Keep the claim's existing preview-first workflow; PDF remains available
        // from the preview toolbar after fonts and images have settled.
        preparePdfExport: false,
        preopenedWindow,
      });
      if (!opened) {
        try {
          preopenedWindow?.close();
        } catch {}
        toast.error("تعذر فتح معاينة المطالبة؛ تحقق من خدمة الطباعة ثم أعد المحاولة");
      } else {
        toast.success(
          nativePrinting
            ? "تم إرسال المطالبة إلى خدمة الطباعة في Android؛ اختر حفظ كملف PDF"
            : "تم فتح معاينة المطالبة؛ استخدم زر «تصدير PDF» في شريط المعاينة",
        );
      }
    } catch (error) {
      try {
        preopenedWindow?.close();
      } catch {}
      console.error("[Reports] Failed to export fee demand PDF:", error);
      toast.error(
        "تعذر تجهيز المطالبة بصيغة PDF. تحقق من خدمة الطباعة أو اسمح بالنوافذ المنبثقة ثم أعد المحاولة",
      );
    }
  };
  useEffect(() => {
    const reportsRoot = document.querySelector<HTMLElement>(".mizan-reports-tab");
    const navigationBar = document.querySelector<HTMLElement>(".app-main-nav");
    if (!reportsRoot || !navigationBar) return;

    const updateStickyOffset = () => {
      const navigationHeight = Math.ceil(navigationBar.getBoundingClientRect().height);
      reportsRoot.style.setProperty("--reports-sticky-nav-offset", String(navigationHeight) + "px");
    };

    updateStickyOffset();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateStickyOffset) : null;
    observer?.observe(navigationBar);
    window.addEventListener("resize", updateStickyOffset);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateStickyOffset);
      reportsRoot.style.removeProperty("--reports-sticky-nav-offset");
    };
  }, []);

  return (
    <div className="mizan-reports-tab min-h-screen p-2 sm:p-4" dir="rtl">
      <style>{`/* Screen table sizing: content-driven columns, wrapped text and natural row heights. */
        @media screen {
          .mizan-reports-tab .reports-table-scroll #reports-table { width:max-content; min-width:100%; max-width:none; table-layout:auto; }
          .mizan-reports-tab .reports-table-scroll #reports-table th,
          .mizan-reports-tab .reports-table-scroll #reports-table td { height:auto; vertical-align:middle; }
          .mizan-reports-tab .reports-table-scroll #reports-table tbody td { white-space:normal; overflow-wrap:anywhere; word-break:normal; }
          .mizan-reports-tab .reports-table-scroll #reports-table tbody td.reports-numeric-cell,
          .mizan-reports-tab .reports-table-scroll #reports-table tbody td.reports-no-wrap-cell { white-space:nowrap; overflow-wrap:normal; word-break:keep-all; }
        }
      `}</style>
      <section className="reports-tab-shell mx-auto w-full max-w-[1600px] overflow-visible rounded-3xl border border-sky-200 bg-white shadow-xl">
        <header className="reports-tab-header bg-gradient-to-l from-[#2e6b8a] via-[#3d7fa0] to-[#2e6b8a] p-4 text-white sm:p-6">
          <div className="flex items-center gap-3">
            <div className="reports-header-icon flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm">
              <BarChart3 className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-black sm:text-2xl">التقارير المالية المتقدمة</h1>
              <p className="mt-0.5 text-xs text-sky-100 sm:text-sm">
                استعراض وتحليل كافة البيانات المالية، العهد، الإيرادات والمصروفات بدقة عالية
              </p>
            </div>
          </div>
        </header>

        {/* أزرار العمليات والتصدير والطباعة */}
        <div className="reports-actions-panel p-4">
          <TabActions
            className="reports-action-toolbar"
            webClassName="reports-web-actions"
            inlineActions
            title={title}
            fileName="financial-report"
            rows={actionRows}
            printRows={displayRows}
            columns={sourceConfig.columns}
            printColumns={sourceConfig.columns}
            numericKeys={numericKeys}
            pdfFinalCss={`${reportsTabPrintCss}\n${isLoanOrCustody ? custodyPortraitPrintCss : ""}\n${reportsTabPrintTypographyCss}\n${source === "tawfiqCustody" ? tawfiqCustodyAmountPrintCss : ""}\n${source === "tawfiqCustody" ? tawfiqCustodySignaturesPrintCss : ""}`}
            renderPrintTableHtml={(reportDateLabel) =>
              buildReportsScreenPrintHtml(
                source,
                reportDateLabel,
                reportRecordCount,
                undefined,
                traineeFeeCardTotals,
              )
            }
            onPrintRequest={() => openReportsPrintSettings("print")}
            onPdfExportRequest={() => openReportsPrintSettings("pdf")}
            pdfOrientation={source === "traineeFeeStatus" ? "landscape" : "portrait"}
            pdfMarginMm={isLoanOrCustody ? 5 : undefined}
            includeTotalRow={!isLoanOrCustody && source !== "traineeFeeStatus"}
            printTableClassName={source === "trainee" ? "reports-trainee-payment-table" : ""}
            excelCellFontSize={source === "trainee" ? 12 : undefined}
            excelMaxTextLines={2}
          />
        </div>

        {/* فلاتر واختيارات التقرير */}
        <div className="reports-filter-panel border-b border-sky-100 bg-slate-50/70 p-4">
          <div className="reports-filter-grid grid grid-cols-2 gap-3">
            <ReportOptionPicker
              label="نوع التقرير"
              value={source}
              options={SOURCES.map((item) => ({ value: item.value, label: item.label }))}
              onChange={(next) => {
                const nextSource = String(next) as ReportSource;
                setSource(nextSource);
                if (nextSource === "traineeFeeStatus") {
                  setSortColumn("trainee");
                  setSortDirection("asc");
                }
                setDeletedRows(new Set());
                setSelectedTraineeFeeStatus("all");
              }}
              placeholder="اختر نوع التقرير"
            />

            {source === "traineeFeeStatus" && (
              <ReportOptionPicker
                label="حالة السداد"
                value={selectedTraineeFeeStatus}
                options={[
                  { value: "all", label: "كل الحالات" },
                  {
                    value: "registration-only",
                    label: "سدد رسوم القيد والتسجيل ولم يسدد رسوم الامتحانات",
                  },
                  { value: "exam-only", label: "سدد رسوم الامتحانات ولم يسدد رسوم القيد والتسجيل" },
                  { value: "neither", label: "لم يسدد رسوم القيد والتسجيل ولا رسوم الامتحانات" },
                  { value: "both", label: "سدد رسوم القيد والتسجيل ورسوم الامتحانات معاً" },
                ]}
                onChange={(next) => setSelectedTraineeFeeStatus(String(next))}
                placeholder="اختر حالة السداد"
              />
            )}

            {source !== "youssefLoan" &&
              source !== "tawfiqCustody" &&
              source !== "trainee" &&
              source !== "feeTotals" &&
              source !== "traineeFeeStatus" && (
                <>
                  <ReportOptionPicker
                    label="الفترة الزمنية"
                    value={period}
                    options={PERIODS.map((item) => ({ value: item.value, label: item.label }))}
                    onChange={(next) => setPeriod(String(next) as PeriodType)}
                    placeholder="اختر الفترة"
                  />

                  {period !== "all" && (
                    <ReportOptionPicker
                      label="السنة"
                      value={String(year)}
                      options={yearOptions.map((item) => ({
                        value: String(item),
                        label: String(item),
                      }))}
                      onChange={(next) => setFiscalYear(Number(next))}
                      placeholder="اختر السنة"
                    />
                  )}

                  {period === "month" && (
                    <ReportOptionPicker
                      label="الشهر"
                      value={String(month)}
                      options={MONTHS.map((item, index) => ({ value: String(index), label: item }))}
                      onChange={(next) => setMonth(Number(next))}
                      placeholder="اختر الشهر"
                    />
                  )}
                </>
              )}

            {/* فلاتر خاصة بكشف المتدربين وإجماليات الرسوم */}
            {(source === "trainee" || source === "feeTotals") && (
              <>
                <ReportOptionPicker
                  label="المتدرب"
                  value={selectedTrainee}
                  options={[
                    { value: "all", label: "كل المتدربين" },
                    ...traineeOptions.map((name) => ({ value: name, label: name })),
                  ]}
                  onChange={(next) => {
                    setSelectedTrainee(String(next));
                    // أعد اختيار الدفعات تلقائياً حتى لا تنتقل تصفية متدرب سابق إلى متدرب آخر.
                    setSelectedBatches([]);
                  }}
                  placeholder="ابحث واختر المتدرب"
                />

                {source === "trainee" && (
                  <>
                    <ReportOptionPicker
                      label="نوع الرسم"
                      value={selectedFees}
                      options={feeCategoryOptions.map((fee) => ({ value: fee, label: fee }))}
                      onChange={(next) => setSelectedFees(Array.isArray(next) ? next : [])}
                      multiple
                      allLabel="كل الرسوم"
                      placeholder="اختر نوع الرسم"
                      helperText="يمكن البحث وتحديد رسم واحد أو عدة رسوم من القائمة نفسها."
                    />

                    <ReportOptionPicker
                      label="طريقة التجميع"
                      value={traineeGrouping}
                      options={[
                        { value: "month", label: "تجميع شهري" },
                        { value: "year", label: "تجميع سنوي" },
                      ]}
                      onChange={(next) => setTraineeGrouping(String(next) as TraineeGrouping)}
                      placeholder="اختر طريقة التجميع"
                    />

                    <ReportOptionPicker
                      label="رقم الدفعة"
                      value={selectedBatches}
                      options={batchOptions.map((batch) => ({ value: batch, label: batch }))}
                      onChange={(next) => setSelectedBatches(Array.isArray(next) ? next : [])}
                      multiple
                      allLabel="كل الدفعات"
                      placeholder="اختر رقم الدفعة"
                      helperText={
                        selectedTrainee === "all"
                          ? "اختر دفعة واحدة أو عدة دفعات لتصفية التقرير، أو اترك الاختيار على كل الدفعات."
                          : "يعرض هذا الاختيار دفعات المتدرب المحدد فقط؛ اختر دفعة واحدة أو عدة دفعات، أو كل دفعاته."
                      }
                    />

                    <ReportOptionPicker
                      label="طريقة العرض"
                      value={traineeDisplayMode}
                      options={[
                        { value: "both", label: "تفصيلي وإجمالي" },
                        { value: "detail", label: "تفصيلي فقط" },
                        { value: "summary", label: "إجمالي فقط" },
                      ]}
                      onChange={(next) => setTraineeDisplayMode(String(next) as TraineeDisplayMode)}
                      placeholder="اختر طريقة العرض"
                    />
                  </>
                )}
              </>
            )}

            {/* إدخال الرصيد الافتتاحي للعهد */}
            {source === "youssefLoan" && (
              <label className="flex flex-col gap-1 text-xs font-black text-slate-700">
                الرصيد الافتتاحي (سلفة د/يوسف)
                <input
                  type="number"
                  value={youssefOpeningBalance || ""}
                  onChange={(e) => handleYoussefOpeningChange(Number(e.target.value) || 0)}
                  placeholder="0"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-sky-600 font-mono"
                />
              </label>
            )}

            {source === "tawfiqCustody" && (
              <label className="flex flex-col gap-1 text-xs font-black text-slate-700">
                الرصيد الافتتاحي (عهدة توفيق الداعي)
                <input
                  type="number"
                  value={tawfiqOpeningBalance || ""}
                  onChange={(e) => handleTawfiqOpeningChange(Number(e.target.value) || 0)}
                  placeholder="0"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-sky-600 font-mono"
                />
              </label>
            )}
          </div>
        </div>

        {(source === "youssefLoan" || source === "tawfiqCustody") && (
          <div
            className="mb-3 flex flex-wrap items-end gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3"
            dir="rtl"
          >
            <label className="min-w-[180px] flex-1 text-right text-xs font-black text-slate-700">
              عنوان العمود الجديد
              <input
                type="text"
                value={customCustodyColumnLabel}
                onChange={(event) => setCustomCustodyColumnLabel(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addCustomCustodyColumn();
                }}
                placeholder="اكتب اسم العمود..."
                maxLength={60}
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-sky-700"
              />
            </label>
            <label className="min-w-[180px] flex-1 text-right text-xs font-black text-slate-700">
              موضع العمود داخل الجدول
              <select
                value={customCustodyColumnPosition}
                onChange={(event) => setCustomCustodyColumnPosition(event.target.value)}
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-sky-700"
              >
                <option value="__start__">بداية الجدول</option>
                <option value="date">بعد التاريخ</option>
                <option value="description">بعد البيان</option>
                <option value="settlementNo">بعد رقم كشف التسوية</option>
                <option value="notes">بعد الملاحظات</option>
                <option value="amount">بعد المبلغ</option>
                {customCustodyColumns.map((column) => (
                  <option key={column.key} value={column.key}>
                    بعد {column.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={addCustomCustodyColumn}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-black text-white shadow-sm transition hover:bg-sky-800 active:scale-95"
            >
              <Plus className="h-4 w-4" /> إضافة عمود
            </button>
            {customCustodyColumns.length > 0 && (
              <div className="flex w-full flex-wrap gap-2 pt-1">
                {customCustodyColumns.map((column) => (
                  <span
                    key={column.key}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs font-bold text-sky-900"
                  >
                    {column.label}
                    <button
                      type="button"
                      onClick={() => removeCustomCustodyColumn(column.key)}
                      className="rounded p-0.5 text-rose-600 hover:bg-rose-50"
                      aria-label={`حذف العمود ${column.label}`}
                      title="حذف العمود"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* جدول عرض التقرير */}

        <div className="reports-table-panel p-3 sm:p-4">
          <div className="reports-table-scroll">
            <table
              id="reports-table"
              className={`reports-data-table text-center text-xs ${source === "trainee" ? "reports-trainee-payment-table" : ""} ${source === "traineeFeeStatus" ? "reports-fee-status-table" : ""} ${source === "youssefLoan" || source === "tawfiqCustody" ? `reports-custody-print-table ${source === "youssefLoan" ? "reports-youssef-loan-table" : "reports-tawfiq-custody-table"}` : ""}`}
              style={{ tableLayout: "auto" }}
            >
              <thead>
                <>
                  <tr className="reports-custody-title-row">
                    <th colSpan={sourceConfig.columns.length + 2}>{title.split("\n")[0]}</th>
                  </tr>
                  <tr className="reports-custody-date-row">
                    <th colSpan={sourceConfig.columns.length + 2}>
                      {source === "youssefLoan" || source === "tawfiqCustody"
                        ? title.split("\n").slice(1).join(" ")
                        : `تاريخ التقرير: ${formatReportDate(reportIssuedAt)} • عدد السجلات: ${reportRecordCount}`}
                    </th>
                  </tr>
                </>
                <tr className="reports-column-header-row border border-black bg-[#FFD700] text-black">
                  <th data-col-key="idx" className="w-5 border border-black px-2 py-3 font-black">
                    م
                  </th>
                  {sourceConfig.columns.map((col) => (
                    <th
                      key={col.key}
                      data-col-key={col.key}
                      onClick={() => {
                        if (source === "trainee") {
                          setTraineeHasUserSorted(true);
                          if (traineeSortColumn === col.key) {
                            setTraineeSortDirection((d) => (d === "asc" ? "desc" : "asc"));
                          } else {
                            setTraineeSortColumn(col.key);
                            setTraineeSortDirection("asc");
                          }
                        } else {
                          if (sortColumn === col.key) {
                            setSortDirection((d) => (d === "asc" ? "desc" : "asc"));
                          } else {
                            setSortColumn(col.key);
                            setSortDirection("asc");
                          }
                        }
                      }}
                      className={`cursor-pointer border border-black px-2 py-2 font-black hover:bg-[#e6b800] ${numericKeys.includes(col.key) ? "reports-numeric-cell" : ["description", "name", "trainee", "specialty", "notes", "item"].includes(col.key) ? "reports-text-cell" : ""} ${isLoanOrCustody && col.key === "amount" ? "reports-custody-amount-header" : ""}`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span className="reports-header-label" title={col.label}>
                          {col.label}
                        </span>
                        {activeSortColumn === col.key &&
                          (activeSortDirection === "asc" ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ))}
                      </div>
                    </th>
                  ))}
                  <th
                    data-col-key="actions"
                    className="w-12 border border-black px-2 py-3 font-black print:hidden"
                  >
                    حذف
                  </th>
                </tr>
              </thead>

              <tbody>
                {displayRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={colCount}
                      className="border border-black py-12 text-center text-sm font-bold text-slate-500"
                    >
                      لا توجد بيانات مطابقة للفترة أو المعايير المحددة
                    </td>
                  </tr>
                ) : (
                  displayRows.map((row, index) => {
                    const isOpening = row.summaryLevel === "opening";
                    const isStatusSummary = row.summaryLevel === "status-summary";
                    const isTotal = row.summaryLevel === "total" || row.total === "نعم";
                    const grandTotalLabel = String(
                      row.description ?? row.category ?? row.item ?? "",
                    ).trim();
                    const isGrandTotal = isTotal && grandTotalLabel.includes("الإجمالي الكلي");
                    const isMergedGrandTotal =
                      isGrandTotal &&
                      amountColumnIndex >= 0 &&
                      !["hafiza", "combined"].includes(source);
                    const isSignature = row.summaryLevel === "signature";
                    const isTraineeDetail = source === "trainee" && row.displayType === "تفصيلي";
                    const isTraineeAnnualTotal =
                      source === "trainee" && row.summaryLevel === "trainee-name-total";
                    const isTraineeFeeTotal =
                      source === "trainee" && row.summaryLevel === "trainee-fee-total";
                    const isTraineeFeeRoster =
                      source === "trainee" && row.summaryLevel === "trainee-fee-roster";
                    const isTraineeSummary =
                      source === "trainee" &&
                      Boolean(row.displayType) &&
                      row.displayType !== "تفصيلي" &&
                      !isTraineeAnnualTotal &&
                      !isTraineeFeeTotal &&
                      !isTraineeFeeRoster &&
                      row.summaryLevel !== "fee" &&
                      row.summaryLevel !== "period";
                    const isTraineeTypedRow =
                      isTraineeDetail ||
                      isTraineeSummary ||
                      isTraineeAnnualTotal ||
                      isTraineeFeeRoster;
                    const traineeAnnualColors: Record<string, string> = {
                      "الأقساط الدراسية": "#EDE7F6",
                      "رسوم امتحان الكتابي الأول": "#E2F0D9",
                      "رسوم امتحان الكتابي النهائي": "#D8E9F7",
                      "رسوم الامتحان السريري الشفوي": "#FFEDCC",
                      "رسوم البحث العلمي والرسالة": "#FCE8D5",
                      "رسوم القيد والتسجيل": "#DCEBFA",
                    };
                    const traineeFeeTotalCellStyle = isTraineeFeeTotal
                      ? {
                          backgroundColor:
                            traineeAnnualColors[String(row.category || "")] || "#F1BF98",
                          color: "#172033",
                          fontWeight: 900,
                          WebkitPrintColorAdjust: "exact" as const,
                          printColorAdjust: "exact" as const,
                        }
                      : undefined;
                    const traineeRowCellStyle = isTraineeAnnualTotal
                      ? {
                          backgroundColor: "#2C666E",
                          color: "#ffffff",
                          WebkitPrintColorAdjust: "exact" as const,
                          printColorAdjust: "exact" as const,
                        }
                      : isTraineeDetail
                        ? {
                            backgroundColor: "#ffffff",
                            color: "#000000",
                            WebkitPrintColorAdjust: "exact" as const,
                            printColorAdjust: "exact" as const,
                          }
                        : isTraineeSummary
                          ? {
                              backgroundColor: "#FFF1D6",
                              color: "#000000",
                              WebkitPrintColorAdjust: "exact" as const,
                              printColorAdjust: "exact" as const,
                            }
                          : undefined;
                    const totalCellStyle = isTotal
                      ? {
                          backgroundColor: "#0437bb",
                          color: "#ffffff",
                          WebkitPrintColorAdjust: "exact" as const,
                          printColorAdjust: "exact" as const,
                        }
                      : undefined;

                    let rowStyle = "";
                    if (isOpening)
                      rowStyle = "reports-opening-row bg-[#FBFEFF] font-bold text-black";
                    else if (isTotal) rowStyle = "bg-[#0437bb] font-bold text-white total-row";
                    else if (
                      (source === "traineeFeeStatus" && row.bankPending) ||
                      (source === "trainee" && row.amountDisplay === "لم تورد إلى البنك")
                    )
                      rowStyle = "reports-bank-pending-row bg-amber-50 font-bold text-amber-950";
                    else if (isTraineeDetail)
                      rowStyle = "reports-detail-row bg-white font-bold text-black";
                    else if (row.summaryLevel === "trainee-name-total")
                      rowStyle = "reports-trainee-total-row bg-[#2C666E] font-bold text-white";
                    else if (row.summaryLevel === "fee") {
                      if (row.category === "رسوم الامتحانات") {
                        rowStyle =
                          "reports-fee-row reports-exam-fee-total-row bg-[#D8F3DC] font-bold text-black";
                      } else if (row.category === "الأقساط الدراسية السنوية") {
                        rowStyle =
                          "reports-fee-row reports-tuition-fee-total-row bg-[#E8DFF5] font-bold text-black";
                      } else if (row.category === "رسوم القيد والتسجيل") {
                        rowStyle =
                          "reports-fee-row reports-registration-fee-total-row bg-[#DDEBFF] font-bold text-black";
                      } else {
                        rowStyle = "reports-fee-row bg-[#F1BF98] font-bold text-black";
                      }
                    } else if (isTraineeFeeTotal)
                      rowStyle = `reports-trainee-annual-total-row reports-trainee-annual-total-${TRAINEE_FEE_SUMMARY_CARDS.find((card) => annualTraineeFeeCategory(card.category) === row.category)?.color || "other"} font-black text-slate-900`;
                    else if (isTraineeFeeRoster)
                      rowStyle = "reports-trainee-fee-roster-row bg-[#E8F1F7] font-bold text-black";
                    else if (row.summaryLevel === "period")
                      rowStyle = "reports-period-row bg-[#5B5750] font-bold text-white";
                    else if (isTraineeSummary)
                      rowStyle = "reports-trainee-summary-row bg-[#FFF1D6] font-bold text-black";
                    else rowStyle = "bg-white text-slate-900";

                    if (
                      row.summaryLevel === "fee-unpaid-heading" ||
                      row.summaryLevel === "fee-unpaid-name"
                    ) {
                      const isEmptyUnpaidNameRow = String(row.id || "").startsWith(
                        "unpaid-fee-empty-",
                      );
                      const names = isEmptyUnpaidNameRow
                        ? []
                        : [
                            String(row.trainee || ""),
                            String(row.unpaidTrainee2 || ""),
                            String(row.unpaidTrainee3 || ""),
                          ].filter(Boolean);
                      return (
                        <tr
                          key={String(row.id)}
                          className={
                            row.summaryLevel === "fee-unpaid-heading"
                              ? "reports-unpaid-heading-row bg-amber-100 text-amber-950"
                              : "reports-unpaid-name-row bg-white text-black"
                          }
                        >
                          <td
                            colSpan={sourceConfig.columns.length + 2}
                            className="border border-black px-3 py-2 text-center font-bold"
                          >
                            {row.summaryLevel === "fee-unpaid-heading" ? (
                              String(row.trainee || "")
                            ) : (
                              <div
                                className="reports-unpaid-name-grid"
                                data-fee-category={String(row.category || "")}
                                dir="rtl"
                              >
                                {isEmptyUnpaidNameRow ? (
                                  <span className="reports-unpaid-name-text">
                                    {String(row.trainee || "")}
                                  </span>
                                ) : (
                                  names.map((name) => (
                                    <div key={name} className="reports-unpaid-name-item">
                                      <span className="reports-unpaid-name-text">{name}</span>
                                      <div className="reports-unpaid-name-actions print:hidden">
                                        {String(row.category || "") !==
                                          "قسط الرسوم الدراسية السنوية" && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openUnpaidTraineeFeeDemand(
                                                name,
                                                String(row.category || ""),
                                              )
                                            }
                                            className="reports-unpaid-name-claim"
                                            title={`إنشاء مطالبة مالية لـ ${name} عن ${String(row.category || "الرسوم غير المسددة")}`}
                                            aria-label={`مطالبة مالية للمتدرب ${name} عن ${String(row.category || "الرسوم غير المسددة")}`}
                                          >
                                            <ClipboardList className="h-3.5 w-3.5" /> مطالبة
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setDeletedUnpaidFeeNames((previous) => {
                                              const next = new Set(previous);
                                              next.add(
                                                `${String(row.category || "")}|${traineeNameKey(name)}`,
                                              );
                                              return next;
                                            })
                                          }
                                          className="reports-unpaid-name-delete"
                                          title={`حذف ${name} من قائمة غير المسددين`}
                                          aria-label={`حذف ${name} من قائمة غير المسددين`}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" /> حذف
                                        </button>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    }

                    if (isStatusSummary) {
                      const isSelectedStatus = selectedTraineeFeeStatus === String(row.statusKey);
                      return (
                        <tr
                          key={String(row.id)}
                          onClick={() =>
                            setSelectedTraineeFeeStatus((current) =>
                              current === String(row.statusKey) ? "all" : String(row.statusKey),
                            )
                          }
                          role="button"
                          aria-pressed={isSelectedStatus}
                          title="اضغط لعرض أسماء المتدربين في هذه الحالة فقط، واضغط مرة أخرى لإلغاء التصفية"
                          className={`reports-fee-status-summary-row cursor-pointer transition-all ${isSelectedStatus ? "ring-2 ring-inset ring-sky-700" : "hover:brightness-95"}`}
                          style={{
                            backgroundColor: String(row.statusSummaryTone || "#E2E8F0"),
                            color: "#111827",
                            WebkitPrintColorAdjust: "exact",
                            printColorAdjust: "exact",
                          }}
                        >
                          <td
                            colSpan={colCount}
                            className="border border-black px-3 py-2 text-right font-black"
                            style={{
                              backgroundColor: String(row.statusSummaryTone || "#E2E8F0"),
                              color: "#111827",
                            }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className="reports-cell-content min-w-0"
                                title={String(row.statusSummaryLabel || "")}
                              >
                                {String(row.statusSummaryLabel || "")}
                              </span>
                              <strong
                                className="reports-cell-content min-w-0"
                                title={`عدد المتدربين: ${Number(row.statusSummaryCount) || 0}`}
                              >
                                {isSelectedStatus ? "✓ الحالة المختارة • " : ""}عدد المتدربين:{" "}
                                {Number(row.statusSummaryCount) || 0}
                              </strong>
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    // التوقيعات تُعرض خارج جدول البيانات أسفل حدّه السفلي.
                    if (isSignature) return null;

                    if (isMergedGrandTotal) {
                      return (
                        <tr
                          key={`${String(row.id || row.date)}-grand-total-${index}`}
                          className="report-grand-total-row total-row bg-[#0437bb] font-black text-white"
                          style={{
                            backgroundColor: "#0437bb",
                            color: "#ffffff",
                            WebkitPrintColorAdjust: "exact",
                            printColorAdjust: "exact",
                          }}
                        >
                          <td
                            data-col-key="description"
                            colSpan={amountColumnIndex + 1}
                            className="border border-black px-3 py-2 text-center font-black text-white"
                            style={totalCellStyle}
                          >
                            <span className="reports-cell-content" title={grandTotalLabel}>
                              {grandTotalLabel}
                            </span>
                          </td>
                          <td
                            data-col-key="amount"
                            className="border border-black px-2 py-2 text-center font-black text-white font-mono reports-numeric-cell reports-no-wrap-cell reports-custody-amount-cell text-xl"
                            style={{
                              ...totalCellStyle,
                              whiteSpace: "nowrap",
                              wordBreak: "keep-all",
                              overflowWrap: "normal",
                              direction: "ltr",
                              unicodeBidi: "isolate",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            <span
                              className="reports-grand-total-amount reports-custody-amount-value text-xl font-black"
                              style={{
                                display: "inline-block",
                                width: "max-content",
                                minWidth: "max-content",
                                maxWidth: "none",
                                whiteSpace: "nowrap",
                                wordBreak: "keep-all",
                                overflowWrap: "normal",
                                direction: "ltr",
                                unicodeBidi: "isolate",
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {formatCustodyCurrency(row.amount)}
                            </span>
                          </td>
                          <td
                            data-col-key="actions"
                            className="border border-black px-1 py-1 print:hidden"
                            style={totalCellStyle}
                          />
                        </tr>
                      );
                    }

                    return (
                      <tr
                        key={`${String(row.date)}-${String(row.trainee || row.name || "")}-${index}`}
                        className={`transition-colors ${rowStyle} ${isTotal ? "total-row" : ""}`}
                        style={
                          isTotal
                            ? {
                                backgroundColor: "#0437bb",
                                color: "#ffffff",
                                WebkitPrintColorAdjust: "exact",
                                printColorAdjust: "exact",
                              }
                            : undefined
                        }
                      >
                        <td
                          data-col-key="idx"
                          className="border border-black px-2 py-2 font-bold"
                          style={
                            isTotal
                              ? totalCellStyle
                              : traineeFeeTotalCellStyle ||
                                ((source === "traineeFeeStatus" && row.bankPending) ||
                                (source === "trainee" && row.amountDisplay === "لم تورد إلى البنك")
                                  ? {
                                      backgroundColor: "#FEF3C7",
                                      color: "#78350F",
                                      WebkitPrintColorAdjust: "exact",
                                      printColorAdjust: "exact",
                                    }
                                  : traineeRowCellStyle)
                          }
                        >
                          {isOpening
                            ? "—"
                            : isTotal
                              ? "★"
                              : source === "traineeFeeStatus"
                                ? index - 3
                                : index + 1}
                        </td>

                        {sourceConfig.columns.map((col) => {
                          const val = row[col.key];
                          const isNumeric = numericKeys.includes(col.key);
                          const isNoWrap = noWrapKeys.includes(col.key);
                          const isEditableCustodyRow = isLoanOrCustody && !isOpening && !isTotal;
                          const isCustomCustodyColumn =
                            isEditableCustodyRow &&
                            customCustodyColumns.some(
                              (customColumn) => customColumn.key === col.key,
                            );
                          const customCellKey = getCustomCustodyCellStorageKey(
                            String(row.sourceRowId || row.id || ""),
                            col.key,
                          );
                          const customCellValue = customCustodyCellData[customCellKey] ?? "";

                          if (isCustomCustodyColumn) {
                            return (
                              <td
                                key={col.key}
                                data-col-key={col.key}
                                className="border border-black p-1 font-bold reports-text-cell bg-white text-slate-900"
                                title={`انقر لإدخال بيانات في عمود ${col.label}`}
                              >
                                <input
                                  type="text"
                                  value={customCellValue}
                                  data-custom-custody-cell="true"
                                  data-print-value={
                                    source === "tawfiqCustody" && !String(customCellValue).trim()
                                      ? "—"
                                      : customCellValue
                                  }
                                  placeholder={source === "tawfiqCustody" ? "—" : undefined}
                                  onChange={(event) =>
                                    setCustomCustodyCellData((previous) => ({
                                      ...previous,
                                      [customCellKey]: event.target.value,
                                    }))
                                  }
                                  aria-label={`${col.label} - ${String(row.date || "")}`}
                                  className="w-full min-w-[72px] rounded border border-transparent bg-transparent px-1 py-1 text-center text-xs font-bold text-slate-900 outline-none transition hover:border-sky-300 focus:border-sky-600 focus:bg-white focus:ring-1 focus:ring-sky-200 print:hidden"
                                />
                              </td>
                            );
                          }

                          // حقول إدخال يدوية لرقم كشف التسوية والملاحظات والمبلغ في تقارير العهد
                          if (
                            isEditableCustodyRow &&
                            (col.key === "settlementNo" || col.key === "notes")
                          ) {
                            return (
                              <td
                                key={col.key}
                                data-col-key={col.key}
                                className="max-w-[280px] whitespace-normal break-words [overflow-wrap:anywhere] border border-0 p-1 reports-text-cell"
                              >
                                <input
                                  type="text"
                                  value={val ?? ""}
                                  onChange={(e) =>
                                    handleManualFieldChange(
                                      row.id as string,
                                      col.key as "settlementNo" | "notes",
                                      e.target.value,
                                    )
                                  }
                                  placeholder={
                                    source === "tawfiqCustody"
                                      ? "—"
                                      : col.key === "settlementNo"
                                        ? "رقم الكشف..."
                                        : "ملاحظة..."
                                  }
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-center text-xs font-bold text-slate-900 outline-none focus:border-sky-600"
                                />
                              </td>
                            );
                          }

                          if (isEditableCustodyRow && col.key === "amount") {
                            return (
                              <td
                                key={col.key}
                                data-col-key={col.key}
                                className="border border-black p-1 font-mono font-black text-xl reports-numeric-cell reports-custody-amount-cell"
                                style={{ minWidth: 112, width: 112 }}
                              >
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={
                                    editingCustodyAmountKey === String(row.id)
                                      ? String(val ?? "")
                                      : val === undefined || val === null || String(val) === ""
                                        ? ""
                                        : formatCustodyCurrency(val)
                                  }
                                  onFocus={() => setEditingCustodyAmountKey(String(row.id))}
                                  onBlur={() => setEditingCustodyAmountKey(null)}
                                  onChange={(e) => {
                                    const rawAmount = e.target.value.replace(/[^0-9-]/g, "");
                                    handleManualFieldChange(row.id as string, "amount", rawAmount);
                                  }}
                                  placeholder={source === "tawfiqCustody" ? "—" : "0"}
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-center text-lg font-black text-slate-900 outline-none focus:border-sky-600 font-mono"
                                />
                              </td>
                            );
                          }

                          return (
                            <td
                              key={col.key}
                              data-col-key={col.key}
                              className={`border border-black px-2 py-2 font-bold ${
                                col.key === "description"
                                  ? "reports-description-cell"
                                  : isNumeric
                                    ? "reports-numeric-cell font-mono"
                                    : isNoWrap
                                      ? "reports-no-wrap-cell"
                                      : "reports-text-cell"
                              } ${isLoanOrCustody && col.key === "amount" ? "reports-custody-amount-cell text-xl font-black" : ""} ${val === undefined || val === null || String(val) === "" ? "reports-empty-cell" : ""} bg-white text-slate-900`}
                              style={
                                isTotal
                                  ? totalCellStyle
                                  : (source === "traineeFeeStatus" && row.bankPending) ||
                                      (source === "trainee" &&
                                        row.amountDisplay === "لم تورد إلى البنك")
                                    ? {
                                        backgroundColor: "#FEF3C7",
                                        color: "#78350F",
                                        WebkitPrintColorAdjust: "exact",
                                        printColorAdjust: "exact",
                                      }
                                    : isTraineeFeeTotal
                                      ? traineeFeeTotalCellStyle
                                      : isTraineeTypedRow
                                        ? traineeRowCellStyle
                                        : isNumeric
                                          ? {
                                              backgroundColor: "#ffffff",
                                              WebkitPrintColorAdjust: "exact",
                                              printColorAdjust: "exact",
                                            }
                                          : undefined
                              }
                            >
                              {val === undefined || val === null || String(val) === "" ? (
                                source === "tawfiqCustody" ? (
                                  "—"
                                ) : (
                                  ""
                                )
                              ) : col.key === "description" ? (
                                <div
                                  className="reports-cell-content whitespace-normal break-words leading-snug"
                                  title={String(val)}
                                >
                                  {String(val)}
                                </div>
                              ) : col.key === "amount" &&
                                source === "trainee" &&
                                row.amountDisplay ? (
                                <span
                                  className="reports-cell-content font-bold text-amber-800"
                                  title={String(row.amountDisplay)}
                                >
                                  {String(row.amountDisplay)}
                                </span>
                              ) : isNumeric ? (
                                isLoanOrCustody && col.key === "amount" ? (
                                  <span className="reports-custody-amount-value text-xl font-black">
                                    {formatCustodyCurrency(val)}
                                  </span>
                                ) : (
                                  formatMoney(val)
                                )
                              ) : (
                                <span className="reports-cell-content" title={String(val)}>
                                  {String(val)}
                                </span>
                              )}
                            </td>
                          );
                        })}

                        <td
                          data-col-key="actions"
                          className="border border-black px-1 py-1 print:hidden"
                          style={
                            isTotal
                              ? totalCellStyle
                              : traineeFeeTotalCellStyle || traineeRowCellStyle
                          }
                        >
                          {!isOpening && !isTotal && !isTraineeFeeRoster && (
                            <div className="flex min-w-[108px] flex-col items-center gap-1">
                              {source === "traineeFeeStatus" && row.statusKey && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFeeDemandIncludeResearch(false);
                                    setFeeDemandTrainee(row);
                                  }}
                                  className="inline-flex items-center justify-center gap-1 rounded-md bg-sky-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-sky-800"
                                  title="إنشاء مطالبة مالية بالرسوم غير المسددة فقط"
                                >
                                  <ClipboardList className="h-3.5 w-3.5" /> مطالبة
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => deleteRow(row)}
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                                title="إخفاء مؤقت"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {source === "trainee" && (
            <section
              className="reports-trainee-fee-cards"
              dir="rtl"
              aria-label="إجماليات الرسوم لجميع الأعوام"
            >
              {traineeFeeCardTotals.map((card) => (
                <article
                  key={card.category}
                  className={`reports-trainee-fee-card reports-trainee-fee-card--${card.color}`}
                >
                  <span>{card.label}</span>
                  <strong>{formatMoney(card.amount)} ريال</strong>
                </article>
              ))}
            </section>
          )}
          {isLoanOrCustody && (
            <div
              className={`reports-custody-signatures signature-block-row${source === "tawfiqCustody" ? " reports-tawfiq-custody-signatures" : ""}`}
              dir="rtl"
              aria-label="التوقيعات"
            >
              <div className="signature-block-grid mx-auto grid w-full max-w-5xl grid-cols-3">
                <div className="signature-person">
                  <input
                    type="text"
                    value={signaturesMeta.sig1Dept}
                    onChange={(e) =>
                      setSignaturesMeta((prev: SignaturesMeta) => ({
                        ...prev,
                        sig1Dept: e.target.value,
                      }))
                    }
                    data-print-class="signature-dept-field"
                    className="signature-dept-field"
                    placeholder="الإدارة المالية"
                    title="الشؤون المالية"
                  />
                  <input
                    type="text"
                    value={signaturesMeta.sig1Name}
                    onChange={(e) =>
                      setSignaturesMeta((prev: SignaturesMeta) => ({
                        ...prev,
                        sig1Name: e.target.value,
                      }))
                    }
                    data-print-class="signature-name-field"
                    className="signature-name-field"
                    placeholder="اسم المدير"
                    title="اسم مدير الشؤون المالية"
                  />
                  <span className="signature-dotted-line" aria-label="سطر التوقيع" />
                </div>
                <div className="signature-person">
                  <input
                    type="text"
                    value={signaturesMeta.sig2Dept}
                    onChange={(e) =>
                      setSignaturesMeta((prev: SignaturesMeta) => ({
                        ...prev,
                        sig2Dept: e.target.value,
                      }))
                    }
                    data-print-class="signature-dept-field"
                    className="signature-dept-field"
                    placeholder="نائب رئيس المجلس"
                    title="نائب رئيس المجلس"
                  />
                  <input
                    type="text"
                    value={signaturesMeta.sig2Name}
                    onChange={(e) =>
                      setSignaturesMeta((prev: SignaturesMeta) => ({
                        ...prev,
                        sig2Name: e.target.value,
                      }))
                    }
                    data-print-class="signature-name-field"
                    className="signature-name-field"
                    placeholder="اسم المدير"
                    title="اسم نائب رئيس المجلس"
                  />
                  <span className="signature-dotted-line" aria-label="سطر التوقيع" />
                </div>
                <div className="signature-person">
                  <input
                    type="text"
                    value={signaturesMeta.sig3Dept}
                    onChange={(e) =>
                      setSignaturesMeta((prev: SignaturesMeta) => ({
                        ...prev,
                        sig3Dept: e.target.value,
                      }))
                    }
                    data-print-class="signature-dept-field"
                    className="signature-dept-field"
                    placeholder="رئيس المجلس"
                    title="رئيس المجلس اليمني للاختصاصات الطبية"
                  />
                  <input
                    type="text"
                    value={signaturesMeta.sig3Name}
                    onChange={(e) =>
                      setSignaturesMeta((prev: SignaturesMeta) => ({
                        ...prev,
                        sig3Name: e.target.value,
                      }))
                    }
                    data-print-class="signature-name-field"
                    className="signature-name-field"
                    placeholder="اسم المدير"
                    title="اسم رئيس المجلس"
                  />
                  <span className="signature-dotted-line" aria-label="سطر التوقيع" />
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
      {feeDemandTrainee &&
        (() => {
          const registrationUnpaid = amountValue(feeDemandTrainee.registrationPaid) <= 0;
          const examUnpaid = amountValue(feeDemandTrainee.examPaid) <= 0;
          const selectedFeeCategory = String(feeDemandTrainee.claimFeeCategory || "");
          const clinicalFeeLabel =
            selectedFeeCategory === "رسوم الامتحان السريري الشفوي"
              ? selectedFeeCategory
              : "رسوم امتحان شفوي/سريري";
          const unpaidItems = [
            {
              label: "رسوم القيد والتسجيل",
              amount:
                feeDemandIncludeRegistration && registrationUnpaid
                  ? Math.max(0, amountValue(feeDemandRegistrationAmount))
                  : 0,
            },
            {
              label: "رسوم امتحان الكتابي الأول",
              amount:
                feeDemandIncludeExam && examUnpaid
                  ? Math.max(0, amountValue(feeDemandExamAmount))
                  : 0,
            },
            {
              label: "رسوم امتحان الكتابي النهائي",
              amount: feeDemandIncludeFinalWritten ? 30000 : 0,
            },
            {
              label: "رسوم امتحان العلمي الشفوي",
              amount: feeDemandIncludeOralScientific ? 100000 : 0,
            },
            { label: clinicalFeeLabel, amount: feeDemandIncludeOralClinical ? 30000 : 0 },
            {
              label: "رسوم البحث العلمي والرسالة",
              amount: feeDemandIncludeResearch
                ? Math.max(0, amountValue(feeDemandResearchAmount))
                : 0,
            },
          ].filter((fee) => fee.amount > 0);
          return (
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setFeeDemandTrainee(null);
              }}
            >
              <section
                className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6"
                role="dialog"
                aria-modal="true"
                aria-labelledby="fee-demand-title"
                dir="rtl"
              >
                <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
                  <h2 id="fee-demand-title" className="text-lg font-black text-slate-900">
                    مطالبة مالية للمتدرب
                  </h2>
                  <button
                    type="button"
                    onClick={() => setFeeDemandTrainee(null)}
                    className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                    aria-label="إغلاق"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-right">
                  <h3 className="mb-2 font-black text-slate-800">
                    تحديد الرسوم المطلوب إدراجها في المطالبة
                  </h3>
                  {selectedFeeCategory && (
                    <p className="mb-2 text-sm font-bold text-sky-800">
                      نوع الرسم المحدد من قائمة غير المسددين: {selectedFeeCategory}
                    </p>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(!selectedFeeCategory || selectedFeeCategory === "رسوم قيد وتسجيل") &&
                      registrationUnpaid && (
                        <label className="flex items-center gap-2 rounded-lg bg-white p-2 font-bold text-slate-800">
                          <input
                            type="checkbox"
                            checked={feeDemandIncludeRegistration}
                            onChange={(event) =>
                              setFeeDemandIncludeRegistration(event.target.checked)
                            }
                          />
                          <span className="flex-1">رسوم القيد والتسجيل</span>
                          <input
                            type="number"
                            min="0"
                            value={feeDemandRegistrationAmount}
                            onChange={(event) =>
                              setFeeDemandRegistrationAmount(
                                Math.max(0, Number(event.target.value) || 0),
                              )
                            }
                            className="w-28 rounded border border-slate-300 px-2 py-1 text-center"
                            aria-label="مبلغ رسوم القيد والتسجيل"
                          />
                          <span>ريال</span>
                        </label>
                      )}
                    {(!selectedFeeCategory ||
                      selectedFeeCategory === "رسوم امتحان الكتابي الأول") &&
                      examUnpaid && (
                        <label className="flex items-center gap-2 rounded-lg bg-white p-2 font-bold text-slate-800">
                          <input
                            type="checkbox"
                            checked={feeDemandIncludeExam}
                            onChange={(event) => setFeeDemandIncludeExam(event.target.checked)}
                          />
                          <span className="flex-1">رسوم امتحان الكتابي الأول</span>
                          <input
                            type="number"
                            min="0"
                            value={feeDemandExamAmount}
                            onChange={(event) =>
                              setFeeDemandExamAmount(Math.max(0, Number(event.target.value) || 0))
                            }
                            className="w-28 rounded border border-slate-300 px-2 py-1 text-center"
                            aria-label="مبلغ رسوم امتحان الكتابي الأول"
                          />
                          <span>ريال</span>
                        </label>
                      )}
                    {(!selectedFeeCategory ||
                      selectedFeeCategory === "رسوم امتحان الكتابي النهائي") && (
                      <label className="flex items-center gap-2 rounded-lg bg-white p-2 font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={feeDemandIncludeFinalWritten}
                          onChange={(event) =>
                            setFeeDemandIncludeFinalWritten(event.target.checked)
                          }
                        />
                        <span className="flex-1">رسوم امتحان الكتابي النهائي</span>
                        <strong className="whitespace-nowrap">30,000 ريال</strong>
                      </label>
                    )}
                    {!selectedFeeCategory && (
                      <label className="flex items-center gap-2 rounded-lg bg-white p-2 font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={feeDemandIncludeOralScientific}
                          onChange={(event) =>
                            setFeeDemandIncludeOralScientific(event.target.checked)
                          }
                        />
                        <span className="flex-1">رسوم امتحان العلمي الشفوي</span>
                        <strong className="whitespace-nowrap">100,000 ريال</strong>
                      </label>
                    )}
                    {(!selectedFeeCategory ||
                      selectedFeeCategory === "رسوم البحث العلمي والرسالة") && (
                      <label className="flex items-center gap-2 rounded-lg bg-white p-2 font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={feeDemandIncludeResearch}
                          onChange={(event) => setFeeDemandIncludeResearch(event.target.checked)}
                        />
                        <span className="flex-1">رسوم البحث العلمي والرسالة</span>
                        <input
                          type="number"
                          min="0"
                          value={feeDemandResearchAmount}
                          onChange={(event) =>
                            setFeeDemandResearchAmount(Math.max(0, Number(event.target.value) || 0))
                          }
                          className="w-28 rounded border border-slate-300 px-2 py-1 text-center"
                          aria-label="مبلغ رسوم البحث العلمي والرسالة"
                        />
                        <span>ريال</span>
                      </label>
                    )}
                    {(!selectedFeeCategory ||
                      selectedFeeCategory === "رسوم الامتحان السريري الشفوي") && (
                      <label className="flex items-center gap-2 rounded-lg bg-white p-2 font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={feeDemandIncludeOralClinical}
                          onChange={(event) =>
                            setFeeDemandIncludeOralClinical(event.target.checked)
                          }
                        />
                        <span className="flex-1">{clinicalFeeLabel}</span>
                        <strong className="whitespace-nowrap">30,000 ريال</strong>
                      </label>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    يُدرج في المطالبة ما تختاره فقط من الرسوم غير المسددة، ويمكن تعديل مبلغ كل رسم
                    قبل الطباعة. الخيار الافتراضي هو رسوم امتحان الكتابي الأول فقط.
                  </p>
                </div>
                <div className="space-y-3 text-sm leading-8 text-slate-900 text-center">
                  <p className="text-left">التاريخ: {reportDateLabel}</p>
                  <p>
                    الأخ الدكتور/{" "}
                    <strong>
                      {String(feeDemandTrainee.trainee || feeDemandTrainee.name || "")}
                    </strong>
                    &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;المحترم،
                  </p>
                  <p>تحية طيبة وبعد،</p>
                  {unpaidItems.length ? (
                    <>
                      <p>
                        <strong>الموضوع: مطالبة بسداد الرسوم غير المسددة</strong>
                      </p>
                      <ul className="list-disc space-y-1 pr-6">
                        {unpaidItems.map((fee) => (
                          <li key={fee.label}>
                            {fee.label}:{" "}
                            <strong>
                              {fee.amount.toLocaleString("en-US", {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 0,
                                useGrouping: true,
                              })}{" "}
                              ريال
                            </strong>
                          </li>
                        ))}
                      </ul>
                      <p>
                        نرجو المبادرة إلى سداد الرسوم المستحقة المحددة أعلاه وغير المسددة أو
                        المتأخرة، ومراجعة الإدارة المالية بالمجلس اليمني للاختصاصات الطبية – فرع
                        صعدة لتوثيق السداد.
                      </p>
                      <p>
                        وفي حال عدم السداد، سيتم اتخاذ الإجراءات اللازمة وفقاً للوائح والأنظمة
                        المعمول بها.
                      </p>
                    </>
                  ) : (
                    <p className="rounded-lg bg-emerald-50 p-3 font-bold text-emerald-800">
                      لا توجد رسوم مستحقة غير مسددة على هذا المتدرب، لذا لا يمكن إصدار مطالبة مالية
                      له.
                    </p>
                  )}
                  <p>شاكرين لكم حسن تعاونكم، وتفضلوا بقبول خالص الشكر والتقدير.</p>
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  {(
                    [
                      ["department", "الصندوق"],
                      ["director", "الشؤون المالية"],
                      ["signer", "رئيس المجلس اليمني للاختصاصات الطبية / فرع صعدة"],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex flex-col gap-1 text-xs font-bold text-slate-700 text-center"
                    >
                      {label}
                      <input
                        type="text"
                        value={feeDemandSignatures[key]}
                        onChange={(event) =>
                          setFeeDemandSignatures((previous) => ({
                            ...previous,
                            [key]: event.target.value,
                          }))
                        }
                        className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 text-center"
                        placeholder={`أدخل ${label}`}
                      />
                      <span className="mt-3 h-5 border-b border-dotted border-slate-500" />
                    </label>
                  ))}
                </div>
                <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setFeeDemandTrainee(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    إغلاق
                  </button>
                  <button
                    type="button"
                    disabled={!unpaidItems.length}
                    onClick={printFeeDemand}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-bold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-400"
                  >
                    <Printer className="h-4 w-4" /> معاينة وطباعة المطالبة
                  </button>
                </div>
              </section>
            </div>
          );
        })()}

      <PrintSettingsModal
        open={printSettingsOpen}
        year={fiscalYear}
        columnOptions={[{ key: "idx", label: "م" }, ...sourceConfig.columns]}
        onClose={() => setPrintSettingsOpen(false)}
        onPrint={printReportWithSettings}
        storageKey="reports-print-settings"
        contextLabel={
          printSettingsIntent === "pdf"
            ? "إعدادات تصدير تقارير العام"
            : "إعدادات طباعة تقارير العام"
        }
        confirmLabel={printSettingsIntent === "pdf" ? "متابعة تصدير PDF" : "معاينة وطباعة التقرير"}
        manualFontMax={14}
        defaultOrientation="auto"
      />
    </div>
  );
}
