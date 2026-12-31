import { Fragment, useCallback, useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import schema from "@/data/revenueTemplate.json";
import { exportRevenueStatement } from "@/lib/exportImport";
import { useReportDate } from "@/lib/reportDate";

// استيراد الأيقونات لإضفاء لمسة بصرية حديثة متناسقة مع الهوية الجديدة
import { Calendar, FileSpreadsheet, LayoutGrid, DollarSign, Printer, Trash2 } from "lucide-react";
import "./RevenueTab.css";
import { openBrowserPrintPreview, reserveBrowserPrintPreviewWindow } from "@/lib/browserPrintPreview";
import WebActionMenu, { type WebActionItem } from "@/components/WebActionMenu";
import {
  reportArabicFontFacesCss,
  reportArabicFontStack,
  reportHeadingFontStack,
} from "@/lib/reportArabicFonts";

const MONTH_NAMES = [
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

type Type = { no: number; title: string };
type Item = { no: number; title: string; types: Type[] };
type Section = { no: number; title: string; items: Item[] };
type Chapter = { no: number; title: string; longTitle?: string; sections: Section[] };

const SCHEMA = schema as { title: string; office: string; chapters: Chapter[] };

// توليد مفتاح التخزين المركب: ch{c}-sec{s}-it{i}-typ{t}
export function typeKey(c: number, s: number, i: number, t: number) {
  return `${c}-${s}-${i}-${t}`;
}

export default function RevenueTab() {
  // 1. استخراج حالة الإيرادات ودالة التحديث من مخزن زوستاند (Zustand Store)
  // اشترك في حقول الإيرادات المطلوبة فقط، بدلاً من الاشتراك في المخزن بالكامل.
  // هذا يمنع إعادة حساب وعرض جدول الإيرادات عند تغيّر بيانات تبويبات أخرى.
  const revenue = useStore((state) => state.revenue);
  const accounts = useStore((state) => state.accounts);
  const setRevenue = useStore((state) => state.setRevenue);

  // استبعاد أي صف رصيد افتتاحي من مجاميع الإيرادات دون المساس به في كشف الحساب الجاري.
  // نطرح مساهمة صف الافتتاحي من خريطة الإيرادات المعروضة والمصدّرة فقط.
  const revenueWithoutOpeningBalance = useMemo(() => {
    const adjusted = { ...revenue };
    const defaultYear = Math.max(2026, new Date().getFullYear());

    accounts.forEach((account) => {
      const description = String(account.description ?? "")
        .replace(/[أإآ]/g, "ا")
        .replace(/\s+/g, " ")
        .trim();
      const isOpeningBalance =
        description.includes("الرصيد الافتتاحي") || description.includes("رصيد افتتاحي");
      const amount = Number(account.income) || 0;
      if (!isOpeningBalance || !account.revenueKey || amount <= 0) return;

      const date = new Date(account.notifyDate || account.date);
      const invalidDate = Number.isNaN(date.getTime());
      const accountYear = invalidDate ? defaultYear : date.getFullYear();
      const accountMonth = invalidDate ? 1 : date.getMonth() + 1;
      const key = `${accountYear}-${accountMonth}-${account.revenueKey}`;

      if (Object.prototype.hasOwnProperty.call(adjusted, key)) {
        adjusted[key] = Math.max(0, (Number(adjusted[key]) || 0) - amount);
      }
    });

    return adjusted;
  }, [accounts, revenue]);
  const clearTab = useStore((state) => state.clearTab);
  const { reportDate } = useReportDate();

  // 2. إدارة حالة التاريخ المحاسبي الحالي
  const year = useStore((state) => state.selectedYear);
  const setFiscalYear = useStore((state) => state.setSelectedYear);
  const [month, setMonth] = useState(new Date().getMonth() + 1);

  // دالة مساعدة لجلب المبالغ بأمان من المخزن وتفادي القيم غير المعرفة (Undefined)
  const get = useCallback(
    (y: number, m: number, key: string) => revenueWithoutOpeningBalance[`${y}-${m}-${key}`] || 0,
    [revenueWithoutOpeningBalance],
  );

  // دالة تنسيق أرقام الترقيم باللغة الإنجليزية.
  const codeNum = (n: number) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });

  // 3. عمليات الحسابات التجميعية الفورية (Aggregations) المحسنة بالأداء عبر useMemo
  const data = useMemo(() => {
    // حساب مبالغ الأشهر السابقة التراكمية
    const sumPrev = (key: string) => {
      let s = 0;
      for (let m = 1; m < month; m++) s += get(year, m, key);
      return s;
    };

    const types: Record<string, { cur: number; prev: number; tot: number }> = {};
    SCHEMA.chapters.forEach((ch) =>
      ch.sections.forEach((sec) =>
        sec.items.forEach((it) =>
          it.types.forEach((t) => {
            const k = typeKey(ch.no, sec.no, it.no, t.no);
            const cur = get(year, month, k);
            const prev = sumPrev(k);
            types[k] = { cur, prev, tot: cur + prev };
          }),
        ),
      ),
    );

    const itemsAgg: Record<string, { cur: number; prev: number; tot: number }> = {};
    const sectionsAgg: Record<string, { cur: number; prev: number; tot: number }> = {};
    const chaptersAgg: Record<string, { cur: number; prev: number; tot: number }> = {};
    let grandCur = 0,
      grandPrev = 0;

    SCHEMA.chapters.forEach((ch) => {
      let cCur = 0,
        cPrev = 0;
      ch.sections.forEach((sec) => {
        let sCur = 0,
          sPrev = 0;
        sec.items.forEach((it) => {
          let iCur = 0,
            iPrev = 0;
          it.types.forEach((t) => {
            const v = types[typeKey(ch.no, sec.no, it.no, t.no)];
            iCur += v.cur;
            iPrev += v.prev;
          });
          itemsAgg[`${codeNum(ch.no)}-${codeNum(sec.no)}-${codeNum(it.no)}`] = {
            cur: iCur,
            prev: iPrev,
            tot: iCur + iPrev,
          };
          sCur += iCur;
          sPrev += iPrev;
        });
        sectionsAgg[`${ch.no}-${sec.no}`] = { cur: sCur, prev: sPrev, tot: sCur + sPrev };
        cCur += sCur;
        cPrev += sPrev;
      });
      chaptersAgg[`${ch.no}`] = { cur: cCur, prev: cPrev, tot: cCur + cPrev };
      grandCur += cCur;
      grandPrev += cPrev;
    });

    return { types, itemsAgg, sectionsAgg, chaptersAgg, grandCur, grandPrev };
  }, [get, year, month]);

  // دالة تنسيق عرض الأرقام المالية مع استبدال الصفر بشرطة مقروءة محاسبياً
  const cellNum = (n: number) =>
    n
      ? Number(n).toLocaleString("en-US", {
          minimumFractionDigits: 0,
          maximumFractionDigits: 0,
          useGrouping: true,
        })
      : "-";

  const printRevenue = () => {
    const source = document.getElementById("revenue-report-content");
    if (!source) return;
    const preopenedWindow = reserveBrowserPrintPreviewWindow();
    const printContent = source.cloneNode(true) as HTMLElement;
    const sourceAmountValues = Array.from(
      source.querySelectorAll<HTMLInputElement>(".revenue-main-table input"),
      (input) => input.value,
    );
    // Hide the decorative currency icon in the print copy only; keep it on screen.
    const sourceRows = Array.from(source.querySelectorAll("tr"));
    const printRows = Array.from(printContent.querySelectorAll("tr"));
    const visualProperties = [
      "background-color",
      "background-image",
      "background-repeat",
      "background-position",
      "background-size",
      "color",
      "border-top-color",
      "border-right-color",
      "border-bottom-color",
      "border-left-color",
      "border-top-width",
      "border-right-width",
      "border-bottom-width",
      "border-left-width",
      "border-top-style",
      "border-right-style",
      "border-bottom-style",
      "border-left-style",
      "font-style",
      "text-align",
      "vertical-align",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "white-space",
      "word-break",
      "overflow-wrap",
      "border-radius",
      "box-shadow",
      "opacity",
      "letter-spacing",
    ];
    const sourceElements = [source, ...Array.from(source.querySelectorAll<HTMLElement>("*"))];
    const targetElements = [
      printContent,
      ...Array.from(printContent.querySelectorAll<HTMLElement>("*")),
    ];
    sourceElements.forEach((sourceElement, index) => {
      const targetElement = targetElements[index];
      if (!targetElement) return;
      const computed = window.getComputedStyle(sourceElement);
      visualProperties.forEach((property) => {
        const value = computed.getPropertyValue(property);
        if (value) targetElement.style.setProperty(property, value, "important");
      });
      targetElement.style.setProperty("-webkit-print-color-adjust", "exact", "important");
      targetElement.style.setProperty("print-color-adjust", "exact", "important");
    });
    // Apply a print-only palette after copying screen styles so the print clone
    // remains deliberate and consistent without changing the on-screen table.
    const setPrintColors = (element: HTMLElement, background: string, color: string) => {
      element.style.setProperty("background-color", background, "important");
      element.style.setProperty("background-image", "none", "important");
      element.style.setProperty("color", color, "important");
      element.style.setProperty("-webkit-print-color-adjust", "exact", "important");
      element.style.setProperty("print-color-adjust", "exact", "important");
    };
    const printTable = printContent.querySelector<HTMLElement>(".revenue-main-table");
    const setPrintColors = (element: HTMLElement, background: string, color: string) => {
      element.style.setProperty("background-color", background, "important");
      element.style.setProperty("background-image", "none", "important");
      element.style.setProperty("color", color, "important");
      element.style.setProperty("-webkit-print-color-adjust", "exact", "important");
      element.style.setProperty("print-color-adjust", "exact", "important");
    };
    const paintPrintCells = (selector: string, background: string, color: string) => {
      printTable?.querySelectorAll<HTMLElement>(selector).forEach((cell) => {
        setPrintColors(cell, background, color);
        cell.style.setProperty("border-inline-start", "2px solid #8ca3b2", "important");
      });
    };
    const paintPrintRows = (selector: string, background: string, color = "#172f43") => {
      printTable?.querySelectorAll<HTMLElement>(selector).forEach((row) => {
        row.querySelectorAll<HTMLElement>("td").forEach((cell) => setPrintColors(cell, background, color));
      });
    };

    // Keep the grouped headings identical to the on-screen table:
    // descriptors, current month, previous months, and cumulative totals.
    const headerRows = printTable?.querySelectorAll<HTMLElement>("thead tr");
    headerRows?.[0]?.querySelectorAll<HTMLElement>("th").forEach((cell, index) => {
      const palette =
        index < 5 ? ["#17324d", "#ffffff"] :
        index === 5 ? ["#0f766e", "#ffffff"] :
        index === 6 ? ["#46627d", "#ffffff"] :
        ["#a66a16", "#ffffff"];
      setPrintColors(cell, palette[0], palette[1]);
      cell.style.setProperty("font-weight", "900", "important");
      cell.style.setProperty("border-color", "#ffffff", "important");
    });
    headerRows?.[1]?.querySelectorAll<HTMLElement>("th").forEach((cell, index) => {
      const palette =
        index < 2 ? ["#d8f0ea", "#14564e"] :
        index < 4 ? ["#e5edf5", "#30475e"] :
        ["#f8ebcb", "#704a11"];
      setPrintColors(cell, palette[0], palette[1]);
      cell.style.setProperty("font-weight", "900", "important");
      cell.style.setProperty("border-color", "#8ca3b2", "important");
    });

    paintPrintRows(".revenue-grand-summary-row", "#e2ecf3");
    paintPrintRows(".revenue-chapter-row", "#dce8f0");
    paintPrintRows(".revenue-section-row", "#e4f1ed");
    paintPrintRows(".revenue-item-row", "#f8f0df");
    paintPrintRows(".revenue-detail-row", "#ffffff", "#243746");
    paintPrintRows(".revenue-summary-heading-row", "#d5e2ec", "#17324d");
    paintPrintRows(".revenue-chapter-total-row", "#e9eff3", "#17324d");
    paintPrintRows(".revenue-grand-total-row", "#17324d", "#ffffff");

    // Accent the three financial column groups on every hierarchy level.
    paintPrintCells(
      ".revenue-grand-summary-row td:nth-child(4), .revenue-chapter-row td:nth-child(5), .revenue-section-row td:nth-child(6), .revenue-item-row td:nth-child(6), .revenue-detail-row td:nth-child(7), .revenue-chapter-total-row td:nth-child(3)",
      "#e4f5f0",
      "#14564e",
    );
    paintPrintCells(
      ".revenue-grand-summary-row td:nth-child(6), .revenue-chapter-row td:nth-child(7), .revenue-section-row td:nth-child(8), .revenue-item-row td:nth-child(8), .revenue-detail-row td:nth-child(9), .revenue-chapter-total-row td:nth-child(5)",
      "#edf3fa",
      "#30475e",
    );
    paintPrintCells(
      ".revenue-grand-summary-row td:nth-child(8), .revenue-chapter-row td:nth-child(9), .revenue-section-row td:nth-child(10), .revenue-item-row td:nth-child(10), .revenue-detail-row td:nth-child(11), .revenue-chapter-total-row td:nth-child(7)",
      "#fcf3dd",
      "#704a11",
    );

    // The final grand total remains the strongest visual anchor.
    printTable?.querySelectorAll<HTMLElement>(".revenue-grand-total-row").forEach((row) => {
      row.querySelectorAll<HTMLElement>("td").forEach((cell) => setPrintColors(cell, "#17324d", "#ffffff"));
      const finalCell = row.querySelector<HTMLElement>("td:last-child");
      if (finalCell) setPrintColors(finalCell, "#e9c46a", "#17324d");
      row.style.setProperty("border-top", "3px double #c69a3a", "important");
    });
    // Remove the decorative currency icon only after index-aligned styles have been copied.
    printContent.querySelectorAll(".revenue-currency-icon").forEach((icon) => icon.remove());
    const printHeading = printContent.querySelector<HTMLElement>(".revenue-report-heading");
    if (printHeading) {
      // Preserve the screen header gradient and its foreground styling in print.
      printHeading.style.setProperty("display", "block", "important");
      printHeading.style.setProperty("width", "100%", "important");
      printHeading.style.setProperty("margin", "0 auto 4mm", "important");
      printHeading.style.setProperty("padding", "2mm 0", "important");
      printHeading.style.setProperty("text-align", "right", "important");
      printHeading.style.setProperty("font-family", reportHeadingFontStack, "important");
      printHeading.style.setProperty("page-break-after", "avoid", "important");
      const heading = printHeading.querySelector<HTMLElement>("h2");
      if (heading) {
        heading.style.setProperty("color", "#ffffff", "important");
        heading.style.setProperty("font-family", reportHeadingFontStack, "important");
        heading.style.setProperty("font-size", "18px", "important");
        heading.style.setProperty("font-weight", "900", "important");
      }
      printHeading
        .querySelectorAll<HTMLElement>('[aria-hidden="true"]')
        .forEach((decoration) => decoration.remove());
      const headingLayout = printHeading.querySelector<HTMLElement>(".revenue-heading-layout");
      if (headingLayout) {
        headingLayout.style.setProperty("display", "flex", "important");
        headingLayout.style.setProperty("flex-wrap", "wrap", "important");
        headingLayout.style.setProperty("align-items", "center", "important");
        headingLayout.style.setProperty("justify-content", "space-between", "important");
        headingLayout.style.setProperty("gap", "3px 14px", "important");
      }
      const headingMain = printHeading.querySelector<HTMLElement>(".revenue-heading-main");
      if (headingMain) {
        headingMain.style.setProperty("display", "flex", "important");
        headingMain.style.setProperty("flex-wrap", "wrap", "important");
        headingMain.style.setProperty("align-items", "center", "important");
        headingMain.style.setProperty("gap", "3px 10px", "important");
        if (headingMain.firstElementChild) headingMain.firstElementChild.remove();
      }
      const headingCopy = printHeading.querySelector<HTMLElement>(".revenue-heading-copy");
      if (headingCopy) {
        headingCopy.style.setProperty("display", "flex", "important");
        headingCopy.style.setProperty("flex-wrap", "wrap", "important");
        headingCopy.style.setProperty("align-items", "baseline", "important");
        headingCopy.style.setProperty("gap", "2px 10px", "important");
        headingCopy
          .querySelectorAll<HTMLElement>("p")
          .forEach((paragraph) => paragraph.style.setProperty("margin", "0", "important"));
      }
      const headingMeta = printHeading.querySelector<HTMLElement>(".revenue-heading-meta");
      if (headingMeta) {
        headingMeta.style.setProperty("display", "flex", "important");
        headingMeta.style.setProperty("flex-wrap", "wrap", "important");
        headingMeta.style.setProperty("align-items", "center", "important");
        headingMeta.style.setProperty("gap", "3px 8px", "important");
      }
      printHeading.querySelectorAll("svg").forEach((icon) => icon.remove());
    }
    sourceRows.forEach((sourceRow, rowIndex) => {
      const targetRow = printRows[rowIndex];
      if (!targetRow) return;
      const rowStyle = window.getComputedStyle(sourceRow);
      Array.from(sourceRow.cells).forEach((sourceCell, cellIndex) => {
        const targetCell = targetRow.cells[cellIndex];
        if (!targetCell) return;
        const cellStyle = window.getComputedStyle(sourceCell);
        if (
          cellStyle.backgroundColor === "rgba(0, 0, 0, 0)" &&
          rowStyle.backgroundColor !== "rgba(0, 0, 0, 0)"
        ) {
          targetCell.style.setProperty("background-color", rowStyle.backgroundColor, "important");
        }
        const isHeaderCell = sourceCell.tagName === "TH";
        targetCell.style.setProperty(
          "font-family",
          isHeaderCell
            ? `var(--print-header-font-family, ${reportHeadingFontStack})`
            : `var(--print-data-font-family, ${reportArabicFontStack})`,
          "important",
        );
        targetCell.style.setProperty(
          "font-size",
          isHeaderCell ? "var(--print-header-font-size,16px)" : "var(--print-cell-font-size,16px)",
          "important",
        );
        targetCell.style.setProperty(
          "font-weight",
          isHeaderCell
            ? "var(--print-header-font-weight,900)"
            : "var(--print-data-font-weight,800)",
          "important",
        );
        targetCell.style.setProperty(
          "font-style",
          "var(--print-table-font-style,normal)",
          "important",
        );
        targetCell.style.setProperty(
          "line-height",
          "var(--print-cell-line-height,1.45)",
          "important",
        );
        targetCell.style.setProperty("white-space", "nowrap", "important");
        targetCell.style.setProperty("overflow-wrap", "normal", "important");
        targetCell.style.setProperty("word-break", "keep-all", "important");
        targetCell.style.setProperty("text-align", "center", "important");
        targetCell.style.setProperty("vertical-align", "middle", "important");
      });
    });

    // Re-apply the shared palette after computed source styles are copied.
    // This prevents legacy row backgrounds from overwriting the print/export colors.
    const copiedHeaderRows = printTable?.querySelectorAll<HTMLElement>("thead tr");
    copiedHeaderRows?.[0]?.querySelectorAll<HTMLElement>("th").forEach((cell, index) => {
      const palette =
        index < 5 ? ["#17324d", "#ffffff"] :
        index === 5 ? ["#0f766e", "#ffffff"] :
        index === 6 ? ["#46627d", "#ffffff"] :
        ["#a66a16", "#ffffff"];
      setPrintColors(cell, palette[0], palette[1]);
    });
    copiedHeaderRows?.[1]?.querySelectorAll<HTMLElement>("th").forEach((cell, index) => {
      const palette =
        index < 2 ? ["#d8f0ea", "#14564e"] :
        index < 4 ? ["#e5edf5", "#30475e"] :
        ["#f8ebcb", "#704a11"];
      setPrintColors(cell, palette[0], palette[1]);
    });
    [
      [".revenue-grand-summary-row", "#e2ecf3", "#172f43"],
      [".revenue-chapter-row", "#dce8f0", "#172f43"],
      [".revenue-section-row", "#e4f1ed", "#172f43"],
      [".revenue-item-row", "#f8f0df", "#172f43"],
      [".revenue-detail-row", "#ffffff", "#243746"],
      [".revenue-summary-heading-row", "#d5e2ec", "#17324d"],
      [".revenue-chapter-total-row", "#e9eff3", "#17324d"],
      [".revenue-grand-total-row", "#17324d", "#ffffff"],
    ].forEach(([selector, background, color]) => paintPrintRows(selector, background, color));
    paintPrintCells(
      ".revenue-grand-summary-row td:nth-child(4), .revenue-chapter-row td:nth-child(5), .revenue-section-row td:nth-child(6), .revenue-item-row td:nth-child(6), .revenue-detail-row td:nth-child(7), .revenue-chapter-total-row td:nth-child(3)",
      "#e4f5f0",
      "#14564e",
    );
    paintPrintCells(
      ".revenue-grand-summary-row td:nth-child(6), .revenue-chapter-row td:nth-child(7), .revenue-section-row td:nth-child(8), .revenue-item-row td:nth-child(8), .revenue-detail-row td:nth-child(9), .revenue-chapter-total-row td:nth-child(5)",
      "#edf3fa",
      "#30475e",
    );
    paintPrintCells(
      ".revenue-grand-summary-row td:nth-child(8), .revenue-chapter-row td:nth-child(9), .revenue-section-row td:nth-child(10), .revenue-item-row td:nth-child(10), .revenue-detail-row td:nth-child(11), .revenue-chapter-total-row td:nth-child(7)",
      "#fcf3dd",
      "#704a11",
    );
    printTable?.querySelectorAll<HTMLElement>(".revenue-grand-total-row").forEach((row) => {
      row.querySelectorAll<HTMLElement>("td").forEach((cell) => setPrintColors(cell, "#17324d", "#ffffff"));
      const finalCell = row.querySelector<HTMLElement>("td:last-child");
      if (finalCell) setPrintColors(finalCell, "#e9c46a", "#17324d");
    });

    Array.from(
      printContent.querySelectorAll<HTMLInputElement>(".revenue-main-table input"),
    ).forEach((input, index) => {
      const amount = Number(sourceAmountValues[index] ?? input.value);
      const display = document.createElement("span");
      display.className = "numeric-cell revenue-print-value";
      display.textContent =
        Number.isFinite(amount) && amount !== 0
          ? amount.toLocaleString("en-US", { maximumFractionDigits: 0 })
          : "-";
      display.style.setProperty("display", "block", "important");
      display.style.setProperty("width", "100%", "important");
      display.style.setProperty("text-align", "center", "important");
      input.replaceWith(display);
    });
    printContent.querySelectorAll<HTMLElement>("*").forEach((element) => {
      // Preserve the intentionally white text on the dark report masthead,
      // grouped table headers, and final grand-total band.
      if (element.closest(".revenue-report-heading, .revenue-main-table thead, .revenue-grand-total-row")) return;
      element.style.setProperty("color", "#000000", "important");
    });
    printContent.style.setProperty("color", "#000000", "important");
    printContent.querySelectorAll<HTMLElement>(".revenue-grand-total-row").forEach((row) => {
      row.querySelectorAll<HTMLElement>("td, td *").forEach((element) => {
        element.style.setProperty("color", "#ffffff", "important");
      });
      const finalCell = row.querySelector<HTMLElement>("td:last-child");
      if (finalCell) {
        finalCell.style.setProperty("background-color", "#e9c46a", "important");
        finalCell.querySelectorAll<HTMLElement>("*").forEach((element) => {
          element.style.setProperty("color", "#17324d", "important");
        });
        finalCell.style.setProperty("color", "#17324d", "important");
      }
    });
    const title = "كشف الإيرادات - " + MONTH_NAMES[month - 1] + " - " + year;
    const css =
      reportArabicFontFacesCss +
      "@page { size: A4 landscape; margin: 5mm; }" +
      "* { box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }" +
      "html,body { margin:0; padding:0; direction:rtl; color:#000; font-family:" +
      reportArabicFontStack +
      " !important; font-size:16px; font-weight:800; }" +
      "#revenue-print { width:100%; }" +
      "#revenue-print .revenue-report-heading { display:block !important; width:100% !important; margin:0 auto 3mm !important; padding:1.5mm 0 !important; border-bottom:1.5px solid #334b5e !important; border-radius:0 !important; text-align:right !important; page-break-after:avoid !important; box-shadow:none !important; font-family:" +
      reportHeadingFontStack +
      " !important; font-weight:900 !important; }" +
      "#revenue-print .revenue-heading-layout { display:flex !important; flex-wrap:wrap !important; align-items:center !important; justify-content:space-between !important; gap:2px 12px !important; }" +
      "#revenue-print .revenue-heading-main { display:flex !important; flex-wrap:wrap !important; align-items:center !important; gap:2px 8px !important; }" +
      "#revenue-print .revenue-heading-copy { display:flex !important; flex-wrap:wrap !important; align-items:baseline !important; gap:2px 9px !important; }" +
      "#revenue-print .revenue-heading-copy p { margin:0 !important; color:#334b5e !important; font-family:" +
      reportArabicFontStack +
      " !important; font-size:12px !important; font-weight:800 !important; }" +
      "#revenue-print .revenue-report-heading h2 { margin:0 !important; color:#142b3d !important; font-family:" +
      reportHeadingFontStack +
      " !important; font-size:18px !important; line-height:1.4 !important; font-weight:900 !important; }" +
      "#revenue-print .revenue-heading-meta { display:flex !important; flex-wrap:wrap !important; align-items:center !important; gap:2px 8px !important; }" +
      "#revenue-print .revenue-heading-meta > div { padding:0 !important; box-shadow:none !important; font-family:" +
      reportArabicFontStack +
      " !important; font-size:11px !important; font-weight:800 !important; }" +
      "#revenue-print .revenue-report-heading svg { display:none !important; }" +
      "#revenue-print .overflow-auto,#revenue-print .overflow-x-auto { overflow:visible !important; max-height:none !important; }" +
      "#revenue-print .sticky { position:static !important; }" +
      "#revenue-print table { width:100% !important; min-width:0 !important; table-layout:fixed !important; border-collapse:collapse !important; font-family:" +
      reportArabicFontStack +
      " !important; }" +
      "#revenue-print table col.revenue-resource-col { width:24% !important; }" +
      "#revenue-print table col.revenue-code-col { width:7% !important; }" +
      "#revenue-print table col.revenue-value-col { width:8% !important; }" +
      "#revenue-print table th { font-family:" +
      reportHeadingFontStack +
      " !important; font-size:var(--print-header-font-size,16px) !important; font-weight:900 !important; }" +
      "#revenue-print table td { font-family:" +
      reportArabicFontStack +
      " !important; font-size:var(--print-cell-font-size,16px) !important; font-weight:800 !important; }" +
      "#revenue-print table td:first-child { text-align:center !important; padding-right:6px !important; line-height:1.5 !important; }" +
      "#revenue-print th:nth-child(2),#revenue-print th:nth-child(3),#revenue-print th:nth-child(4),#revenue-print th:nth-child(5),#revenue-print td.numeric-cell { direction:ltr !important; font-variant-numeric:tabular-nums !important; }" +
      "#revenue-print td:first-child { white-space:nowrap !important; overflow-wrap:normal !important; word-break:keep-all !important; font-weight:800 !important; }" +
      "#revenue-print th,#revenue-print td { border:1px solid #000 !important; text-align:center !important; vertical-align:middle !important; padding:4px 3px !important; line-height:var(--print-cell-line-height,1.45) !important; white-space:nowrap !important; overflow-wrap:normal !important; word-break:keep-all !important; }" +
      "#revenue-print th { font-family:" +
      reportHeadingFontStack +
      " !important; font-size:var(--print-header-font-size,16px) !important; font-weight:900 !important; }" +
      "#revenue-print td { font-family:" +
      reportArabicFontStack +
      " !important; font-size:var(--print-cell-font-size,16px) !important; font-weight:800 !important; }" +
      "#revenue-print th *,#revenue-print td * { font-family:inherit !important; font-size:inherit !important; font-weight:inherit !important; white-space:nowrap !important; overflow-wrap:normal !important; word-break:keep-all !important; }" +
      "#revenue-print td.numeric-cell { white-space:nowrap !important; overflow-wrap:normal !important; word-break:keep-all !important; }" +
      "#revenue-print .numeric-cell { direction:ltr; font-variant-numeric:tabular-nums; }" +
      "#revenue-print .shadow,#revenue-print .shadow-sm,#revenue-print .shadow-xl { box-shadow:none !important; }" +
      "@media print { #revenue-print table { page-break-inside:auto; } #revenue-print thead { display:table-header-group; } #revenue-print tr { page-break-inside:avoid; } }";
    const html =
      '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>' +
      title +
      "</title><style>" +
      css +
      '</style></head><body><div id="revenue-print">' +
      printContent.innerHTML +
      "</div></body></html>";
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const opened = openBrowserPrintPreview({
      title,
      preopenedWindow,
      reportDateLabel: String(reportDate),
      tableHtml: parsed.body.innerHTML,
      contentCss: css,
      defaultOrientation: "landscape",
      defaultPageSize: "A4",
      defaultMarginMm: 5,
    });
    if (!opened) alert("تم منع فتح نافذة معاينة الطباعة، يرجى السماح بالنوافذ المنبثقة");
  };

  const triggerRevenueAction = (id: string) => {
    (document.getElementById(id) as HTMLButtonElement | null)?.click();
  };

  const revenueWebActions: WebActionItem[] = [
    {
      label: "طباعة التقرير / حفظ PDF",
      onSelect: () => triggerRevenueAction("revenue-print-action"),
    },
    { label: "تصدير Excel", onSelect: () => triggerRevenueAction("revenue-excel-action") },
    {
      label: "مسح بيانات الإيرادات",
      destructive: true,
      onSelect: () => triggerRevenueAction("revenue-clear-action"),
    },
  ];

  return (
    // الحاوية الخارجية: فرض الاتجاه العربي العام وضمان التباعد العمودي
    <div
      className="mizan-revenue-tab sheet-tabs-ui w-full space-y-3 p-1.5 text-center sm:space-y-5 sm:p-3"
      dir="rtl"
    >
      <style>{`
        ${reportArabicFontFacesCss}
        .mizan-revenue-tab { --revenue-report-font:${reportArabicFontStack}; --revenue-heading-font:${reportHeadingFontStack}; --revenue-body-size:14px; --revenue-header-size:14px; --revenue-mobile-size:13px; }
        .mizan-revenue-tab .revenue-main-table,
        .mizan-revenue-tab .revenue-main-table th,
        .mizan-revenue-tab .revenue-main-table td,
        .mizan-revenue-tab .revenue-main-table input { font-family:var(--revenue-report-font) !important; font-variant-numeric:tabular-nums; }
        .mizan-revenue-tab .revenue-main-table { width:100%; min-width:1120px; table-layout:auto; font-family:var(--revenue-report-font)!important; font-size:var(--revenue-body-size)!important; }
        .mizan-revenue-tab .revenue-main-table th { font-family:var(--revenue-heading-font)!important; font-size:var(--revenue-header-size)!important; font-weight:900!important; }
        .mizan-revenue-tab .revenue-main-table td { font-family:var(--revenue-report-font)!important; font-size:var(--revenue-body-size)!important; font-weight:800!important; line-height:1.5!important; }
        .mizan-revenue-tab .revenue-main-table td.numeric-cell { font-variant-numeric:tabular-nums; white-space:nowrap!important; }
        .mizan-revenue-tab .revenue-main-table col.revenue-resource-col { width:24%; }
        .mizan-revenue-tab .revenue-main-table col.revenue-code-col { width:7%; }
        .mizan-revenue-tab .revenue-main-table col.revenue-value-col { width:8%; }
        .mizan-revenue-tab .revenue-main-table td:first-child { text-align:center !important; white-space:nowrap !important; overflow-wrap:normal !important; word-break:keep-all !important; line-height:1.45 !important; padding:7px 9px !important; }
        .mizan-revenue-tab .revenue-main-table .revenue-chapter-name { white-space:nowrap !important; line-height:1.45 !important; }
        .mizan-revenue-tab .revenue-main-table th { font-family:var(--revenue-report-font)!important; font-weight:700!important; line-height:1.45!important; }
        .mizan-revenue-tab .revenue-report-heading { font-family:var(--revenue-report-font)!important; }
        .mizan-revenue-tab .revenue-heading-layout { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px 18px; }
        .mizan-revenue-tab .revenue-heading-main { display:flex; flex-wrap:wrap; align-items:center; gap:8px 14px; min-width:0; }
        .mizan-revenue-tab .revenue-heading-copy { display:flex; flex-wrap:wrap; align-items:baseline; gap:3px 12px; min-width:0; }
        .mizan-revenue-tab .revenue-heading-copy p { margin:0 !important; }
        .mizan-revenue-tab .revenue-heading-meta { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
        @media (max-width:640px) {
          .mizan-revenue-tab .revenue-main-table { min-width:1120px; table-layout:auto; }
          .mizan-revenue-tab { --revenue-body-size:var(--revenue-mobile-size); --revenue-header-size:13px; }
          .mizan-revenue-tab .revenue-main-table td:first-child { padding:6px 8px !important; }
        }
      `}</style>
      {/* لوحة التحكم والتحقق: تم تغيير لون الحدود هنا أيضاً إلى أسود متناسق */}
      {/* شريط الإجراءات الرئيسية أعلى تبويب الإيرادات */}
      <div className="revenue-action-bar">
        <div className="web-only-actions sm:w-auto">
          <WebActionMenu label="إجراءات الإيرادات" actions={revenueWebActions} />
        </div>
        <div
          className="apk-only-actions revenue-actions-toolbar rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
          role="group"
          aria-label="إجراءات الإيرادات"
        >
          <div className="revenue-actions-buttons">
            <button
              type="button"
              id="revenue-print-action"
              title="طباعة التقرير أو حفظه بصيغة PDF"
              onClick={printRevenue}
              className="revenue-action-button bg-sky-700 text-white hover:bg-sky-800"
            >
              <Printer className="h-4 w-4" />
              <span>طباعة / PDF</span>
            </button>
            <button
              type="button"
              id="revenue-excel-action"
              title="تصدير بيانات الإيرادات إلى Excel"
              onClick={() => exportRevenueStatement(revenueWithoutOpeningBalance, year, reportDate)}
              className="revenue-action-button border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              <span>تصدير Excel</span>
            </button>
            <button
              type="button"
              id="revenue-clear-action"
              title="مسح جميع بيانات الإيرادات"
              onClick={() => {
                if (!confirm("هل أنت متأكد من مسح جميع بيانات الإيرادات؟ لا يمكن التراجع.")) return;
                useStore.setState({ revenue: {} });
              }}
              className="revenue-action-button bg-rose-600 text-white hover:bg-rose-700"
            >
              <Trash2 className="h-4 w-4" />
              <span>مسح البيانات</span>
            </button>
          </div>
        </div>
      </div>

      <div className="revenue-period-controls grid grid-cols-2 items-end gap-1.5 rounded-xl border border-black bg-white p-1.5 shadow-sm sm:flex sm:flex-wrap sm:gap-3 sm:p-4">
        {/* اختيار الشهر */}
        <div className="flex flex-col gap-2 flex-1 min-w-[140px]">
          <label className="text-sm font-bold text-slate-600 flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-sky-600" />
            <span>الشهر المحاسبي</span>
          </label>
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="w-full px-3 py-2.5 text-sm font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-sky-500 focus:bg-white transition-all"
          >
            {MONTH_NAMES.map((n, i) => (
              <option key={i} value={i + 1}>
                {n}
              </option>
            ))}
          </select>
        </div>

        {/* اختيار السنة */}
        <div className="flex flex-col gap-2 flex-1 min-w-[140px]">
          <label className="text-sm font-bold text-slate-600 flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-sky-600" />
            <span>السنة المالية</span>
          </label>
          <input
            type="number"
            value={year}
            onChange={(e) => setFiscalYear(Number(e.target.value) || year)}
            className="w-full px-3 py-2.5 text-sm font-bold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-sky-500 focus:bg-white transition-all text-center"
          />
        </div>
      </div>

      {/* لوحة وعاء الجدول الكبيرة الزجاجية بحدود سوداء */}
      <div
        id="revenue-report-content"
        className="revenue-report-content bg-white rounded-2xl shadow-xl shadow-slate-100/50 border-2 border-black overflow-hidden"
      >
        {/* العنوان الرئيسي الاحترافي لتقرير الإيرادات */}
        <header className="revenue-report-heading relative overflow-hidden border-b-2 border-black bg-slate-100 px-3 py-3 text-black sm:px-6 sm:py-4">
          <div
            className="pointer-events-none absolute -left-8 -top-12 h-36 w-36 rounded-full border-[18px] border-slate-500/10"
            aria-hidden="true"
          />
          <div className="revenue-heading-layout relative">
            <div className="revenue-heading-main min-w-0 text-right">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-500 bg-white shadow-inner sm:h-12 sm:w-12">
                <LayoutGrid className="h-5 w-5 text-slate-900 sm:h-6 sm:w-6" />
              </div>
              <div className="revenue-heading-copy">
                <p className="text-[11px] font-bold tracking-wide text-sky-100 sm:text-xs">
                  التقارير المالية
                </p>
                <h2 className="font-cairo text-lg font-black leading-tight tracking-wide sm:text-2xl">
                  {SCHEMA.title}
                </h2>
                <p className="text-xs font-semibold text-sky-100 sm:text-sm">{SCHEMA.office}</p>
              </div>
            </div>
            <div className="revenue-heading-meta">
              <div className="flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold shadow-sm sm:text-sm">
                <Calendar className="h-4 w-4 shrink-0 text-cyan-100" />
                <span>
                  عن شهر {MONTH_NAMES[month - 1]} {year}م
                </span>
              </div>
              <div className="rounded-lg border border-white/25 bg-white px-3 py-2 text-xs font-extrabold text-sky-950 shadow-sm sm:text-sm">
                تاريخ التقرير: {String(reportDate)}
              </div>
            </div>
          </div>
        </header>

        {/* صندوق الحماية من الضيق: الجدول والحدود كلها سوداء واحتواء الخلايا تلقائي */}
        <div className="revenue-table-scroll w-full overflow-auto max-h-[72vh] [-ms-overflow-style:none] [scrollbar-width:thin] relative">
          <table className="revenue-main-table min-w-full table-auto text-center border-collapse text-sm sm:text-base font-bold border border-black">
            <colgroup>
              <col className="revenue-resource-col" />
              <col className="revenue-code-col" />
              <col className="revenue-code-col" />
              <col className="revenue-code-col" />
              <col className="revenue-code-col" />
              {Array.from({ length: 6 }, (_, index) => (
                <col key={`revenue-value-${index}`} className="revenue-value-col" />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-20 shadow-sm">
              <tr className="bg-slate-100 text-slate-700 font-bold border-b-2 border-black">
                <th
                  rowSpan={2}
                  className="border border-black text-center whitespace-normal !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  بيان الموارد
                </th>
                <th
                  rowSpan={2}
                  className="border border-black text-center whitespace-normal !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  الباب
                </th>
                <th
                  rowSpan={2}
                  className="border border-black text-center whitespace-normal !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  الفصل
                </th>
                <th
                  rowSpan={2}
                  className="border border-black text-center whitespace-normal !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  البند
                </th>
                <th
                  rowSpan={2}
                  className="border border-black text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  النوع
                </th>
                <th
                  colSpan={2}
                  className="border border-black text-center bg-sky-50/50 text-sky-900 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  الشهر الجاري
                </th>
                <th
                  colSpan={2}
                  className="border border-black text-center bg-slate-50 text-slate-800 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  الأشهر السابقة
                </th>
                <th
                  colSpan={2}
                  className="border border-black text-center bg-emerald-50/50 text-emerald-900 whitespace-normal !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  الجملــة والتراكمي
                </th>
              </tr>
              <tr className="bg-slate-50 text-slate-500 font-bold border-b-2 border-black">
                <th className="border border-black text-center whitespace-normal !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  ف
                </th>
                <th className="border border-black text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  ريال
                </th>
                <th className="border border-black text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  ف
                </th>
                <th className="border border-black text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  ريال
                </th>
                <th className="border border-black text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  ف
                </th>
                <th className="border border-black text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  ريال
                </th>
              </tr>
            </thead>
            <tbody className="font-medium">
              {/* السطر الإجمالي العلوي السريع */}
              <tr className="revenue-grand-summary-row bg-sky-700/[0.04] font-bold text-sky-950 border-b-2 border-black">
                {" "}
                <td className="border border-black text-center font-cairo whitespace-normal !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  إجمالي الموارد العامة للوحدة
                </td>
                <td
                  colSpan={4}
                  className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-normal"
                ></td>
                <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-normal"></td>
                <td className="border border-black numeric-cell font-mono text-center text-sky-700 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  {cellNum(data.grandCur)}
                </td>
                <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                <td className="border border-black numeric-cell font-mono text-center text-slate-600 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  {cellNum(data.grandPrev)}
                </td>
                <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                <td className="numeric-cell font-mono text-center text-emerald-700 bg-emerald-50/30 border border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  {cellNum(data.grandCur + data.grandPrev)}
                </td>
              </tr>

              {SCHEMA.chapters.map((ch) =>
                ch.sections.length === 0 ? null : (
                  <Fragment key={`ch-${ch.no}`}>
                    {/* مستوى الأبواب الرئيسية */}
                    <tr className="revenue-chapter-row bg-slate-100/80 font-bold text-slate-900 border-b border-black">
                      <td
                        className={`revenue-chapter-name border border-black text-center text-sky-950 font-cairo font-black whitespace-nowrap ${ch.no === 1 ? "bg-slate-100" : "bg-gradient-to-l from-amber-100 via-yellow-50 to-sky-100"} !px-2 !py-2 sm:!px-3 sm:!py-2.5 !text-base sm:!text-lg`}
                      >
                        {ch.longTitle || ch.title}
                      </td>
                      <td className="border border-black text-center numeric-cell font-bold text-sky-800 bg-sky-50/20 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                        {ch.no}
                      </td>
                      <td
                        colSpan={3}
                        className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"
                      ></td>
                      <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                      <td className="border border-black numeric-cell font-mono text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                        {cellNum(data.chaptersAgg[ch.no].cur)}
                      </td>
                      <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                      <td className="border border-black numeric-cell font-mono text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                        {cellNum(data.chaptersAgg[ch.no].prev)}
                      </td>
                      <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                      <td className="numeric-cell font-mono text-center bg-slate-200/40 border border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                        {cellNum(data.chaptersAgg[ch.no].tot)}
                      </td>
                    </tr>

                    {ch.sections.map((sec) => (
                      <Fragment key={`sec-${ch.no}-${sec.no}`}>
                        {/* مستوى الفصول الفرعية */}
                        <tr className="revenue-section-row bg-slate-50 font-semibold text-slate-800 border-b border-black">
                          <td className="border border-black text-center text-slate-800 font-bold whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                            {sec.title}
                          </td>
                          <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-normal"></td>
                          <td className="border border-black text-center numeric-cell text-slate-600 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                            {sec.no}
                          </td>
                          <td
                            colSpan={2}
                            className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"
                          ></td>
                          <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                          <td className="border border-black numeric-cell font-mono text-center text-slate-600 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                            {cellNum(data.sectionsAgg[`${ch.no}-${sec.no}`].cur)}
                          </td>
                          <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                          <td className="border border-black numeric-cell font-mono text-center text-slate-500 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                            {cellNum(data.sectionsAgg[`${ch.no}-${sec.no}`].prev)}
                          </td>
                          <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                          <td className="numeric-cell font-mono text-center text-slate-700 border border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                            {cellNum(data.sectionsAgg[`${ch.no}-${sec.no}`].tot)}
                          </td>
                        </tr>

                        {sec.items.map((it) => (
                          <Fragment key={`it-${ch.no}-${sec.no}-${it.no}`}>
                            {/* مستوى البنود */}
                            <tr className="revenue-item-row bg-white text-slate-700 border-b border-black">
                              <td className="border border-black text-center text-indigo-800 font-bold whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                {it.title}
                              </td>
                              <td
                                colSpan={2}
                                className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"
                              ></td>
                              <td className="border border-black text-center numeric-cell text-slate-500 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                {it.no}
                              </td>
                              <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                              <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                              <td className="border border-black numeric-cell font-mono text-cente text-slate-600 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                {cellNum(data.itemsAgg[`${ch.no}-${sec.no}-${it.no}`].cur)}
                              </td>
                              <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                              <td className="border border-black numeric-cell font-mono text-cente text-slate-500 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                {cellNum(data.itemsAgg[`${ch.no}-${sec.no}-${it.no}`].prev)}
                              </td>
                              <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                              <td className="numeric-cell font-mono text-cente text-slate-700 border border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                {cellNum(data.itemsAgg[`${ch.no}-${sec.no}-${it.no}`].tot)}
                              </td>
                            </tr>

                            {it.types.map((t) => {
                              const k = typeKey(ch.no, sec.no, it.no, t.no);
                              const v = data.types[k];
                              return (
                                /* مستوى الأنواع القابلة للتعديل والمدخلات */
                                <tr
                                  key={k}
                                  className="revenue-detail-row bg-white hover:bg-sky-50/40 transition-colors text-slate-600 border-b border-black"
                                >
                                  <td className="border border-black text-center text-slate-500 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                    {t.title}
                                  </td>
                                  <td
                                    colSpan={3}
                                    className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"
                                  ></td>
                                  <td className="border border-black text-center numeric-cell text-slate-400 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                    {codeNum(t.no)}
                                  </td>
                                  <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>

                                  {/* خانة إدخال المبلغ للشهر الجاري المعدلة بصرياً بالكامل */}
                                  <td className="border border-black bg-sky-50/10 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                    <div className="relative flex items-center min-w-[100px]">
                                      <input
                                        type="number"
                                        value={v.cur || ""}
                                        onChange={(e) =>
                                          setRevenue(year, month, k, Number(e.target.value) || 0)
                                        }
                                        className="w-full pl-6 pr-2 py-1 bg-white border border-slate-200 rounded-lg numeric-cell font-mono text-cente font-bold text-sky-950 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 shadow-sm transition-all"
                                        placeholder="0"
                                      />
                                      <DollarSign className="revenue-currency-icon w-3 h-3 text-slate-300 absolute cente-2" />
                                    </div>
                                  </td>

                                  <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                                  <td className="border border-black numeric-cell font-mono text-center text-slate-500 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                    {cellNum(v.prev)}
                                  </td>
                                  <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                                  <td className="numeric-cell font-mono text-center text-slate-800 font-semibold border border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                                    {cellNum(v.tot)}
                                  </td>
                                </tr>
                              );
                            })}
                          </Fragment>
                        ))}
                      </Fragment>
                    ))}
                  </Fragment>
                ),
              )}

              {/* مجاميع الأبواب النهائية الثابتة (Subtotals) */}
              <tr className="revenue-summary-heading-row bg-slate-100 font-bold text-slate-800 border-t-2 border-black border-b border-black">
                <td
                  colSpan={5}
                  className="text-center font-cairo bg-slate-200/50 text-slate-900 border-l border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  ملخص مجاميع الحسابات والأبواب
                </td>
                <td
                  colSpan={6}
                  className="border border-black px-0.5 py-1 sm:px-1 sm:py-1 !text-[10px] sm:!text-xs !whitespace-nowrap"
                ></td>
              </tr>
              {SCHEMA.chapters.map((ch) => {
                const agg = data.chaptersAgg[ch.no] || { cur: 0, prev: 0, tot: 0 };
                const order = ["اﻷول", "الثاني", "الثالث", "الرابع", "الخامس"];
                return (
                  <tr
                    key={`subt-${ch.no}`}
                    className="revenue-chapter-total-row bg-slate-50/80 font-bold text-slate-700 border-b border-black"
                  >
                    <td
                      colSpan={5}
                      className="border border-black text-center whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                    >
                      جملة ايرادات الباب {order[ch.no - 1]} : {ch.title}
                    </td>
                    <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                    <td className="border border-black numeric-cell font-mono text-center text-sky-700 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                      {cellNum(agg.cur)}
                    </td>
                    <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                    <td className="border border-black numeric-cell font-mono text-center text-slate-500 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                      {cellNum(agg.prev)}
                    </td>
                    <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                    <td className="numeric-cell font-mono text-center text-slate-900 bg-slate-200/30 border border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                      {cellNum(agg.tot)}
                    </td>
                  </tr>
                );
              })}

              {/* السطر الختامي: المجموع العام للموارد */}
              <tr className="revenue-grand-total-row bg-gradient-to-r from-sky-50 to-sky-50 font-black text-sky-950 border-t-4 border-black">
                <td
                  colSpan={5}
                  className="border border-black text-center font-cairo tracking-wide text-sky-900 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base"
                >
                  الإجمالي العام والنهائي لجميع موارد المجلس
                </td>
                <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                <td className="border border-black numeric-cell font-mono text-center text-sky-700 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  {cellNum(data.grandCur)}
                </td>
                <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                <td className="border border-black numeric-cell font-mono text-center text-slate-600 whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  {cellNum(data.grandPrev)}
                </td>
                <td className="border border-black !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base whitespace-nowrap"></td>
                <td className="numeric-cell font-mono text-center text-emerald-800 bg-emerald-50 border border-black whitespace-nowrap !px-1 !py-1.5 sm:!px-2 sm:!py-2 !text-sm sm:!text-base">
                  {cellNum(data.grandCur + data.grandPrev)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
