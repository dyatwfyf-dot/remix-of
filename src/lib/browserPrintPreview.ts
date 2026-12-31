import { reportsCompactColumnsCss } from "./reportsCompactColumnsCss";
import { Capacitor } from "@capacitor/core";
import { reportLetterheadHtml } from "./printTableHtml";
import { reportTableThemeCss } from "./reportTheme";
import { printReportHtmlAsync } from "./nativePrinter";
import { excelLikePrintTablesCss } from "./excelLikePrintTablesCss";
import { ledgerPrintIsolationCss } from "./ledgerPrintIsolationCss";
import {
  reportArabicFontFacesCss,
  reportDataFontStack,
  reportHeadingFontStack,
} from "./reportArabicFonts";

const pageNumberMarginBoxCss = `@bottom-center {
  content: "صفحة " counter(page) " من " counter(pages);
  font-family: "Cairo", sans-serif;
  font-weight: 700;
  font-size: 11px;
}`;

interface OpenBrowserPrintPreviewOptions {
  title: string;
  tableHtml: string;
  reportDateLabel?: string;
  contentCss?: string;
  /** CSS appended after shared styles so report-specific rules take precedence. */
  finalCss?: string;
  defaultOrientation?: "portrait" | "landscape";
  paperSize?: "A4" | "A3" | "Letter";
  defaultPageSize?: "A4" | "A3" | "Letter";
  margin?: "minimal" | "normal";
  defaultMarginMm?: number;
  defaultFontSize?: "auto" | "8" | "9" | "10" | "11" | "12" | "13" | "14";
  /** Optional page-bottom margin override in millimeters. */
  defaultBottomMarginMm?: number;
  fitToContent?: boolean;
  /** Shrink this report to one page using the selected paper size and orientation. */
  fitToSinglePage?: boolean;
  /** Legacy preview option; the toolbar now adapts to the actual viewport width. */
  desktopToolbarLayout?: boolean;
  /** Open Save as PDF after assets settle; keep a real toolbar click available for browsers requiring activation. */
  preparePdfExport?: boolean;
  downloadFileName?: string;
  /** A popup reserved synchronously by the initiating click handler. */
  preopenedWindow?: Window | null;
}

export function reserveBrowserPrintPreviewWindow(): Window | null {
  if (Capacitor.isNativePlatform() || typeof window === "undefined") return null;
  try {
    const previewWindow = window.open("about:blank", "_blank");
    return previewWindow && !previewWindow.closed ? previewWindow : null;
  } catch {
    return null;
  }
}

