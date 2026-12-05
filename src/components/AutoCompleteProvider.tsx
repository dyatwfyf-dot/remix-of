import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/lib/store";

const HISTORY_KEY = "majlis-field-autocomplete-v1";
const DATALIST_ID = "majlis-global-field-suggestions";
const MAX_VALUES_PER_FIELD = 60;

type FieldGroup =
  | "person-name" | "asset-name" | "supplier" | "cash-custody" | "custodian"
  | "batch" | "specialty" | "phone" | "department" | "section" | "location"
  | "description" | "check-number" | "serial-number" | "document" | "account"
  | "category" | "unit-type" | "asset-status" | "asset-code" | "purchase-method"
  | "hafiza-number" | "notify-number" | "generic";

type StoredRow = Record<string, unknown>;
type HistoryMap = Record<string, string[]>;

const GROUP_KEYS: Record<FieldGroup, string[]> = {
  "person-name": ["name", "traineeName", "personName", "custodian", "cashCustodyHolder"],
  "asset-name": ["name"],
  supplier: ["supplierName"],
  "cash-custody": ["cashCustodyHolder", "custodian"],
  custodian: ["custodian", "cashCustodyHolder"],
  batch: ["batch"],
  specialty: ["specialty"],
  phone: ["phone", "supplierPhone"],
  department: ["department"],
  section: ["section"],
  location: ["location"],
  description: ["description", "notes", "creditTerms"],
  "check-number": ["checkNo", "checkNumber"],
  "serial-number": ["serialNumber"],
  document: ["sourceDocument", "referenceNumber"],
  account: ["account", "debitAccount", "creditAccount"],
  category: ["category"],
  "unit-type": ["unitType"],
  "asset-status": ["status"],
  "asset-code": ["code"],
  "purchase-method": ["purchaseMethod"],
  "hafiza-number": ["hafizaNo"],
  "notify-number": ["notifyNo"],
  generic: [],
};

const normalize = (value: string) =>
  value.toLocaleLowerCase("ar").normalize("NFKC").replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي")
    .replace(/[ـ\s_\-./\\:؛،*]+/g, "").trim();

function getFieldCaption(element: HTMLInputElement | HTMLTextAreaElement): string {
  const ariaLabel = element.getAttribute("aria-label");
  if (ariaLabel?.trim()) return ariaLabel.trim();

  const label = element.closest("label");
  const labelText = label?.querySelector("span")?.textContent || label?.childNodes[0]?.textContent;
  if (labelText?.trim()) return labelText.trim();

  const placeholder = element.getAttribute("placeholder");
  if (placeholder?.trim()) return placeholder.trim();

  const cell = element.closest("td");
  const row = cell?.parentElement;
  const table = element.closest("table");
  if (cell && row && table) {
    const index = Array.from(row.children).indexOf(cell);
    const heading = table.querySelector("thead tr")?.children.item(index)?.textContent;
    if (heading?.trim()) return heading.trim();
  }

  return element.getAttribute("name") || element.id || "حقل نصي";
}

function classifyField(caption: string): FieldGroup {
  const value = normalize(caption);
  if (value.includes("المورد") || value.includes("supplier")) return "supplier";
  if (value.includes("صاحبالعهدة") || value.includes("العهدة") || value.includes("السلفة")) return "cash-custody";
  if (value.includes("اسمالاصل") || value.includes("assetname")) return "asset-name";
  if (value.includes("المسؤول") || value.includes("امينالعهدة") || value.includes("custodian")) return "custodian";
  if (value.includes("الهاتف") || value.includes("الجوال") || value.includes("التواصل") || value.includes("phone")) return "phone";
  if (value.includes("الدفعة") || value.includes("batch")) return "batch";
  if (value.includes("التخصص") || value.includes("specialty")) return "specialty";
  if (value.includes("الادارة") || value.includes("department")) return "department";
  if (value.includes("القسم") || value.includes("section")) return "section";
  if (value.includes("الموقع") || value.includes("المكان") || value.includes("location")) return "location";
  if (value.includes("رقمالشيك") || value.includes("رقمشيك") || value.includes("checknumber")) return "check-number";
  if (value.includes("التسلسلي") || value.includes("serialnumber")) return "serial-number";
  if (value.includes("المستند") || value.includes("الفاتورة") || value.includes("document")) return "document";
  if (value.includes("الحساب") || value.includes("account")) return "account";
  if (value.includes("التصنيف") || value.includes("الفئة") || value.includes("category")) return "category";
  if (value.includes("نوعالوحدة") || value.includes("unittype")) return "unit-type";
  if (value.includes("الحالة") || value.includes("status")) return "asset-status";
  if (value.includes("رقمالاصل") || value.includes("كودالاصل") || value.includes("assetcode")) return "asset-code";
  if (value.includes("طريقةالشراء") || value.includes("طريقةالسداد") || value.includes("purchasemethod")) return "purchase-method";
  if (value.includes("رقمالحافظة") || value.includes("hafizano")) return "hafiza-number";
  if (value.includes("رقمالاشعار") || value.includes("رقمالإشعار") || value.includes("notifyno")) return "notify-number";
  if (value.includes("الوصف") || value.includes("ملاحظ") || value.includes("التفاصيل") || value.includes("description")) return "description";
  if (value.includes("المتدرب") || value.includes("الشخص") || value === "الاسم" || value === "name") return "person-name";
  return "generic";
}

