import { useState, useMemo, useRef, useEffect } from "react";
import { getYearFromDate, useStore } from "@/lib/store";
import { useShallow } from "zustand/react/shallow";
import {
  Edit,
  Save,
  Trash2,
  Plus,
  X,
  ChevronDown,
  Search,
  BookOpenText,
  Hash,
  FileText,
  CalendarDays,
  Scale,
  CheckCircle2,
  AlertTriangle,
  Inbox,
  RotateCcw,
  Sparkles,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { toast } from "sonner";
import ImportButton from "@/components/ImportButton";
import TabActions, { greenPrintHeaderCss } from "@/components/TabActions";
import type { WebActionItem } from "@/components/WebActionMenu";
import type { Journal } from "@/lib/store";
import { DEBIT_OPTIONS, CREDIT_OPTIONS, findColByName, optionLabel, TEMPLATE } from "@/lib/journalTemplate";
import { DEBIT_ACCOUNTS, CREDIT_ACCOUNTS } from "@/lib/accounts";
import monthlyStatementSchema from "@/data/monthlyStatement.json";
import { useTableControls } from "@/hooks/useTableControls";
import "./JournalTab.css";

const JOURNAL_COLS = [
  { key: "formNo", label: "رقم الاستمارة" },
  { key: "settlement", label: "التسوية" },
  { key: "date", label: "التاريخ" },
  { key: "description", label: "البيان" },
  { key: "debitAccount", label: "الحساب المدين" },
  { key: "creditAccount", label: "الحساب الدائن" },
  { key: "debit", label: "مدين" },
  { key: "credit", label: "دائن" },
] as const;

const STATEMENT_ACCOUNTS = (
  monthlyStatementSchema as { groups: { accounts: string[] }[] }
).groups.flatMap((group) => group.accounts);
const TEMPLATE_ACCOUNTS = TEMPLATE.cols
  .map((column) => column.name?.trim())
  .filter((name): name is string => Boolean(name && !["مدينة", "دائنة"].includes(name)));
type AccountOption = { value: string; label: string };

const buildJournalAccountOptions = (side: "debit" | "credit"): AccountOption[] => {
  const templateOptions = side === "debit" ? DEBIT_OPTIONS : CREDIT_OPTIONS;
  const officialOptions = side === "debit" ? DEBIT_ACCOUNTS : CREDIT_ACCOUNTS;
  const statementOptions = (
    monthlyStatementSchema as { groups: { title: string; accounts: string[] }[] }
  ).groups.flatMap((group) => {
    if (group.title.includes("الحسابات الرئيسية")) {
      return group.accounts.filter((account) =>
        side === "credit"
          ? /موارد|إيرادات/.test(account) && !/استخدامات|نفقات/.test(account)
          : /استخدامات|نفقات|اكتساب أصول غير مالية محلية/.test(account),
      );
    }
    if (group.title.includes("المدينة")) return side === "debit" ? group.accounts : [];
    if (group.title.includes("الدائنة")) return side === "credit" ? group.accounts : [];
    return group.accounts;
  });

  const options = new Map<string, AccountOption>();
  templateOptions.forEach((item) => {
    const value = (item.name || "").replace(/\s+/g, " ").trim();
    if (value) options.set(value, { value, label: optionLabel(item) });
  });
  [...officialOptions, ...statementOptions].forEach((value) => {
    const normalized = value.replace(/\s+/g, " ").trim();
    if (normalized && !options.has(normalized)) {
      options.set(normalized, { value: normalized, label: normalized });
    }
  });
  return [...options.values()];
};

const JOURNAL_ACCOUNT_OPTIONS = {
  debit: buildJournalAccountOptions("debit"),
  credit: buildJournalAccountOptions("credit"),
};

interface EntryLine {
  id: string;
  account: string;
  amount: number;
  type: "debit" | "credit";
  description?: string;
}

// ── حقل إدخال عصري مع تسمية وأيقونة ───────────────────────────────────────
function Field({
  label,
  icon,
  className = "",
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`journal-field-card group relative block min-w-0 ${className}`}>
      <span className="journal-field-label mb-1.5 flex items-center gap-1.5 text-xs font-bold">
        <span className="text-purple-600 transition-transform duration-200 group-hover:scale-110">
          {icon}
        </span>
        {label}
      </span>
      {children}
    </label>
  );
}

const inputCls =
  "journal-3d-input w-full min-w-0 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold outline-none transition-all";

const journalClampCls =
  "block w-auto overflow-hidden text-ellipsis whitespace-normal leading-snug sm:max-w-auto";