export function openBrowserPrintPreview(options: OpenBrowserPrintPreviewOptions) {
  const {
    title,
    tableHtml: sourceTableHtml,
    reportDateLabel,
    contentCss = "",
    finalCss = "",
    defaultOrientation = "landscape",
  } = options;
  // Reserve before parsing/generating a potentially large document.
  const nativePrinting = Capacitor.isNativePlatform();
  const previewWindow = nativePrinting
    ? null
    : (options.preopenedWindow ?? window.open("", "_blank"));
  // Preserve the previous browser-print fallback when a popup is unavailable.
  // The shared fallback below handles both native printing and blocked popups.
  const popupUnavailable = !nativePrinting && (!previewWindow || previewWindow.closed);
  if (sourceTableHtml.length > 30_000_000) {
    try { previewWindow?.close(); } catch {}
    window.alert("حجم التقرير كبير جداً لتعذر تجهيزه بأمان. قلّل نطاق البيانات ثم أعد المحاولة.");
    return false;
  }
  // Validate content without stripping the entire HTML into another large
  // temporary string. This stays bounded in memory for very large report tables.
  const hasVisibleText =
    /<(?!script\b|style\b)[a-z][^>]*>\s*[^<\s]/i.test(sourceTableHtml) ||
    (!sourceTableHtml.includes("<") && sourceTableHtml.trim().length > 0);
  const hasFormValue = /<(?:input|textarea)\b[^>]*\bvalue\s*=\s*["'][^"']+["']/i.test(sourceTableHtml);
  const hasVisualContent = /<(?:img|svg|canvas)\b/i.test(sourceTableHtml);
  if (!hasVisibleText && !hasFormValue && !hasVisualContent) {
    try { previewWindow?.close(); } catch {}
    window.alert("لا توجد بيانات في التقرير لتصديرها إلى PDF.");
    return false;
  }
  const parsedContent = new DOMParser().parseFromString(sourceTableHtml, "text/html");
  parsedContent.querySelectorAll("script").forEach((script) => script.remove());
  const isNumericOrIdentifierCell = (cell: HTMLTableCellElement) => {
    const key = cell.dataset.colKey || "";
    if (cell.closest("table.revenue-main-table")) return true;
    return (
      cell.matches(
        ".numeric-cell, .date-cell, .num, .idx, .compact-cell, .ref-cell, .font-mono, .reports-numeric-cell, .reports-no-wrap-cell, .excel-numeric-cell, .excel-date-cell",
      ) ||
      /(?:date|year|month|period|amount|income|expense|balance|debit|credit|fee|total|number|code|reference|check|notify|hafiza|(?:no|id))$/i.test(
        key,
      )
    );
  };
  const absolutizeRootAssetUrls = (value: string) =>
    value.replace(
      /url\(\s*(["']?)(\/(?!\/)[^"')]+)\1\s*\)/gi,
      (_match, quote: string, path: string) =>
        `url(${quote}${new URL(path, window.location.origin).href}${quote})`,
    );
  parsedContent.querySelectorAll<HTMLElement>("[style]").forEach((element) => {
    const inlineStyle = element.getAttribute("style");
    if (inlineStyle) element.setAttribute("style", absolutizeRootAssetUrls(inlineStyle));
    // Imported tab markup sometimes carries inline `anywhere`/`break-all`
    // declarations (including !important), which would otherwise defeat the
    // shared preview stylesheet. Keep natural word boundaries consistently.
    const overflowWrap = element.style.getPropertyValue("overflow-wrap").trim().toLowerCase();
    if (overflowWrap === "anywhere" || overflowWrap === "break-word") {
      element.style.setProperty("overflow-wrap", "normal", "important");
    }
    const wordBreak = element.style.getPropertyValue("word-break").trim().toLowerCase();
    if (wordBreak === "break-all" || wordBreak === "break-word" || wordBreak === "keep-all") {
      element.style.setProperty("word-break", "normal", "important");
    }
    if (element.style.getPropertyValue("hyphens").trim().toLowerCase() === "auto") {
      element.style.setProperty("hyphens", "none", "important");
    }
    const cell = element.closest<HTMLTableCellElement>("td, th");
    if (
      element.style.getPropertyValue("white-space").trim().toLowerCase() === "nowrap" &&
      (!cell || cell.tagName === "TH" || !isNumericOrIdentifierCell(cell))
    ) {
      element.style.setProperty("white-space", "normal", "important");
    }
  });
  // Normalize every cell, including CSS-class-driven nowrap rules. Revenue
  // report labels are intentionally single-line; other prose follows the shared
  // word-wrap policy while numeric/date/reference values remain atomic.
  parsedContent.querySelectorAll<HTMLTableCellElement>("th, td").forEach((cell) => {
    const isTraineeFinancialPrintTable = Boolean(cell.closest("table.trainee-data-print-table"));
    const isTraineeExamStatusCell = cell.classList.contains("trainee-exam-status-cell");
    const preserveNoWrap =
      Boolean(cell.closest("table.revenue-main-table")) ||
      (cell.tagName === "TD" && !isTraineeExamStatusCell && isNumericOrIdentifierCell(cell));
    const wrapLongWordsInsideCell = isTraineeFinancialPrintTable && !preserveNoWrap;
    const cellAndText = [cell, ...Array.from(cell.querySelectorAll<HTMLElement>("*"))];
    cellAndText.forEach((element) => {
      element.style.setProperty("white-space", preserveNoWrap ? "nowrap" : "normal", "important");
      element.style.setProperty("word-break", "normal", "important");
      // Long Arabic labels must wrap inside their assigned column rather than
      // paint over the neighboring cell. Numeric/date cells remain atomic.
      element.style.setProperty("overflow-wrap", wrapLongWordsInsideCell ? "break-word" : "normal", "important");
      element.style.setProperty("hyphens", "none", "important");
      if (isTraineeFinancialPrintTable && !preserveNoWrap) {
        element.style.setProperty("min-width", "0", "important");
        element.style.setProperty("max-width", "100%", "important");
      }
    });
    if (isTraineeFinancialPrintTable) {
      // Clip at the cell boundary after wrapping, preventing text from painting
      // over the next fee/exam column in both preview and printed output.
      cell.style.setProperty("min-width", "0", "important");
      cell.style.setProperty("max-width", "100%", "important");
      cell.style.setProperty("overflow", "hidden", "important");
      cell.style.setProperty("text-overflow", "clip", "important");
    }
  });
  parsedContent.querySelectorAll<HTMLImageElement>("img[src]").forEach((image) => {
    const source = image.getAttribute("src");
    if (!source || source.startsWith("//") || /^(?:data:|blob:|[a-z][a-z\d+.-]*:)/i.test(source))
      return;
    try {
      const resolved = new URL(source, document.baseURI);
      if (resolved.origin === window.location.origin) image.src = resolved.href;
    } catch {
      // Leave invalid or browser-specific image sources unchanged; they must not block printing.
    }
  });
  // Enforce black text for every ordinary table-body row in the shared browser preview.
  // Grand-total rows keep their existing white-on-blue treatment.
  parsedContent.querySelectorAll<HTMLTableRowElement>("table tbody > tr").forEach((row) => {
    // The trainee account statement has its own semantic row palette, including
    // white-on-dark totals. Never flatten those colors with the shared black-text fallback.
    if (row.matches(".total-row, .report-grand-total-row, .reports-trainee-total-row, .installments-statement-row")) return;
    row.querySelectorAll<HTMLElement>("td, th, td *, th *").forEach((element) => {
      element.style.setProperty("color", "#000000", "important");
    });
  });
  // Captions precede the repeating column head and print only on the first page.
  // Never move headings into tbody: browsers always paint thead before tbody.
  parsedContent.querySelectorAll("table").forEach((table) => {
    const headingRows = Array.from(table.rows).filter((row) =>
      row.matches(
        ".report-letterhead-row, .doc-title-row, .custody-date-row, .reports-custody-title-row, .reports-custody-date-row",
      ),
    );
    if (!headingRows.length) return;
    const caption = table.caption ?? table.createCaption();
    caption.classList.add("report-first-page-heading");
    headingRows.forEach((row) => {
      Array.from(row.cells).forEach((cell) => {
        const heading = parsedContent.createElement("div");
        heading.className = `${row.className} ${cell.className}`;
        heading.innerHTML = cell.innerHTML;
        caption.appendChild(heading);
      });
      row.remove();
    });
    if (table.tHead && !table.tHead.rows.length) table.tHead.remove();
  });
  const tableHtml = parsedContent.body.innerHTML;
  const requestedFileName = options.downloadFileName?.trim();
  const documentTitle =
    (requestedFileName ? requestedFileName.replace(/\.pdf$/i, "") : title)
      .replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\s+/g, " ")
      .slice(0, 80) || "report";
  const escapeDocumentTitle = (value: string) =>
    value.replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character] || character,
    );
  // Only the actual trainee register table receives its table-specific preview class.
  // Other reports from the same tab use the compact mobile toolbar.
  const isTraineeRegisterPreview = tableHtml.includes('trainee-data-print-table');
  const fitToContent = options.fitToContent ?? false;
  const fitToSinglePage = options.fitToSinglePage ?? false;
  const paperSize = options.defaultPageSize ?? options.paperSize ?? "A4";
  const defaultFontSize = options.defaultFontSize ?? "auto";
  const defaultMargin =
    options.defaultMarginMm !== undefined
      ? `${options.defaultMarginMm}mm`
      : options.margin === "normal"
        ? "8mm"
        : "3mm";
  // Reserve enough page-bottom space for the automatic page-number footer.
  const defaultPageBottomMargin =
    options.defaultBottomMarginMm !== undefined
      ? `${Math.max(0, options.defaultBottomMarginMm)}mm`
      : `${Math.max(6, Number.parseFloat(defaultMargin) || 0)}mm`;
  const defaultPageMargins = `${defaultMargin} ${defaultMargin} ${defaultPageBottomMargin} ${defaultMargin}`;
  const hasEmbeddedLetterhead = tableHtml.includes("report-letterhead");
  // The toolbar owns page geometry; ignore conflicting declarations from tab CSS.
  const stripPageRules = (css: string) => {
    let output = "";
    let cursor = 0;
    const pageRulePattern = /@page\b[^{}]*[{]/gi;
    let match: RegExpExecArray | null;

    while ((match = pageRulePattern.exec(css)) !== null) {
      let depth = 1;
      let end = pageRulePattern.lastIndex;
      for (; end < css.length && depth > 0; end += 1) {
        if (css[end] === "{") depth += 1;
        else if (css[end] === "}") depth -= 1;
      }
      if (depth !== 0) continue;

      output += css.slice(cursor, match.index);
      cursor = end;
      pageRulePattern.lastIndex = end;
    }

    return output + css.slice(cursor);
  };
  const safeContentCss = absolutizeRootAssetUrls(stripPageRules(contentCss));
  const safeFinalCss = absolutizeRootAssetUrls(stripPageRules(finalCss));

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeDocumentTitle(documentTitle)}</title>
  <style id="arabic-font-faces">${absolutizeRootAssetUrls(reportArabicFontFacesCss)}</style>
  <style id="dynamic-page-rule">
    @page {
      size: ${paperSize} ${defaultOrientation};
      margin: ${defaultPageMargins};
      ${pageNumberMarginBoxCss}
    }
  </style>
  <style>
    :root {
      --print-cell-font-size: 16px;
      --print-header-font-size: 16px;
      --print-header-font-family: ${reportHeadingFontStack};
      --print-data-font-family: ${reportDataFontStack};
      --print-header-font-weight: 900;
      --print-data-font-weight: 800;
      --print-table-font-style: normal;
      --print-cell-padding: 4px 5px;
      --print-cell-line-height: 1.4;
    }

    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      font-family: ${reportDataFontStack} !important;
      counter-reset: pageNumber;
      direction: rtl;
      background: #525659;
      color: #000000 !important;
      padding: 0;
      margin: 0;
      font-weight: 700;
      -webkit-font-smoothing: antialiased;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    /* شريط الأدوات العلوي */
    .preview-toolbar {
      position: sticky;
      top: 0;
      left: 0;
      right: 0;
      z-index: 1000;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 10px 14px;
      padding: 12px clamp(12px, 2vw, 24px);
      background: linear-gradient(135deg, #10233f 0%, #17365e 58%, #102b4b 100%);
      color: #fff;
      border-bottom: 1px solid #49709f;
      box-shadow: 0 4px 18px rgba(5, 18, 36, 0.38);
      user-select: none;
    }

    .toolbar-left, .toolbar-center, .toolbar-right {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      min-width: 0;
    }

    .toolbar-left {
      grid-column: 1 / -1;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 142px), 1fr));
      gap: 8px;
      padding: 10px;
      background: rgba(5, 18, 36, 0.34);
      border: 1px solid rgba(164, 194, 228, 0.34);
      border-radius: 12px;
    }

    .toolbar-center {
      grid-column: 1;
      gap: 8px;
      padding: 8px 10px;
      background: rgba(7, 23, 43, 0.48);
      border: 1px solid rgba(164, 194, 228, 0.34);
      border-radius: 12px;
    }

    .toolbar-right {
      grid-column: 2;
      justify-content: flex-end;
      gap: 8px;
      padding: 8px 10px;
      background: rgba(7, 23, 43, 0.48);
      border: 1px solid rgba(164, 194, 228, 0.34);
      border-radius: 12px;
    }

    .toolbar-title {
      grid-column: 1 / -1;
      font-size: 14px;
      font-weight: 800;
      color: #ffffff;
      white-space: normal;
      line-height: 1.4;
      padding: 0 3px 3px;
    }

    .toolbar-control {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      justify-content: center;
      gap: 5px;
      min-width: 0;
      padding: 7px 9px;
      font-size: 12px;
      font-weight: 700;
      color: #e7f0fc;
      background: rgba(255, 255, 255, 0.075);
      border: 1px solid rgba(172, 201, 234, 0.32);
      border-radius: 9px;
    }

    .toolbar-control label {
      line-height: 1.2;
    }

    .toolbar-control select,
    .toolbar-control input[type="date"] {
      width: 100%;
      min-width: 0;
      min-height: 36px;
      background: #f8fbff;
      color: #172b45;
      border: 1px solid #90aed0;
      border-radius: 7px;
      padding: 6px 9px;
      font-size: 12px;
      font-weight: 700;
      font-family: inherit;
      cursor: pointer;
      outline: none;
      transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
    }

    .toolbar-control select:hover,
    .toolbar-control input[type="date"]:hover {
      background: #ffffff;
      border-color: #60a5fa;
    }

    .toolbar-control select:focus-visible,
    .toolbar-control input[type="date"]:focus-visible {
      border-color: #93c5fd;
      box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.38);
    }

    .btn-action {
      background: #1a73e8;
      color: #fff;
      border: 1px solid #8bbaff;
      border-radius: 9px;
      min-height: 40px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 800;
      font-family: inherit;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.22);
      transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
    }
    .btn-action:hover:not(:disabled) {
      background: #1557b0;
      border-color: #d7e8ff;
      transform: translateY(-1px);
      box-shadow: 0 4px 9px rgba(0, 0, 0, 0.28);
    }
    .btn-action:focus-visible, .btn-close:focus-visible {
      outline: 3px solid #fbbf24;
      outline-offset: 2px;
    }
    .btn-action:disabled {
      cursor: wait;
      opacity: 0.68;
      filter: saturate(0.72);
    }
    .btn-filter { background: #087f8c; border-color: #5eead4; }
    .btn-filter:hover:not(:disabled) { background: #066874; }
    .btn-reset { background: #475569; border-color: #cbd5e1; }
    .btn-reset:hover:not(:disabled) { background: #334155; }
    .btn-download { background: #07804f; border-color: #6ee7b7; }
    .btn-download:hover:not(:disabled) { background: #06633e; }
    #btnPrint { background: #1769d2; border-color: #93c5fd; }
    #btnDownloadPdf { background: #07804f; border-color: #6ee7b7; }
    .btn-close {
      background: #7f1d2d;
      color: #fff;
      border: 1px solid #fda4af;
      border-radius: 9px;
      min-width: 40px;
      min-height: 40px;
      padding: 7px 11px;
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.22);
      transition: background 0.15s ease, transform 0.15s ease;
    }
    .btn-close:hover {
      background: #9f1239;
      color: #fff;
      transform: translateY(-1px);
    }

    @media screen and (max-width: 900px) {
      .preview-toolbar { grid-template-columns: minmax(0, 1fr); }
      .toolbar-center, .toolbar-right { grid-column: 1; }
      .toolbar-right { justify-content: stretch; }
      .toolbar-right > button { flex: 1 1 auto; }
    }

    @media screen and (max-width: 560px) {
      .preview-toolbar {
        gap: 7px;
        padding: 8px;
      }
      /* Keep print settings compact and side-by-side on phones instead of
         turning every setting into a full-width row. */
      .toolbar-left {
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
        padding: 7px;
      }
      .toolbar-title {
        font-size: 12px;
        padding-bottom: 1px;
      }
      .toolbar-center {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
        padding: 7px;
      }
      .toolbar-center .btn-action {
        width: 100%;
      }
      .toolbar-right {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
        padding: 7px;
      }
      .toolbar-right > button {
        width: 100%;
        min-width: 0;
        padding: 7px 5px;
        font-size: 11px;
      }
      .toolbar-control {
        gap: 3px;
        padding: 5px 6px;
        font-size: 11px;
      }
      .toolbar-control select,
      .toolbar-control input[type="date"] {
        min-height: 32px;
        padding: 4px 6px;
        font-size: 11px;
      }
    }

    /* سجل بيانات المتدربين: احتفظ بتخطيط شريط إعدادات سطح المكتب على الهاتف.
       يكون الشريط قابلاً للتمرير أفقياً بدلاً من تحويل مجموعات الإعدادات إلى صفوف رأسية. */
    @media screen and (max-width: 560px) {
      body.trainee-register-preview .preview-toolbar {
        width: max-content;
        min-width: 760px;
        max-width: none;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 8px 12px;
        padding: 10px 14px;
      }
      body.trainee-register-preview .toolbar-left {
        grid-column: 1 / -1;
        grid-template-columns: repeat(4, minmax(142px, 1fr));
        gap: 8px;
        padding: 9px;
      }
      body.trainee-register-preview .toolbar-title {
        grid-column: 1 / -1;
        font-size: 14px;
      }
      body.trainee-register-preview .toolbar-center {
        grid-column: 1;
        display: flex;
        flex-wrap: nowrap;
        gap: 8px;
        padding: 8px 10px;
      }
      body.trainee-register-preview .toolbar-center .toolbar-control {
        min-width: 112px;
      }
      body.trainee-register-preview .toolbar-center .btn-action {
        width: auto;
      }
      body.trainee-register-preview .toolbar-right {
        grid-column: 2;
        display: flex;
        flex-wrap: nowrap;
        justify-content: flex-end;
        gap: 8px;
        padding: 8px 10px;
      }
      body.trainee-register-preview .toolbar-right > button {
        width: auto;
        min-width: 40px;
        padding: 8px 12px;
        font-size: 13px;
      }
      body.trainee-register-preview .toolbar-control {
        gap: 5px;
        padding: 7px 9px;
        font-size: 12px;
      }
      body.trainee-register-preview .toolbar-control select,
      body.trainee-register-preview .toolbar-control input[type="date"] {
        min-height: 36px;
        padding: 6px 9px;
        font-size: 12px;
      }
    }
    .btn-close:hover { background: #202124; color: #fff; }

    /* مساحة عرض الورقة */
    .sheet-viewport {
      display: flex;
      justify-content: center;
      padding: 16px 8px 40px;
      overflow-x: auto;
    }

    .sheet-paper {
      background: #ffffff;
      color: #000000 !important;
      box-shadow: 0 4px 16px rgba(0,0,0,0.35);
      border-radius: 2px;
      position: relative;
      flex: 0 0 auto;
      min-width: 0;
      transform-origin: top center;
      box-sizing: border-box;
      transition: width 0.15s ease, min-height 0.15s ease, padding 0.15s ease;
    }

    .sheet-paper.portrait {
      width: 210mm;
      min-height: 297mm;
      padding: 3mm;
    }

    .sheet-paper.landscape {
      width: 297mm;
      min-height: 210mm;
      padding: 3mm;
    }

    /* ===== إطار الترويسة الموحّد والنصوص الرسمية ===== */
    .report-letterhead-block {
      display: block !important;
      position: relative !important;
      width: 100% !important;
      margin: 0 auto 3mm !important;
      page-break-before: avoid !important;
      page-break-after: avoid !important;
      break-before: avoid !important;
      break-after: avoid !important;
    }

    .report-letterhead-frame {
      display: flex !important;
      flex-direction: row !important;
      align-items: center !important;
      justify-content: space-between !important;
      width: 100% !important;
      border: 1.5px solid #000000 !important;
      border-radius: 4px !important;
      padding: 5px 12px !important;
      background: #ffffff !important;
      box-sizing: border-box !important;
      color: #000000 !important;
    }

    .report-letterhead-side {
      flex: 1 1 36% !important;
      display: flex !important;
      flex-direction: column !important;
      justify-content: center !important;
      color: #000000 !important;
    }

    .report-letterhead-right {
      text-align: right !important;
      direction: rtl !important;
    }

    .letterhead-title-ar {
      font-family: ${reportHeadingFontStack} !important;
      font-size: 13.5px !important;
      font-weight: 900 !important;
      line-height: 1.3 !important;
      color: #000000 !important;
    }

    .letterhead-sub-ar {
      font-family: ${reportDataFontStack} !important;
      font-size: 12px !important;
      font-weight: 800 !important;
      line-height: 1.3 !important;
      color: #000000 !important;
    }

    .letterhead-branch-ar {
      font-family: ${reportDataFontStack} !important;
      font-size: 12.5px !important;
      font-weight: 900 !important;
      line-height: 1.3 !important;
      color: #000000 !important;
    }

    .report-letterhead-center {
      flex: 0 0 28% !important;
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      text-align: center !important;
      padding: 0 4px !important;
    }

    .letterhead-bismillah {
      font-family: ${reportHeadingFontStack} !important;
      font-size: 14.5px !important;
      font-weight: 900 !important;
      color: #000000 !important;
      white-space: nowrap !important;
      text-align: center !important;
    }

    .letterhead-center-divider {
      width: 75px !important;
      height: 1.5px !important;
      background: #000000 !important;
      margin: 3px auto 0 !important;
    }

    .report-letterhead-left {
      text-align: left !important;
      direction: ltr !important;
    }

    .letterhead-title-en {
      font-family: ${reportHeadingFontStack} !important;
      font-size: 12px !important;
      font-weight: 900 !important;
      line-height: 1.25 !important;
      color: #000000 !important;
    }

    .letterhead-sub-en {
      font-family: ${reportDataFontStack} !important;
      font-size: 10.5px !important;
      font-weight: 800 !important;
      line-height: 1.25 !important;
      color: #000000 !important;
    }

    .letterhead-branch-en {
      font-family: ${reportDataFontStack} !important;
      font-size: 11px !important;
      font-weight: 900 !important;
      line-height: 1.25 !important;
      color: #000000 !important;
    }

    table {
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      box-sizing: border-box !important;
      border-collapse: collapse;
      table-layout: auto;
      margin: 0 auto;
      color: #000000 !important;
      text-align: center !important;
    }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }

    th, td {
      border: 1px solid #000000 !important; 
      text-align: center;
      vertical-align: middle !important;
      padding: var(--print-cell-padding);
      box-sizing: border-box;
      color: #000000 !important;
      font-weight: 800;
      font-size: 16px !important;
      line-height: var(--print-cell-line-height, 1.4) !important;
    }

    thead th {
      background: #027d11 !important;
      color: #ffffff !important;
      font-weight: 900 !important;
      font-size: 16px !important;
      padding: 6px 4px;
      white-space: normal !important;
      word-break: keep-all;
    }

    thead th .pdf-cell-text, th .pdf-cell-text {
      color: #000 !important;
      font-weight: 900;
      white-space: normal !important;
      background: transparent !important;
    }

    thead th.desc-cell,
    thead th[data-col-key="description"] {
      background: #174258 !important;
      color: #000 !important;
      white-space: normal !important;
      min-width: 50%;
    }

    tbody td:not(.desc-cell):not(.details-cell):not(.description-cell):not([data-col-key="description"]) {
      white-space: normal !important;
      word-break: normal !important;
      overflow-wrap: anywhere !important;
      min-width: 0 !important;
    }

    tbody td:not(.desc-cell):not(.details-cell):not(.description-cell):not([data-col-key="description"]) .pdf-cell-text {
      display: inline-block !important;
      max-width: 100% !important;
      white-space: inherit !important;
      word-break: inherit !important;
      overflow-wrap: inherit !important;
      min-width: 0 !important;
    }

    tbody td.desc-cell,
    tbody td.details-cell,
    tbody td.description-cell,
    tbody td[data-col-key="description"],
    tbody td.desc-cell .pdf-cell-text,
    tbody td.details-cell .pdf-cell-text,
    tbody td.description-cell .pdf-cell-text,
    tbody td[data-col-key="description"] .pdf-cell-text {
      white-space: normal !important;
      word-break: normal !important;
      overflow-wrap: anywhere !important;
      text-align: center !important;
      direction: rtl !important;
      min-width: 0 !important;
      max-width: 28ch !important;
    }

    .num, .numeric-cell, .date-cell, .compact-cell, .ref-cell, .idx {
      direction: ltr !important;
      font-family: ${reportDataFontStack} !important;
      font-weight: 800 !important;
      white-space: nowrap !important;
      word-break: keep-all !important;
      text-align: center !important;
    }

    .total-row td {
      background: #0871ce !important;
      color: #ffffff !important;
      font-weight: 900 !important;
      border-top: 2px solid #000000 !important;
      white-space: nowrap !important;
    }
    .total-row td .pdf-cell-text {
      color: #ffffff !important;
    }

    /* أنماط خاصة عند تنفيذ أمر الطباعة المباشر */
    @media print {
      body:not(.fit-content-mode) .sheet-paper { width: 100% !important; min-width: 0 !important; min-height: 0 !important; height: auto !important; transform: none !important; }
      body:not(.fit-content-mode) .preview-report-content, body:not(.fit-content-mode) .preview-report-content table { width: 100% !important; max-width: 100% !important; }
      body {
        background: #ffffff !important;
        padding: 0 !important;
        margin: 0 !important;
      }
      .preview-toolbar {
        display: none !important;
      }
      .sheet-viewport {
        padding: 0 !important;
        margin: 0 !important;
        overflow: visible !important;
      }
      .sheet-paper {
        box-shadow: none !important;
        border-radius: 0 !important;
        width: 100% !important;
        min-height: auto !important;
        transform: none !important;
      }
      .report-letterhead-block {
        display: block !important;
        position: relative !important;
        width: 100% !important;
        margin: 0 auto 3mm !important;
        background: #ffffff !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      thead { display: table-header-group !important; }
      tfoot { display: table-footer-group !important; }
    }

  html body table tr.report-grand-total-row > td, html body table tr.total-row > td,
  html body table tr.report-grand-total-row > td.description-cell, html body table tr.total-row > td.description-cell,
  html body table tr.report-grand-total-row > td.financial-amount-cell, html body table tr.total-row > td.financial-amount-cell {
    background: #0871ce !important; background-color: #0871ce !important; color: #ffffff !important; font-weight: 900 !important;
    -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
  }
  html body table tr.report-grand-total-row > td *, html body table tr.total-row > td * { color: #ffffff !important; }
  </style>
  <style>
    ${safeContentCss}
    /* تنسيق موحّد لرؤوس الجداول والإجماليات والتوقيعات في المعاينة والطباعة */
    #tableContainer table thead th,
    #tableContainer table thead th.desc-cell,
    #tableContainer table thead th[data-col-key="description"] {
      background: #FFD700 !important;
      color: #000000 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #tableContainer table thead th .pdf-cell-text,
    #tableContainer table thead th span {
      color: #000000 !important;
      background: transparent !important;
    }
    #tableContainer table .total-row td,
    #tableContainer table .report-grand-total-row td {
      background: #0871ce !important;
      color: #ffffff !important;
      font-weight: 900 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #tableContainer table .total-row td .pdf-cell-text,
    #tableContainer table .report-grand-total-row td .pdf-cell-text {
      color: #ffffff !important;
    }
    #tableContainer table .signature-spacer-row,
    #tableContainer table .signature-spacer-row > td {
      height: 4mm !important;
      min-height: 4mm !important;
      padding: 0 !important;
      border: 0 !important;
      background: #ffffff !important;
      line-height: 0 !important;
    }
    #tableContainer table .signature-block-row {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    #tableContainer table .signature-block-row > td {
      background: #ffffff !important;
      border: 1.5px solid #000000 !important;
      padding: 14px 18px !important;
      color: #000000 !important;
    }
    #tableContainer .signature-block-grid {
      display: grid !important;
      grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
      gap: 6px 12px !important;
      width: 100% !important;
      min-width: 0 !important;
      direction: rtl !important;
      align-items: end !important;
    }
    #tableContainer .sig-title {
      font-family: ${reportHeadingFontStack} !important;
      font-weight: 900 !important;
      font-size: 16px !important;
      color: #000000 !important;
      text-align: center !important;
      padding: 4px !important;
      line-height: 1.3 !important;
      min-width: 0 !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
    }
    #tableContainer .sig-name {
      font-family: ${reportDataFontStack} !important;
      font-weight: 800 !important;
      font-size: 16px !important;
      color: #000000 !important;
      text-align: center !important;
      padding: 4px !important;
      min-height: 24px !important;
      border-bottom: 1px dotted #000000 !important;
      min-width: 0 !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
    }
    @media print {
      #tableContainer table thead th,
      #tableContainer table thead th.desc-cell,
      #tableContainer table thead th[data-col-key="description"] {
        background: #FFD700 !important;
        color: #000000 !important;
      }
      #tableContainer table .total-row td,
      #tableContainer table .report-grand-total-row td {
        background: #0871ce !important;
        color: #ffffff !important;
      }
      #tableContainer table .signature-block-row,
      #tableContainer table .signature-block-row > td {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
    }
    /* تثبيت محاذاة ومقاس كل خلايا التقارير في المعاينة ونسخة PDF */
    .sheet-paper table th,
    .sheet-paper table td {
      display: table-cell !important;
      vertical-align: middle !important;
      text-align: center !important;
      font-size: 16px !important;
      line-height: var(--print-cell-line-height, 1.4) !important;
    }
    .sheet-paper table th > *,
    .sheet-paper table td > * {
      vertical-align: middle !important;
    }
    .sheet-paper .pdf-cell-text {
      display: inline-block !important;
      vertical-align: middle !important;
      font-size: 16px !important;
      line-height: var(--print-cell-line-height, 1.4) !important;
    }

  html body table tr.report-grand-total-row > td, html body table tr.total-row > td,
  html body table tr.report-grand-total-row > td.description-cell, html body table tr.total-row > td.description-cell,
  html body table tr.report-grand-total-row > td.financial-amount-cell, html body table tr.total-row > td.financial-amount-cell {
    background: #0871ce !important; background-color: #0871ce !important; color: #ffffff !important; font-weight: 900 !important;
    -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
  }
  html body table tr.report-grand-total-row > td *, html body table tr.total-row > td * { color: #ffffff !important; }
    /* Final report sizing overrides: only numeric/date/reference cells stay nowrap. */
    #tableContainer table.reports-data-table {
      table-layout: auto !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
    }
    #tableContainer table.reports-data-table th,
    #tableContainer table.reports-data-table td {
      width: auto !important;
      min-width: 0 !important;
    }
    #tableContainer table.reports-data-table tbody td.text-cell:not(.num):not(.numeric-cell):not(.date-cell):not(.compact-cell):not(.ref-cell):not(.idx),
    #tableContainer table.reports-data-table tbody td.name-cell:not(.num):not(.numeric-cell):not(.date-cell):not(.compact-cell):not(.ref-cell):not(.idx),
    #tableContainer table.reports-data-table tbody td.specialty-cell:not(.num):not(.numeric-cell):not(.date-cell):not(.compact-cell):not(.ref-cell):not(.idx),
    #tableContainer table.reports-data-table tbody td.batch-cell:not(.num):not(.numeric-cell):not(.date-cell):not(.compact-cell):not(.ref-cell):not(.idx),
    #tableContainer table.reports-data-table tbody td.desc-cell,
    #tableContainer table.reports-data-table tbody td.details-cell,
    #tableContainer table.reports-data-table tbody td.description-cell {
      max-width: 280px !important;
      white-space: normal !important;
      word-break: normal !important;
      overflow-wrap: anywhere !important;
    }
    #tableContainer table.reports-data-table tbody td.text-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.name-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.specialty-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.batch-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.desc-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.details-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.description-cell .pdf-cell-text {
      display: inline-block !important;
      width: auto !important;
      max-width: 100% !important;
      white-space: normal !important;
      word-break: normal !important;
      overflow-wrap: anywhere !important;
    }
    #tableContainer table.reports-data-table tbody td.num,
    #tableContainer table.reports-data-table tbody td.numeric-cell,
    #tableContainer table.reports-data-table tbody td.date-cell,
    #tableContainer table.reports-data-table tbody td.compact-cell,
    #tableContainer table.reports-data-table tbody td.ref-cell,
    #tableContainer table.reports-data-table tbody td.idx,
    #tableContainer table.reports-data-table tbody td.num .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.numeric-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.date-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.compact-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.ref-cell .pdf-cell-text,
    #tableContainer table.reports-data-table tbody td.idx .pdf-cell-text {
      max-width: none !important;
      white-space: nowrap !important;
      word-break: keep-all !important;
      overflow-wrap: normal !important;
    }
    ${reportsCompactColumnsCss}
    ${reportTableThemeCss}
    /* Final page-fit rules shared by preview and browser printing. */
    #tableContainer, #tableContainer .preview-report-content {
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
      box-sizing: border-box !important;
    }
    /* Excel-like adaptive columns: let content determine width, wrap prose only. */
    #tableContainer table,
    #tableContainer table.reports-data-table {
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
      table-layout: auto !important;
      border-collapse: collapse !important;
    }
    #tableContainer table th,
    #tableContainer table td {
      box-sizing: border-box !important;
      width: auto !important;
      min-width: 0 !important;
      max-width: none !important;
      height: auto !important;
      vertical-align: middle !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
      word-break: normal !important;
      line-height: var(--print-cell-line-height, 1.4) !important;
      font-size: var(--print-cell-font-size, 12px) !important;
      padding: var(--print-cell-padding, 4px 5px) !important;
    }
    #tableContainer table th {
      font-size: var(--print-header-font-size, 12px) !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
    }
    #tableContainer table td.num,
    #tableContainer table td.numeric-cell,
    #tableContainer table td.date-cell,
    #tableContainer table td.compact-cell,
    #tableContainer table td.ref-cell,
    #tableContainer table td.idx,
    #tableContainer table td.reports-numeric-cell,
    #tableContainer table td.reports-no-wrap-cell,
    #tableContainer table th.numeric-cell,
    #tableContainer table th.date-cell {
      white-space: nowrap !important;
      overflow-wrap: normal !important;
      word-break: keep-all !important;
      direction: ltr !important;
      unicode-bidi: isolate !important;
      font-variant-numeric: tabular-nums !important;
    }
    #tableContainer table td.numeric-cell .pdf-cell-text,
    #tableContainer table td.date-cell .pdf-cell-text,
    #tableContainer table td.num .pdf-cell-text,
    #tableContainer table td.ref-cell .pdf-cell-text,
    #tableContainer table td.idx .pdf-cell-text {
      white-space: nowrap !important;
      overflow-wrap: normal !important;
      word-break: keep-all !important;
    }
    #tableContainer table .pdf-cell-text {
      display: inline-block !important;
      max-width: 100% !important;
      white-space: inherit !important;
      overflow-wrap: inherit !important;
      word-break: inherit !important;
      vertical-align: middle !important;
    }
    #tableContainer table tr { height: auto !important; }
    @media print {
      #tableContainer table { table-layout: auto !important; width: 100% !important; }
      #tableContainer table th, #tableContainer table td {
        height: auto !important;
        font-size: var(--print-cell-font-size, 11px) !important;
      }
    }
    @media print {
      html, body { width: 100% !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; overflow: visible !important; }
      .sheet-viewport { display: block !important; width: 100% !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; overflow: visible !important; }
      .sheet-paper { width: 100% !important; min-width: 0 !important; min-height: 0 !important; height: auto !important; margin: 0 auto !important; overflow: visible !important; box-shadow: none !important; transform: none !important; }
      #tableContainer { width: 100% !important; min-width: 0 !important; max-width: 100% !important; }
      #tableContainer table, #tableContainer table.reports-data-table { width: 100% !important; min-width: 0 !important; max-width: 100% !important; table-layout: auto !important; }
      #tableContainer table th, #tableContainer table td { min-width: 0 !important; max-width: none !important; }
    } 

    /* Unified professional layout for every report in preview and browser print. */
    #paperContainer, .sheet-paper, #tableContainer, .preview-report-content {
      box-sizing: border-box !important;
      min-width: 0 !important;
      max-width: 100% !important;
    }
    #tableContainer table,
    #tableContainer table.reports-data-table,
    .preview-report-content table {
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
      table-layout: auto !important;
      box-sizing: border-box !important;
      border-collapse: collapse !important;
      border-spacing: 0 !important;
      direction: rtl !important;
    }
    #tableContainer table th,
    #tableContainer table td,
    .preview-report-content table th,
    .preview-report-content table td {
      box-sizing: border-box !important;
      min-width: 0 !important;
      max-width: none !important;
      padding: 4px 5px !important;
      font-family: ${reportDataFontStack} !important;
      font-size: 16px !important;
      line-height: var(--print-cell-line-height, 1.4) !important;
      text-align: center !important;
      vertical-align: middle !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
      word-break: normal !important;
    }
    #tableContainer table thead,
    .preview-report-content table thead { display: table-header-group !important; }
    #tableContainer table tfoot,
    .preview-report-content table tfoot { display: table-footer-group !important; }
    #tableContainer table thead th,
    .preview-report-content table thead th {
      font-size: 15px !important;
      font-weight: 900 !important;
      line-height: 1.3 !important;
      background: linear-gradient(180deg,#fff8d9,#f5d978 48%,#d7a92e) !important;
      color: #111 !important;
      overflow-wrap: anywhere !important;
    }
    #tableContainer table tbody td,
    .preview-report-content table tbody td {
      background: #fff !important;
      color: #111 !important;
      font-weight: 700 !important;
    }
    #tableContainer table td.num,
    #tableContainer table td.numeric-cell,
    #tableContainer table td.date-cell,
    #tableContainer table td.compact-cell,
    #tableContainer table td.ref-cell,
    #tableContainer table td.idx,
    #tableContainer table td.reports-numeric-cell,
    #tableContainer table td.reports-no-wrap-cell,
    .preview-report-content table td.num,
    .preview-report-content table td.numeric-cell,
    .preview-report-content table td.date-cell,
    .preview-report-content table td.compact-cell,
    .preview-report-content table td.ref-cell,
    .preview-report-content table td.idx,
    .preview-report-content table td.reports-numeric-cell,
    .preview-report-content table td.reports-no-wrap-cell {
      white-space: nowrap !important;
      word-break: keep-all !important;
      overflow-wrap: normal !important;
      font-variant-numeric: tabular-nums !important;
    }
    #tableContainer table td .pdf-cell-text,
    .preview-report-content table td .pdf-cell-text {
      display: inline-block !important;
      max-width: 100% !important;
      white-space: inherit !important;
      overflow-wrap: inherit !important;
      vertical-align: middle !important;
    }
    #tableContainer table tr,
    .preview-report-content table tr {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    #tableContainer table tr.signature-block-row,
    .preview-report-content table tr.signature-block-row {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    #tableContainer table tr.total-row > td,
    #tableContainer table tr.report-grand-total-row > td,
    .preview-report-content table tr.total-row > td,
    .preview-report-content table tr.report-grand-total-row > td {
      background: #0871ce !important;
      color: #fff !important;
      font-weight: 900 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @media screen {
      .sheet-viewport { align-items: flex-start !important; }
      .sheet-paper { flex: 0 0 auto !important; }
      #tableContainer { overflow: visible !important; }
    }
    @media print {
      html, body {
        width: 100% !important;
        min-width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
        background: #fff !important;
      }
      .preview-toolbar { display: none !important; }
      .sheet-viewport {
        display: block !important;
        width: 100% !important;
        min-width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
      }
      .sheet-paper {
        width: 100% !important;
        min-width: 0 !important;
        min-height: 0 !important;
        height: auto !important;
        margin: 0 !important;
        padding: var(--print-page-margin, 3mm) !important;
        overflow: visible !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        transform: none !important;
      }
      #tableContainer {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        overflow: visible !important;
      }
      #tableContainer table,
      #tableContainer table.reports-data-table {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
      }
      #tableContainer table thead { display: table-header-group !important; }
      #tableContainer table tfoot { display: table-footer-group !important; }
      #tableContainer table tr { break-inside: avoid !important; page-break-inside: avoid !important; }
      .report-letterhead-block { break-inside: avoid !important; page-break-inside: avoid !important; }
      .signature-block-row { break-inside: avoid !important; page-break-inside: avoid !important; }
    }

    /* A4-safe print layout: fit columns to the printable page without scaling the whole report. */
    #tableContainer table,
    #tableContainer table.reports-data-table,
    .preview-report-content table {
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
      table-layout: auto !important;
    }
    #tableContainer table th,
    #tableContainer table td,
    .preview-report-content table th,
    .preview-report-content table td {
      min-width: 0 !important;
      max-width: none !important;
      font-size: var(--print-cell-font-size, 16px) !important;
      padding: var(--print-cell-padding, 4px 5px) !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
      word-break: normal !important;
    }
    #tableContainer table thead th,
    .preview-report-content table thead th {
      font-size: var(--print-header-font-size, 16px) !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
    }
    #tableContainer table td.num,
    #tableContainer table td.numeric-cell,
    #tableContainer table td.date-cell,
    #tableContainer table td.compact-cell,
    #tableContainer table td.ref-cell,
    #tableContainer table td.idx,
    .preview-report-content table td.num,
    .preview-report-content table td.numeric-cell,
    .preview-report-content table td.date-cell,
    .preview-report-content table td.compact-cell,
    .preview-report-content table td.ref-cell,
    .preview-report-content table td.idx {
      white-space: nowrap !important;
      overflow-wrap: normal !important;
      word-break: keep-all !important;
    }
    #tableContainer table.a4-dense-table td.num,
    #tableContainer table.a4-dense-table td.numeric-cell,
    #tableContainer table.a4-dense-table td.date-cell,
    #tableContainer table.a4-dense-table td.compact-cell,
    #tableContainer table.a4-dense-table td.ref-cell,
    #tableContainer table.a4-dense-table td.idx {
      white-space: normal !important;
      overflow-wrap: anywhere !important;
      word-break: break-word !important;
    }
    #tableContainer table th .pdf-cell-text,
    #tableContainer table td .pdf-cell-text {
      max-width: 100% !important;
      white-space: inherit !important;
      overflow-wrap: inherit !important;
      word-break: inherit !important;
    }
    @media print {
      html, body, .sheet-viewport, .sheet-paper, #tableContainer {
        min-width: 0 !important;
        max-width: 100% !important;
        overflow: visible !important;
      }
      .sheet-paper { width: 100% !important; }
      #tableContainer table,
      #tableContainer table.reports-data-table {
        width: 100% !important;
        table-layout: auto !important;
      }
      #tableContainer table tr { break-inside: avoid !important; page-break-inside: avoid !important; }
    }

      /* Shared content-measured Excel-like layout for every printed table. */
    ${excelLikePrintTablesCss}

    /* Central heading/data typography shared by every report tab. */
    #paperContainer .letterhead-title-ar,
    #paperContainer .letterhead-bismillah,
    #tableContainer .report-title,
    #tableContainer .doc-title-cell h1,
    #tableContainer .reports-print-heading h1 {
      font-family: ${reportHeadingFontStack} !important;
      font-weight: 900 !important;
      color: #000000 !important;
    }
    #tableContainer table thead th,
    #tableContainer table thead th .pdf-cell-text,
    .preview-report-content table thead th,
    .preview-report-content table thead th .pdf-cell-text {
      font-family: ${reportHeadingFontStack} !important;
      font-weight: 900 !important;
      font-size: var(--print-header-font-size, 16px) !important;
      font-style: var(--print-table-font-style, normal) !important;
      color: #000000 !important;
    }
    #tableContainer table tbody td,
    #tableContainer table tbody td .pdf-cell-text,
    .preview-report-content table tbody td,
    .preview-report-content table tbody td .pdf-cell-text {
      font-family: ${reportDataFontStack} !important;
      font-weight: 800 !important;
      font-size: var(--print-cell-font-size, 16px) !important;
      font-style: var(--print-table-font-style, normal) !important;
      color: #000000 !important;
      line-height: var(--print-cell-line-height, 1.4) !important;
      padding: var(--print-cell-padding, 4px 5px) !important;
      font-variant-numeric: tabular-nums !important;
      font-feature-settings: "tnum" 1 !important;
    }
    #tableContainer table tbody td.num,
    #tableContainer table tbody td.numeric-cell,
    #tableContainer table tbody td.amount-cell,
    #tableContainer table tbody td.financial-amount-cell,
    #tableContainer table tbody td.reports-numeric-cell,
    #tableContainer table tbody td.reports-no-wrap-cell,
    #tableContainer table tbody td.num .pdf-cell-text,
    #tableContainer table tbody td.numeric-cell .pdf-cell-text,
    #tableContainer table tbody td.amount-cell .pdf-cell-text,
    #tableContainer table tbody td.financial-amount-cell .pdf-cell-text,
    #tableContainer table tbody td.reports-numeric-cell .pdf-cell-text,
    #tableContainer table tbody td.reports-no-wrap-cell .pdf-cell-text,
    .preview-report-content table tbody td.num,
    .preview-report-content table tbody td.numeric-cell,
    .preview-report-content table tbody td.amount-cell,
    .preview-report-content table tbody td.financial-amount-cell,
    .preview-report-content table tbody td.reports-numeric-cell,
    .preview-report-content table tbody td.reports-no-wrap-cell {
      font-family: ${reportDataFontStack} !important;
      font-weight: 800 !important;
      font-size: var(--print-cell-font-size, 16px) !important;
      font-style: var(--print-table-font-style, normal) !important;
      font-variant-numeric: tabular-nums !important;
      font-feature-settings: "tnum" 1 !important;
    }
    #tableContainer .sig-title,
    .preview-report-content .sig-title {
      font-family: ${reportHeadingFontStack} !important;
      font-weight: 900 !important;
      color: #000000 !important;
    }
    #tableContainer .sig-name,
    .preview-report-content .sig-name {
      font-family: ${reportDataFontStack} !important;
      font-weight: 800 !important;
      font-size: var(--print-cell-font-size, 16px) !important;
      font-style: var(--print-table-font-style, normal) !important;
      color: #000000 !important;
    }
    #tableContainer table tbody tr.total-row > td,
    #tableContainer table tbody tr.total-row > td *,
    #tableContainer table tbody tr.report-grand-total-row > td,
    #tableContainer table tbody tr.report-grand-total-row > td *,
    #tableContainer table tbody tr.reports-trainee-total-row > td,
    #tableContainer table tbody tr.reports-trainee-total-row > td *,
    .preview-report-content table tbody tr.total-row > td,
    .preview-report-content table tbody tr.total-row > td *,
    .preview-report-content table tbody tr.report-grand-total-row > td,
    .preview-report-content table tbody tr.report-grand-total-row > td *,
    .preview-report-content table tbody tr.reports-trainee-total-row > td,
    .preview-report-content table tbody tr.reports-trainee-total-row > td * {
      color: #ffffff !important;
    }
    @media print {
      body { counter-reset: pageNumber; }
    }

