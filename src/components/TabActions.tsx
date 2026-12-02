import { useState } from "react";
import {
  addReportHeader,
  appendRows,
  createExcelWorkbook,
  downloadWorkbook,
  formatWorksheet,
  getExcelPalette,
  loadReportLetterhead,
} from "@/lib/excelExport";
import { Printer, FileSpreadsheet, Trash2, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useReportDate } from "@/lib/reportDate";
import { buildTableHtml } from "@/lib/printTableHtml";
import { reportDocumentCss } from "@/lib/reportPdf";
import { openBrowserPrintPreview } from "@/lib/browserPrintPreview";
import { reportArabicFontStack, reportHeadingFontStack } from "@/lib/reportArabicFonts";
import { isNativePrintingAvailable } from "@/lib/nativePrinter";
import WebActionMenu, { type WebActionItem } from "@/components/WebActionMenu";

const adaptiveLedgerPrintCss = `
/* Base semantic hints for ledger tables; final shared Excel-like rules size every column by content. */
#tableContainer table.hafiza-ledger-table,
#tableContainer table.accounts-ledger-table,
#tableContainer table.journal-ledger-table {
  width: 100% !important;
  min-width: 0 !important;
  max-width: 100% !important;
  table-layout: auto !important;
  border-collapse: collapse !important;
  direction: rtl !important;
}
#tableContainer table.hafiza-ledger-table th,
#tableContainer table.hafiza-ledger-table td,
#tableContainer table.accounts-ledger-table th,
#tableContainer table.accounts-ledger-table td,
#tableContainer table.journal-ledger-table th,
#tableContainer table.journal-ledger-table td {
  box-sizing: border-box !important;
  height: auto !important;
  vertical-align: middle !important;
  text-align: center !important;
  line-height: var(--print-cell-line-height, 1.4) !important;
  padding: var(--print-cell-padding, 4px 5px) !important;
}
#tableContainer table.hafiza-ledger-table thead,
#tableContainer table.accounts-ledger-table thead,
#tableContainer table.journal-ledger-table thead {
  display: table-header-group !important;
}

/* رؤوس الجداول مثبتة للتمرير على الشاشة فقط؛ يجب إعادتها للتدفق الطبيعي
   داخل مستند المعاينة والطباعة حتى لا تتراكب مع عنوان التقرير. */
#tableContainer table.hafiza-ledger-table thead,
#tableContainer table.hafiza-ledger-table thead tr,
#tableContainer table.hafiza-ledger-table thead th,
#tableContainer table.accounts-ledger-table thead,
#tableContainer table.accounts-ledger-table thead tr,
#tableContainer table.accounts-ledger-table thead th,
#tableContainer table.journal-ledger-table thead,
#tableContainer table.journal-ledger-table thead tr,
#tableContainer table.journal-ledger-table thead th {
  position: static !important;
  inset: auto !important;
  top: auto !important;
  right: auto !important;
  bottom: auto !important;
  left: auto !important;
  z-index: auto !important;
  transform: none !important;
  box-shadow: none !important;
}
#tableContainer table.hafiza-ledger-table tbody tr,
#tableContainer table.accounts-ledger-table tbody tr,
#tableContainer table.journal-ledger-table tbody tr {
  height: auto !important;
  break-inside: avoid !important;
  page-break-inside: avoid !important;
}
#tableContainer table.hafiza-ledger-table td.numeric-cell,
#tableContainer table.hafiza-ledger-table td.date-cell,
#tableContainer table.accounts-ledger-table td.numeric-cell,
#tableContainer table.accounts-ledger-table td.date-cell,
#tableContainer table.journal-ledger-table td.numeric-cell,
#tableContainer table.journal-ledger-table td.date-cell {
  white-space: nowrap !important;
  overflow-wrap: normal !important;
  word-break: keep-all !important;
}
@media print {
  #tableContainer table.hafiza-ledger-table,
  #tableContainer table.accounts-ledger-table,
  #tableContainer table.journal-ledger-table {
    table-layout: auto !important;
    width: 100% !important;
  }
}

/* Print and browser-preview typography matching ReportsTab's print system. */
#tableContainer table.hafiza-ledger-table,
#tableContainer table.accounts-ledger-table,
#tableContainer table.journal-ledger-table {
  color: #000000 !important;
  font-family: ${reportArabicFontStack} !important;
}

#tableContainer table.hafiza-ledger-table thead th,
#tableContainer table.accounts-ledger-table thead th,
#tableContainer table.journal-ledger-table thead th {
  font-family: ${reportHeadingFontStack} !important;
  font-size: var(--print-header-font-size, 16px) !important;
  font-weight: 900 !important;
  color: #000000 !important;
  line-height: 1.4 !important;
  padding: var(--print-cell-padding, 4px 5px) !important;
  white-space: normal !important;
  overflow-wrap: anywhere !important;
  word-break: normal !important;
  hyphens: none !important;
  vertical-align: middle !important;
}

#tableContainer table.hafiza-ledger-table thead th .pdf-cell-text,
#tableContainer table.accounts-ledger-table thead th .pdf-cell-text,
#tableContainer table.journal-ledger-table thead th .pdf-cell-text {
  display: block !important;
  max-width: 100% !important;
  color: #000000 !important;
  font-size: var(--print-header-font-size, 16px) !important;
  line-height: inherit !important;
  white-space: normal !important;
  overflow-wrap: break-word !important;
  word-break: normal !important;
  hyphens: none !important;
}

#tableContainer table.hafiza-ledger-table tbody td,
#tableContainer table.accounts-ledger-table tbody td,
#tableContainer table.journal-ledger-table tbody td {
  font-family: ${reportArabicFontStack} !important;
  font-size: var(--print-cell-font-size, 16px) !important;
  font-weight: 800 !important;
  line-height: var(--print-cell-line-height, 1.45) !important;
}
#tableContainer table.hafiza-ledger-table tbody td:not(.numeric-cell):not(.date-cell):not(.num):not(.idx):not(.compact-cell):not(.ref-cell),
#tableContainer table.accounts-ledger-table tbody td:not(.numeric-cell):not(.date-cell):not(.num):not(.idx):not(.compact-cell):not(.ref-cell),
#tableContainer table.journal-ledger-table tbody td:not(.numeric-cell):not(.date-cell):not(.num):not(.idx):not(.compact-cell):not(.ref-cell) {
  white-space: normal !important;
  overflow-wrap: break-word !important;
  word-break: normal !important;
  hyphens: none !important;
}
#tableContainer table.hafiza-ledger-table tbody td:not(.numeric-cell):not(.date-cell):not(.num):not(.idx):not(.compact-cell):not(.ref-cell) .pdf-cell-text,
#tableContainer table.accounts-ledger-table tbody td:not(.numeric-cell):not(.date-cell):not(.num):not(.idx):not(.compact-cell):not(.ref-cell) .pdf-cell-text,
#tableContainer table.journal-ledger-table tbody td:not(.numeric-cell):not(.date-cell):not(.num):not(.idx):not(.compact-cell):not(.ref-cell) .pdf-cell-text {
  display: inline-block !important;
  max-width: 100% !important;
  font-size: var(--print-cell-font-size, 16px) !important;
  line-height: inherit !important;
  white-space: normal !important;
  overflow-wrap: break-word !important;
  word-break: normal !important;
  hyphens: none !important;
}
#tableContainer table.hafiza-ledger-table :is(.numeric-cell, .date-cell, .num, .idx, .compact-cell, .ref-cell) .pdf-cell-text,
#tableContainer table.accounts-ledger-table :is(.numeric-cell, .date-cell, .num, .idx, .compact-cell, .ref-cell) .pdf-cell-text,
#tableContainer table.journal-ledger-table :is(.numeric-cell, .date-cell, .num, .idx, .compact-cell, .ref-cell) .pdf-cell-text {
  font-size: var(--print-cell-font-size, 16px) !important;
  white-space: nowrap !important;
  overflow-wrap: normal !important;
  word-break: keep-all !important;
}

/* Hafiza receipts only: preserve whole words in headers and strengthen body text
   in the browser preview, browser print and PDF print document. */
#paperContainer #tableContainer table.hafiza-ledger-table thead th,
#paperContainer #tableContainer table.hafiza-ledger-table thead th .pdf-cell-text {
  white-space: normal !important;
  overflow-wrap: normal !important;
  word-break: normal !important;
  hyphens: none !important;
}
#paperContainer #tableContainer table.hafiza-ledger-table tbody tr:not(.total-row):not(.report-grand-total-row) > td,
#paperContainer #tableContainer table.hafiza-ledger-table tbody tr:not(.total-row):not(.report-grand-total-row) > td .pdf-cell-text {
  color: #000000 !important;
  font-family: ${reportArabicFontStack} !important;
  font-size: var(--print-cell-font-size, 16px) !important;
  font-weight: 700 !important;
}


/* Current account ledger only: keep header words intact and improve readability
   in the browser preview and printed/PDF output. */
#paperContainer #tableContainer table.accounts-ledger-table thead tr:first-child th,
#paperContainer #tableContainer table.accounts-ledger-table thead tr:first-child th .pdf-cell-text {
  white-space: normal !important;
  overflow-wrap: normal !important;
  word-break: normal !important;
  hyphens: none !important;
}
#paperContainer #tableContainer table.accounts-ledger-table tbody tr:not(.total-row):not(.report-grand-total-row) > td,
#paperContainer #tableContainer table.accounts-ledger-table tbody tr:not(.total-row):not(.report-grand-total-row) > td .pdf-cell-text {
  color: #000000 !important;
  font-family: ${reportArabicFontStack} !important;
  font-size: var(--print-cell-font-size, 16px) !important;
  font-weight: 700 !important;
}


/* Daily journal only: preserve whole words in column headers and strengthen
   row text in the browser preview and browser print/PDF document. */
#paperContainer #tableContainer table.journal-ledger-table thead tr:first-child th,
#paperContainer #tableContainer table.journal-ledger-table thead tr:first-child th .pdf-cell-text {
  white-space: normal !important;
  overflow-wrap: normal !important;
  word-break: normal !important;
  hyphens: none !important;
}
#paperContainer #tableContainer table.journal-ledger-table tbody tr:not(.total-row):not(.report-grand-total-row) > td,
#paperContainer #tableContainer table.journal-ledger-table tbody tr:not(.total-row):not(.report-grand-total-row) > td .pdf-cell-text {
  color: #000000 !important;
  font-family: ${reportArabicFontStack} !important;
  font-size: var(--print-cell-font-size, 16px) !important;
  font-weight: 700 !important;
}

`;

