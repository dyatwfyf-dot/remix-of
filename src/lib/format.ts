export const fmt = (n: number | undefined | null) => {
  if (n === undefined || n === null || isNaN(Number(n))) return "";
  return Number(n).toLocaleString("en-US");
};

export const today = () => new Date().toISOString().slice(0, 10);

export const arDate = (s?: string) => {
  if (!s) return "";
  try {
    const d = new Date(s);
    if (isNaN(d.getTime())) return s;
    return d.toLocaleDateString("ar-EG-u-nu-latn", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    return s;
  }
};

/** Format a monetary value with thousands separators and no decimal places. */
export const formatMoney = (value?: number | string | null): string =>
  (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    useGrouping: true,
  });

/** Format a date using the same local-calendar semantics as the UI. */
export const formatLocalDate = (value?: string | Date | null, fallback = "غير محدد"): string => {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString("ar-YE");
};

/** ISO date based on the device's local calendar, not UTC. */
export const todayLocal = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

/** Return the digit-only form used when comparing legacy date strings. */
export const cleanDateDigits = (value: unknown): string =>
  String(value ?? "").replace(/[^\\d]/g, "");

/** Format a calendar date as DD/MM/YYYY for legacy financial statements. */
export const formatDateDmy = (date: Date): string =>
  String(date.getDate()).padStart(2, "0") +
  "/" +
  String(date.getMonth() + 1).padStart(2, "0") +
  "/" +
  date.getFullYear();