#tableContainer caption.report-first-page-heading {
  caption-side: top !important; text-align: center !important;
  font-family: ${reportHeadingFontStack} !important; font-weight: 900 !important;
  color: #000000 !important; padding: 0 0 3mm !important;
}
#tableContainer caption.report-first-page-heading > div {
  border: 0 !important; background: transparent !important; padding: 1mm 0 !important;
}
/* Final pagination contract: natural document height, atomic rows, repeatable table heads. */
@media print {
  html, body, #paperContainer, .sheet-paper, .sheet-viewport,
  #tableContainer, .preview-report-content, .report-page-content {
    height: auto !important; min-height: 0 !important; max-height: none !important;
    overflow: visible !important; transform: none !important;
  }
  html, body { margin: 0 !important; padding: 0 !important; }
  .sheet-viewport { display: block !important; width: 100% !important; margin: 0 !important; padding: 0 !important; }
  #paperContainer, .sheet-paper {
    display: block !important; width: 100% !important; min-width: 0 !important;
    max-width: 100% !important; padding: 0 !important;
    margin: 0 !important; box-shadow: none !important; border-radius: 0 !important;
  }
  #tableContainer, .preview-report-content { width: 100% !important; max-width: 100% !important; }
  #paperContainer table thead th {
    font-family: ${reportHeadingFontStack} !important; color: #000000 !important; font-weight: 900 !important;
  }
  #paperContainer table tbody td {
    font-family: ${reportDataFontStack} !important; color: #000000 !important;
  }
  #paperContainer table td.font-mono {
    white-space: nowrap !important; overflow-wrap: normal !important; word-break: keep-all !important;
    font-variant-numeric: tabular-nums !important;
  }
  table { break-inside: auto !important; page-break-inside: auto !important; }
  thead { display: table-header-group !important; }
  tfoot { display: table-row-group !important; }
  tbody { display: table-row-group !important; }
  tr, tr.total-row, tr.report-grand-total-row, tr.signature-block-row, tr.signature-spacer-row {
    break-inside: avoid !important; page-break-inside: avoid !important;
  }
  /* A data row taller than the printable page must be allowed to flow across pages. */
  tr.pdf-oversized-row,
  tr.pdf-oversized-row > td,
  tr.pdf-oversized-row > th {
    break-inside: auto !important;
    page-break-inside: auto !important;
  }
  tr.pdf-oversized-row > td,
  tr.pdf-oversized-row > th,
  tr.pdf-oversized-row > td *,
  tr.pdf-oversized-row > th * {
    white-space: normal !important;
    overflow-wrap: anywhere !important;
    word-break: normal !important;
    font-size: 12px !important;
    line-height: 1.25 !important;
  }
  tr.pdf-oversized-row > td,
  tr.pdf-oversized-row > th {
    padding: 2px 3px !important;
  }
  .report-letterhead-block {
    break-inside: avoid !important; page-break-inside: avoid !important;
    break-after: avoid !important; page-break-after: avoid !important;
  }
  #paperContainer #tableContainer table.reports-custody-short-report { height:auto !important; min-height:0 !important; max-height:none !important; flex:none !important; }
  td.num, td.numeric-cell, td.date-cell, td.ref-cell, td.compact-cell, td.idx,
  td.reports-numeric-cell, td.reports-no-wrap-cell, th.numeric-cell, th.date-cell {
    white-space: nowrap !important; overflow-wrap: normal !important;
    word-break: keep-all !important; font-variant-numeric: tabular-nums !important;
  }
  td.desc-cell, td.description-cell, td.details-cell, td.name-cell, td.text-cell,
  td.reports-description-cell, td.reports-text-cell {
    white-space: normal !important; overflow-wrap: anywhere !important; word-break: normal !important;
  }
  #paperContainer #tableContainer table tr.total-row > td,
  #paperContainer #tableContainer table tr.total-row > th,
  #paperContainer #tableContainer table tr.report-grand-total-row > td,
  #paperContainer #tableContainer table tr.report-grand-total-row > th {
    background:#0871ce !important; background-color:#0871ce !important;
    color:#ffffff !important; font-weight:900 !important;
    -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important;
  }
  #paperContainer #tableContainer table tr.total-row > td *,
  #paperContainer #tableContainer table tr.total-row > th *,
  #paperContainer #tableContainer table tr.report-grand-total-row > td *,
  #paperContainer #tableContainer table tr.report-grand-total-row > th * { color:#ffffff !important; }
  .preview-toolbar { display: none !important; }
}

    /* Final table-class-specific financial ledger styles. */
    ${ledgerPrintIsolationCss}