export type TabCol = { key: string;label: string };

export const greenPrintHeaderCss = `
  #tableContainer table thead th,
  #tableContainer table thead th.desc-cell,
  #tableContainer table thead th[data-col-key="description"] {
    background: #14532d !important;
    color: #ffffff !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  #tableContainer table thead th .pdf-cell-text {
    color: #ffffff !important;
    background: transparent !important;
  }
`;

type Props = {
  title: string;
  rows: Record < string,
  any > [];
  /** بيانات الطباعة منفصلة عن بيانات Excel عند الحاجة لإظهار الإجمالي والتوقيعات */
  printRows?: Record<string, any>[];
  columns: TabCol[];
  /** أعمدة مخصصة للطباعة وPDF فقط مع إبقاء أعمدة Excel كما هي */
  printColumns?: TabCol[];
  fileName: string;
  onClear ? : () => void;
  numericKeys ? : string[];
  className ? : string;
  printLabel ? : string;
  pdfLayout ? : "default" | "wide-centered";
  pdfOrientation ? : string;
  pdfMarginMm ? : number;
  pdfCss ? : string;
  /** CSS appended after shared preview styles for report-specific overrides. */
  pdfFinalCss?: string;
  /** Render the visible table markup when exact screen/print parity is required. */
  renderPrintTableHtml?: (reportDateLabel: string) => string;
   /** Optional row-level inline style used to preserve conditional row colors in print/PDF. */
   printRowStyle?: (row: Record<string, any>) => string;
   includeTotalRow?: boolean;
  /** Omit the generated sequence column when matching an existing screen table exactly. */
  includeIndexColumn?: boolean;
  printTableClassName?: string;
  /** Optional larger body font for reports that need more readable Excel exports. */
  excelCellFontSize?: number;
  /** Optional maximum visible wrapped lines for Excel cells. */
  excelMaxTextLines?: number;
  onPrintRequest?: () => void;
  /** Optional tab-specific PDF export workflow (e.g. report settings before preview). */
  onPdfExportRequest?: () => void;
  additionalWebActions ? : WebActionItem[];
  webClassName ? : string;
  /** Render individual colored action buttons instead of a dropdown menu. */
  inlineActions?: boolean;
};