function readHistory(): HistoryMap {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as HistoryMap : {};
  } catch {
    return {};
  }
}

function saveHistory(history: HistoryMap) {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    // Suggestions are optional; a full or unavailable storage must not affect form saving.
  }
}

function collectRows(value: unknown, rows: StoredRow[], seen: WeakSet<object>, depth = 0) {
  if (!value || typeof value !== "object" || depth > 6) return;
  if (seen.has(value)) return;
  seen.add(value);

  if (Array.isArray(value)) {
    value.forEach((item) => collectRows(item, rows, seen, depth + 1));
    return;
  }

  const record = value as StoredRow;
  rows.push(record);
  Object.values(record).forEach((item) => {
    if (item && typeof item === "object") collectRows(item, rows, seen, depth + 1);
  });
}

function legacyValues(group: FieldGroup, caption: string): string[] {
  const state = useStore.getState() as unknown as StoredRow;
  const rows: StoredRow[] = [];
  let source: unknown = state;
  if (group === "asset-name") source = state.fixedAssets || [];
  else if (["supplier", "cash-custody", "custodian", "serial-number", "check-number", "document", "category", "unit-type", "asset-status", "asset-code", "purchase-method"].includes(group)) {
    source = state.fixedAssets || [];
  } else if (group === "person-name") {
    source = [
      state.trainees, state.installments, state.installments2025, state.installmentsByYear,
      state.hafiza, state.hafizas, state.accounts, state.traineeFinancialRecords,
    ];
  }
  collectRows(source, rows, new WeakSet<object>());
  const wantedKeys = GROUP_KEYS[group].map(normalize);
  const captionKey = normalize(caption);
  const values = new Set<string>();

  for (const row of rows) {
    for (const [key, raw] of Object.entries(row)) {
      if (typeof raw !== "string" && typeof raw !== "number") continue;
      const text = String(raw).trim();
      if (text.length < 2 || text.length > 160) continue;
      const normalizedKey = normalize(key);
      const matchesGroup = wantedKeys.length > 0 && wantedKeys.includes(normalizedKey);
      const matchesCaption = captionKey.length > 1 && normalizedKey === captionKey;
      if (matchesGroup || matchesCaption) values.add(text);
    }
  }

  return Array.from(values);
}

function isEligibleInput(element: EventTarget | null): element is HTMLInputElement {
  if (!(element instanceof HTMLInputElement)) return false;
  if (element.disabled || element.readOnly || element.hasAttribute("data-no-autocomplete")) return false;
  return ["text", "email", "tel", "url", "number"].includes(element.type);
}

function isEligibleTextarea(element: EventTarget | null): element is HTMLTextAreaElement {
  return element instanceof HTMLTextAreaElement && !element.disabled && !element.readOnly &&
    !element.hasAttribute("data-no-autocomplete");
}

function getFieldKey(group: FieldGroup, caption: string) {
  return group === "generic" ? "field:" + normalize(caption) : "group:" + group;
}

function getSuggestions(group: FieldGroup, caption: string, history: HistoryMap): string[] {
  const key = getFieldKey(group, caption);
  const merged = new Set<string>([...(history[key] || []), ...legacyValues(group, caption)]);
  return Array.from(merged).filter((value) => value.trim().length >= 2).slice(0, MAX_VALUES_PER_FIELD);
}