/* Final word-wrap contract for every document rendered in the shared preview.
   Natural spaces remain the wrap points; unlike anywhere/break-all, this
   never splits ordinary words into individual characters. Imported cell styles
   are normalized before insertion, while numeric/date/reference cells retain nowrap. */
#paperContainer #tableContainer,
#paperContainer #tableContainer * {
  word-break: normal !important;
  overflow-wrap: normal !important;
  hyphens: none !important;
}
#paperContainer #tableContainer :is(p, li, dt, dd, blockquote, h1, h2, h3, h4, caption) {
  white-space: normal !important;
  word-break: normal !important;
  overflow-wrap: normal !important;
  hyphens: none !important;
}
#paperContainer table tbody > tr:not(.total-row):not(.report-grand-total-row):not(.reports-trainee-total-row):not(.installments-statement-row) > :is(td, th),
#paperContainer table tbody > tr:not(.total-row):not(.report-grand-total-row):not(.reports-trainee-total-row):not(.installments-statement-row) > :is(td, th) * {
  color: #000000 !important;
}

    /* Final report-specific rules must follow shared CSS even in scriptless Android printing. */
    ${safeFinalCss}

    /* Keep the preview toolbar and paper inside the browser viewport.
       The toolbar scrolls independently; the remaining viewport belongs to the page. */
    @media screen {
      html {
        width: 100% !important;
        height: 100% !important;
        min-width: 0 !important;
        overflow: hidden !important;
      }
      body {
        display: flex !important;
        flex-direction: column !important;
        width: 100% !important;
        height: 100vh !important;
        height: 100dvh !important;
        min-width: 0 !important;
        min-height: 0 !important;
        max-height: 100dvh !important;
        margin: 0 !important;
        overflow: hidden !important;
      }
      .preview-toolbar {
        position: relative !important;
        inset: auto !important;
        flex: 0 0 auto !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        box-sizing: border-box !important;
        overflow-x: auto !important;
        overflow-y: hidden !important;
        overscroll-behavior-x: contain;
        scrollbar-width: thin;
      }
      body.trainee-register-preview .preview-toolbar {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
      }
      .sheet-viewport {
        display: flex !important;
        flex: 1 1 0 !important;
        width: 100% !important;
        min-width: 0 !important;
        min-height: 0 !important;
        height: auto !important;
        max-height: none !important;
        margin: 0 !important;
        padding: 12px 8px 24px !important;
        justify-content: center !important;
        align-items: flex-start !important;
        overflow: auto !important;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
      }
      #paperContainer.sheet-paper {
        zoom: calc(var(--preview-fit-zoom, 1) * var(--single-page-fit-scale, 1));
        margin: 0 auto !important;
      }
    }

    /* Screen zoom is presentation-only; never changes physical print dimensions. */
    @media print {
      html, body {
        display: block !important;
        width: 100% !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .preview-toolbar { display: none !important; }
      .sheet-viewport {
        display: block !important;
        flex: none !important;
        width: 100% !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        padding: 0 !important;
        margin: 0 !important;
        overflow: visible !important;
      }
      #paperContainer.sheet-paper {
        zoom: 1 !important;
      }
      body.fit-single-page-mode .sheet-viewport {
        display: flex !important;
        position: static !important;
        justify-content: center !important;
        align-items: flex-start !important;
        overflow: visible !important;
      }
      body.fit-single-page-mode #paperContainer.sheet-paper {
        display: block !important;
        position: relative !important;
        flex: 0 0 auto !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        min-height: 0 !important;
        height: auto !important;
        max-height: none !important;
        margin: 0 auto !important;
        overflow: visible !important;
        transform: none !important;
        zoom: var(--single-page-fit-scale, 1) !important;
        box-shadow: none !important;
        border-radius: 0 !important;
      }
      body.fit-single-page-mode #tableContainer {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        height: auto !important;
        overflow: visible !important;
      }
    }

    /* Compact toolbar for Xiaomi / narrow Android screens. Each control stays
       inside the viewport; only the page area below the toolbar scrolls. */
    @media screen and (max-width: 640px) {
      .preview-toolbar {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr) !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        gap: 6px !important;
        padding: 7px !important;
        overflow: visible !important;
      }
      .toolbar-left {
        grid-column: 1 / -1 !important;
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        width: 100% !important;
        min-width: 0 !important;
        gap: 5px !important;
        padding: 6px !important;
      }
      .toolbar-title {
        grid-column: 1 / -1 !important;
        min-width: 0 !important;
        font-size: 12px !important;
        line-height: 1.3 !important;
      }
      .toolbar-control {
        min-width: 0 !important;
        gap: 3px !important;
        padding: 4px 5px !important;
        font-size: 10px !important;
      }
      .toolbar-control label {
        font-size: 10px !important;
        line-height: 1.15 !important;
      }
      .toolbar-control select,
      .toolbar-control input[type="date"] {
        width: 100% !important;
        min-width: 0 !important;
        min-height: 32px !important;
        padding: 3px 4px !important;
        font-size: 10px !important;
      }
      .toolbar-center {
        grid-column: 1 / -1 !important;
        display: grid !important;
        grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
        gap: 5px !important;
        min-width: 0 !important;
        padding: 6px !important;
      }
      .toolbar-center .toolbar-control {
        min-width: 0 !important;
      }
      .toolbar-center .btn-action {
        width: 100% !important;
        min-width: 0 !important;
        min-height: 34px !important;
        padding: 5px 3px !important;
        font-size: 10px !important;
      }
      .toolbar-right {
        grid-column: 1 / -1 !important;
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        gap: 5px !important;
        min-width: 0 !important;
        padding: 6px !important;
      }
      .toolbar-right > button {
        width: 100% !important;
        min-width: 0 !important;
        min-height: 35px !important;
        padding: 5px 3px !important;
        font-size: 10px !important;
        white-space: normal !important;
      }
      body.trainee-register-preview .preview-toolbar {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        grid-template-columns: minmax(0, 1fr) !important;
        gap: 6px !important;
        padding: 7px !important;
      }
      body.trainee-register-preview .toolbar-left {
        grid-column: 1 / -1 !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        width: 100% !important;
        min-width: 0 !important;
      }
      body.trainee-register-preview .toolbar-title {
        grid-column: 1 / -1 !important;
        font-size: 12px !important;
      }
      body.trainee-register-preview .toolbar-center {
        grid-column: 1 / -1 !important;
        display: grid !important;
        grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
        min-width: 0 !important;
      }
      body.trainee-register-preview .toolbar-center .toolbar-control {
        min-width: 0 !important;
      }
      body.trainee-register-preview .toolbar-right {
        grid-column: 1 / -1 !important;
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        min-width: 0 !important;
      }
    }
  </style>
