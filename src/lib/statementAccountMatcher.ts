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
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[ىي]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ء/g, "")
    .replace(/ح\s*[\/\\]\s*/g, "حساب ")
    .replace(/[()\[\]{}<>.,،؛:!؟?\-_/\\+*=|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const coreName = (value: string) =>
  normForMatch(value)
    .replace(/^(?:حسابات|حساب|ح)\s+/, "")
    .trim();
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

const MONTHLY_EXACT_ALIASES: Record<string, string> = {
  // ── الباب الأول والباب الثاني (الاستخدامات) ──
  [normForMatch("الباب الاول")]: "الاستخدامات",
  [normForMatch("الباب الأول")]: "الاستخدامات",
  [normForMatch("باب اول")]: "الاستخدامات",
  [normForMatch("باب أول")]: "الاستخدامات",
  [normForMatch("الباب 1")]: "الاستخدامات",
  [normForMatch("باب 1")]: "الاستخدامات",
  [normForMatch("الباب1")]: "الاستخدامات",
  [normForMatch("الأجور والمرتبات")]: "الاستخدامات",
  [normForMatch("الاجور والمرتبات")]: "الاستخدامات",
  [normForMatch("اجور ومرتبات")]: "الاستخدامات",
  [normForMatch("مرتبات واجور")]: "الاستخدامات",
  [normForMatch("نفقات الباب الاول")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الاول")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الاول")]: "الاستخدامات",

  [normForMatch("الباب الثاني")]: "الاستخدامات",
  [normForMatch("باب ثاني")]: "الاستخدامات",
  [normForMatch("الباب 2")]: "الاستخدامات",
  [normForMatch("باب 2")]: "الاستخدامات",
  [normForMatch("الباب2")]: "الاستخدامات",
  [normForMatch("النفقات التشغيلية")]: "الاستخدامات",
  [normForMatch("نفقات تشغيلية")]: "الاستخدامات",
  [normForMatch("نفقات التشغيل")]: "الاستخدامات",
  [normForMatch("مصاريف تشغيلية")]: "الاستخدامات",
  [normForMatch("نفقات الباب الثاني")]: "الاستخدامات",
  [normForMatch("استخدامات الباب الثاني")]: "الاستخدامات",
  [normForMatch("الاستخدامات - الباب الثاني")]: "الاستخدامات",

  [normForMatch("الباب الاول والثاني")]: "الاستخدامات",
  [normForMatch("الباب الأول والثاني")]: "الاستخدامات",
  [normForMatch("الباب الاول والباب الثاني")]: "الاستخدامات",

  // ── الباب الثالث (الموارد) ──
  [normForMatch("الباب الثالث")]: "الموارد",
  [normForMatch("باب ثالث")]: "الموارد",
  [normForMatch("الباب 3")]: "الموارد",
  [normForMatch("باب 3")]: "الموارد",
  [normForMatch("الباب3")]: "الموارد",
  [normForMatch("الدعم والموارد")]: "الموارد",
  [normForMatch("دعم وموارد")]: "الموارد",
  [normForMatch("الموارد")]: "الموارد",
  [normForMatch("موارد الباب الثالث")]: "الموارد",
  [normForMatch("الايرادات")]: "الموارد",
  [normForMatch("الإيرادات")]: "الموارد",

  // ── الباب الرابع (اكتساب الأصول غير المالية) ──
  [normForMatch("الباب الرابع")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("باب رابع")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("الباب 4")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("باب 4")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("الباب4")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("اكتساب الأصول غير المالية")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("اكتساب الاصول غير الماليه")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("شراء أصول")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("شراء اصول")]: "حساب اكتساب الأصول غير المالية",
  [normForMatch("الاصول غير المالية")]: "حساب اكتساب الأصول غير المالية",

  // ── النقدية والبنوك والحسابات الوسيطة ──
  [normForMatch("النقدية")]: "حساب النقدية",
  [normForMatch("نقدية")]: "حساب النقدية",
  [normForMatch("نقدية بالصندوق")]: "حساب النقدية",
  [normForMatch("صندوق المركز")]: "حساب النقدية",
  [normForMatch("الصندوق")]: "حساب النقدية",
  [normForMatch("صندوق")]: "حساب النقدية",

  [normForMatch("البنك موارد")]: "حساب البنك موارد",
  [normForMatch("بنك موارد")]: "حساب البنك موارد",
  [normForMatch("البنك موارد محلية")]: "حساب البنك موارد محلية",
  [normForMatch("بنك موارد محلية")]: "حساب البنك موارد محلية",
  [normForMatch("البنك استخدامات")]: "حساب البنك استخدامات",
  [normForMatch("بنك استخدامات")]: "حساب البنك استخدامات",
  [normForMatch("البنك نفقات تشغيلية محلية")]: "حساب البنك نفقات تشغيلية محلية",
  [normForMatch("بنك نفقات تشغيلية")]: "حساب البنك نفقات تشغيلية محلية",
  [normForMatch("البنك اكتساب اصول غير مالية محلية")]: "حساب البنك اكتساب أصول غير مالية محلية",
  [normForMatch("البنك موارد عامة مشتركة")]: "حساب البنك موارد عامة مشتركة",
  [normForMatch("البنك موارد مشتركة")]: "حساب البنك موارد مشتركة",
  [normForMatch("البنك حسابات جارية")]: "حساب البنك حسابات جارية",
  [normForMatch("البنك مساهمات ذاتية")]: "حساب البنك مساهمات ذاتية",
  [normForMatch("البنك امانات")]: "حساب البنك أمانات",

  [normForMatch("السلف المؤقتة")]: "حساب السلف المؤقتة",
  [normForMatch("سلف مؤقتة")]: "حساب السلف المؤقتة",
  [normForMatch("سلف الحسابات الجارية")]: "حساب سلف الحسابات الجارية",
  [normForMatch("السلف على الأجور")]: "حساب السلف على الأجور",
  [normForMatch("سلف الأجور")]: "حساب السلف على الأجور",
  [normForMatch("المدينين مالية")]: "حساب المدينين (مالية)",
  [normForMatch("مدينين مالية")]: "حساب المدينين (مالية)",
  [normForMatch("الدائنين مالية")]: "حساب الدائنين (مالية)",
  [normForMatch("دائنين مالية")]: "حساب الدائنين (مالية)",
  [normForMatch("التأمينات المتنوعة")]: "حساب التأمينات المتنوعة",
  [normForMatch("تامينات متنوعة")]: "حساب التأمينات المتنوعة",
  [normForMatch("مرتجع الأجور")]: "حساب مرتجع الأجور",
  [normForMatch("مرتجع اجور")]: "حساب مرتجع الأجور",
  [normForMatch("تسوية المنصرف بالزيادة")]: "حساب تسوية المنصرف بالزيادة",
  [normForMatch("المبالغ الدائنة تحت التسوية")]: "حساب المبالغ الدائنة تحت التسوية",
  [normForMatch("مبالغ دائنة تحت التسوية")]: "حساب المبالغ الدائنة تحت التسوية",
  [normForMatch("دائنة تحت التسوية")]: "حساب المبالغ الدائنة تحت التسوية",
  [normForMatch("الامانات المتنوعة")]: "حساب الأمانات المتنوعة",
  [normForMatch("أمانات متنوعة")]: "حساب الأمانات المتنوعة",
  [normForMatch("امانات متنوعة")]: "حساب الأمانات المتنوعة",
  [normForMatch("أمانات")]: "حساب الأمانات المتنوعة",
  [normForMatch("امانات")]: "حساب الأمانات المتنوعة",
};

const SIDE_SPECIFIC: Record<string, { debit: string; credit: string }> = {
  [normForMatch("الباب الاول")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب الثاني")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("باب اول")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("باب ثاني")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب 1")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب 2")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("باب 1")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("باب 2")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب1")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب2")]: { debit: "الاستخدامات", credit: "الموارد" },
  [normForMatch("الباب الاول والثاني")]: { debit: "الاستخدامات", credit: "الموارد" },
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

export function matchStatementAccount(
  raw: string,
  opts: StatementMatchOptions = {},
): string | null {
  if (!raw?.trim()) return null;
  const rawColumn = COLUMN_META.get(raw.trim().toUpperCase());
  const rawName = rawColumn?.name || raw;
  const normalized = normForMatch(rawName);
  if (!normalized || ["مدينه", "داينه"].includes(normalized)) return null;
  const colMeta = opts.col ? COLUMN_META.get(opts.col.toUpperCase()) : undefined;
  const section = normForMatch(opts.section || colMeta?.section || "");
  const col = (opts.col || "").toUpperCase();

  const chapter = SIDE_SPECIFIC[normalized];
  if (chapter) {
    if (["F", "G"].includes(col)) return opts.side === "credit" ? null : chapter.debit;
    if (["BA", "BB"].includes(col)) return opts.side === "debit" ? null : chapter.credit;
    if (section === normForMatch("الاستخدامات"))
      return opts.side === "credit" ? null : chapter.debit;
    if (section === normForMatch("الموارد")) return opts.side === "debit" ? null : chapter.credit;
    return opts.side ? chapter[opts.side] : null;
  }

  const explicit =
    EXPLICIT_ALIASES[normalized] ||
    MONTHLY_EXACT_ALIASES[normalized] ||
    CHAPTER_TO_STATEMENT_ACCOUNT[normalized];
  if (explicit && ACCOUNTS.includes(explicit)) return explicit;

  const core = coreName(raw);
  const exact = ACCOUNT_INDEX.filter(
    (account) => account.normalized === normalized || account.core === core,
  );
  if (exact.length === 1) return exact[0].name;
  if (exact.length > 1) return null;

  const partial = ACCOUNT_INDEX.filter(
    (account) =>
      account.core.length >= 8 &&
      (core === account.core || core.includes(account.core) || account.core.includes(core)),
  ).sort((left, right) => right.core.length - left.core.length);
  if (partial.length && (!partial[1] || partial[0].core.length > partial[1].core.length)) {
    return partial[0].name;
  }

  const rawTokens = tokens(raw);
  if (!rawTokens.length) return null;
  const scored = ACCOUNT_INDEX.map((account) => ({
    name: account.name,
    score:
      account.tokens.filter((token) => rawTokens.includes(token)).length /
      Math.max(account.tokens.length, rawTokens.length),
  }))
    .filter((item) => item.score >= 0.9)
    .sort((left, right) => right.score - left.score);
  if (!scored.length || (scored[1] && scored[0].score === scored[1].score)) return null;
  return scored[0].name;
}

export const getStatementAccountSuggestions = (raw: string, limit = 5) => {
  const rawTokens = tokens(raw);
  if (!rawTokens.length) return [];
  return ACCOUNT_INDEX.map((account) => ({
    name: account.name,
    score:
      account.tokens.filter((token) => rawTokens.includes(token)).length /
      Math.max(account.tokens.length, rawTokens.length),
  }))
    .filter((item) => item.score > 0.25)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
};
