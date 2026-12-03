import { reportDataFontStack, reportHeadingFontStack } from "./reportArabicFonts";

const buildLedgerPrintCss = (className: string) => {
  const table = `#tableContainer table.${className}`;
  return `
    ${table} {
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
      table-layout: auto !important;
      box-sizing: border-box !important;
      border-collapse: collapse !important;
      border-spacing: 0 !important;
      direction: rtl !important;
      margin-inline: auto !important;
      font-family: ${reportDataFontStack} !important;
      color: #000000 !important;
    }
    ${table} thead { display: table-header-group !important; }
    ${table} tfoot { display: table-footer-group !important; }
    ${table} thead, ${table} thead tr, ${table} thead th {
      position: static !important;
      inset: auto !important;
      z-index: auto !important;
      transform: none !important;
      box-shadow: none !important;
    }
    ${table} :is(th, td) {
      box-sizing: border-box !important;
      min-width: 0 !important;
      max-width: none !important;
      height: auto !important;
      padding: var(--print-cell-padding, 3px 4px) !important;
      text-align: center !important;
      vertical-align: middle !important;
      line-height: var(--print-cell-line-height, 1.4) !important;
      overflow: visible !important;
      hyphens: none !important;
    }
    ${table} thead th {
      font-family: ${reportHeadingFontStack} !important;
      font-size: var(--print-header-font-size, 14px) !important;
      font-weight: 900 !important;
      white-space: normal !important;
      overflow-wrap: break-word !important;
      word-break: normal !important;
    }
    ${table} tbody td, ${table} tfoot td {
      font-family: ${reportDataFontStack} !important;
      font-size: var(--print-cell-font-size, 14px) !important;
      font-weight: 800 !important;
      white-space: normal !important;
      overflow-wrap: break-word !important;
      word-break: normal !important;
      font-variant-numeric: tabular-nums !important;
    }
    ${table} :is(th, td):is(.numeric-cell, .date-cell, .num, .idx, .compact-cell, .ref-cell, .font-mono),
    ${table} :is(th, td)[data-col-key*="amount" i],
    ${table} :is(th, td)[data-col-key*="date" i],
    ${table} :is(th, td)[data-col-key*="no" i] {
      white-space: nowrap !important;
      overflow-wrap: normal !important;
      word-break: keep-all !important;
      font-variant-numeric: tabular-nums !important;
    }
    ${table} tbody tr {
      height: auto !important;
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
  `;
};

/** Table-class-specific rules: styling one ledger cannot cascade into another. */
export const ledgerPrintIsolationCss = [
  buildLedgerPrintCss("hafiza-ledger-table"),
  buildLedgerPrintCss("accounts-ledger-table"),
  buildLedgerPrintCss("journal-ledger-table"),
].join("\n");