</head>
<body class="${isTraineeRegisterPreview ? "trainee-register-preview" : ""}">
  <div class="preview-toolbar">
    <div class="toolbar-left">
      <span class="toolbar-title">🖨️ ${title}${reportDateLabel ? ` — ${reportDateLabel}` : ""}</span>

      <div class="toolbar-control">
        <label>الاتجاه:</label>
        <select id="selOrientation">
          <option value="landscape" ${defaultOrientation === "landscape" ? "selected" : ""}>أفقي (Landscape)</option>
          <option value="portrait" ${defaultOrientation === "portrait" ? "selected" : ""}>طولي (Portrait)</option>
        </select>
      </div>

      <div class="toolbar-control">
        <label>الحجم:</label>
        <select id="selPageSize">
          <option value="A4" ${paperSize === "A4" ? "selected" : ""}>A4</option>
          <option value="A3" ${paperSize === "A3" ? "selected" : ""}>A3</option>
          <option value="Letter" ${paperSize === "Letter" ? "selected" : ""}>Letter</option>
        </select>
      </div>

      <div class="toolbar-control">
        <label>الهامش:</label>
        <select id="selMargin">
          ${Array.from(new Set(["0mm", "2mm", "3mm", "6mm", "10mm", defaultMargin]))
            .map(
              (value) =>
                `<option value="${value}" ${defaultMargin === value ? "selected" : ""}>${value === "0mm" ? "بدون هامش" : value.replace("mm", " مم")}</option>`,
            )
            .join("")}
        </select>
      </div>

      <div class="toolbar-control">
        <label>تباعد الأسطر:</label>
        <select id="selLineSpacing" title="تحديد المسافة بين أسطر النص داخل خلايا الجدول">
          <option value="1">متقارب جداً (1.0)</option>
          <option value="1.2">ضيق (1.2)</option>
          <option value="1.35">متوسط (1.35)</option>
          <option value="1.4" selected>عادي (1.4)</option>
          <option value="1.45">مريح (1.45)</option>
          <option value="1.6">واسع (1.6)</option>
          <option value="1.8">واسع جداً (1.8)</option>
          <option value="2">مزدوج (2.0)</option>
        </select>
      </div>

      <div class="toolbar-control">
        <label>الملاءمة:</label>
        <select id="selScale">
          <option value="1">100% (تلقائي)</option>
          <option value="0.95">95%</option>
          <option value="0.9">90%</option>
          <option value="0.85">85%</option>
          <option value="0.8">80%</option>
          <option value="0.75">75%</option>
        </select>
      </div>

      <div class="toolbar-control">
        <label>حجم الخط:</label>
        <select id="selFontSize" title="حجم خط خلايا الجدول في المعاينة والطباعة">
          <option value="auto" ${defaultFontSize === "auto" ? "selected" : ""}>تلقائي</option>
          <option value="8" ${defaultFontSize === "8" ? "selected" : ""}>8 px</option>
          <option value="9" ${defaultFontSize === "9" ? "selected" : ""}>9 px</option>
          <option value="10" ${defaultFontSize === "10" ? "selected" : ""}>10 px</option>
          <option value="11" ${defaultFontSize === "11" ? "selected" : ""}>11 px</option>
          <option value="12" ${defaultFontSize === "12" ? "selected" : ""}>12 px</option>
          <option value="13" ${defaultFontSize === "13" ? "selected" : ""}>13 px</option>
          <option value="14" ${defaultFontSize === "14" ? "selected" : ""}>14 px</option>
        </select>
      </div>

      <div class="toolbar-control">
        <label>نمط الخط:</label>
        <select id="selFontStyle" title="عادي أو غامق أو غامق جداً أو مائل">
          <option value="normal">عادي</option>
          <option value="bold" selected>غامق</option>
          <option value="black">غامق جداً</option>
          <option value="italic">مائل</option>
        </select>
      </div>

      <div class="toolbar-control">
        <label>خط الرؤوس:</label>
        <select id="selHeaderFont" title="نوع الخط المستخدم في رؤوس الأعمدة">
          <option value="cairo" selected>Cairo</option>
          <option value="ibm">IBM Plex Arabic</option>
          <option value="mohammad">Mohammad Bold Art 1</option>
          <option value="mohanad">Mohanad Bold (Arabic)</option>
          <option value="alqabas">AlQabas Bold</option>
          <option value="noto">Noto Sans Arabic</option>
          <option value="tahoma">Tahoma</option>
          <option value="arial">Arial</option>
        </select>
      </div>

      <div class="toolbar-control">
        <label>خط الصفوف:</label>
        <select id="selDataFont" title="نوع الخط المستخدم في صفوف البيانات">
          <option value="ibm" selected>IBM Plex Arabic</option>
          <option value="cairo">Cairo</option>
          <option value="mohammad">Mohammad Bold Art 1</option>
          <option value="mohanad">Mohanad Bold (Arabic)</option>
          <option value="alqabas">AlQabas Bold</option>
          <option value="noto">Noto Sans Arabic</option>
          <option value="tahoma">Tahoma</option>
          <option value="arial">Arial</option>
        </select>
      </div>
    </div>

    <div class="toolbar-center">
      <div class="toolbar-control">
        <label>من:</label>
        <input type="date" id="dateFrom" />
      </div>
      <div class="toolbar-control">
        <label>إلى:</label>
        <input type="date" id="dateTo" />
      </div>
      <button type="button" class="btn-action btn-filter" id="btnFilter">
        🔍 تطبيق
      </button>
      <button type="button" class="btn-action btn-reset" id="btnResetFilter" title="إعادة تعيين الفترة">
        ↺
      </button>
    </div>

    <div class="toolbar-right">
      <button type="button" class="btn-action" id="btnPrint" disabled>
        🖨️ طباعة
      </button>

      <button type="button" class="btn-action btn-download" id="btnDownloadPdf" disabled>
        جارٍ تجهيز التقرير…
      </button>

      <button type="button" class="btn-close" id="btnClose">
        ✕
      </button>
    </div>
  </div>

  <div class="sheet-viewport">
    <div id="paperContainer" class="sheet-paper ${defaultOrientation}">
      ${hasEmbeddedLetterhead ? "" : reportLetterheadHtml()}
      <div id="tableContainer" class="preview-report-content report-page-content">
        ${tableHtml}
      </div>
    </div>
  </div>

  <script>
    (function() {
      const fitToContent = ${fitToContent ? "true" : "false"};
      const fitToSinglePage = ${fitToSinglePage ? "true" : "false"};
      const configuredBottomMarginMm = ${options.defaultBottomMarginMm !== undefined ? JSON.stringify(Math.max(0, options.defaultBottomMarginMm)) : "null"};
      if (fitToContent) document.body.classList.add('fit-content-mode');
      if (fitToSinglePage) document.body.classList.add('fit-single-page-mode');
      const shouldPreparePdfExport = ${options.preparePdfExport ? "true" : "false"};
      const selOrientation = document.getElementById('selOrientation');
      const selPageSize = document.getElementById('selPageSize');
      const selMargin = document.getElementById('selMargin');
      const selScale = document.getElementById('selScale');
      const selLineSpacing = document.getElementById('selLineSpacing');
      const selFontSize = document.getElementById('selFontSize');
      const selFontStyle = document.getElementById('selFontStyle');
      const selHeaderFont = document.getElementById('selHeaderFont');
      const selDataFont = document.getElementById('selDataFont');
      const paperContainer = document.getElementById('paperContainer');
      const tableContainer = document.getElementById('tableContainer');
      const sheetViewport = paperContainer.parentElement;
      const dynamicRule = document.getElementById('dynamic-page-rule');
      const pageNumberMarginRule = ${JSON.stringify(pageNumberMarginBoxCss)};
      const buildDynamicPageRule = function(pageSize, orientation, pageMargin, important) {
        const priority = important ? ' !important' : '';
        const requestedMargin = Number.parseFloat(pageMargin);
        const footerMargin = ${JSON.stringify(
          options.defaultBottomMarginMm !== undefined
            ? `${Math.max(0, options.defaultBottomMarginMm)}mm`
            : null,
        )} || (Math.max(6, Number.isFinite(requestedMargin) ? requestedMargin : 3) + 'mm');
        const pageMargins = pageMargin + ' ' + pageMargin + ' ' + footerMargin + ' ' + pageMargin;
        return '@page { size: ' + pageSize + ' ' + orientation + '; margin: ' + pageMargins + priority + '; ' + pageNumberMarginRule + ' }';
      };
      // Apply live controls after all report-specific CSS so no fixed !important rule can cancel them.
      const liveSettingsStyle = document.createElement('style');
      liveSettingsStyle.id = 'live-print-settings';
      function refreshLiveSettingsCss(pageSize, orientation, pageMargin, headingFontFamily, dataFontFamily, headingFontWeight, dataFontWeight, tableFontStyle) {
        // Last stylesheet wins over report-specific !important declarations.
        const pageRule = buildDynamicPageRule(pageSize, orientation, pageMargin, true);
        liveSettingsStyle.textContent = [
          pageRule,
          ':root { --print-page-margin: ' + pageMargin + '; --print-header-font-family: ' + headingFontFamily + '; --print-data-font-family: ' + dataFontFamily + '; --print-header-font-weight: ' + headingFontWeight + '; --print-data-font-weight: ' + dataFontWeight + '; --print-table-font-style: ' + tableFontStyle + '; }',
          '#paperContainer.sheet-paper { padding: ' + pageMargin + ' !important; margin: 0 auto !important; }',
          '#paperContainer #tableContainer table thead th { font-family: var(--print-header-font-family) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer #tableContainer table tbody td, #paperContainer #tableContainer table tfoot td { font-family: var(--print-data-font-family) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; }',




          '#paperContainer #tableContainer table.fa-preview-table thead th, #paperContainer #tableContainer table.minutes-table th { font-family: var(--print-header-font-family) !important; font-size: var(--print-header-font-size, 14px) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer #tableContainer table.fa-preview-table tbody td, #paperContainer #tableContainer table.fa-preview-table tfoot td, #paperContainer #tableContainer table.fa-preview-table tfoot th, #paperContainer #tableContainer table.minutes-table td { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 14px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer #tableContainer table th, #paperContainer #tableContainer table td { font-size: var(--print-cell-font-size, 14px) !important; line-height: var(--print-cell-line-height, 1.4) !important; padding: var(--print-cell-padding, 4px 5px) !important; }',
          '#paperContainer #tableContainer table thead th { font-size: var(--print-header-font-size, 14px) !important; padding: var(--print-header-padding, var(--print-cell-padding, 4px 5px)) !important; }',
          /* Trainee account statement: live toolbar typography for all content. */
          '#paperContainer #tableContainer .page-frame, #paperContainer #tableContainer .page-frame :not(.statement-title):not(.info-lbl):not(.info-val) { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 16px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer #tableContainer .page-frame .statement-title, #paperContainer #tableContainer .page-frame .statement-title * { font-family: var(--print-header-font-family) !important; font-size: calc(var(--print-header-font-size, 16px) * 1.25) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer #tableContainer .page-frame .info-lbl, #paperContainer #tableContainer .page-frame .info-lbl * { font-family: var(--print-header-font-family) !important; font-size: var(--print-header-font-size, 16px) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer #tableContainer .page-frame .info-val, #paperContainer #tableContainer .page-frame .info-val * { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 16px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer #tableContainer .page-frame .foot, #paperContainer #tableContainer .page-frame .foot * { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 16px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',

          // The trainee register must use the same live toolbar variables as every other table.
          // Its orientation-specific values are calculated in updatePageSettings and stored on the table.
          '#paperContainer #tableContainer table.trainee-data-print-table th, #paperContainer #tableContainer table.trainee-data-print-table td { font-size: var(--trainee-cell-font-size, var(--print-cell-font-size, 14px)) !important; line-height: var(--print-cell-line-height, 1.4) !important; padding: var(--trainee-cell-padding, var(--print-cell-padding, 4px 5px)) !important; }',
          '#paperContainer #tableContainer table.trainee-data-print-table thead th { font-size: var(--trainee-header-font-size, var(--print-header-font-size, 14px)) !important; padding: var(--trainee-header-padding, var(--print-header-padding, var(--print-cell-padding, 4px 5px))) !important; }',
          '@media print { #paperContainer #tableContainer table.trainee-data-print-table { width:100% !important; max-width:100% !important; table-layout:fixed !important; } #paperContainer #tableContainer table.trainee-data-print-table th, #paperContainer #tableContainer table.trainee-data-print-table td { font-size:var(--trainee-cell-font-size,var(--print-cell-font-size,14px)) !important; padding:var(--trainee-cell-padding,var(--print-cell-padding,4px 5px)) !important; line-height:var(--print-cell-line-height,1.4) !important; } #paperContainer #tableContainer table.trainee-data-print-table thead th { font-size:var(--trainee-header-font-size,var(--print-header-font-size,14px)) !important; padding:var(--trainee-header-padding,var(--print-header-padding,var(--print-cell-padding,4px 5px))) !important; } }',
          '#paperContainer #tableContainer table thead th *, #paperContainer #tableContainer table thead th .pdf-cell-text { font-family: var(--print-header-font-family) !important; font-size: inherit !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; line-height: inherit !important; }',
          '#paperContainer #tableContainer table tbody td *, #paperContainer #tableContainer table tfoot td * { font-family: var(--print-data-font-family) !important; font-size: inherit !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: inherit !important; }',
          '#paperContainer #tableContainer table.trainee-data-print-table { width:100% !important; min-width:0 !important; max-width:100% !important; table-layout:fixed !important; border-collapse:collapse !important; box-sizing:border-box !important; }',
          '#paperContainer #tableContainer table.trainee-data-print-table :is(th,td) { box-sizing:border-box !important; min-width:0 !important; max-width:100% !important; height:auto !important; text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important; hyphens:none !important; overflow:hidden !important; text-overflow:clip !important; }',
          '#paperContainer #tableContainer table.trainee-data-print-table :is(th,td) > *, #paperContainer #tableContainer table.trainee-data-print-table :is(th,td) :is(span,b,strong,small,div,p) { box-sizing:border-box !important; min-width:0 !important; max-width:100% !important; white-space:inherit !important; overflow-wrap:inherit !important; word-break:inherit !important; hyphens:none !important; }',
          '#paperContainer #tableContainer table.trainee-data-print-table tbody td:is(.trainee-col-serial,.excel-numeric-cell,.excel-date-cell,.amount), #paperContainer #tableContainer table.trainee-data-print-table tbody td:is(.trainee-col-serial,.excel-numeric-cell,.excel-date-cell,.amount) * { white-space:nowrap !important; overflow-wrap:normal !important; word-break:keep-all !important; direction:ltr !important; font-variant-numeric:tabular-nums !important; }',
          '#paperContainer #tableContainer table.trainee-data-print-table :is(.total-label,.empty-result-cell) { direction:rtl !important; white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important; }',
          // Explicit memo rules come after generic table rules so the selected print controls
          // affect both memo variants consistently instead of being reset by table defaults.
          '#paperContainer #tableContainer .withdrawal-sheet { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 9px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: clamp(1.15, var(--print-cell-line-height, 1.2), 1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet :is(.memo-meta, .memo-recipient, .memo-greeting, .memo-intro, .memo-details > div, .memo-details span, .memo-paid-note, .memo-legal p, .memo-legal li, .recommendation > p, .interruption-actions li, .memo-closing, .memo-signatures) { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 9px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: clamp(1.15, var(--print-cell-line-height, 1.2), 1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-greeting { font-family:"Cairo","Al Qabas","AlQabas",Tahoma,Arial,sans-serif !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet :is(.memo-title, .memo-section h3, .memo-details b, .memo-signatures b) { font-family: var(--print-header-font-family) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-title { font-size: calc(var(--print-header-font-size, 8px) * 1.25) !important; line-height: 1.18 !important; padding: 1mm 1.5mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-section h3 { font-size: calc(var(--print-header-font-size, 8px) * 1.05) !important; line-height: 1.2 !important; padding: 0.9mm 1.3mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-details b { font-size: calc(var(--print-header-font-size, 8px) * .96) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table { border-collapse: separate !important; border-spacing: 0 !important; border: 1.4px solid #294b68 !important; border-radius: 1.2mm !important; overflow: hidden !important; table-layout: fixed !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table th { font-family: var(--print-header-font-family) !important; font-size: clamp(7.2px,calc(var(--print-header-font-size,9px)*0.86),10px) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; line-height: 1.2 !important; padding: var(--print-header-padding, 1.1mm 1mm) !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: clip !important; border:0 !important; border-left:1px solid #c5d3df !important; border-bottom:2px solid #c69b45 !important; background:#173b59 !important; color:#fff !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table td { font-family: var(--print-data-font-family) !important; font-size: clamp(7px,calc(var(--print-cell-font-size,9px)*0.88),10px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: 1.2 !important; padding: clamp(0.55mm,var(--print-cell-padding,0.8mm),1.2mm) !important; white-space: nowrap !important; overflow: hidden !important; overflow-wrap: normal !important; word-break: normal !important; text-overflow: clip !important; border:0 !important; border-left:1px solid #c5d3df !important; border-bottom:1px solid #c5d3df !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table th:nth-child(1),#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table td:nth-child(1) { width:32% !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table th:nth-child(2),#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table td:nth-child(2) { width:48% !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table th:nth-child(3),#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table td:nth-child(3) { width:20% !important; direction:ltr !important; font-variant-numeric:tabular-nums !important; border-left:0 !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table tbody tr:nth-child(odd) td { background:#fff !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table tbody tr:nth-child(even) td { background:#f2f6fa !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table tbody td:first-child { background:#edf3f8 !important; color:#173b59 !important; font-weight:900 !important; border-right:3px solid #8aa6bd !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table tbody td:nth-child(2) { color:#263746 !important; text-align:right !important; padding-right:1.5mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table tbody td:last-child { background:#f0f6f8 !important; color:#17324d !important; font-weight:900 !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table .negative-amount { color:#b42318 !important; font-weight:900 !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table :is(.memo-total-row,.interruption-total-row) td { background:#dceaf2 !important; color:#123a57 !important; font-weight:900 !important; border-top:1.5px solid #52758f !important; border-bottom:1px solid #52758f !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-financial-table :is(.memo-total-row,.interruption-total-row) td:last-child { background:#c8dfeb !important; color:#102f47 !important; font-size:clamp(7.2px,calc(var(--print-cell-font-size,9px)*0.92),10.2px) !important; }',
          // The abrupt-interruption memo has a dense financial table. Its previous
          // shared rule reduced 8px text to ~7px, forced one-line cells and clipped
          // long descriptions. Override those rules after the generic memo styles.
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table { width:100% !important; table-layout:fixed !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table th { font-size:calc(var(--print-header-font-size,8px) + 2px) !important; text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow:visible !important; overflow-wrap: anywhere !important; word-break:normal !important; line-height:1.25 !important; padding:1.2mm 1mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table td { font-size:calc(var(--print-cell-font-size,8px) + 2px) !important; text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow:visible !important; overflow-wrap: anywhere !important; word-break:normal !important; text-overflow:clip !important; line-height:1.3 !important; padding:1.2mm 1mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table td:nth-child(2) { text-align:center !important; padding-right:1mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table :is(th,td) * { text-align:center !important; }',

          // Final memo typography contract: apply the toolbar's live font family,
          // size, weight/style and line spacing to every memo section after all
          // legacy/report-specific declarations. Keep a clear heading hierarchy.
          '#paperContainer #tableContainer .withdrawal-sheet, #paperContainer #tableContainer .withdrawal-sheet * { font-family:var(--print-data-font-family) !important; font-size:var(--print-cell-font-size,9px) !important; font-weight:var(--print-data-font-weight,800) !important; font-style:var(--print-table-font-style,normal) !important; line-height:var(--print-cell-line-height,1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet :is(h1,h2,h3,h4,.memo-title,.memo-section h3,.memo-details b,.interruption-details b,.memo-financial-table th,.interruption-financial-table th,.memo-signatures b) { font-family:var(--print-header-font-family) !important; font-size:var(--print-header-font-size,9px) !important; font-weight:var(--print-header-font-weight,900) !important; font-style:var(--print-table-font-style,normal) !important; line-height:var(--print-cell-line-height,1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-title { font-size:calc(var(--print-header-font-size,9px) * 1.25) !important; line-height:var(--print-cell-line-height,1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-section h3 { font-size:calc(var(--print-header-font-size,9px) * 1.05) !important; line-height:1.2 !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet :is(.memo-financial-table,.interruption-financial-table) th { font-family:var(--print-header-font-family) !important; font-size:var(--print-header-font-size,9px) !important; font-weight:var(--print-header-font-weight,900) !important; font-style:var(--print-table-font-style,normal) !important; line-height:var(--print-cell-line-height,1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet :is(.memo-financial-table,.interruption-financial-table) td { font-family:var(--print-data-font-family) !important; font-size:var(--print-cell-font-size,9px) !important; font-weight:var(--print-data-font-weight,800) !important; font-style:var(--print-table-font-style,normal) !important; line-height:var(--print-cell-line-height,1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-greeting { font-family:var(--print-data-font-family) !important; font-size:var(--print-cell-font-size,9px) !important; font-weight:var(--print-data-font-weight,800) !important; font-style:var(--print-table-font-style,normal) !important; line-height:var(--print-cell-line-height,1.4) !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet .memo-signatures :is(span,p) { font-family:var(--print-data-font-family) !important; font-size:var(--print-cell-font-size,9px) !important; font-weight:var(--print-data-font-weight,800) !important; font-style:var(--print-table-font-style,normal) !important; line-height:var(--print-cell-line-height,1.4) !important; }',
          // Final scoped layout contract for the interruption memo: exactly three label/value pairs per row.
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table { display:table !important; width:100% !important; max-width:100% !important; table-layout:fixed !important; border-collapse:collapse !important; direction:rtl !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table col.interruption-label-column { width:14% !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table col.interruption-value-column { width:19.333333% !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table tbody th { width:14% !important; font-family:var(--print-header-font-family) !important; font-size:var(--print-header-font-size,9px) !important; font-weight:var(--print-header-font-weight,900) !important; font-style:var(--print-table-font-style,normal) !important; text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow-wrap: anywhere !important; word-break:normal !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-details-table tbody td { width:19.333333% !important; font-family:var(--print-data-font-family) !important; font-size:var(--print-cell-font-size,9px) !important; font-weight:var(--print-data-font-weight,800) !important; font-style:var(--print-table-font-style,normal) !important; text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow-wrap: anywhere !important; word-break:normal !important; }',
          // The live toolbar stylesheet previously reset section headings to 1.05x and a pale background.
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .memo-section h3 { margin:0 0 1mm !important; padding:1.5mm 2mm !important; border:1px solid #17324d !important; border-right:4px solid #c69b45 !important; border-radius:1mm !important; background:#173b59 !important; color:#fff !important; font-family:var(--print-header-font-family) !important; font-size:calc(var(--print-header-font-size,9px) * 1.2) !important; font-weight:var(--print-header-font-weight,900) !important; font-style:var(--print-table-font-style,normal) !important; line-height:1.25 !important; text-align:right !important; }',
          // Use a three-track grid for the letterhead so the English department names stay on one line.
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .report-letterhead-frame { display:grid !important; grid-template-columns:minmax(0,1fr) minmax(25%,28%) minmax(0,1fr) !important; gap:1.5mm !important; align-items:center !important; direction:rtl !important; padding:2.2mm 3mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .report-letterhead-side { min-width:0 !important; width:auto !important; flex:none !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .report-letterhead-center { min-width:0 !important; width:auto !important; flex:none !important; padding:0 !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .letterhead-title-ar, #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .letterhead-title-en, #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .letterhead-bismillah { font-family:var(--print-header-font-family) !important; font-size:clamp(9px,var(--print-header-font-size,9px),11px) !important; font-weight:var(--print-header-font-weight,900) !important; line-height:1.2 !important; white-space:nowrap !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet :is(.letterhead-sub-ar,.letterhead-branch-ar,.letterhead-sub-en,.letterhead-branch-en) { font-family:var(--print-data-font-family) !important; font-size:clamp(8px,calc(var(--print-cell-font-size,9px)*.9),9.5px) !important; font-weight:var(--print-data-font-weight,800) !important; line-height:1.2 !important; white-space:nowrap !important; overflow-wrap:normal !important; word-break:normal !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .report-letterhead-left { direction:ltr !important; text-align:left !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .report-letterhead-right { direction:rtl !important; text-align:right !important; }',
          // Improve reading rhythm without forcing the one-page memo beyond its printable area.
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .memo-legal li, #paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .interruption-actions li { margin:.7mm 0 !important; padding:.8mm 1.2mm !important; line-height:clamp(1.2,var(--print-cell-line-height,1.35),1.45) !important; text-align:justify !important; break-inside:avoid !important; page-break-inside:avoid !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .memo-signatures { grid-template-columns:repeat(3,minmax(0,1fr)) !important; align-items:stretch !important; gap:2mm !important; }',
          '#paperContainer #tableContainer .withdrawal-sheet.abrupt-interruption-sheet .memo-signatures > div { min-width:0 !important; overflow-wrap: anywhere !important; line-height:1.25 !important; }',

          '#paperContainer #tableContainer .withdrawal-sheet .memo-signatures b { font-family: var(--print-header-font-family) !important; font-size: calc(var(--print-header-font-size, 8px) * .98) !important; font-weight: var(--print-header-font-weight, 900) !important; }',
          '#paperContainer #tableContainer .reports-print-heading, #paperContainer #tableContainer .reports-print-heading * { font-family: var(--print-header-font-family) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer #tableContainer .reports-trainee-fee-cards span, #paperContainer #tableContainer .reports-trainee-fee-cards strong { font-family: var(--print-data-font-family) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer #tableContainer .reports-trainee-fee-cards span { font-size: calc(var(--print-cell-font-size, 16px) * 0.8125) !important; }',
          '#paperContainer #tableContainer .reports-trainee-fee-cards strong { font-size: calc(var(--print-cell-font-size, 16px) * 1.0625) !important; }',
          '#paperContainer #tableContainer :is(table.fa-preview-table, table.minutes-table, table.revenue-main-table, table.reports-data-table, table.reports-fee-status-table, table.expenses-fit-table) *, #paperContainer #tableContainer :is(.revenue-report-heading, .reports-print-heading, .reports-trainee-fee-cards, .fa-report-heading, .fa-official-minutes, .minutes-header, .expenses-print-title, #expenses-report) * { color: #000000 !important; }',
          '#paperContainer .authorization-sheet { min-height: var(--print-page-content-height, 281mm) !important; font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 14px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer .authorization-sheet .authorization, #paperContainer .authorization-sheet .authorization :is(.date-line, .identity, .declaration, .authorization-text, .exam-choice, .amount-line, .trainee-signature, .financial-approval) { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 14px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer .authorization-sheet .authorization h1 { font-family: var(--print-header-font-family) !important; font-size: calc(var(--print-header-font-size, 14px) * 1.35) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; line-height: var(--print-cell-line-height, 1.4) !important; }',
          '#paperContainer .authorization-sheet .authorization :is(.date-line b, .identity b, .financial-approval b) { font-family: var(--print-header-font-family) !important; font-size: var(--print-header-font-size, 14px) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer .authorization-sheet .exam-check { font-family: var(--print-data-font-family) !important; font-size: calc(var(--print-cell-font-size, 14px) * 1.4) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer .authorization-sheet .identity, #paperContainer .authorization-sheet .exam-section, #paperContainer .authorization-sheet .amount-line, #paperContainer .authorization-sheet .trainee-signature, #paperContainer .authorization-sheet .financial-approval > div { padding: var(--print-form-padding, 8px) !important; }',
          '#paperContainer .authorization-sheet .identity { gap: var(--print-form-row-gap, 3px) var(--print-form-column-gap, 10px) !important; }',
          '#paperContainer .authorization-sheet .exam-grid { gap: var(--print-form-row-gap, 3px) var(--print-form-column-gap, 10px) !important; }',
          '#paperContainer .authorization-sheet .exam-choice { padding: var(--print-form-gap, 4px) var(--print-form-padding, 8px) !important; }',
          '#paperContainer .authorization-sheet :is(.letterhead-title-ar, .letterhead-title-en, .letterhead-bismillah) { font-family: var(--print-header-font-family) !important; font-size: var(--print-header-font-size, 14px) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '#paperContainer .authorization-sheet :is(.letterhead-sub-ar, .letterhead-branch-ar, .letterhead-sub-en, .letterhead-branch-en) { font-family: var(--print-data-font-family) !important; font-size: var(--print-cell-font-size, 14px) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '@media print {',
          '  html, body { margin: 0 !important; padding: 0 !important; }',
          '  .sheet-viewport { margin: 0 !important; padding: 0 !important; }',
          '  #paperContainer.sheet-paper { width: 100% !important; padding: 0 !important; margin: 0 auto !important; }',
          '  #paperContainer #tableContainer { width: 100% !important; margin: 0 !important; padding: 0 !important; }',
          '  #paperContainer #tableContainer table thead th { font-family: var(--print-header-font-family) !important; font-weight: var(--print-header-font-weight, 900) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '  #paperContainer #tableContainer table tbody td, #paperContainer #tableContainer table tfoot td { font-family: var(--print-data-font-family) !important; font-weight: var(--print-data-font-weight, 800) !important; font-style: var(--print-table-font-style, normal) !important; }',
          '  #paperContainer #tableContainer table th, #paperContainer #tableContainer table td { font-size: var(--print-cell-font-size, 14px) !important; line-height: var(--print-cell-line-height, 1.4) !important; padding: var(--print-cell-padding, 4px 5px) !important; }',
          '  #paperContainer #tableContainer table thead th { font-size: var(--print-header-font-size, 14px) !important; padding: var(--print-header-padding, var(--print-cell-padding, 4px 5px)) !important; }',
          '}',



          '#paperContainer .authorization-sheet .authorization h1 { font-size: 21px !important; line-height: 1.5 !important; color: #17324d !important; border-top: 3px double #17324d !important; border-bottom: 3px double #17324d !important; }',
          '#paperContainer .authorization-sheet .financial-approval-note { font-size: 17px !important; line-height: 1.5 !important; color: #fff !important; background: #17324d !important; border-top-color: #17324d !important; border-bottom-color: #17324d !important; }',
          '#paperContainer .authorization-sheet .financial-approval-statement { color: #17324d !important; background: #f1f6fa !important; }',
          ${JSON.stringify(safeFinalCss)},
        ].join('\\n');
        document.head.appendChild(liveSettingsStyle);
      }
      const btnPrint = document.getElementById('btnPrint');
      const btnDownloadPdf = document.getElementById('btnDownloadPdf');
      const btnClose = document.getElementById('btnClose');
      const dateFrom = document.getElementById('dateFrom');
      const dateTo = document.getElementById('dateTo');
      const btnFilter = document.getElementById('btnFilter');
      const btnResetFilter = document.getElementById('btnResetFilter');
      const subTitleEl = document.querySelector('.sub');
      const originalSubText = subTitleEl ? subTitleEl.textContent : '';

      let printInProgress = false;
      let assetsReady = false;
      let preparationInProgress = false;

      function toLatinDigits(str) {
        if (!str) return '';
        const arabic = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
        return String(str).replace(/[٠-٩]/g, function(d) {
          return arabic.indexOf(d);
        });
      }

      function parseRowDate(raw) {
        if (!raw) return null;
        const text = toLatinDigits(raw.trim());
        
        let m = text.match(/(\\d{4})[-\\/](\\d{1,2})[-\\/](\\d{1,2})/);
        if (m) {
          return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        }

        m = text.match(/(\\d{1,2})[-\\/](\\d{1,2})[-\\/](\\d{4})/);
        if (m) {
          return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        }

        const d = new Date(text);
        return isNaN(d.getTime()) ? null : d;
      }

      function findDateColumnIndex(table) {
        const ths = Array.from(table.querySelectorAll('thead th'));
        const exactPatterns = [
          /^التاريخ$/,
          /^تاريخ$/,
          /^date$/i
        ];
        for (let idx = 0; idx < ths.length; idx++) {
          const raw = ths[idx].textContent || '';
          const clean = raw.replace(/[\\u200f\\u200e\\u202a-\\u202e]/g, '').trim();
          if (exactPatterns.some(function(p) { return p.test(clean); })) {
            return idx;
          }
        }
        for (let idx = 0; idx < ths.length; idx++) {
          const clean = (ths[idx].textContent || '').replace(/\\s+/g, ' ').trim();
          if (/التاريخ|تاريخ|date/i.test(clean)) {
            return idx;
          }
        }
        const firstBodyRow = table.querySelector('tbody tr:not(.total-row)');
        if (firstBodyRow) {
          for (let idx = 0; idx < firstBodyRow.cells.length; idx++) {
            const cellText = (firstBodyRow.cells[idx].textContent || '').trim();
            if (parseRowDate(cellText)) {
              return idx;
            }
          }
        }
        return -1;
      }

      function readCellDate(cell) {
        if (!cell) return null;
        const dataAttr = cell.getAttribute('data-date') || cell.getAttribute('datetime');
        if (dataAttr) {
          const d = parseRowDate(dataAttr);
          if (d) return d;
        }
        const textEl = cell.querySelector('.pdf-cell-text') || cell;
        return parseRowDate((textEl.textContent || '').trim());
      }

      function formatNum(num) {
        return Number(num).toLocaleString('en-US');
      }

      function applyDateFilter() {
        const fromStr = dateFrom.value;
        const toStr = dateTo.value;
        const fromVal = fromStr ? new Date(fromStr + 'T00:00:00') : null;
        const toVal = toStr ? new Date(toStr + 'T23:59:59') : null;

        const table = document.querySelector('.sheet-paper table');
        if (!table) return;

        const dateColIdx = findDateColumnIndex(table);

        const numericColIndices = [];
        const totalRow = table.querySelector('.total-row');
        if (totalRow) {
          Array.from(totalRow.cells).forEach(function(cell, idx) {
            if (cell.classList.contains('numeric-cell') || cell.classList.contains('num')) {
              if (idx > 0) numericColIndices.push(idx);
            }
          });
        }

        const colTotals = {};
        numericColIndices.forEach(function(idx) { colTotals[idx] = 0; });

        const rows = Array.from(table.querySelectorAll('tbody tr')).filter(function(r) {
          return !r.classList.contains('total-row');
        });
        
        let visibleCount = 0;

        rows.forEach(function(row) {
          let rowDate = null;
          if (dateColIdx >= 0 && row.cells[dateColIdx]) {
            rowDate = readCellDate(row.cells[dateColIdx]);
          }

          let show = true;
          if (fromVal || toVal) {
            if (rowDate) {
              if (fromVal && rowDate < fromVal) show = false;
              if (toVal && rowDate > toVal) show = false;
            } else {
              show = false;
            }
          }

          row.style.display = show ? '' : 'none';
          if (show) {
            visibleCount++;
            if (row.cells[0]) {
              const idxSpan = row.cells[0].querySelector('.pdf-cell-text') || row.cells[0];
              idxSpan.textContent = visibleCount;
            }

            numericColIndices.forEach(function(colIdx) {
              if (row.cells[colIdx]) {
                const rawVal = toLatinDigits(row.cells[colIdx].textContent).replace(/[^0-9.-]/g, '');
                const num = parseFloat(rawVal) || 0;
                colTotals[colIdx] += num;
              }
            });
          }
        });

        if (totalRow) {
          numericColIndices.forEach(function(colIdx) {
            if (totalRow.cells[colIdx]) {
              const span = totalRow.cells[colIdx].querySelector('.pdf-cell-text') || totalRow.cells[colIdx];
              span.textContent = formatNum(colTotals[colIdx]);
            }
          });
        }

        if (subTitleEl) {
          if (fromVal || toVal) {
            const rangeStr = (fromVal ? 'من ' + fromStr : '') + (toVal ? ' إلى ' + toStr : '');
            subTitleEl.textContent = originalSubText + ' • الفترة المحددة: ' + rangeStr + ' (السجلات: ' + visibleCount + ')';
          } else {
            subTitleEl.textContent = originalSubText;
          }
        }

        // Visible row changes alter the intrinsic table width; fit again after filtering.
        updatePageSettings();
      }

      btnFilter.addEventListener('click', applyDateFilter);
      btnResetFilter.addEventListener('click', function() {
        dateFrom.value = '';
        dateTo.value = '';
        applyDateFilter();
      });

      function markOversizedRowsForPrint() {
        var pageHeights = selPageSize.value === 'A3'
          ? { portrait: 420, landscape: 297 }
          : selPageSize.value === 'Letter'
            ? { portrait: 279.4, landscape: 215.9 }
            : { portrait: 297, landscape: 210 };
        var pageHeightMm = pageHeights[selOrientation.value] || 297;
        var topMarginMm = Math.max(0, parseFloat(selMargin.value) || 0);
        var bottomMarginMm = configuredBottomMarginMm === null
          ? Math.max(6, topMarginMm)
          : configuredBottomMarginMm;
        var printableHeightPx = Math.max(240, (pageHeightMm - topMarginMm - bottomMarginMm) * 96 / 25.4);
        var oversizedThresholdPx = printableHeightPx * 0.9;
        tableContainer.querySelectorAll('table tbody tr').forEach(function(row) {
          var protectedRow = row.matches('.total-row, .report-grand-total-row, .reports-trainee-total-row, .signature-block-row, .signature-spacer-row');
          var isOversized = !protectedRow && row.getBoundingClientRect().height > oversizedThresholdPx;
          row.classList.toggle('pdf-oversized-row', isOversized);
        });
      }

      function ensureMultiPagePrintLayout() {
        if (document.getElementById('multi-page-print-layout')) return;
        var style = document.createElement('style');
        style.id = 'multi-page-print-layout';
        style.textContent = [
          '@media print {',
          'html, body { height:auto!important; min-height:0!important; overflow:visible!important; }',
          '.sheet-viewport, #tableContainer, .preview-report-content { display:block!important; position:static!important; width:100%!important; min-width:0!important; max-width:100%!important; height:auto!important; min-height:0!important; max-height:none!important; margin:0!important; overflow:visible!important; transform:none!important; box-shadow:none!important; }',
          '.sheet-paper, #paperContainer { display:block!important; position:static!important; width:100%!important; min-width:0!important; max-width:100%!important; height:auto!important; min-height:0!important; max-height:none!important; margin:0 auto!important; padding:0 !important; overflow:visible!important; transform:none!important; box-shadow:none!important; }',
          'table, table.reports-data-table { display:table!important; width:100%!important; min-width:0!important; max-width:100%!important; height:auto!important; border-collapse:collapse!important; break-inside:auto!important; page-break-inside:auto!important; }',
          'thead { display:table-header-group!important; }',
          'tfoot { display:table-row-group!important; }',
          'tbody { display:table-row-group!important; }',
          'tr { break-inside:avoid-page!important; page-break-inside:avoid!important; }',
          '.preview-toolbar { display:none!important; }',
          'caption, .reports-print-heading, .report-letterhead-block { break-inside:avoid!important; break-after:avoid!important; }',
          '.report-print-tail { break-inside:avoid!important; page-break-inside:avoid!important; }',
          'tr.total-row, tr.report-grand-total-row, tr.signature-spacer-row { break-after:avoid!important; }',
          '}'
        ].join('\\n');
        document.head.appendChild(style);
      }

      function groupReportTails() {
        // Rebuild after changing paper/font settings; never group more than one page.
        tableContainer.querySelectorAll('tbody.report-print-tail').forEach(function(tail) {
          var previous = tail.previousElementSibling;
          if (!previous || previous.tagName !== 'TBODY') return;
          while (tail.firstChild) previous.appendChild(tail.firstChild);
          tail.remove();
        });
        var paper = selPageSize.value;
        var heights = paper === 'A3' ? [420, 297] : paper === 'Letter' ? [279.4, 215.9] : [297, 210];
        var pageHeight = heights[selOrientation.value === 'portrait' ? 0 : 1];
        var available = (pageHeight - 2 * (parseFloat(selMargin.value) || 0) - 6) * 96 / 25.4;
        tableContainer.querySelectorAll('table').forEach(function(table) {
          Array.from(table.tBodies).forEach(function(body) {
            var rows = Array.from(body.rows);
            var totalIndex = rows.findIndex(function(row) { return row.matches('.total-row, .report-grand-total-row'); });
            if (totalIndex < 0 || totalIndex < rows.length - 8) return;
            var start = Math.max(0, totalIndex - 1);
            var tailRows = rows.slice(start);
            var height = tailRows.reduce(function(sum, row) { return sum + row.getBoundingClientRect().height; }, 0);
            if (height > available * 0.45) return;
            var tail = document.createElement('tbody');
            tail.className = 'report-print-tail';
            body.after(tail);
            tailRows.forEach(function(row) { tail.appendChild(row); });
          });
        });
      }

      // IMPORTANT: call window.print() synchronously in the original click handler.
      // Awaiting fonts/images or requestAnimationFrame first can consume transient user
      // activation and cause Chrome/Android to silently ignore the print request.
      function releasePrintLock() {
        printInProgress = false;
      }

      // Some browsers fire afterprint only after the dialog closes; Android Chrome
      // may return from print() immediately. Support both paths without leaving the
      // toolbar permanently locked after a cancelled or failed print attempt.
      window.addEventListener('afterprint', releasePrintLock);

      function printOnce() {
        if (printInProgress) return false;
        if (!assetsReady) {
          prepareReportAssets(false);
          return false;
        }
        if (typeof window.print !== 'function') {
          alert('ميزة الطباعة غير متاحة في هذا المتصفح. افتح المعاينة باستخدام Chrome ثم أعد المحاولة.');
          return false;
        }

        printInProgress = true;
        let printStarted = false;
        try {
          ensureMultiPagePrintLayout();
          // Re-append live settings after helper styles immediately before printing.
          updatePageSettings();
          updateSinglePageFitScale();
          if (!fitToSinglePage) {
            markOversizedRowsForPrint();
            groupReportTails();
          }
          window.focus();
          // Keep this call synchronous in the actual toolbar click handler.
          window.print();
          printStarted = true;
          return true;
        } catch (error) {
          console.error('[Print] Browser print invocation failed:', error);
          alert('تعذّر تشغيل الطباعة. تحقق من خدمة الطباعة في المتصفح ثم أعد المحاولة.');
          return false;
        } finally {
          // Desktop browsers usually wait for the print dialog to close, while
          // Android may return immediately. The fallback guarantees retry works.
          window.setTimeout(releasePrintLock, printStarted ? 1800 : 0);
        }
      }

      function updatePreviewViewportFit() {
        if (!sheetViewport || !paperContainer) return;
        const orientation = selOrientation.value === 'portrait' ? 'portrait' : 'landscape';
        const pageSize = selPageSize.value;
        const pageWidthMm = pageSize === 'A3'
          ? (orientation === 'portrait' ? 297 : 420)
          : pageSize === 'Letter'
            ? (orientation === 'portrait' ? 216 : 279)
            : (orientation === 'portrait' ? 210 : 297);
        const viewportStyle = window.getComputedStyle(sheetViewport);
        const horizontalPadding =
          (parseFloat(viewportStyle.paddingLeft) || 0) +
          (parseFloat(viewportStyle.paddingRight) || 0);
        const availableWidth = Math.max(1, sheetViewport.clientWidth - horizontalPadding);
        const physicalWidthPx = pageWidthMm * 96 / 25.4;
        // Fit the sheet to the available browser width; the CSS zoom is screen-only.
        // A modest enlargement is allowed on desktop while keeping small screens overflow-free.
        const fitZoom = Math.max(0.15, Math.min(2, availableWidth / physicalWidthPx));
        paperContainer.style.setProperty('--preview-fit-zoom', fitZoom.toFixed(4));
        updateSinglePageFitScale();
      }

      function updateSinglePageFitScale() {
        if (!fitToSinglePage || !paperContainer) return;
        const orientation = selOrientation.value === 'portrait' ? 'portrait' : 'landscape';
        const pageSize = selPageSize.value;
        const dimensions = pageSize === 'A3'
          ? (orientation === 'portrait' ? [297, 420] : [420, 297])
          : pageSize === 'Letter'
            ? (orientation === 'portrait' ? [216, 279.4] : [279.4, 215.9])
            : (orientation === 'portrait' ? [210, 297] : [297, 210]);
        const pageWidthMm = dimensions[0];
        const pageHeightMm = dimensions[1];
        const marginMm = Math.max(0, parseFloat(selMargin.value) || 0);
        const bottomMarginMm = configuredBottomMarginMm === null
          ? Math.max(6, marginMm)
          : configuredBottomMarginMm;
        const pageWidthPx = Math.max(1, (pageWidthMm - 2 * marginMm) * 96 / 25.4);
        const pageHeightPx = Math.max(1, (pageHeightMm - marginMm - bottomMarginMm) * 96 / 25.4);
        const currentZoom = Math.max(0.01, parseFloat(window.getComputedStyle(paperContainer).zoom) || 1);
        const paperRect = paperContainer.getBoundingClientRect();
        const naturalWidth = Math.max(paperContainer.scrollWidth || 0, paperRect.width / currentZoom, 1);
        const naturalHeight = Math.max(paperContainer.scrollHeight || 0, paperRect.height / currentZoom, 1);
        const widthRatio = pageWidthPx / naturalWidth;
        const heightRatio = pageHeightPx / naturalHeight;
        const rawScale = Math.min(1, widthRatio, heightRatio);
        const safeScale = rawScale < 1 ? rawScale * 0.985 : 1;
        paperContainer.style.setProperty('--single-page-fit-scale', Math.max(0.02, safeScale).toFixed(4));
      }

      let previewFitFrame = 0;
      function schedulePreviewViewportFit() {
        if (previewFitFrame) window.cancelAnimationFrame(previewFitFrame);
        previewFitFrame = window.requestAnimationFrame(function() {
          previewFitFrame = 0;
          updatePreviewViewportFit();
        });
      }
      window.addEventListener('resize', schedulePreviewViewportFit, { passive: true });
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', schedulePreviewViewportFit, { passive: true });
      }

      function updatePageSettings() {
        const orientation = selOrientation.value;
        const pageSize = selPageSize.value;
        const margin = selMargin.value;
        const scale = parseFloat(selScale.value) || 1;
        const lineSpacing = parseFloat(selLineSpacing.value) || 1.45;
        paperContainer.style.setProperty('--print-cell-line-height', String(lineSpacing));
        tableContainer.style.setProperty('--print-cell-line-height', String(lineSpacing));
        tableContainer.style.setProperty('--print-preview-scale', String(scale));

        paperContainer.classList.remove('portrait', 'landscape');
        paperContainer.classList.add(orientation);
        paperContainer.dataset.pageOrientation = orientation;
        paperContainer.dataset.pageSize = pageSize;

        if (pageSize === 'A3') {
          paperContainer.style.width = orientation === 'portrait' ? '297mm' : '420mm';
        } else if (pageSize === 'Letter') {
          paperContainer.style.width = orientation === 'portrait' ? '216mm' : '279mm';
        } else {
          paperContainer.style.width = orientation === 'portrait' ? '210mm' : '297mm';
        }

        paperContainer.style.padding = margin;
        paperContainer.style.setProperty('--print-page-margin', margin);
        paperContainer.style.setProperty('max-width', 'none', 'important');
        const heights = pageSize === 'A3' ? [420, 297] : pageSize === 'Letter' ? [279.4, 215.9] : [297, 210];
        const pageHeightMm = heights[orientation === 'portrait' ? 0 : 1];
        const topMarginMm = Math.max(0, parseFloat(margin) || 0);
        const bottomMarginMm = configuredBottomMarginMm === null ? Math.max(6, topMarginMm) : configuredBottomMarginMm;
        paperContainer.style.minHeight = pageHeightMm + 'mm';
        paperContainer.style.setProperty('--print-page-content-height', Math.max(40, pageHeightMm - topMarginMm - bottomMarginMm) + 'mm');
        paperContainer.style.height = '';
        paperContainer.style.transform = 'none';

        const previewTables = Array.from(paperContainer.querySelectorAll('table'));
        const table = previewTables[0] || null;
        const isTraineeDataTable = !!table?.matches('table.trainee-data-print-table');
        // Use the widest table in a multi-section report. Count every header
        // row and colspan, including row-spanned identity columns.
        const columnCount = Math.max(1, ...previewTables.map(function(reportTable) {
          const headerRows = reportTable.tHead ? Array.from(reportTable.tHead.rows) : [];
          return Math.max(1, ...headerRows.map(function(row) {
            return Array.from(row.cells).reduce(function(total, cell) {
              return total + (cell.colSpan || 1);
            }, 0);
          }));
        }));
        const isReportsTabTable = table?.id === 'reports-table';
        const isLedgerTable = !!table?.matches(
          'table.hafiza-ledger-table, table.accounts-ledger-table, table.journal-ledger-table'
        );
        const automaticFontSize = isReportsTabTable
          ? (columnCount > 16 ? 10 : columnCount > 13 ? 11 : columnCount > 10 ? 12 : columnCount > 7 ? 13 : 14)
          : (columnCount > 16 ? 9 : columnCount > 13 ? 10 : columnCount > 10 ? 11 : columnCount > 7 ? 12 : 14);
        const automaticHeaderFontSize = isReportsTabTable ? Math.min(automaticFontSize + 1, 15) : automaticFontSize;
        const selectedFontSize = selFontSize.value === 'auto' ? automaticFontSize : Number(selFontSize.value);
        const headerBaseFontSize = selFontSize.value === 'auto' ? automaticHeaderFontSize : selectedFontSize;
        const horizontalPadding = columnCount > 13 ? 1.5 : columnCount > 9 ? 2.5 : 4;

        // Fixed font-size choices are deliberately limited to 8–14px.
        // The existing scale control still scales the chosen size and padding together.
        const scaledFontSize = selectedFontSize * scale;
        const scaledHeaderFontSize = headerBaseFontSize * scale;
        const scaledHorizontalPadding = horizontalPadding * scale;
        const scaledVerticalPadding = 3 * scale;
        const scaledHeaderVerticalPadding = 4 * scale;
        const scaledFormPadding = 8 * scale;
        const scaledFormGap = 4 * scale;
        paperContainer.style.setProperty('--print-cell-font-size', scaledFontSize + 'px');
        paperContainer.style.setProperty('--print-header-font-size', scaledHeaderFontSize + 'px');
        paperContainer.style.setProperty('--print-cell-padding', scaledVerticalPadding + 'px ' + scaledHorizontalPadding + 'px');
        paperContainer.style.setProperty('--print-header-padding', scaledHeaderVerticalPadding + 'px ' + scaledHorizontalPadding + 'px');
        paperContainer.style.setProperty('--print-form-padding', scaledFormPadding + 'px');
        paperContainer.style.setProperty('--print-form-gap', scaledFormGap + 'px');
        paperContainer.style.setProperty('--print-form-row-gap', (3 * scale) + 'px');
        paperContainer.style.setProperty('--print-form-column-gap', (10 * scale) + 'px');
        tableContainer.style.setProperty('--print-cell-font-size', scaledFontSize + 'px');
        tableContainer.style.setProperty('--print-header-font-size', scaledHeaderFontSize + 'px');
        tableContainer.style.setProperty('--print-cell-padding', scaledVerticalPadding + 'px ' + scaledHorizontalPadding + 'px');
        tableContainer.style.setProperty('--print-header-padding', scaledHeaderVerticalPadding + 'px ' + scaledHorizontalPadding + 'px');

        tableContainer.style.setProperty('width', '100%', 'important');
        tableContainer.style.setProperty('min-width', '0', 'important');
        tableContainer.style.setProperty('max-width', '100%', 'important');
        const pageMargin = margin;
        dynamicRule.textContent = buildDynamicPageRule(pageSize, orientation, pageMargin, false);
        document.head.appendChild(dynamicRule);
        const fontStacks = {
          cairo: '"Cairo", Tahoma, Arial, sans-serif',
          ibm: '"IBM Plex Sans Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
          mohammad: '"Mohammad Bold Art 1", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
          mohanad: '"Mohanad Bold Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
          alqabas: '"Al Qabas Bold", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
          noto: '"Noto Sans Arabic", Tahoma, Arial, sans-serif',
          tahoma: 'Tahoma, Arial, sans-serif',
          arial: 'Arial, Tahoma, sans-serif'
        };
        const headingFontFamily = fontStacks[selHeaderFont.value] || fontStacks.cairo;
        const dataFontFamily = fontStacks[selDataFont.value] || fontStacks.ibm;
        const fontStyleOption = selFontStyle.value;
        const headingFontWeight = fontStyleOption === 'normal' ? 400 : 900;
        const dataFontWeight = fontStyleOption === 'normal' ? 400 : fontStyleOption === 'black' ? 900 : 800;
        const tableFontStyle = fontStyleOption === 'italic' ? 'italic' : 'normal';
        refreshLiveSettingsCss(
          pageSize,
          orientation,
          pageMargin,
          headingFontFamily,
          dataFontFamily,
          headingFontWeight,
          dataFontWeight,
          tableFontStyle
        );

        const contentTable = tableContainer.querySelector('table');
        if (!contentTable) return;
        const contentTables = isTraineeDataTable
          ? Array.from(tableContainer.querySelectorAll('table.trainee-data-print-table'))
          : [contentTable];
        const denseTable = columnCount > 9;
        contentTables.forEach(function(reportTable) {
          reportTable.classList.toggle('a4-dense-table', denseTable);
        });

        // Ledgers retain their own width rules. Every trainee print section is
        // fitted independently because the report is split into readable panels.
        if (isTraineeDataTable) {
          const traineeTables = contentTables;
          traineeTables.forEach(function(reportTable) {
            const headerRows = reportTable.tHead ? Array.from(reportTable.tHead.rows) : [];
            const tableColumnCount = Math.max(1, ...headerRows.map(function(row) {
              return Array.from(row.cells).reduce(function(total, cell) {
                return total + (cell.colSpan || 1);
              }, 0);
            }));
            const tableAutomaticFontSize = tableColumnCount > 16
              ? 9
              : tableColumnCount > 13
                ? 10
                : tableColumnCount > 10
                  ? 11
                  : tableColumnCount > 7
                    ? 12
                    : 14;
            const tableSelectedFontSize = selFontSize.value === 'auto'
              ? tableAutomaticFontSize
              : (Number(selFontSize.value) || tableAutomaticFontSize);
            const tableHeaderBaseFontSize = tableSelectedFontSize;
            const isWidePortraitTable = orientation === 'portrait' && tableColumnCount > 20;
            const isAutomaticFontSize = selFontSize.value === 'auto';
            const traineeOrientationScale = isAutomaticFontSize && orientation === 'portrait' ? (isWidePortraitTable ? 0.74 : 0.82) : 1;
            const traineeMinimumFontSize = 6.5;
            const traineeFontSize = isAutomaticFontSize ? Math.max(traineeMinimumFontSize,tableSelectedFontSize*scale*traineeOrientationScale) : tableSelectedFontSize*scale;
            const traineeHeaderFontSize = isAutomaticFontSize ? Math.max(traineeMinimumFontSize,tableHeaderBaseFontSize*scale*traineeOrientationScale) : tableHeaderBaseFontSize*scale;
            const baseHorizontalPadding = tableColumnCount > 20 ? 0.7 : tableColumnCount > 13 ? 1.1 : tableColumnCount > 9 ? 2 : 3.5;
            const traineeHorizontalPadding = Math.max(0.45,baseHorizontalPadding*scale*(isAutomaticFontSize?traineeOrientationScale:1));
            const traineeVerticalPadding = Math.max(1,2.4*scale*(isAutomaticFontSize?traineeOrientationScale:1));

            reportTable.style.setProperty('width', '100%', 'important');
            reportTable.style.setProperty('min-width', '0', 'important');
            reportTable.style.setProperty('max-width', '100%', 'important');
            reportTable.style.setProperty('margin-inline', 'auto', 'important');
            reportTable.style.setProperty('table-layout', 'fixed', 'important');
            reportTable.style.setProperty('box-sizing', 'border-box', 'important');
            // Shared Excel-like styles deliberately reset column widths for ordinary
            // reports. Re-assert this table's authored colgroup widths as inline
            // important values so its fixed layout respects the measured proportions.
            Array.from(reportTable.querySelectorAll('colgroup col')).forEach(function(column) {
              const configuredWidth = column.style.getPropertyValue('width');
              if (configuredWidth) column.style.setProperty('width', configuredWidth, 'important');
              column.style.setProperty('min-width', '0', 'important');
              column.style.setProperty('max-width', 'none', 'important');
            });
            reportTable.style.setProperty('--trainee-cell-font-size', traineeFontSize + 'px');
            reportTable.style.setProperty('--trainee-header-font-size', traineeHeaderFontSize + 'px');
            reportTable.style.setProperty(
              '--trainee-cell-padding',
              traineeVerticalPadding + 'px ' + traineeHorizontalPadding + 'px'
            );
            reportTable.style.setProperty(
              '--trainee-header-padding',
              (traineeVerticalPadding * 1.15) + 'px ' + traineeHorizontalPadding + 'px'
            );

            const cells = Array.from(reportTable.querySelectorAll('th, td'));
            cells.forEach(function(cell) {
              if (cell.closest('tr.trainee-print-letterhead-row, tr.trainee-print-section-title')) return;
              const isSerialCell = cell.tagName === 'TD' && Boolean(cell.closest('tbody')) && cell.classList.contains('trainee-col-serial') && (cell.colSpan || 1) <= 1 && !cell.classList.contains('total-label');
              const isTraineeExamStatusCell = cell.classList.contains('trainee-exam-status-cell');
              const isNumericOrDateCell = !isTraineeExamStatusCell && (isSerialCell ||
                cell.classList.contains('excel-numeric-cell') ||
                cell.classList.contains('excel-date-cell') ||
                cell.classList.contains('amount'));
              cell.style.setProperty('white-space', isNumericOrDateCell ? 'nowrap' : 'normal', 'important');
              cell.style.setProperty('overflow', 'hidden', 'important');
              cell.style.setProperty('min-width', '0', 'important');
              cell.style.setProperty('max-width', '100%', 'important');
              cell.style.setProperty('text-overflow', 'clip', 'important');
              cell.style.setProperty('overflow-wrap', isNumericOrDateCell ? 'normal' : 'break-word', 'important');
              cell.style.setProperty('word-break', 'normal', 'important');
              cell.style.setProperty('hyphens', 'none', 'important');
              // Apply the same wrapping contract to nested labels; otherwise a
              // descendant's own nowrap/break-all rule can escape its table cell.
              Array.from(cell.querySelectorAll('*')).forEach(function(child) {
                child.style.setProperty('box-sizing', 'border-box', 'important');
                child.style.setProperty('min-width', '0', 'important');
                child.style.setProperty('max-width', '100%', 'important');
                child.style.setProperty('white-space', isNumericOrDateCell ? 'nowrap' : 'normal', 'important');
                child.style.setProperty('overflow-wrap', isNumericOrDateCell ? 'normal' : 'break-word', 'important');
                child.style.setProperty('word-break', isNumericOrDateCell ? 'keep-all' : 'normal', 'important');
                child.style.setProperty('hyphens', 'none', 'important');
              });
              if (isNumericOrDateCell) {
                cell.style.setProperty('direction', 'ltr', 'important');
                cell.style.setProperty('font-variant-numeric', 'tabular-nums', 'important');
              } else {
                cell.style.setProperty('direction', 'rtl', 'important');
              }
              cell.style.removeProperty('font-size');
            });

            // Excel-like shrink-to-fit: collect all measurements before writing
            // the fitted sizes, avoiding repeated per-cell layout/reflow cycles.
            if (assetsReady) {
              const shrinkAdjustments = new Map();
              cells.forEach(function(cell) {
                if (cell.closest('tr.trainee-print-letterhead-row, tr.trainee-print-section-title')) return;
                const isSerialCell = cell.tagName === 'TD' && Boolean(cell.closest('tbody')) && cell.classList.contains('trainee-col-serial') && (cell.colSpan || 1) <= 1 && !cell.classList.contains('total-label') && !cell.classList.contains('empty-result-cell');
                const isProtectedSummaryCell = cell.classList.contains('total-label') || cell.classList.contains('empty-result-cell');
                if (isProtectedSummaryCell) { cell.style.setProperty('direction','rtl','important'); cell.style.setProperty('white-space','normal','important'); cell.style.setProperty('overflow-wrap','break-word','important'); cell.style.setProperty('word-break','normal','important'); return; }
                const isTraineeExamStatusCell = cell.classList.contains('trainee-exam-status-cell');
                const isNumericOrDateCell = !isTraineeExamStatusCell && (isSerialCell ||
                  cell.classList.contains('excel-numeric-cell') ||
                  cell.classList.contains('excel-date-cell') ||
                  cell.classList.contains('amount'));
                // Text cells and headings wrap naturally; shrink-to-fit is reserved
                // for single-line numeric/date values to avoid shrinking readable names.
                if (!isNumericOrDateCell) return;
                const computedStyle = window.getComputedStyle(cell);
                const baseSize = parseFloat(computedStyle.fontSize) ||
                  (cell.tagName === 'TH' ? traineeHeaderFontSize : traineeFontSize);
                const minimumSize = 6.5;
                const clientWidth = cell.clientWidth;
                const scrollWidth = cell.scrollWidth;
                if (clientWidth <= 0 || scrollWidth <= clientWidth + 1) return;

                const horizontalPadding =
                  (parseFloat(computedStyle.paddingLeft) || 0) +
                  (parseFloat(computedStyle.paddingRight) || 0);
                const availableTextWidth = Math.max(1, clientWidth - horizontalPadding);
                const measuredTextWidth = Math.max(1, scrollWidth - horizontalPadding);
                const fitRatio = Math.min(1, availableTextWidth / measuredTextWidth);
                const fittedSize = Math.max(
                  minimumSize,
                  Math.floor(baseSize * fitRatio * 0.97 * 10) / 10
                );
                if (fittedSize < baseSize - 0.05) shrinkAdjustments.set(cell, fittedSize);
              });
              cells.forEach(function(cell) {
                const fittedSize = shrinkAdjustments.get(cell);
                if (fittedSize !== undefined) {
                  cell.style.setProperty('font-size', fittedSize + 'px', 'important');
                  cell.dataset.shrinkToFit = 'true';
                } else {
                  cell.dataset.shrinkToFit = 'false';
                }
              });
            }
            reportTable.dataset.printOrientation = orientation;
            reportTable.dataset.printColumnCount = String(tableColumnCount);
          });
        } else if (!isLedgerTable) {
          contentTable.style.setProperty('width', '100%', 'important');
          contentTable.style.setProperty('min-width', '0', 'important');
          contentTable.style.setProperty('max-width', '100%', 'important');
          contentTable.style.setProperty('margin-inline', 'auto', 'important');
          contentTable.style.setProperty('table-layout', 'auto', 'important');
          contentTable.style.setProperty('box-sizing', 'border-box', 'important');
        }

        paperContainer.style.setProperty('--print-preview-scale', String(scale));
        tableContainer.style.setProperty('--print-preview-scale', String(scale));
        updatePreviewViewportFit();
        updateSinglePageFitScale();
      }

      function downloadDirectPdf() {
        if (printInProgress || btnDownloadPdf.disabled) return;
        btnDownloadPdf.disabled = true;
        btnDownloadPdf.innerText = 'جارٍ فتح حفظ PDF...';
        let printStarted = false;
        try {
          // This function is called directly by the user's click on the preview toolbar.
          // Do not move printOnce() into a delayed promise or resource-load callback.
          printStarted = printOnce();
          if (!printStarted) {
            btnDownloadPdf.disabled = false;
            btnDownloadPdf.innerText = '📄 إعادة المحاولة';
          }
        } catch (err) {
          console.error('[PDF] Browser print failed:', err);
          alert('تعذر فتح واجهة حفظ PDF. أعد المحاولة وتحقق من خدمة الطباعة في المتصفح.');
          btnDownloadPdf.disabled = false;
          btnDownloadPdf.innerText = '📄 إعادة المحاولة';
        } finally {
          if (printStarted) {
            window.setTimeout(function() {
              btnDownloadPdf.disabled = false;
              btnDownloadPdf.innerText = '📄 تصدير PDF';
            }, 1200);
          }
        }
      }

      selOrientation.addEventListener('change', updatePageSettings);
      selPageSize.addEventListener('change', updatePageSettings);
      selMargin.addEventListener('change', updatePageSettings);
      selScale.addEventListener('change', updatePageSettings);
      selLineSpacing.addEventListener('change', updatePageSettings);
      selFontSize.addEventListener('change', updatePageSettings);
      selFontStyle.addEventListener('change', updatePageSettings);
      selHeaderFont.addEventListener('change', updatePageSettings);
      selDataFont.addEventListener('change', updatePageSettings);
      window.addEventListener('beforeprint', function() {
        updatePageSettings();
        updateSinglePageFitScale();
      });
      window.addEventListener('afterprint', updatePageSettings);

      btnPrint.addEventListener('click', function(event) {
        event.preventDefault();
        if (btnPrint.disabled) return;
        btnPrint.disabled = true;
        const originalLabel = btnPrint.textContent;
        btnPrint.textContent = 'جارٍ فتح الطباعة…';
        try {
          printOnce();
        } catch (error) {
          console.error('[Print] Toolbar action failed:', error);
          alert('تعذّرت الطباعة. أعد المحاولة.');
        } finally {
          window.setTimeout(function() {
            btnPrint.disabled = false;
            btnPrint.textContent = originalLabel || '🖨️ طباعة';
          }, 1800);
        }
      });
      btnDownloadPdf.addEventListener('click', downloadDirectPdf);
      btnClose.addEventListener('click', function() { window.close(); });

      function waitForPdfAssets() {
        // Local Arabic fonts are required before opening the print dialog.
        var pending = [];
        if (document.fonts) {
          var fontStacks = {
            cairo: '"Cairo", Tahoma, Arial, sans-serif',
            ibm: '"IBM Plex Sans Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
            mohammad: '"Mohammad Bold Art 1", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
            mohanad: '"Mohanad Bold Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
            alqabas: '"Al Qabas Bold", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
            noto: '"Noto Sans Arabic", Tahoma, Arial, sans-serif'
          };
          var selectedFonts = [
            fontStacks[selHeaderFont.value] || fontStacks.cairo,
            fontStacks[selDataFont.value] || fontStacks.ibm
          ];
          // Load shared heading/data fonts and explicitly selected fonts only.
          // Do not wait for every optional font bundled with the application.
          var fontRequests = [
            '400 12px "Cairo"', '700 12px "Cairo"', '900 12px "Cairo"',
            '400 12px "IBM Plex Sans Arabic"', '700 12px "IBM Plex Sans Arabic"', '900 12px "IBM Plex Sans Arabic"',
            '400 12px "Noto Sans Arabic"', '700 12px "Noto Sans Arabic"'
          ];
          selectedFonts.forEach(function(stack) {
            var primaryFont = stack.split(',')[0].trim();
            fontRequests.push('400 12px ' + primaryFont, '800 12px ' + primaryFont, '900 12px ' + primaryFont);
          });
          Array.from(new Set(fontRequests)).forEach(function(font) {
            pending.push(document.fonts.load(font, 'المجلس الطبي').catch(function(error) {
              console.warn('[PDF] A local font could not be loaded; using the next available font:', font, error);
              return [];
            }));
          });
        }
        if (document.fonts && document.fonts.ready) {
          pending.push(document.fonts.ready.catch(function() {}));
        }
        Array.from(document.querySelectorAll('link[rel="stylesheet"]')).forEach(function(link) {
          if (link.sheet) return;
          pending.push(new Promise(function(resolve) {
            var settled = false;
            var finish = function() {
              if (settled) return;
              settled = true;
              resolve();
            };
            link.addEventListener('load', finish, { once: true });
            link.addEventListener('error', finish, { once: true });
            if (link.sheet) finish();
          }));
        });
        Array.from(document.images).forEach(function(image) {
          // Load lazy images before pagination, otherwise images on later pages
          // can be missing from the exported document.
          image.setAttribute('loading', 'eager');
          var decode = function() {
            if (typeof image.decode !== 'function') return Promise.resolve();
            return Promise.race([
              image.decode().catch(function() {}),
              new Promise(function(resolve) { window.setTimeout(resolve, 1500); })
            ]);
          };
          if (image.complete) {
            pending.push(decode());
            return;
          }
          pending.push(new Promise(function(resolve) {
            var settled = false;
            var timeoutId = window.setTimeout(finish, 10000);
            function complete() {
              window.clearTimeout(timeoutId);
              resolve();
            }
            function finish() {
              if (settled) return;
              settled = true;
              image.removeEventListener('load', onLoad);
              image.removeEventListener('error', onError);
              complete();
            }
            function onLoad() {
              if (settled) return;
              settled = true;
              image.removeEventListener('load', onLoad);
              image.removeEventListener('error', onError);
              decode().then(complete, complete);
            }
            function onError() { finish(); }
            image.addEventListener('load', onLoad, { once: true });
            image.addEventListener('error', onError, { once: true });
            if (image.complete) onLoad();
          }));
        });
        var rowCount = document.querySelectorAll('#tableContainer table tbody tr').length;
        var imageCount = document.images.length;
        var resourceDeadlineMs = Math.min(
          30000,
          Math.max(9000, 8000 + Math.min(rowCount, 3000) * 4 + Math.min(imageCount, 80) * 100)
        );
        var deadline;
        return Promise.race([
          Promise.all(pending),
          new Promise(function(resolve) {
            deadline = window.setTimeout(function() {
              console.warn('[PDF] Resource deadline reached; continuing with available fonts and images.');
              resolve();
            }, resourceDeadlineMs);
          })
        ]).finally(function() { window.clearTimeout(deadline); }).then(function() {
          return new Promise(function(resolve) {
            window.requestAnimationFrame(function() { window.requestAnimationFrame(resolve); });
          });
        });
      }
      function prepareReportAssets(openPdfWhenReady) {
        if (preparationInProgress) return;
        preparationInProgress = true;
        assetsReady = false;
        btnPrint.disabled = true;
        btnDownloadPdf.disabled = true;
        btnDownloadPdf.innerText = 'جارٍ تجهيز التقرير…';
        waitForPdfAssets().then(function() {
          // Run the one-pass trainee-cell fit only after the selected Arabic fonts settle.
          assetsReady = true;
          try { updatePageSettings(); } catch (error) { console.warn('[Print] Re-fit failed:', error); }
          btnPrint.disabled = false;
          btnDownloadPdf.disabled = false;
          btnDownloadPdf.innerText = '📄 تصدير PDF';
          btnDownloadPdf.title = 'اختر «📄 تصدير PDF» في نافذة الطباعة؛ إذا لم تفتح اضغط هنا';
          // Desktop Chromium supports this; a real click remains available on mobile.
          if (openPdfWhenReady) printOnce();
        }).catch(function(error) {
          console.error('[PDF] Report preparation failed:', error);
          // Resource failures are non-fatal: keep export available and let the browser
          // use its local Arabic/system fallback fonts for any unavailable asset.
          assetsReady = true;
          try { updatePageSettings(); } catch (fitError) { console.warn('[Print] Fallback re-fit failed:', fitError); }
          btnPrint.disabled = false;
          btnDownloadPdf.disabled = false;
          btnDownloadPdf.innerText = '📄 تصدير PDF';
          btnDownloadPdf.title = 'قد تُستخدم خطوط بديلة عند تعذر تحميل خط محلي';
          if (shouldPreparePdfExport) printOnce();
        }).finally(function() { preparationInProgress = false; });
      }
      // Start immediately; waiting for window.load can hang forever on a stalled image.
      prepareReportAssets(shouldPreparePdfExport);

      window.addEventListener('keydown', function(e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
          e.preventDefault();
          try { printOnce(); } catch (error) { console.error('[Print] Failed:', error); }
        } else if (e.key === 'Escape') {
          window.close();
        }
      });
      updatePageSettings();
    })();
  </script>
</body>
</html>`;

  if (nativePrinting || popupUnavailable) {
    try {
      const parsed = new DOMParser().parseFromString(html, "text/html");
      parsed.querySelector(".preview-toolbar")?.remove();
      parsed.querySelectorAll("script").forEach((script) => script.remove());
      if (nativePrinting) {
        // Android prints without the preview script, so size dense ledger
        // tables up front. Keep this native-only so web fallback retains its CSS.
        parsed
          .querySelectorAll<HTMLTableElement>(
            "table.hafiza-ledger-table, table.accounts-ledger-table, table.journal-ledger-table",
          )
          .forEach((ledger) => {
            const headRows = ledger.tHead?.rows;
            const columnCount =
              headRows && headRows.length ? (headRows[headRows.length - 1]?.cells.length ?? 1) : 1;
            const landscape = defaultOrientation === "landscape";
            const size = landscape
              ? columnCount > 13
                ? 10
                : columnCount > 10
                  ? 12
                  : columnCount > 7
                    ? 14
                    : 15
              : columnCount > 13
                ? 8
                : columnCount > 10
                  ? 9
                  : columnCount > 7
                    ? 11
                    : 13;
            if (size <= 10) ledger.classList.add("ledger-fit-tight");
            ledger.style.setProperty("--print-cell-font-size", `${size}px`);
            ledger.style.setProperty("--print-header-font-size", `${size}px`);
            ledger.style.setProperty("width", "100%", "important");
            ledger.style.setProperty("table-layout", "auto", "important");
          });
      }
      const printOverrides = parsed.createElement("style");
      printOverrides.textContent = `
        @page { size: ${paperSize} ${defaultOrientation}; margin: ${defaultPageMargins}; ${pageNumberMarginBoxCss} }
        html, body { width: 100% !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
        .sheet-viewport { display: block !important; width: 100% !important; margin: 0 !important; padding: 0 !important; overflow: visible !important; }
        .sheet-paper { width: 100% !important; min-width: 0 !important; min-height: 0 !important; height: auto !important; margin: 0 !important; padding: 0 !important; transform: none !important; box-shadow: none !important; border-radius: 0 !important; }
        .preview-report-content { width: 100% !important; height:auto !important; min-height:0 !important; zoom: 1 !important; }
        #tableContainer, .sheet-viewport, #paperContainer, .sheet-paper { height:auto !important; min-height:0 !important; max-height:none !important; overflow:visible !important; }
        thead { display:table-header-group !important; } tbody { display:table-row-group !important; }
        tr, tr.total-row, tr.report-grand-total-row, tr.signature-block-row { break-inside:avoid !important; page-break-inside:avoid !important; }
        table { max-width: 100% !important; }
        .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table { width:100% !important; table-layout:fixed !important; }
        .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table th,
        .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table th,
        .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table td { text-align:center !important; vertical-align:middle !important; white-space:normal !important; overflow:visible !important; overflow-wrap:anywhere !important; word-break:normal !important; text-overflow:clip !important; }
        .withdrawal-sheet.abrupt-interruption-sheet .interruption-financial-table :is(th,td) * { text-align:center !important; }
        @media print { html, body { background: #fff !important; } }
      `;
      parsed.head.appendChild(printOverrides);
      void printReportHtmlAsync(`<!DOCTYPE html>${parsed.documentElement.outerHTML}`, documentTitle)
        .then((printed) => {
          if (!printed) {
            const message = nativePrinting
              ? "تعذر فتح خدمة الطباعة في Android. تحقق من إعدادات الطباعة ثم أعد المحاولة."
              : "تعذرت معاينة PDF والطباعة البديلة. أعد المحاولة بعد السماح بالطباعة في المتصفح.";
            window.alert(message);
          }
        })
        .catch((error) => {
          console.error("[Print] Print fallback failed", error);
          window.alert(
            nativePrinting
              ? "تعذر فتح خدمة الطباعة في Android. أعد المحاولة بعد التحقق من إعدادات الطباعة."
              : "تعذرت الطباعة البديلة في المتصفح. أعد المحاولة أو اسمح بالنوافذ المنبثقة.",
          );
        });
      return true;
    } catch (error) {
      console.error("[Print] Unable to prepare Android report", error);
      window.alert(
        nativePrinting
          ? "تعذر تجهيز التقرير للطباعة على Android."
          : "تعذر تجهيز التقرير للطباعة في المتصفح. أعد المحاولة أو اسمح بالنوافذ المنبثقة.",
      );
      return false;
    }
  }

  // Reuse the tab reserved synchronously by the initiating click when
  // supplied. This avoids popup blockers after expensive report generation.
  const newWin = previewWindow;
  if (!newWin || newWin.closed) {
    alert("يرجى السماح بالنوافذ المنبثقة لمعاينة الطباعة");
    return false;
  }

  const showPreviewWriteError = () => {
    try {
      if (newWin.closed) return;
      newWin.document.open();
      newWin.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تعذر تجهيز المعاينة</title></head><body style="margin:0;padding:28px;background:#fff7ed;color:#7c2d12;font-family:Tahoma,Arial,sans-serif;text-align:center;font-size:17px;font-weight:700"><p>تعذر تجهيز التقرير. أغلق هذه النافذة ثم أعد المحاولة من التبويب.</p><button type="button" onclick="window.close()" style="padding:10px 18px;border:1px solid #9a3412;border-radius:8px;background:#fff;color:#7c2d12;font:inherit">إغلاق وإعادة المحاولة</button></body></html>`);
      newWin.document.close();
    } catch (error) {
      console.error("[Print] Could not display preview error:", error);
    }
  };

  try {
    const targetDocument = newWin.document;
    targetDocument.open();
    // Small letters and receipts are written in one pass to preserve their
    // immediate, natural-size preview. Large reports are streamed in chunks so
    // Chromium can process input and paint between writes instead of blocking
    // the main thread with one very large document.write call.
    if (html.length <= 750_000) {
      targetDocument.write(html);
      targetDocument.close();
      targetDocument.title = documentTitle;
      return true;
    }

    let offset = 0;
    const chunkSize = 512_000;
    const writeNextChunk = () => {
      try {
        if (newWin.closed) return;
        let end = Math.min(offset + chunkSize, html.length);
        // Do not split a UTF-16 surrogate pair at a chunk boundary.
        if (end < html.length) {
          const lastCodeUnit = html.charCodeAt(end - 1);
          const nextCodeUnit = html.charCodeAt(end);
          if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff && nextCodeUnit >= 0xdc00 && nextCodeUnit <= 0xdfff) {
            end -= 1;
          }
        }
        targetDocument.write(html.slice(offset, end));
        offset = end;
        if (offset < html.length) {
          window.setTimeout(writeNextChunk, 0);
          return;
        }
        targetDocument.close();
        targetDocument.title = documentTitle;
      } catch (error) {
        console.error("[Print] Failed while streaming a large preview:", error);
        showPreviewWriteError();
      }
    };
    window.setTimeout(writeNextChunk, 0);
    return true;
  } catch (error) {
    console.error("[Print] Failed to populate preview window", error);
    showPreviewWriteError();
    return false;
  }
}
