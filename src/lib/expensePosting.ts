export type ExpensePostingRow = { n: string; lv: string };

const normalizeExpenseText = (value: unknown): string =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[\s_-]+/g, "");

/** Parse supported ledger date formats without timezone-dependent Date parsing. */
export function parseExpensePostingDate(
  value: unknown,
): { year: number; monthIndex: number } | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return { year: value.getFullYear(), monthIndex: value.getMonth() };
  }
  const text = String(value ?? "").trim();
  if (!text) return null;
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|\s)/);
  const dmy = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:$|\s)/);
  const year = iso ? Number(iso[1]) : dmy ? Number(dmy[3]) : NaN;
  const month = iso ? Number(iso[2]) : dmy ? Number(dmy[2]) : NaN;
  const day = iso ? Number(iso[3]) : dmy ? Number(dmy[1]) : NaN;
  if (
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 2100 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > new Date(year, month, 0).getDate()
  ) {
    return null;
  }
  return { year, monthIndex: month - 1 };
}

/**
 * Resolve a ledger description only when it identifies one unambiguous leaf.
 * Codes take precedence; duplicate leaf names are intentionally left unresolved.
 */
export function findExpensePostingRow(
  description: unknown,
  rows: ExpensePostingRow[],
  codes: string[],
): number {
  const value = normalizeExpenseText(description);
  if (!value) return -1;

  const codeByNormalized = new Map<string, number[]>();
  codes.forEach((code, index) => {
    if (!code || rows[index]?.lv !== "type") return;
    const key = normalizeExpenseText(code);
    codeByNormalized.set(key, [...(codeByNormalized.get(key) ?? []), index]);
  });

  const codeMatches = [...value.matchAll(/(?:^|[^0-9])(\d+(?:\.\d+){2,3})(?=$|[^0-9])/g)]
    .flatMap((match) => codeByNormalized.get(normalizeExpenseText(match[1])) ?? []);
  const uniqueCodeMatches = [...new Set(codeMatches)];
  if (uniqueCodeMatches.length === 1) return uniqueCodeMatches[0];
  if (uniqueCodeMatches.length > 1) return -1;

  const exactMatches = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.lv === "type" && normalizeExpenseText(row.n) === value)
    .map(({ index }) => index);
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1) return -1;

  // A longer description is accepted only if exactly one unique leaf label is
  // present and that label itself is not duplicated in the chart of accounts.
  const contained = rows
    .map((row, index) => ({ row, index, name: normalizeExpenseText(row.n) }))
    .filter(
      ({ row, name }) => row.lv === "type" && name.length >= 5 && value.includes(name),
    );
  const distinctNames = [...new Set(contained.map(({ name }) => name))];
  if (distinctNames.length !== 1) return -1;
  const matches = contained.filter(({ name }) => name === distinctNames[0]);
  return matches.length === 1 ? matches[0].index : -1;
}
