import monthlySchema from "@/data/monthlyStatement.json";
import { TEMPLATE } from "@/lib/journalTemplate";

type StatementGroup = { title: string; accounts: string[] };
const GROUPS = (monthlySchema as { groups: StatementGroup[] }).groups;
const ACCOUNTS = GROUPS.flatMap((group) => group.accounts);

export type StatementMatchOptions = {
  side?: "debit" | "credit";
  col?: string;
  section?: string;
};

export const normForMatch = (value: string): string =>
  String(value ?? "")
    .replace(/[\\u064B-\\u0652\\u0670\\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[ىي]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ء/g, "")
    .replace(/ح\\s*[\\/\\\\]\\s*/g, "حساب ")
    .replace(/[()\\[\\]{}<>.,،؛:!؟?\\-_/\\\\+*=|]/g, " ")
    .replace(/\\s+/g, " ")
    .trim();

const coreName = (value: string) =>
  normForMatch(value).replace(/^(?:حسابات|حساب|ح)\\s+/, "").trim();
const tokens = (value: string) => coreName(value).split(" ").filter(Boolean);

const ACCOUNT_INDEX = ACCOUNTS.map((name) => ({
  name,
  normalized: normForMatch(name),
  core: coreName(name),
  tokens: tokens(name),
}));

const CHAPTER_TO_STATEMENT_ACCOUNT: Record<string, string> = {
  [normForMatch("الباب الاول")]: "الاستخدامات",
  [normForMatch("الباب الأول")]: "الاستخدامات",
  [normForMatch("باب اول")]: "الاستخدامات",
  [normForMatch("باب أول")]: "الاستخدامات",
  [normForMatch("الباب 1")]: "الاستخدامات",
  [normForMatch("باب 1")]: "الاستخدامات",
  [normForMatch("الباب الاول (الأجور والمرتبات)")]: "الاستخدامات",
  [normForMatch("الباب الأول (الأجور والمرتبات)")]: "الاستخدامات",
  [normForMatch("الأجور والمرتبات")]: "الاستخدامات",
  [normForMatch("الاجور والمرتبات")]: "الاستخدامات",
  [normForMatch("نفقات الباب الاول")]: "الاستخدامات",
  [normForMatch("نفقات الباب الأول")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الاول")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الأول")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الاول")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الأول")]: "الاستخدامات",

  [normForMatch("الباب الثاني")]: "الاستخدامات",
  [normForMatch("باب ثاني")]: "الاستخدامات",
  [normForMatch("الباب 2")]: "الاستخدامات",
  [normForMatch("باب 2")]: "الاستخدامات",
  [normForMatch("الباب الثاني (النفقات التشغيلية)")]: "الاستخدامات",
  [normForMatch("النفقات التشغيلية")]: "الاستخدامات",
  [normForMatch("نفقات تشغيلية")]: "الاستخدامات",
  [normForMatch("نفقات الباب الثاني")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الثاني")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الثاني")]: "الاستخدامات",

  [normForMatch("الباب الاول والباب الثاني")]: "الاستخدامات",
  [normForMatch("الباب الأول والباب الثاني")]: "الاستخدامات",
  [normForMatch("الباب الاول والثاني")]: "الاستخدامات",
  [normForMatch("الباب الأول والثاني")]: "الاستخدامات",

  [normForMatch("الباب الثالث")]: "الموارد",
  [normForMatch("باب ثالث")]: "الموارد",
  [normForMatch("الباب 3")]: "الموارد",
  [normForMatch("باب 3")]: "الموارد",
  [normForMatch("الباب الثالث (الدعم والموارد)")]: "الموارد",
  [normForMatch("الدعم والموارد")]: "الموارد",
  [normForMatch("دعم وموارد")]: "الموارد",
  [normForMatch("الموارد")]: "الموارد",
  [normForMatch("موارد الباب الثالث")]: "الموارد",

  [normForMatch("الباب الرابع")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("باب رابع")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("الباب 4")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("باب 4")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("الباب الرابع (اكتساب الأصول غير المالية)")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("اكتساب الأصول غير المالية")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("اكتساب الاصول غير الماليه")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("شراء أصول")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("شراء اصول")]: "حساب اكتساب الأصول غير المالية",

  [normForMatch("ح/ النقدية")]: "حساب النقدية",
  [normForMatch("ح/ النقدية للصندوق")]: "حساب النقدية",
  [normForMatch("النقدية")]: "حساب النقدية",
  [normForMatch("البنك موارد")]: "حساب البنك موارد",
  [normForMatch("بنك موارد")]: "حساب البنك موارد",
  [normForMatch("البنك موارد محلية")]: "حساب البنك موارد محلية",
  [normForMatch("بنك موارد محلية")]: "حساب البنك موارد محلية",
  [normForMatch("البنك استخدامات")]: "حساب البنك استخدامات",
  [normForMatch("بنك استخدامات")]: "حساب البنك استخدامات",
  [normForMatch("حساب البنك اكتساب اصول غير مالية")]: "حساب البنك اكتساب أصول غير مالية محلية",
  [normForMatch("حساب النفقات المقدمة عن سلع وخدمات")]:
    "حساب النفقات المقدمة عن سلع وخدمات وممتلكات",
  [normForMatch("حساب دائنون التزمات قائمة")]: "حساب دائنون التزامات قائمة",
};