// ── قائمة اختيار الحسابات مع بحث منبثق ────────────────────────────────────
function AccountDropdownCell({
  value,
  onChange,
  type,
}: {
  value: string;
  onChange: (v: string) => void;
  type: "debit" | "credit";
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isDebit = type === "debit";

  const accountOptions = JOURNAL_ACCOUNT_OPTIONS[type];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return accountOptions.filter(
      (option) => !q || option.label.toLowerCase().includes(q) || option.value.toLowerCase().includes(q),
    );
  }, [accountOptions, query]);

  useEffect(() => {
    if (!open) return;
    function handler(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const handleOpen = () => {
    setOpen(true);
    setQuery("");
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const pick = (acc: string) => {
    onChange(acc);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={wrapRef} className="journal-account-picker relative w-full min-w-0">
      <button
        type="button"
        onClick={handleOpen}
        className={`flex min-h-[46px] w-full min-w-0 items-center justify-between gap-1 rounded-xl border px-1.5 py-2 text-right text-[11px] sm:text-sm font-bold shadow-sm transition-all active:scale-[0.99]
          ${
            value
              ? isDebit
                ? "border-emerald-500 bg-emerald-200 text-emerald-950 ring-2 ring-emerald-400/40 hover:bg-emerald-200"
                : "border-rose-500 bg-rose-200 text-rose-950 ring-2 ring-rose-400/40 hover:bg-rose-200"
              : "border-dashed border-indigo-200 bg-indigo-50/40 text-slate-400 hover:border-purple-400 hover:bg-white"
          }`}
      >
        <span className="min-w-0 flex-1 whitespace-normal break-words text-center leading-tight">
          {value
            ? accountOptions.find((option) => option.value === value)?.label || value
            : isDebit
              ? "اختر حساب الاستخدامات / المدين…"
              : "اختر حساب الموارد / الدائن…"}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[998] bg-slate-950/50 backdrop-blur-sm md:hidden" />
          <div
            className="fixed inset-0 z-[999] flex h-[100dvh] w-screen max-h-none flex-col overflow-hidden rounded-none border-0 bg-white shadow-2xl"
            dir="rtl"
          >
            <div className="hidden" />
            <div
              className={`flex shrink-0 items-center gap-2 px-3 py-4
              ${isDebit ? "bg-gradient-to-l from-emerald-800 to-teal-700" : "bg-gradient-to-l from-rose-800 to-orange-700"}`}
            >
              <Search className="h-4 w-4 shrink-0 text-white" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isDebit ? "ابحث في الحسابات المدينة…" : "ابحث في الحسابات الدائنة…"}
                className="min-w-0 flex-1 bg-transparent text-right text-xs sm:text-sm font-semibold text-white outline-none placeholder:text-white/70"
                onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/20 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-indigo-50 bg-indigo-50/50 px-3 py-1.5 text-right text-xs font-bold text-indigo-900/70">
              {filtered.length} حساب متاح في \${isDebit ? "الاستخدامات والحسابات المدينة" : "الموارد والحسابات الدائنة"}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
              {filtered.length === 0 ? (
                <p className="p-8 text-center text-sm font-bold text-slate-400">
                  لا توجد نتائج مطابقة
                </p>
              ) : (
                filtered.map((option, i) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => pick(option.value)}
                    className={\`block w-full min-w-0 break-words border-b border-slate-100 px-4 py-4 text-right text-sm sm:text-base font-semibold leading-relaxed transition-colors last:border-0
                      \${
                        value === option.value
                          ? isDebit
                            ? "bg-emerald-200 text-emerald-950 font-black ring-2 ring-inset ring-emerald-500"
                            : "bg-rose-200 text-rose-950 font-black ring-2 ring-inset ring-rose-500"
                          : "text-slate-700 hover:bg-indigo-50/60 active:bg-indigo-100"
                      }\`}
                  >
                    <span
                      className={\`ml-2 inline-block w-6 text-center text-xs font-bold
                      \${isDebit ? "text-emerald-600" : "text-rose-600"}\`}
                    >
                      {i + 1}
                    </span>
                    {option.label}
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── المكوّن الرئيسي لتبويب القيود اليومية ──────────────────────────────────
export default function JournalTab() {
  const fiscalYear = useStore((state) => state.selectedYear);
  const { journal, addJournal, deleteJournal, clearJournal } = useStore(
    useShallow((state) => ({
      journal: state.journal,
      addJournal: state.addJournal,
      deleteJournal: state.deleteJournal,
      clearJournal: state.clearJournal,
    })),
  );

  const journalForYear = useMemo(
    () => journal.filter((entry) => getYearFromDate(entry.date) === fiscalYear),
    [journal, fiscalYear],
  );
  const fiscalDate = () => {
    const now = new Date();
    return `${fiscalYear}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formNo, setFormNo] = useState("");
  const [settlement, setSettlement] = useState("");
  const [date, setDate] = useState(fiscalDate);
  const [description, setDescription] = useState("");

  const [lines, setLines] = useState<EntryLine[]>([
    { id: "d1", account: "", amount: 0, type: "debit", description: "" },
    { id: "c1", account: "", amount: 0, type: "credit", description: "" },
  ]);

  const genId = () => Math.random().toString(36).slice(2, 8);

  const addLine = (type: "debit" | "credit") =>
    setLines((p) => [...p, { id: genId(), account: "", amount: 0, type, description: "" }]);
  const removeLine = (id: string) => setLines((p) => p.filter((l) => l.id !== id));
  const updateLine = (id: string, field: keyof EntryLine, value: any) =>
    setLines((p) => p.map((l) => (l.id === id ? { ...l, [field]: value } : l)));

  const debitLinesArr = lines.filter((l) => l.type === "debit");
  const creditLinesArr = lines.filter((l) => l.type === "credit");

  const totalDebit = debitLinesArr.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const totalCredit = creditLinesArr.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const isBalanced = totalDebit > 0 && totalCredit > 0 && totalDebit === totalCredit;
  const diff = Math.abs(totalDebit - totalCredit);
  const balanceRatio =
    Math.max(totalDebit, totalCredit) > 0
      ? Math.min(totalDebit, totalCredit) / Math.max(totalDebit, totalCredit)
      : 0;

  const {
    rows: filteredJournal,
    filters: journalFilters,
    setFilter: setJournalFilter,
    clearFilters: clearJournalFilters,
  } = useTableControls(
    journalForYear,
    JOURNAL_COLS.map((c) => c.key),
  );

  const grandDebit = filteredJournal.reduce((s, j) => s + (Number(j.debit) || 0), 0);
  const grandCredit = filteredJournal.reduce((s, j) => s + (Number(j.credit) || 0), 0);

  useEffect(() => {
    if (!editingId) setDate(fiscalDate());
  }, [fiscalYear, editingId]);

  const resetForm = () => {
    setFormNo("");
    setSettlement("");
    setDate(fiscalDate());
    setDescription("");
    setLines([
      { id: "d1", account: "", amount: 0, type: "debit", description: "" },
      { id: "c1", account: "", amount: 0, type: "credit", description: "" },
    ]);
    setEditingId(null);
  };

  const handleSave = () => {
    if (!description && lines.every((l) => !l.description)) {
      toast.error("يرجى تعبئة حقل البيان العام أو بيان الأسطر");
      return;
    }
    if (!isBalanced) {
      toast.error("القيد غير متوازن — يجب أن يتساوى إجمالي المدين والدائن");
      return;
    }

    const debitLines = lines.filter((l) => l.type === "debit" && Number(l.amount) > 0);
    const creditLines = lines.filter((l) => l.type === "credit" && Number(l.amount) > 0);

    // توزيع القيد المركب بوحدات العملة الصغرى حتى لا يتكرر كامل مبلغ المدين
    // مع كل حساب دائن، مع الحفاظ على إجمالي كل حساب على حدة.
    const debitRemaining = debitLines.map((line) => Math.round((Number(line.amount) || 0) * 100));
    const creditRemaining = creditLines.map((line) => Math.round((Number(line.amount) || 0) * 100));
    const debitTotalCents = debitRemaining.reduce((sum, amount) => sum + amount, 0);
    const creditTotalCents = creditRemaining.reduce((sum, amount) => sum + amount, 0);

    if (
      !debitLines.length ||
      !creditLines.length ||
      debitTotalCents <= 0 ||
      debitTotalCents !== creditTotalCents
    ) {
      toast.error(
        "تعذر ترحيل القيد: يجب أن تتساوى مبالغ المدين والدائن بعد التقريب إلى أصغر وحدة نقدية",
      );
      return;
    }

    const rowsToSave: Omit<Journal, "id">[] = [];
    let creditIndex = 0;
    debitLines.forEach((debitLine, debitIndex) => {
      let debitLeft = debitRemaining[debitIndex];
      while (debitLeft > 0 && creditIndex < creditLines.length) {
        while (creditIndex < creditLines.length && creditRemaining[creditIndex] <= 0) {
          creditIndex += 1;
        }
        if (creditIndex >= creditLines.length) break;

        const allocatedCents = Math.min(debitLeft, creditRemaining[creditIndex]);
        if (allocatedCents <= 0) break;
        const creditLine = creditLines[creditIndex];
        const combinedDescription = [description, debitLine.description, creditLine.description]
          .filter((desc) => desc && desc.trim() !== "")
          .join(" - ");
        const allocatedAmount = allocatedCents / 100;

        rowsToSave.push({
          date,
          formNo,
          settlement,
          description: combinedDescription,
          account: debitLine.account,
          debitAccount: debitLine.account,
          creditAccount: creditLine.account,
          debitCol: findColByName(debitLine.account, "debit") || undefined,
          creditCol: findColByName(creditLine.account, "credit") || undefined,
          debit: allocatedAmount,
          credit: allocatedAmount,
        });

        debitLeft -= allocatedCents;
        creditRemaining[creditIndex] -= allocatedCents;
      }
      debitRemaining[debitIndex] = debitLeft;
    });

    if (
      debitRemaining.some((amount) => amount > 0) ||
      creditRemaining.some((amount) => amount > 0)
    ) {
      toast.error("تعذر توزيع القيد المركب بالكامل؛ لم يتم حفظ أي تغيير");
      return;
    }

    if (editingId) deleteJournal(editingId);
    rowsToSave.forEach((payload) => addJournal(payload));

    toast.success(editingId ? "تم تحديث القيد المركب بنجاح" : "تم حفظ القيد المركب بنجاح");
    resetForm();
  };

  const startEdit = (j: Journal) => {
    setEditingId(j.id);
    setFormNo(j.formNo || "");
    setSettlement(j.settlement || "");
    setDate(j.date || "");
    setDescription(j.description || "");
    setLines([
      {
        id: genId(),
        account: j.debitAccount || "",
        amount: j.debit || 0,
        type: "debit",
        description: "",
      },
      {
        id: genId(),
        account: j.creditAccount || "",
        amount: j.credit || 0,
        type: "credit",
        description: "",
      },
    ]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const renderEntryRow = (l: EntryLine, idx: number, total: number) => {
    const isDebit = l.type === "debit";
    return (
      <tr
        key={l.id}
        className={`journal-entry-row transition-colors ${isDebit ? "journal-debit-row" : "journal-credit-row"}`}
      >
        <td className="!whitespace-nowrap text-center !px-1.5 !py-2 !text-xs sm:!text-sm">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-black shadow-sm text-white
            ${isDebit ? "bg-gradient-to-l from-emerald-600 to-teal-600" : "bg-gradient-to-l from-rose-600 to-red-600"}`}
          >
            {isDebit ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
            {idx + 1} · {isDebit ? "مدين" : "دائن"}
          </span>
        </td>
        <td className="min-w-0 !w-[35%] !px-1 !py-2 !text-xs sm:!text-sm">
          <AccountDropdownCell
            value={l.account}
            onChange={(v) => updateLine(l.id, "account", v)}
            type={l.type}
          />
        </td>
        <td className="min-w-0 !w-[26%] !px-1 !py-2 !text-xs sm:!text-sm">
          <input
            type="text"
            value={l.description || ""}
            onChange={(e) => updateLine(l.id, "description", e.target.value)}
            placeholder="البيان (اختياري)"
            className={`min-w-0 w-full rounded-xl border bg-white px-2.5 py-2 text-xs sm:text-sm font-semibold outline-none shadow-sm transition-all
              ${
                isDebit
                  ? "border-emerald-200 text-emerald-950 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  : "border-rose-200 text-rose-950 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
              }`}
          />
        </td>
        <td className="min-w-0 !w-[19%] !px-1 !py-2 !text-xs sm:!text-sm">
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            dir="ltr"
            value={l.amount || ""}
            onChange={(e) => updateLine(l.id, "amount", e.target.value)}
            placeholder="0.00"
            className={`min-w-0 w-full rounded-xl border bg-white px-2 py-2 text-center font-mono text-xs sm:text-sm font-bold shadow-sm outline-none transition-all
              ${
                isDebit
                  ? "border-emerald-200 text-emerald-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  : "border-rose-200 text-rose-900 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
              }`}
          />
        </td>
        <td className="min-w-0 !w-[8%] text-center !px-0.5 !py-2 !text-xs sm:!text-sm">
          {total > 1 && (
            <button
              type="button"
              onClick={() => removeLine(l.id)}
              className="grid h-8 w-8 place-items-center rounded-xl text-slate-400 shadow-sm transition-all hover:bg-rose-100 hover:text-rose-600 active:scale-95"
              title="حذف السطر"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </td>
      </tr>
    );
  };

  const journalWebActions: WebActionItem[] = [
    {
      label: "استيراد Excel",
      onSelect: () => undefined,
      content: (
        <div className="flex w-full items-center rounded-lg hover:bg-slate-100">
          <ImportButton kind="journal" />
        </div>
      ),
    },
  ];

  const tabActions = (
    <TabActions
      title="قيود اليومية"
      rows={filteredJournal}
      columns={JOURNAL_COLS.map((column) => ({ key: column.key, label: column.label }))}
      includeIndexColumn={false}
      fileName="قيود-اليومية"
      numericKeys={["debit", "credit"]}
      pdfLayout="wide-centered"
      pdfOrientation="landscape"
      printTableClassName="journal-ledger-table"
      pdfCss={greenPrintHeaderCss}
      onClear={() => clearJournal(fiscalYear)}
      additionalWebActions={journalWebActions}
      className="!flex !flex-nowrap !min-w-0 !gap-1 [&>button]:!min-w-0 [&>button]:!flex-1 [&>button]:!justify-center [&>button]:!rounded-lg [&>button]:!px-1 [&>button]:!py-2 [&>button]:!text-[10px] [&>button]:!font-bold [&>button]:!shadow-sm [&>button>svg]:!h-3 [&>button>svg]:!w-3"
    />
  );

  return (
    <div
      className="mizan-journal-tab mizan-journal-fintech w-full space-y-3 overflow-x-hidden p-1.5 sm:p-3 min-h-screen"
      dir="rtl"
    >
      {/* شريط الإجراءات الرئيسية أعلى تبويب القيود اليومية */}
      <div
        className="mizan-journal-actions-toolbar"
        role="group"
        aria-label="الإجراءات الرئيسية للقيود اليومية"
      >
        <div
          className="journal-import-action"
          title="يدعم الترويسات العربية والإنجليزية، والترويسات المدمجة، والجداول التي لا تحتوي على عمود تاريخ"
          aria-label="استيراد ملفات Excel للقيود اليومية"
        >
          <ImportButton kind="journal" />
        </div>
        {tabActions}
      </div>

      {/* ══ 1. بطاقة إدخال القيد اليومي المركب ══ */}
      <section className="journal-entry-card overflow-hidden rounded-2xl border bg-white/95 shadow-md backdrop-blur-md">
        {/* الترويسة الفخمة */}
        <div className="journal-entry-hero relative px-3 py-3 sm:px-5 sm:py-4">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-purple-400 via-pink-400 to-indigo-300 opacity-80" />
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="journal-entry-book grid h-11 w-11 shrink-0 place-items-center rounded-2xl border text-purple-200 shadow-inner">
                <BookOpenText className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-base font-black text-white">
                    {editingId ? "تعديل القيد المركب" : "قيد يومية مركب"}
                  </h3>
                  {editingId && (
                    <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-bold text-amber-300 border border-amber-400/30">
                      وضع التعديل
                    </span>
                  )}
                </div>
                <p className="journal-entry-subtitle text-xs font-semibold">
                  إدخال أطراف متعددة مع احتساب
                  <br />
                  وتوزيع آلي متوازن
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* جسم النموذج: حقلين في كل سطر بدقة */}
        <div className="space-y-3.5 p-3 sm:p-4">
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            {/* السطر الأول: رقم الاستمارة | كشف التسوية */}
            <Field label="رقم الاستمارة" icon={<Hash className="h-3.5 w-3.5" />}>
              <input
                placeholder="مثال: 145"
                value={formNo}
                onChange={(e) => setFormNo(e.target.value)}
                className={inputCls}
              />
            </Field>

            <Field label="كشف التسوية" icon={<FileText className="h-3.5 w-3.5" />}>
              <input
                placeholder="مثال: كشف 3"
                value={settlement}
                onChange={(e) => setSettlement(e.target.value)}
                className={inputCls}
              />
            </Field>

            {/* السطر الثاني: تاريخ القيد | البيان العام */}
            <Field label="تاريخ القيد" icon={<CalendarDays className="h-3.5 w-3.5" />}>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputCls}
              />
            </Field>

            <Field label="البيان العام للقيد" icon={<FileText className="h-3.5 w-3.5" />}>
              <input
                placeholder="بيان اختياري شامل"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>

          {/* جدول أطراف القيد (المدين والدائن) */}
          <div className="journal-entry-table-frame overflow-hidden rounded-2xl border shadow-sm">
            <div className="journal-entry-table-caption">إدخال أطراف متعددة مع احتساب</div>

            <div className="overflow-auto max-h-[80vh]">
              <table className="journal-entry-table w-full table-fixed border-separate border-spacing-0 text-center text-xs sm:text-sm font-bold">
                <colgroup>
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "35%" }} />
                  <col style={{ width: "26%" }} />
                  <col style={{ width: "19%" }} />
                  <col style={{ width: "8%" }} />
                </colgroup>
                <thead className="bg-gradient-to-l from-indigo-950 to-purple-900 text-white">
                  <tr>
                    <th className="whitespace-normal text-center font-bold !px-2 !py-2.5 !text-xs sm:!text-sm">
                      الطرف
                    </th>
                    <th className="whitespace-normal text-center font-bold !px-2 !py-2.5 !text-xs sm:!text-sm">
                      الحساب
                    </th>
                    <th className="!whitespace-normal text-center font-bold !px-2 !py-2.5 !text-xs sm:!text-sm">
                      بيان السطر
                    </th>
                    <th className="!whitespace-normal text-center font-bold !px-2 !py-2.5 !text-xs sm:!text-sm">
                      المبلغ
                    </th>
                    <th className="!whitespace-normal text-center font-bold !px-2 !py-2.5 !text-xs sm:!text-sm" />
                  </tr>
                </thead>
                <tbody>
                  {debitLinesArr.map((l, i) => renderEntryRow(l, i, debitLinesArr.length))}
                  {creditLinesArr.map((l, i) => renderEntryRow(l, i, creditLinesArr.length))}
                </tbody>
              </table>
            </div>

            {/* أزرار إضافة الأطراف: زرين في سطر واحد بدقة */}
            <div className="border-t border-indigo-100 bg-indigo-50/40 p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => addLine("debit")}
                  className="journal-3d-button journal-add-debit flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl px-2 text-xs sm:text-sm font-black transition-all active:translate-y-1"
                >
                  <Plus className="h-4 w-4" /> + إضافة حساب مدين
                </button>
                <button
                  type="button"
                  onClick={() => addLine("credit")}
                  className="journal-3d-button journal-add-credit flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl px-2 text-xs sm:text-sm font-black transition-all active:translate-y-1"
                >
                  <Plus className="h-4 w-4" /> + إضافة حساب دائن
                </button>
              </div>
            </div>
          </div>

          {/* ══ بطاقة التوازن ومؤشر التعادل ══ */}
          <div
            className={`journal-balance-card rounded-2xl border p-3 shadow-md transition-all
              ${
                isBalanced
                  ? "border-emerald-300 bg-gradient-to-br from-emerald-50/90 to-teal-50/90"
                  : "border-amber-300 bg-gradient-to-br from-amber-50/90 to-purple-50/70"
              }`}
          >
            {/* إحصائيات سريعة */}
            <div className="grid grid-cols-2 gap-2 pb-2.5">
              <div className="journal-balance-total journal-balance-debit rounded-xl border p-2 text-center shadow-xs">
                <span className="text-[11px] font-bold text-emerald-700">إجمالي المدين</span>
                <p className="font-mono text-sm sm:text-base font-black text-emerald-950">
                  {totalDebit.toLocaleString("en-US")}
                </p>
              </div>

              <div className="journal-balance-total journal-balance-credit rounded-xl border p-2 text-center shadow-xs">
                <span className="text-[11px] font-bold text-rose-700">إجمالي الدائن</span>
                <p className="font-mono text-sm sm:text-base font-black text-rose-950">
                  {totalCredit.toLocaleString("en-US")}
                </p>
              </div>

              <div className="journal-balance-status col-span-2 rounded-xl border p-2 text-center shadow-xs flex flex-col justify-center">
                <span className="text-[11px] font-bold text-indigo-900">حالة التوازن</span>
                <div className="flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm">
                  {isBalanced ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" /> متوازن تماماً
                    </span>
                  ) : totalDebit > 0 || totalCredit > 0 ? (
                    <span className="inline-flex items-center gap-1 text-amber-600">
                      <AlertTriangle className="h-4 w-4" /> فارق {diff.toLocaleString("en-US")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Scale className="h-4 w-4" /> بانتظار المبالغ
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* شريط التقدم المرئي للتعادل */}
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isBalanced
                    ? "bg-gradient-to-r from-emerald-500 to-teal-500"
                    : "bg-gradient-to-r from-amber-400 to-rose-400"
                }`}
                style={{ width: `${Math.round(balanceRatio * 100)}%` }}
              />
            </div>

            {/* أزرار الحفظ والإلغاء: 2 أزرار في سطر واحد */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleSave}
                title={isBalanced ? "" : "يجب تساوي إجمالي المدين والدائن"}
                className={`journal-3d-button journal-save-button flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-2 text-xs sm:text-sm font-black transition-all active:translate-y-1 ${isBalanced ? "" : "journal-save-disabled"}
                  ${
                    isBalanced
                      ? "bg-gradient-to-l from-purple-700 via-indigo-700 to-purple-800 shadow-purple-600/30 hover:brightness-110"
                      : "bg-slate-300 text-slate-500 cursor-not-allowed"
                  }`}
              >
                <Save className="h-4 w-4" />
                {editingId ? "تحديث القيد" : "حفظ القيد المركب"}
              </button>

              <button
                type="button"
                onClick={resetForm}
                className="journal-3d-button journal-clear-button flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl px-2 text-xs sm:text-sm font-black transition-all active:translate-y-1"
              >
                <RotateCcw className="h-4 w-4" />
                {editingId ? "إلغاء التعديل" : "تفريغ الحقول"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ══ 2. جدول سجل القيود اليومية ══ */}
      <section className="journal-ledger-card overflow-hidden rounded-2xl border bg-white/95 backdrop-blur-md">
        <div className="journal-ledger-hero grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-purple-500/20 text-purple-200">
              <Sparkles className="h-4 w-4" />
            </span>
            <h3 className="truncate text-xs sm:text-base font-black text-white">
              سجل القيود اليومية
            </h3>
          </div>

          <div className="flex min-w-auto items-center justify-end gap-1.5 sm:gap-2">
            {Object.values(journalFilters).some(Boolean) && (
              <button
                type="button"
                onClick={clearJournalFilters}
                className="rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-white/20"
              >
                مسح التصفية
              </button>
            )}
            <span className="shrink-0 rounded-full bg-purple-400/20 border border-purple-400/30 px-3 py-1 text-xs font-bold text-purple-200">
              {filteredJournal.length} قيد
            </span>
          </div>
        </div>

        {journal.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <span className="grid h-16 w-10 place-items-center rounded-2xl bg-indigo-50 text-indigo-400">
              <Inbox className="h-8 w-8" />
            </span>
            <p className="text-base font-bold text-slate-700">لا توجد قيود يومية مسجلة بعد</p>
            <p className="text-xs text-slate-400">
              ابدأ بإدخال أول قيد أعلاه أو استورد ملف Excel مباشر
            </p>
            <div className="[&>label]:border-purple-600 [&>label]:bg-purple-600 [&>label]:text-white [&>label]:hover:bg-purple-700 [&>label]:rounded-xl [&>label]:px-3 [&>label]:py-2 [&>label]:text-xs [&>label]:font-bold">
              <ImportButton kind="journal" />
            </div>
          </div>
        ) : (
          <div className="journal-ledger-scroll overflow-auto max-h-[75vh]">
            <table className="journal-ledger-table w-full table-auto border-collapse text-center text-xs sm:text-sm font-bold">
              <thead className="w-auto sticky top-0 z-20 bg-gradient-to-l from-slate-900 via-indigo-950 to-purple-900 text-white shadow-md whitespace-normal">
                <tr>
                  {JOURNAL_COLS.map((c) => (
                    <th
                      key={c.key}
                      className="w-auto whitespace-nowrap border-b border-black text-center font-bold leading-tight !px-2 !py-2.5 !text-xs sm:!text-sm"
                    >
                      {c.label}
                    </th>
                  ))}
                  <th className="w-auto min-w-auto whitespace-normal border-b border-black text-center font-bold leading-tight !px-2 !py-2.5 !text-xs sm:!text-sm">
                    الإجراءات
                  </th>
                </tr>
                {/* صف التصفية */}
                <tr className="bg-indigo-50/70 text-slate-700">
                  {JOURNAL_COLS.map((c) => (
                    <th key={c.key} className="border-b border-indigo-100 !px-1.5 !py-1.5">
                      <input
                        value={journalFilters[c.key] || ""}
                        onChange={(e) => setJournalFilter(c.key, e.target.value)}
                        placeholder="تصفية..."
                        aria-label={`تصفية ${c.label}`}
                        className="w-10  rounded-lg border border-indigo-200 bg-white px-2 py-1 text-xm font-bold text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20"
                      />
                    </th>
                  ))}
                  <th className="border-b border-indigo-100 !px-1.5 !py-1.5" />
                </tr>
              </thead>
              <tbody>
                {filteredJournal.length === 0 ? (
                  <tr>
                    <td
                      colSpan={JOURNAL_COLS.length + 1}
                      className="border-b border-slate-100 bg-white px-2 py-6 text-center text-sm font-bold text-slate-500"
                    >
                      لا توجد قيود تطابق معايير التصفية المحددة.
                    </td>
                  </tr>
                ) : (
                  filteredJournal.map((j) => (
                    <tr
                      key={j.id}
                      className="border-b border-indigo-50/70 odd:bg-white even:bg-indigo-50/20 transition-colors hover:bg-purple-50/60"
                    >
                      <td className="w-auto min-w-0 font-bold text-black !px-1.5 !py-2 !text-xs sm:!text-sm whitespace-nowrap">
                        <span className={journalClampCls}>{j.formNo || "—"}</span>
                      </td>
                      <td className="w-auto min-w-0 text-slate-600 !px-1.5 !py-2 !text-xs sm:!text-sm">
                        <span className={journalClampCls}>{j.settlement || "—"}</span>
                      </td>
                      <td className="w-auto min-w-0 font-bold text-black !px-1.5 !py-2 !text-xs sm:!text-sm whitespace-nowrap">
                        <span className={journalClampCls}>{j.date || "—"}</span>
                      </td>{" "}
                      <td
                        className="journal-ledger-description w-auto min-w-0 font-bold text-black !px-2 !py-2 !text-xs sm:!text-sm whitespace-nowrap"
                        title={j.description}
                      >
                        <span className={journalClampCls}>{j.description || "—"}</span>
                      </td>
                      <td
                        className="w-auto min-w-auto !px-1.5 !py-2 !text-xs sm:!text-sm
whitespace-normal"
                      >
                        <span
                          className={`${journalClampCls} rounded-full bg-emerald-50 px-2.5 py-1 text-xs sm:text-sm font-bold text-emerald-950 border border-emerald-200/60`}
                        >
                          {j.debitAccount || "—"}
                        </span>
                      </td>
                      <td className="w-auto min-w-0 !px-1.5 !py-2 !text-xs sm:!text-sm whitespace-normal">
                        <span
                          className={`${journalClampCls} rounded-full bg-rose-50 px-2.5 py-1 text-xs sm:text-sm font-bold text-rose-950 border border-rose-200/60`}
                        >
                          {j.creditAccount || "—"}
                        </span>
                      </td>
                      <td className="w-auto min-w-0 font-bold font-black text-emerald-800 numeric-cell !px-1.5 !py-2 !text-xs sm:!text-sm whitespace-nowrap">
                        <span className={journalClampCls}>
                          {j.debit ? j.debit.toLocaleString("en-US") : "—"}
                        </span>
                      </td>
                      <td className="w-auto min-w-0 font-bold font-black text-black numeric-cell !px-1.5 !py-2 !text-xs sm:!text-sm whitespace-nowrap">
                        <span className={journalClampCls}>
                          {j.credit ? j.credit.toLocaleString("en-US") : "—"}
                        </span>
                      </td>
                      <td className="min-w-0 !px-1.5 !py-2 !text-xs sm:!text-sm">
                        <div className="flex justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(j)}
                            className="grid h-8 w-8 place-items-center rounded-xl bg-purple-50 text-purple-700 shadow-xs transition-all hover:bg-purple-600 hover:text-white active:scale-95"
                            title="تعديل القيد"
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteJournal(j.id)}
                            className="grid h-8 w-8 place-items-center rounded-xl bg-rose-50 text-rose-600 shadow-xs transition-all hover:bg-rose-600 hover:text-white active:scale-95"
                            title="حذف القيد"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="sticky bottom-0 z-10 bg-indigo-50/95 backdrop-blur-md">
                <tr className="border-t-2 border-indigo-200/80">
                  <td
                    colSpan={6}
                    className="text-center font-black text-indigo-950 !px-2 !py-2.5 !text-xs sm:!text-sm whitespace-nowrap"
                  >
                    إجمالي القيود المعروضة
                  </td>
                  <td className="font-mono font-black text-emerald-900 numeric-cell !px-2 !py-2.5 !text-xs sm:!text-sm whitespace-nowrap">
                    {grandDebit.toLocaleString("en-US")}
                  </td>
                  <td className="font-mono font-black text-rose-900 numeric-cell !px-2 !py-2.5 !text-xs sm:!text-sm whitespace-nowrap">
                    {grandCredit.toLocaleString("en-US")}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
