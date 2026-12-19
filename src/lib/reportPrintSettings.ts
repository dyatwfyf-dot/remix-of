export type ReportPrintPaper = "A4" | "A3" | "Letter";
export type ReportPrintOrientation = "portrait" | "landscape";

/** Preserve explicit choices; infer geometry only when the caller omitted it. */
export function resolveReportPrintSettings(
  options: {
    pageSize?: ReportPrintPaper;
    orientation?: ReportPrintOrientation;
    marginMm?: number;
  },
  columnCount: number,
) {
  return {
    pageSize: options.pageSize ?? "A4",
    orientation: options.orientation ?? (columnCount > 7 ? "landscape" : "portrait"),
    marginMm: Number.isFinite(options.marginMm)
      ? Math.max(0, Math.min(30, options.marginMm ?? 3))
      : 3,
  };
}