export default function TabActions({
  title,
  rows,
  printRows,
  columns,
  printColumns = columns,
  fileName,
  onClear,
  numericKeys = [],
  className = "",
  printLabel = "طباعة",
  pdfOrientation,
  pdfMarginMm,
  pdfCss,
  pdfFinalCss,
  renderPrintTableHtml,
   printRowStyle,
   includeTotalRow = true,
  includeIndexColumn = true,
  printTableClassName = "",
  excelCellFontSize,
  excelMaxTextLines,
  onPrintRequest,
  onPdfExportRequest,
  additionalWebActions = [],
  webClassName = "",
  inlineActions = false,
}: Props) {
  const [pdfBusy, setPdfBusy] = useState(false);
  const { reportDate, reportDateLabel } = useReportDate();
  
  // فصل بيانات الطباعة عن بيانات Excel حتى تظهر صفوف الإجمالي والتوقيعات دون تكرارها في Excel.
  const printData = printRows ?? rows;
  const tableHtml = () => renderPrintTableHtml
    ? renderPrintTableHtml(reportDateLabel)
    : buildTableHtml({ title, columns: printColumns, rows: printData, numericKeys, reportDate, includeTotalRow, includeIndexColumn, tableClassName: printTableClassName, rowStyleResolver: printRowStyle });
  
  const handlePrint = () => {
    if (onPrintRequest) {
      onPrintRequest();
      return;
    }
    if (!printData.length) {
      toast.error("لا توجد بيانات للطباعة");
      return;
    }

    // Reserve the popup synchronously in the click gesture, before building
    // a potentially large HTML string for a report with many records.
    const nativePrinting = isNativePrintingAvailable();
    const preopenedWindow = nativePrinting ? null : window.open("about:blank", "_blank");
    if (!nativePrinting && (!preopenedWindow || preopenedWindow.closed)) {
      toast.error("تم منع فتح نافذة المتصفح، يرجى السماح بالنوافذ المنبثقة (Popups) في كروم");
      return;
    }

    const printableColumnCount = printColumns.length + (includeIndexColumn ? 1 : 0);
    const defaultOrientation =
      (pdfOrientation as "portrait" | "landscape") ||
      (printableColumnCount > 7 ? "landscape" : "portrait");

    const opened = openBrowserPrintPreview({
      title,
      reportDateLabel,
      tableHtml: tableHtml(),
      contentCss: pdfCss ? `${reportDocumentCss}\n${pdfCss}` : reportDocumentCss,
      finalCss: [adaptiveLedgerPrintCss, pdfFinalCss].filter(Boolean).join("\n"),
      defaultOrientation,
      defaultPageSize: "A4",
      preopenedWindow,
      ...(pdfMarginMm === undefined ? {} : { defaultMarginMm: pdfMarginMm }),
    });

    if (!opened) {
      try { preopenedWindow?.close(); } catch {}
      toast.error("تعذر فتح المعاينة؛ تحقق من السماح بالنوافذ المنبثقة ثم أعد المحاولة");
    }
  };

  const handleDownloadPdf = async () => {
    if (onPdfExportRequest) {
      if (!printData.length) {
        toast.error("لا توجد بيانات للتصدير");
        return;
      }
      onPdfExportRequest();
      return;
    }
    if (!printData.length) {
      toast.error("لا توجد بيانات للتصدير");
      return;
    }
    if (pdfBusy) return;

    // The reservation must precede rendering, state changes and any awaits.
    const nativePrinting = isNativePrintingAvailable();
    const preopenedWindow = nativePrinting ? null : window.open("about:blank", "_blank");
    if (!nativePrinting && (!preopenedWindow || preopenedWindow.closed)) {
      toast.error("تعذر فتح معاينة التقرير؛ اسمح بالنوافذ المنبثقة ثم أعد المحاولة");
      return;
    }

    setPdfBusy(true);
    try {
      const printableColumnCount = printColumns.length + (includeIndexColumn ? 1 : 0);
      const orientation =
        (pdfOrientation as "portrait" | "landscape") ||
        (printableColumnCount > 7 ? "landscape" : "portrait");
      const opened = openBrowserPrintPreview({
        title,
        reportDateLabel,
        tableHtml: tableHtml(),
        contentCss: pdfCss ? `${reportDocumentCss}\n${pdfCss}` : reportDocumentCss,
        finalCss: [adaptiveLedgerPrintCss, pdfFinalCss].filter(Boolean).join("\n"),
        defaultOrientation: orientation,
        defaultPageSize: "A4",
        ...(pdfMarginMm === undefined ? {} : { defaultMarginMm: pdfMarginMm }),
        preparePdfExport: true,
        downloadFileName: `${fileName}-${reportDate || new Date().toISOString().slice(0, 10)}.pdf`,
        preopenedWindow,
      });
      if (!opened) {
        try { preopenedWindow?.close(); } catch {}
        toast.error("تعذر فتح معاينة التقرير؛ اسمح بالنوافذ المنبثقة ثم أعد المحاولة");
        return;
      }
      toast.success(nativePrinting
        ? "تم إرسال التقرير إلى خدمة الطباعة في Android؛ اختر «حفظ كملف PDF» من خيارات الطباعة"
        : "تم تجهيز معاينة PDF؛ اضغط زر «تصدير PDF» داخل النافذة لفتح خيارات الحفظ");
    } catch (err) {
      try { preopenedWindow?.close(); } catch {}
      console.error("PDF export error:", err);
      toast.error("تعذّر فتح واجهة تصدير PDF، حاول مرة أخرى");
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExcel = async () => {
    const excelRows = rows.filter((r) => r?.summaryLevel !== "summary-card");
    if (!excelRows.length) {
      toast.error("لا توجد بيانات للتصدير");
      return;
    }
    
    try {
      const headers = [...(includeIndexColumn ? ["م"] : []), ...columns.map((c) => c.label)];
    const dataRows = excelRows.map((r, i) => [
      ...(includeIndexColumn ? [i + 1] : []),
      ...columns.map((c) => {
        const v = r[c.key];
        return numericKeys.includes(c.key) || typeof v === "number" ? Number(v) || 0 : v ?? "";
      }),
    ]);
    const detailRows = excelRows.filter((r) => r?.summaryLevel === "detail");
    const feeRows = excelRows.filter((r) => r?.summaryLevel === "fee");
    const periodRows = excelRows.filter((r) => r?.summaryLevel === "period");
    const totalRows = detailRows.length
      ? detailRows
      : feeRows.length
        ? feeRows
        : periodRows.length
          ? periodRows
          : excelRows.filter((r) =>
              r?.summaryLevel !== "total" &&
              r?.summaryLevel !== "opening" &&
              r?.summaryLevel !== "signature" &&
              r?.summaryLevel !== "trainee-fee-total" &&
              r?.summaryLevel !== "trainee-name-total" &&
              r?.total !== "نعم"
            );
    const totalRow = [
      ...(includeIndexColumn ? ["الإجمالي"] : []),
      ...columns.map((c) =>
      numericKeys.includes(c.key) ?
      totalRows.reduce((sum, r) => sum + (Number(r[c.key]) || 0), 0) :
      "",
      ),
      ];
      
      const workbook = await createExcelWorkbook();
      const worksheet = workbook.addWorksheet(title.slice(0, 31) || "Sheet1");
      const imageId = await loadReportLetterhead(workbook);
      const dataStartRow = addReportHeader(
        workbook,
        worksheet,
        {
          title,
          reportDateLabel,
          recordCount: excelRows.length,
          totalColumns: headers.length,
          palette: getExcelPalette(title),
        },
        imageId
      );
      
      appendRows(worksheet, [headers, ...dataRows, totalRow], dataStartRow);
      formatWorksheet(worksheet, {
        headerRow: dataStartRow,
        totalRows: [dataStartRow + dataRows.length + 1],
        palette: getExcelPalette(title),
      });
      if (excelCellFontSize || excelMaxTextLines) {
        worksheet.eachRow({ includeEmpty: true }, (row: any, rowNumber: number) => {
          if (rowNumber < dataStartRow) return;
          const maxLines = Number.isFinite(excelMaxTextLines)
            ? Math.max(1, Math.floor(excelMaxTextLines as number))
            : Number.POSITIVE_INFINITY;
          let estimatedLines = rowNumber === dataStartRow ? Math.min(2, maxLines) : 1;
          row.eachCell({ includeEmpty: true }, (cell: any) => {
            if (excelCellFontSize) {
              cell.font = { ...(cell.font || {}), name: "Arial", size: excelCellFontSize };
            }
            cell.alignment = {
              ...(cell.alignment || {}),
              vertical: "middle",
              wrapText: true,
              shrinkToFit: false,
            };
            const columnWidth = worksheet.getColumn(cell.col).width || 12;
            const cellText = String(cell.value ?? "");
            const wrappedLines = cellText
              .split(/\r?\n/)
              .reduce((sum: number, line: string) => sum + Math.max(1, Math.ceil(line.length / Math.max(8, columnWidth - 2))), 0);
            estimatedLines = Math.max(estimatedLines, Math.min(maxLines, wrappedLines));
          });
          row.height = Math.max(18, estimatedLines * 14 + 4);
        });
      }
      await downloadWorkbook(workbook, `${fileName}-${reportDate}.xlsx`);
      toast.success("تم تصدير الملف بنجاح");
    } catch (error) {
      console.error("Excel export error:", error);
      toast.error("تعذّر تصدير ملف Excel، حاول مرة أخرى");
    }
  };
  
  const handleClear = () => {
    if (!onClear) return;
    if (!confirm(`هل أنت متأكد من مسح جميع بيانات: ${title}؟ لا يمكن التراجع.`)) return;
    onClear();
    toast.success("تم مسح البيانات");
  };
  
  const webActions: WebActionItem[] = [
    ...additionalWebActions,
    { label: printLabel, icon: Printer, onSelect: handlePrint },
    {
      label: pdfBusy ? "جارٍ التحضير…" : onPdfExportRequest ? "تصدير PDF" : "تنزيل PDF",
      icon: pdfBusy ? Loader2 : Download,
      onSelect: handleDownloadPdf,
      disabled: pdfBusy,
    },
    { label: "تصدير Excel", icon: FileSpreadsheet, onSelect: handleExcel },
    ...(onClear ? [{ label: "مسح البيانات", icon: Trash2, onSelect: handleClear, destructive: true }] : []),
  ];
  
  return (
    <>
      <div className={`web-only-actions ${webClassName}`}>
        {inlineActions ? (
          <div className="accounts-inline-actions">
            {webActions.map((action) => {
              const Icon = action.icon;
              const tone = action.destructive
                ? "clear"
                : action.label.includes("طباعة")
                  ? "print"
                  : action.label.includes("PDF") || action.label.includes("تنزيل")
                    ? "pdf"
                    : "excel";
              return (
                <button
                  key={action.label}
                  type="button"
                  disabled={action.disabled}
                  onClick={action.onSelect}
                  title={action.label}
                  className={`accounts-inline-action accounts-inline-action--${tone}`}
                >
                  {Icon ? <Icon className="accounts-inline-action__icon" aria-hidden="true" /> : null}
                  <span>{action.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <WebActionMenu label={`إجراءات ${title}`} actions={webActions} className="w-full sm:w-auto" />
        )}
      </div>

      <div className={`apk-only-actions flex flex-wrap gap-2 ${className}`}>
        <button
          onClick={handlePrint}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-[#10528e] border border-[#10528e]/30 rounded-lg text-xs font-bold shadow-sm hover:bg-blue-50 active:scale-95 transition-all cursor-pointer"
          title="معاينة وطباعة هذا التبويب في نافذة كروم"
        >
          <Printer className="w-4 h-4" /> {printLabel}
        </button>

        <button
          onClick={handleDownloadPdf}
          disabled={pdfBusy}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[#10528e] text-white rounded-lg text-xs font-bold shadow-sm hover:bg-[#0d4272] active:scale-95 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
          title={onPdfExportRequest ? "تصدير التقرير وفق إعدادات التقارير" : "تنزيل PDF بنفس تنسيق الطباعة"}
        >
          {pdfBusy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> جارٍ التحضير…
            </>
          ) : (
            <>
              <Download className="w-4 h-4" /> {onPdfExportRequest ? "تصدير PDF" : "تنزيل PDF"}
            </>
          )}
        </button>

        <button
          onClick={handleExcel}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold shadow-sm hover:bg-emerald-700 active:scale-95 transition-all cursor-pointer"
          title="تصدير إلى Excel"
        >
          <FileSpreadsheet className="w-4 h-4" /> تصدير Excel
        </button>

        {onClear && (
          <button
            onClick={handleClear}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-bold shadow-sm hover:bg-rose-700 active:scale-95 transition-all cursor-pointer"
            title="مسح بيانات هذا التبويب"
          >
            <Trash2 className="w-4 h-4" /> مسح البيانات
          </button>
        )}
      </div>
    </>
  );
}