type TextareaTarget = {
  element: HTMLTextAreaElement;
  options: string[];
  query: string;
};

export default function AutoCompleteProvider() {
  const [textareaTarget, setTextareaTarget] = useState<TextareaTarget | null>(null);
  const [positionVersion, setPositionVersion] = useState(0);

  useEffect(() => {
    let currentHistory = readHistory();
    let activeTextarea: HTMLTextAreaElement | null = null;

    const remember = (element: HTMLInputElement | HTMLTextAreaElement) => {
      const value = element.value.trim();
      if (value.length < 2 || value.length > 160) return;
      const caption = getFieldCaption(element);
      const group = classifyField(caption);
      const key = getFieldKey(group, caption);
      const next = [value, ...(currentHistory[key] || []).filter((item) => normalize(item) !== normalize(value))]
        .slice(0, MAX_VALUES_PER_FIELD);
      currentHistory = { ...currentHistory, [key]: next };
      saveHistory(currentHistory);
    };

    const handleFocus = (event: FocusEvent) => {
      const target = event.target;
      if (isEligibleInput(target)) {
        const caption = getFieldCaption(target);
        const group = classifyField(caption);
        const list = document.getElementById(DATALIST_ID);
        if (list) {
          target.setAttribute("list", DATALIST_ID);
          list.replaceChildren(...getSuggestions(group, caption, currentHistory).map((value) => {
            const option = document.createElement("option");
            option.value = value;
            return option;
          }));
        }
      } else if (isEligibleTextarea(target)) {
        const caption = getFieldCaption(target);
        const group = classifyField(caption);
        activeTextarea = target;
        setTextareaTarget({
          element: target,
          options: getSuggestions(group, caption, currentHistory),
          query: target.value,
        });
      }
    };

    const handleInput = (event: Event) => {
      if (event.target !== activeTextarea || !isEligibleTextarea(event.target)) return;
      setTextareaTarget((current) => current ? { ...current, query: activeTextarea?.value || "" } : current);
    };

    const handleChange = (event: Event) => {
      if (isEligibleInput(event.target) || isEligibleTextarea(event.target)) remember(event.target);
    };

    const handleBlur = (event: FocusEvent) => {
      if (isEligibleInput(event.target) || isEligibleTextarea(event.target)) remember(event.target);
      if (event.target === activeTextarea) {
        activeTextarea = null;
        setTextareaTarget(null);
      }
    };

    const handleScroll = () => setPositionVersion((value) => value + 1);

    document.addEventListener("focusin", handleFocus, true);
    document.addEventListener("input", handleInput, true);
    document.addEventListener("change", handleChange, true);
    document.addEventListener("focusout", handleBlur, true);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleScroll);

    return () => {
      document.removeEventListener("focusin", handleFocus, true);
      document.removeEventListener("input", handleInput, true);
      document.removeEventListener("change", handleChange, true);
      document.removeEventListener("focusout", handleBlur, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleScroll);
    };
  }, []);

  const visibleOptions = useMemo(() => {
    if (!textareaTarget) return [];
    const query = normalize(textareaTarget.query);
    return textareaTarget.options
      .filter((value) => !query || normalize(value).includes(query))
      .slice(0, 8);
  }, [textareaTarget]);

  const rect = textareaTarget?.element.isConnected ? textareaTarget.element.getBoundingClientRect() : null;
  void positionVersion;

  const chooseTextareaOption = (value: string) => {
    if (!textareaTarget?.element.isConnected) return;
    const element = textareaTarget.element;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.focus();
    element.setSelectionRange(value.length, value.length);
    setTextareaTarget(null);
  };

  return (
    <>
      <datalist id={DATALIST_ID} />
      {rect && visibleOptions.length > 0 && (
        <div
          className="fixed z-[180] max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
          style={{ left: rect.left, top: rect.bottom + 4, width: rect.width, maxWidth: "min(92vw, 420px)" }}
          dir="rtl"
          role="listbox"
          aria-label="اقتراحات من بيانات سابقة"
        >
          {visibleOptions.map((value) => (
            <button
              key={value}
              type="button"
              className="block w-full rounded-lg px-3 py-2 text-right text-sm font-medium text-slate-700 hover:bg-blue-50 active:bg-blue-100"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseTextareaOption(value)}
            >
              {value}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