export function matchStatementAccount(raw: string): string | null {
  if (!raw) return null;
  const n = normForMatch(raw);
  if (!n) return null;

  const chapterMatch = CHAPTER_TO_STATEMENT_ACCOUNT[n];
  if (chapterMatch) return chapterMatch;

  const exact = ALL_STATEMENT_NORM.find((a) => a.norm === n);
  if (exact) return exact.name;

  // لا نستخدم أول نتيجة جزئية؛ فقد تتشابه أسماء حسابات متعددة (مثل حسابات البنك).
  const partialMatches = ALL_STATEMENT_NORM.filter((a) => n.includes(a.norm));
  if (partialMatches.length) {
    const longestLength = Math.max(...partialMatches.map((a) => a.norm.length));
    const longest = partialMatches.filter((a) => a.norm.length === longestLength);
    if (longest.length === 1) return longest[0].name;
  }

  // المطابقة التقريبية لا تعتمد إلا إذا كانت النتيجة فريدة ومرتفعة الثقة.
  const rawToks = tokensForMatch(raw);
  if (!rawToks.length) return null;
  const scored = ALL_STATEMENT_NORM.filter((a) => a.toks.length > 0)
    .map((a) => {
      const common = a.toks.filter((t) => rawToks.includes(t)).length;
      return { name: a.name, score: common / Math.max(a.toks.length, rawToks.length) };
    })
    .filter((a) => a.score >= 0.85)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[0].score === scored[1].score) return null;
  return scored[0].name;
}


const SIDE_SPECIFIC: Record<string, { debit: string; credit: string }> = {
  [normForMatch("الباب الاول")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب الثاني")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("باب اول")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("باب ثاني")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب 1")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب 2")]: { debit: "الاستخدامات", credit: "الموارد" },
};

const EXPLICIT_ALIASES: Record<string, string> = {
  [normForMatch("حساب الأمانات")]: "حساب الأمانات",
  [normForMatch("حساب التأمينات")]: "حساب التأمينات المتنوعة",
  [normForMatch("حساب الدائنين")]: "حساب الدائنين (مالية)",
  [normForMatch("حساب الموردين")]: "حساب الموردين",
  [normForMatch("حساب الإيرادات")]: "حساب الإيرادات",
  [normForMatch("حساب رسوم اختبارات البورد")]: "حساب رسوم اختبارات البورد",
  [normForMatch("حساب رسوم الاختبارات")]: "حساب رسوم الاختبارات",
  [normForMatch("حساب الرسوم والإيرادات الأخرى")]: "حساب الرسوم والإيرادات الأخرى",
  [normForMatch("حساب البنك إيرادات")]: "حساب البنك إيرادات",
  [normForMatch("حساب الدفعات المقدمة من الغير")]: "حساب الدفعات المقدمة من الغير",
  [normForMatch("حساب المرتبات والأجور المستحقة")]: "حساب المرتبات والأجور المستحقة",
  [normForMatch("حساب الاستقطاعات")]: "حساب الاستقطاعات",
  [normForMatch("حساب الضرائب المستحقة")]: "حساب الضرائب المستحقة",
  [normForMatch("حساب التأمينات الاجتماعية")]: "حساب التأمينات الاجتماعية",
};

const COLUMN_META = new Map(TEMPLATE.cols.map((column) => [column.col.toUpperCase(), column]));
const isGenericAmountColumn = (value: string) => ["مدينة", "دائنة"].includes(normForMatch(value));

export function matchStatementAccount(
  raw: string,
  opts: StatementMatchOptions = {},
): string | null {
  if (!raw?.trim()) return null;
  const normalized = normForMatch(raw);
  if (!normalized) return null;
  const colMeta = opts.col ? COLUMN_META.get(opts.col.toUpperCase()) : undefined;
  const section = normForMatch(opts.section || colMeta?.section || "");
  const col = (opts.col || "").toUpperCase();

  if (isGenericAmountColumn(raw)) return null;

  const chapter = SIDE_SPECIFIC[normalized];
  if (chapter) {
    if (["F", "G"].includes(col) || section === normForMatch("الاستخدامات")) {
      if (opts.side === "credit" && !["F", "G"].includes(col)) return chapter.credit;
      return chapter.debit;
    }
    if (["BA", "BB"].includes(col) || section === normForMatch("الموارد")) return chapter.credit;
    if (opts.side) return chapter[opts.side];
    return null;
  }

  const explicit = EXPLICIT_ALIASES[normalized] || CHAPTER_TO_STATEMENT_ACCOUNT[normalized];
  if (explicit && ACCOUNT_INDEX.some((account) => account.name === explicit)) return explicit;

  const exact = ACCOUNT_INDEX.filter((account) =>
    account.normalized === normalized || account.core === coreName(raw)
  );
  if (exact.length === 1) return exact[0].name;
  if (exact.length > 1) return null;

  const core = coreName(raw);
  const partial = ACCOUNT_INDEX.filter((account) =>
    account.core.length >= 8 && (core === account.core || core.includes(account.core) || account.core.includes(core))
  ).sort((a, b) => b.core.length - a.core.length);
  if (partial.length && (partial.length === 1 || partial[0].core.length > partial[1].core.length)) {
    return partial[0].name;
  }

  const rawTokens = tokens(raw);
  if (!rawTokens.length) return null;
  const scored = ACCOUNT_INDEX.map((account) => {
    const overlap = account.tokens.filter((token) => rawTokens.includes(token)).length;
    return { name: account.name, score: overlap / Math.max(account.tokens.length, rawTokens.length) };
  }).filter((item) => item.score >= 0.9).sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[0].score === scored[1].score)) return null;
  return scored[0].name;
}

export const getStatementAccountSuggestions = (raw: string, limit = 5) => {
  const rawTokens = tokens(raw);
  if (!rawTokens.length) return [];
  return ACCOUNT_INDEX.map((account) => ({
    name: account.name,
    score: account.tokens.filter((token) => rawTokens.includes(token)).length /
      Math.max(account.tokens.length, rawTokens.length),
  })).filter((item) => item.score > 0.25).sort((a, b) => b.score - a.score).slice(0, limit);
};
