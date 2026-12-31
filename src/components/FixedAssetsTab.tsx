import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeftRight,
  Barcode as BarcodeIcon,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  MapPin,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  UserRound,
  Wrench,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import { Capacitor } from "@capacitor/core";
import { openBrowserPrintPreview, reserveBrowserPrintPreviewWindow } from "@/lib/browserPrintPreview";
import { reportDocumentCss } from "@/lib/reportPdf";
import { formatLocalDate, formatMoney, today } from "@/lib/format";
import { escapeHtml } from "@/lib/printTableHtml";
import { toast } from "sonner";
import {
  useStore,
  type FixedAsset,
  type FixedAssetEvent,
  type FixedAssetStatus,
  type NewFixedAsset,
} from "@/lib/store";
import "./FixedAssetsTab.css";

const CATEGORIES = [
  { value: "furniture", label: "أثاث مكتبي" },
  { value: "computer", label: "أجهزة حاسوب وتقنية" },
  { value: "medical", label: "أجهزة ومعدات طبية" },
  { value: "electrical", label: "أجهزة كهربائية" },
  { value: "vehicle", label: "سيارات ووسائل نقل" },
  { value: "equipment", label: "معدات وتجهيزات" },
  { value: "building", label: "مبانٍ وتحسينات" },
  { value: "other", label: "أخرى" },
] as const;
const STATUSES: { value: FixedAssetStatus; label: string }[] = [
  { value: "active", label: "صالح للاستخدام" },
  { value: "maintenance", label: "يحتاج صيانة" },
  { value: "damaged", label: "تالف" },
  { value: "out-of-service", label: "خارج الخدمة" },
  { value: "disposed", label: "مستبعد" },
  { value: "missing", label: "مفقود" },
];
const ACQUISITION_TYPES = [
  { value: "purchase", label: "شراء" },
  { value: "donation", label: "تبرع" },
  { value: "grant", label: "منحة" },
  { value: "transfer", label: "نقل من جهة أخرى" },
  { value: "inventory", label: "حصر أصل موجود" },
] as const;
const VALUE_BASES = [
  { value: "invoice", label: "قيمة مثبتة بفاتورة / مستند" },
  { value: "estimated", label: "قيمة تقديرية" },
  { value: "unknown", label: "القيمة غير محددة" },
] as const;

const emptyForm = (): NewFixedAsset => ({
  name: "",
  category: "furniture",
  serialNumber: "",
  acquisitionDate: today(),
  acquisitionType: "inventory",
  quantity: 1,
  unitType: "قطعة",
  unitPrice: 0,
  supplierName: "",
  supplierPhone: "",
  supplierAddress: "",
  purchaseMethod: "unspecified",
  checkNumber: "",
  cashCustodyHolder: "",
  creditDueDate: "",
  creditTerms: "",
  acquisitionValue: 0,
  valueBasis: "unknown",
  sourceDocument: "",
  department: "",
  section: "",
  location: "",
  custodian: "",
  status: "active",
  notes: "",
});
const formFromAsset = (asset: FixedAsset): NewFixedAsset => ({
  code: asset.code,
  name: asset.name,
  category: asset.category,
  serialNumber: asset.serialNumber,
  acquisitionDate: asset.acquisitionDate,
  acquisitionType: asset.acquisitionType,
  quantity: Math.max(1, Math.floor(Number(asset.quantity) || 1)),
  unitType: asset.unitType || "قطعة",
  unitPrice:
    Number.isFinite(Number(asset.unitPrice)) && Number(asset.unitPrice) > 0
      ? Number(asset.unitPrice)
      : (Number(asset.acquisitionValue) || 0) /
        Math.max(1, Math.floor(Number(asset.quantity) || 1)),
  supplierName: asset.supplierName || "",
  supplierPhone: asset.supplierPhone || "",
  supplierAddress: asset.supplierAddress || "",
  purchaseMethod: asset.purchaseMethod || "unspecified",
  checkNumber: asset.checkNumber || "",
  cashCustodyHolder: asset.cashCustodyHolder || "",
  creditDueDate: asset.creditDueDate || "",
  creditTerms: asset.creditTerms || "",
  acquisitionValue: asset.acquisitionValue,
  valueBasis: asset.valueBasis,
  sourceDocument: asset.sourceDocument,
  department: asset.department,
  section: asset.section,
  location: asset.location,
  custodian: asset.custodian,
  status: asset.status,
  notes: asset.notes,
});
const categoryLabel = (value: string) =>
  CATEGORIES.find((item) => item.value === value)?.label || "أخرى";
const statusLabel = (value: FixedAssetStatus) =>
  STATUSES.find((item) => item.value === value)?.label || value;
const purchaseMethodLabel = (value?: FixedAsset["purchaseMethod"]) =>
  ({ bank_check: "شيك بنكي", cash_custody: "عهدة نقدية", credit: "آجل", unspecified: "غير محدد" })[
    value || "unspecified"
  ];
const assetQuantity = (asset: Pick<FixedAsset, "quantity">) =>
  Math.max(1, Math.floor(Number(asset.quantity) || 1));
const assetUnitPrice = (asset: Pick<FixedAsset, "quantity" | "unitPrice" | "acquisitionValue">) =>
  Number.isFinite(Number(asset.unitPrice)) && Number(asset.unitPrice) > 0
    ? Number(asset.unitPrice)
    : (Number(asset.acquisitionValue) || 0) / assetQuantity(asset);
const assetTotal = (asset: Pick<FixedAsset, "quantity" | "unitPrice" | "acquisitionValue">) =>
  assetQuantity(asset) * assetUnitPrice(asset);
const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn",
  "1": "wnnwnnnnw",
  "2": "nnwwnnnnw",
  "3": "wnwwnnnnn",
  "4": "nnnwwnnnw",
  "5": "wnnwwnnnn",
  "6": "nnwwwnnnn",
  "7": "nnnwnnwnw",
  "8": "wnnwnnwnn",
  "9": "nnwwnnwnn",
  A: "wnnnnwnnw",
  B: "nnwnnwnnw",
  C: "wnwnnwnnn",
  D: "nnnnwwnnw",
  E: "wnnnwwnnn",
  F: "nnwnwwnnn",
  G: "nnnnnwwnw",
  H: "wnnnnwwnnn",
  I: "nnwnnwwnnn",
  J: "nnnnwwwnn",
  K: "wnnnnnnww",
  L: "nnwnnnnww",
  M: "wnwnnnnwn",
  N: "nnnnwnnww",
  O: "wnnnwnnwn",
  P: "nnwnwnnwn",
  Q: "nnnnnnwww",
  R: "wnnnnnwwn",
  S: "nnwnnnwwn",
  T: "nnnnwnwwn",
  U: "wwnnnnnnw",
  V: "nwwnnnnnw",
  W: "wwwnnnnnn",
  X: "nwnnwnnnw",
  Y: "wwnnwnnnn",
  Z: "nwwnwnnnn",
  "-": "nwnnnnwnw",
  ".": "wwnnnnwnn",
  " ": "nwwnnnwnn",
  $: "nwnwnwnnn",
  "/": "nwnwnnnwn",
  "+": "nwnnnwnwn",
  "%": "nnnwnwnwn",
  "*": "nwnnwnwnn",
};
function Code39Barcode({ value }: { value: string }) {
  const encoded = "*" + value.toUpperCase().replace(/[^0-9A-Z. $/+%-]/g, "-") + "*";
  let x = 10;
  const bars: ReactNode[] = [];
  for (const character of encoded) {
    const pattern = CODE39[character] || CODE39["-"];
    pattern.split("").forEach((width, index) => {
      const size = width === "w" ? 3 : 1;
      if (index % 2 === 0)
        bars.push(<rect key={character + "-" + x} x={x} y="0" width={size} height="42" />);
      x += size + 1;
    });
    x += 1;
  }
  return (
    <svg
      className="fa-code39"
      viewBox={`0 0 ${x + 10} 42`}
      role="img"
      aria-label={"باركود " + value}
    >
      <g fill="#102b3b">{bars}</g>
    </svg>
  );
}

function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={"fa-field " + className}>
      <span>{label}</span>
      {children}
    </label>
  );
}
function StatusPill({ status }: { status: FixedAssetStatus }) {
  const tone =
    status === "active"
      ? "fa-status-active"
      : status === "maintenance"
        ? "fa-status-warning"
        : status === "disposed"
          ? "fa-status-muted"
          : status === "missing" || status === "damaged" || status === "out-of-service"
            ? "fa-status-danger"
            : "fa-status-muted";
  return <span className={"fa-status-pill " + tone}>{statusLabel(status)}</span>;
}

export default function FixedAssetsTab() {
  const assets = useStore((state) => state.fixedAssets);
  const events = useStore((state) => state.fixedAssetEvents);
  const addFixedAsset = useStore((state) => state.addFixedAsset);
  const recordFixedAssetEvent = useStore((state) => state.recordFixedAssetEvent);
  const updateFixedAsset = useStore((state) => state.updateFixedAsset);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<FixedAsset | null>(null);
  const [historyAsset, setHistoryAsset] = useState<FixedAsset | null>(null);
  const [movementAsset, setMovementAsset] = useState<FixedAsset | null>(null);
  const [movementType, setMovementType] = useState<"handover" | "transfer">("handover");
  const [movementForm, setMovementForm] = useState({
    date: today(),
    custodian: "",
    department: "",
    section: "",
    location: "",
    referenceNumber: "",
    notes: "",
  });
  const [labelAsset, setLabelAsset] = useState<FixedAsset | null>(null);
  const [inventorySummaryOpen, setInventorySummaryOpen] = useState(false);
  const [inventorySummaryMode, setInventorySummaryMode] = useState<"grouped" | "location">(
    "grouped",
  );
  const [form, setForm] = useState<NewFixedAsset>(emptyForm);

  const filteredAssets = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...assets]
      .filter((asset) => categoryFilter === "all" || asset.category === categoryFilter)
      .filter((asset) => statusFilter === "all" || asset.status === statusFilter)
      .filter(
        (asset) =>
          !query ||
          [
            asset.code,
            asset.name,
            asset.serialNumber,
            asset.department,
            asset.section,
            asset.location,
            asset.custodian,
            asset.supplierName,
          ].some((value) =>
            String(value || "")
              .toLowerCase()
              .includes(query),
          ),
      )
      .sort((a, b) => a.code.localeCompare(b.code, "en"));
  }, [assets, search, categoryFilter, statusFilter]);

  const totalValue = assets.reduce(
    (sum, asset) => (asset.status === "disposed" ? sum : sum + assetTotal(asset)),
    0,
  );
  const totalAssetCount = assets.reduce((sum, asset) => sum + assetQuantity(asset), 0);
  const filteredAssetCount = filteredAssets.reduce((sum, asset) => sum + assetQuantity(asset), 0);
  const activeCount = assets.reduce(
    (sum, asset) => sum + (asset.status === "active" ? assetQuantity(asset) : 0),
    0,
  );
  const needsAttention = assets.reduce(
    (sum, asset) =>
      sum +
      (["maintenance", "damaged", "out-of-service", "missing"].includes(asset.status)
        ? assetQuantity(asset)
        : 0),
    0,
  );
  const inventorySummaryAssets = useMemo(
    () => assets.filter((asset) => asset.status !== "disposed" && asset.status !== "missing"),
    [assets],
  );
  const inventorySummaryRows = useMemo(() => {
    const groups = new Map<
      string,
      {
        name: string;
        category: string;
        unit: string;
        department: string;
        section: string;
        location: string;
        quantity: number;
        cards: number;
      }
    >();
    for (const asset of inventorySummaryAssets) {
      const name = asset.name.trim() || "اسم غير محدد";
      const category = categoryLabel(asset.category);
      const unit = asset.unitType?.trim() || "قطعة";
      const department = asset.department?.trim() || "إدارة غير محددة";
      const section = asset.section?.trim() || "قسم غير محدد";
      const location = asset.location?.trim() || "موقع غير محدد";
      const keyParts =
        inventorySummaryMode === "grouped"
          ? [name.toLocaleLowerCase(), category, unit.toLocaleLowerCase()]
          : [
              name.toLocaleLowerCase(),
              category,
              unit.toLocaleLowerCase(),
              department,
              section,
              location,
            ];
      const key = JSON.stringify(keyParts);
      const row = groups.get(key) || {
        name,
        category,
        unit,
        department,
        section,
        location,
        quantity: 0,
        cards: 0,
      };
      row.quantity += assetQuantity(asset);
      row.cards += 1;
      groups.set(key, row);
    }
    return [...groups.values()].sort((a, b) => {
      const byLocation =
        inventorySummaryMode === "location"
          ? `${a.department} ${a.section} ${a.location}`.localeCompare(
              `${b.department} ${b.section} ${b.location}`,
              "ar",
            )
          : 0;
      return byLocation || a.name.localeCompare(b.name, "ar") || a.unit.localeCompare(b.unit, "ar");
    });
  }, [inventorySummaryAssets, inventorySummaryMode]);
  const inventorySummaryQuantity = inventorySummaryAssets.reduce(
    (sum, asset) => sum + assetQuantity(asset),
    0,
  );

  const openNewForm = () => {
    setEditingAsset(null);
    setForm(emptyForm());
    setFormOpen(true);
  };
  const openEditForm = (asset: FixedAsset) => {
    setEditingAsset(asset);
    setForm(formFromAsset(asset));
    setFormOpen(true);
  };
  const closeForm = () => {
    setFormOpen(false);
    setEditingAsset(null);
  };
  const updateField = (key: keyof NewFixedAsset, value: string | number) => {
    setForm((current) => ({ ...current, [key]: value }) as NewFixedAsset);
  };
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.name.trim()) {
      toast.error("يرجى إدخال اسم الأصل.");
      return;
    }
    if (Number(form.acquisitionValue) < 0) {
      toast.error("قيمة الأصل لا يمكن أن تكون سالبة.");
      return;
    }
    if (form.purchaseMethod === "bank_check" && !String(form.checkNumber || "").trim()) {
      toast.error("يرجى إدخال رقم الشيك البنكي.");
      return;
    }
    if (form.purchaseMethod === "cash_custody" && !String(form.cashCustodyHolder || "").trim()) {
      toast.error("يرجى إدخال اسم صاحب العهدة أو السلفة النقدية.");
      return;
    }
    if (form.purchaseMethod === "credit" && !String(form.supplierName || "").trim()) {
      toast.error("يرجى إدخال اسم المورد في حالة الشراء الآجل.");
      return;
    }
    const quantity = Math.floor(Number(form.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) {
      toast.error("يرجى إدخال كمية صحيحة لا تقل عن 1.");
      return;
    }
    const normalized = {
      ...form,
      name: form.name.trim(),
      quantity,
      unitType: String(form.unitType || "قطعة").trim() || "قطعة",
      unitPrice: Math.max(0, Number(form.unitPrice) || 0),
      supplierName: String(form.supplierName || "").trim(),
      supplierPhone: String(form.supplierPhone || "").trim(),
      supplierAddress: String(form.supplierAddress || "").trim(),
      purchaseMethod: form.purchaseMethod || "unspecified",
      checkNumber:
        form.purchaseMethod === "bank_check" ? String(form.checkNumber || "").trim() : "",
      cashCustodyHolder:
        form.purchaseMethod === "cash_custody" ? String(form.cashCustodyHolder || "").trim() : "",
      creditDueDate: form.purchaseMethod === "credit" ? String(form.creditDueDate || "") : "",
      creditTerms: form.purchaseMethod === "credit" ? String(form.creditTerms || "").trim() : "",
      acquisitionValue: Math.max(0, quantity * (Number(form.unitPrice) || 0)),
    };
    if (editingAsset) {
      updateFixedAsset(editingAsset.id, normalized);
      toast.success("تم تحديث بطاقة الأصل.");
    } else {
      const created = addFixedAsset(normalized);
      toast.success("تم إثبات الأصل بالرقم " + created.code + ".");
    }
    closeForm();
  };

  const exportToExcel = () => {
    const rows = filteredAssets.map((asset) => ({
      "رقم الأصل": asset.code,
      "اسم الأصل": asset.name,
      التصنيف: categoryLabel(asset.category),
      الكمية: assetQuantity(asset),
      "نوع الوحدة": asset.unitType || "قطعة",
      "سعر الوحدة (ر.ي)": assetUnitPrice(asset),
      "الإجمالي (ر.ي)": assetTotal(asset),
      "اسم المورد": asset.supplierName || "",
      "هاتف المورد": asset.supplierPhone || "",
      "عنوان المورد": asset.supplierAddress || "",
      "طريقة الشراء / السداد": purchaseMethodLabel(asset.purchaseMethod),
      "صاحب العهدة / السلفة":
        asset.purchaseMethod === "cash_custody" ? asset.cashCustodyHolder || "" : "",
      "رقم الشيك": asset.purchaseMethod === "bank_check" ? asset.checkNumber || "" : "",
      "تاريخ استحقاق الآجل": asset.purchaseMethod === "credit" ? asset.creditDueDate || "" : "",
      "شروط / تفاصيل الآجل": asset.purchaseMethod === "credit" ? asset.creditTerms || "" : "",
      "الرقم التسلسلي": asset.serialNumber,
      "تاريخ التملك": asset.acquisitionDate,
      "مصدر التملك":
        ACQUISITION_TYPES.find((item) => item.value === asset.acquisitionType)?.label ||
        asset.acquisitionType,
      "مصدر القيمة":
        VALUE_BASES.find((item) => item.value === asset.valueBasis)?.label || asset.valueBasis,
      الإدارة: asset.department,
      القسم: asset.section,
      الموقع: asset.location,
      "المسؤول عن العهدة": asset.custodian,
      الحالة: statusLabel(asset.status),
      المستند: asset.sourceDocument,
      ملاحظات: asset.notes,
    }));
    const eventRows = events
      .filter((event) => filteredAssets.some((asset) => asset.id === event.assetId))
      .map((event) => {
        const asset = filteredAssets.find((item) => item.id === event.assetId);
        return {
          "رقم الأصل": asset?.code || "",
          "الكمية / عدد الوحدات": asset ? assetQuantity(asset) : 1,
          التاريخ: event.date,
          "نوع الحركة": event.type,
          "بيان الحركة": event.summary,
          "رقم المحضر": event.referenceNumber || "",
          التفاصيل: event.notes || "",
        };
      });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "سجل الأصول");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(eventRows), "حركة الأصول");
    XLSX.writeFile(workbook, "سجل_الأصول_الثابتة.xlsx");
    toast.success("تم تصدير سجل الأصول وحركاتها إلى Excel.");
  };

  const openPrintPreview = () => {
    const preopenedWindow = reserveBrowserPrintPreviewWindow();
    if (!Capacitor.isNativePlatform() && !preopenedWindow) {
      toast.error("تعذر فتح نافذة المعاينة. يرجى السماح بالنوافذ المنبثقة للموقع.");
      return;
    }
    const reportDate = new Date().toLocaleDateString("ar-YE");
    const rows = filteredAssets
      .map(
        (asset, index) => `
      <tr>
        <td class="numeric-cell">${index + 1}</td>
        <td class="numeric-cell">${escapeHtml(asset.code)}</td>
        <td class="asset-name-cell">${escapeHtml(asset.name)}</td>
        <td>${escapeHtml(categoryLabel(asset.category))}</td>
        <td class="numeric-cell">${formatMoney(assetQuantity(asset))}</td>
        <td>${escapeHtml(asset.unitType || "قطعة")}</td>
        <td class="numeric-cell">${formatMoney(assetUnitPrice(asset))}</td>
        <td class="numeric-cell total-cell">${formatMoney(assetTotal(asset))}</td>
        <td>${escapeHtml([asset.supplierName, asset.supplierPhone, asset.supplierAddress].filter(Boolean).join(" — ") || "—")}</td>
        <td>${escapeHtml([purchaseMethodLabel(asset.purchaseMethod), asset.purchaseMethod === "cash_custody" ? "صاحب العهدة: " + (asset.cashCustodyHolder || "—") : "", asset.purchaseMethod === "credit" ? "استحقاق: " + (asset.creditDueDate || "غير محدد") + "؛ " + (asset.creditTerms || "") : ""].filter(Boolean).join(" | "))}</td>
        <td>${escapeHtml(asset.purchaseMethod === "bank_check" ? asset.checkNumber || "—" : "—")}</td>
        <td>${escapeHtml([asset.department, asset.section].filter(Boolean).join(" / ") || "—")}</td>
        <td>${escapeHtml(asset.custodian || "—")}</td>
        <td>${escapeHtml(asset.location || "—")}</td>
        <td>${escapeHtml(statusLabel(asset.status))}</td>
      </tr>`,
      )
      .join("");
    const totalQuantity = filteredAssets.reduce((sum, asset) => sum + assetQuantity(asset), 0);
    const totalAmount = filteredAssets.reduce((sum, asset) => sum + assetTotal(asset), 0);
    const tableHtml = `
      <div class="fa-report-heading" dir="rtl">
        <div class="fa-report-brand">المجلس الطبي</div>
        <div class="fa-report-kicker">الإدارة المالية والإدارية</div>
        <h1>تقرير سجل الأصول الثابتة</h1>
        <p>بيان تفصيلي بالأصول والكميات وأسعار الوحدات والموردين والقيمة الإجمالية</p>
        <div class="fa-report-meta"><span>تاريخ التقرير: ${reportDate}</span><span>عدد بطاقات الأصول: ${formatMoney(filteredAssets.length)}</span><span>إجمالي الوحدات: ${formatMoney(totalQuantity)}</span></div>
      </div>
      <table class="fa-preview-table" dir="rtl">
        <thead><tr>
          <th>م</th><th>رقم الأصل</th><th>اسم الأصل</th><th>التصنيف</th><th>الكمية</th><th>نوع الوحدة</th><th>سعر الوحدة (ر.ي)</th><th>الإجمالي (ر.ي)</th><th>المورد وبيانات التواصل</th><th>طريقة السداد وتفاصيلها</th><th>رقم الشيك</th><th>الإدارة / القسم</th><th>المسؤول</th><th>الموقع</th><th>الحالة</th>
        </tr></thead>
        <tbody>${rows || '<tr><td colspan="15">لا توجد أصول مطابقة لمعايير البحث والتصفية</td></tr>'}</tbody>
        <tfoot><tr><th colspan="4">الإجمالي العام</th><th>${formatMoney(totalQuantity)}</th><th>—</th><th>—</th><th>${formatMoney(totalAmount)} ر.ي</th><th colspan="7">عدد البطاقات: ${formatMoney(filteredAssets.length)}</th></tr></tfoot>
      </table>
      <div class="fa-report-signatures"><span>إعداد: ....................................</span><span>مراجعة: ....................................</span><span>اعتماد: ....................................</span></div>
    `;
    const opened = openBrowserPrintPreview({
      preopenedWindow,
      title: "تقرير سجل الأصول الثابتة",
      preparePdfExport: true,
      downloadFileName: `تقرير-سجل-الأصول-الثابتة-${today()}.pdf`,
      tableHtml,
      contentCss: reportDocumentCss,
      finalCss: `
        #tableContainer { max-width: 100% !important; margin: 0 auto !important; padding: 16px 20px 24px !important; background: #fff !important; border-top: 7px solid #174c68 !important; }
        .fa-report-heading { margin: 0 0 18px; padding: 0 0 14px; text-align: center; border-bottom: 3px double #b18a3d; color: #17364b; }
        .fa-report-brand { font-family: "Cairo",sans-serif; font-size: 20px; font-weight: 950; color: #174c68; }
        .fa-report-kicker { margin-top: 2px; font-size: 12px; font-weight: 800; color: #8b6b2e; }
        .fa-report-heading h1 { margin: 9px 0 4px; font-family: "Cairo",sans-serif; font-size: 23px; font-weight: 950; color: #123d57; }
        .fa-report-heading p { font-size: 12px; font-weight: 700; color: #526b7b; }
        .fa-report-meta { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; margin-top:13px; padding:8px 11px; border:1px solid #c7d9e2; border-radius:7px; background:#f0f6f9; font-size:11px; font-weight:850; }
        .fa-preview-table { width:100%; border-collapse:collapse; table-layout:auto; font-size:10px; }
        .fa-preview-table th { padding:8px 5px; border:1px solid #42677b; background:#174c68 !important; color:#fff !important; font-family:"Cairo",sans-serif; font-weight:900; text-align:center; vertical-align:middle; }
        .fa-preview-table td { padding:7px 5px; border:1px solid #b9cbd4; color:#203e50; font-weight:750; text-align:center; vertical-align:middle; }
        .fa-preview-table tbody tr:nth-child(even) { background:#f1f6f8 !important; }
        .fa-preview-table .asset-name-cell { min-width:120px; text-align:right; font-weight:900; }
        .fa-preview-table .total-cell { background:#eaf2f7 !important; color:#103f5a; font-weight:950; }
        .fa-preview-table tfoot th { background:#e4edf2 !important; color:#123e57 !important; border:1px solid #42677b; font-weight:950; }
        .fa-report-signatures { display:flex; justify-content:space-between; gap:18px; margin-top:38px; color:#203e50; font-size:11px; font-weight:850; }
        @media screen { #tableContainer { min-height:calc(100vh - 100px); } }
        @media print { #tableContainer { border-top-width:5px !important; padding:8mm 5mm !important; } .fa-preview-table { font-size:8.5px !important; } .fa-preview-table th,.fa-preview-table td { padding:5px 3px !important; } .fa-report-signatures { break-inside:avoid; } }
      `,
      defaultOrientation: "landscape",
      defaultPageSize: "A4",
      defaultMarginMm: 8,
      fitToContent: true,
      preopenedWindow,
    });
    if (!opened) {
      try {
        preopenedWindow?.close();
      } catch {}
      toast.error("تعذر تجهيز معاينة التقرير.");
    }
  };

  const printAssetLabel = () => {
    if (!labelAsset) return;
    const source = document.querySelector<HTMLElement>(".fa-asset-label");
    if (!source) {
      toast.error("تعذر العثور على بطاقة تعريف الأصل للطباعة");
      return;
    }
    const preopenedWindow = reserveBrowserPrintPreviewWindow();
    if (!Capacitor.isNativePlatform() && !preopenedWindow) {
      toast.error("تعذر فتح معاينة البطاقة؛ اسمح بالنوافذ المنبثقة ثم أعد المحاولة");
      return;
    }
    const opened = openBrowserPrintPreview({
      preopenedWindow,
      title: `بطاقة تعريف الأصل - ${labelAsset.code}`,
      preparePdfExport: true,
      downloadFileName: `بطاقة-تعريف-الأصل-${labelAsset.code}.pdf`,
      tableHtml: (source.cloneNode(true) as HTMLElement).outerHTML,
      contentCss: reportDocumentCss,
      finalCss: `
        #paperContainer.sheet-paper { padding:0 !important; }
        #tableContainer { position:relative !important; min-height:250mm !important; padding:0 !important; background:#fff !important; }
        #tableContainer .fa-asset-label {
          position:absolute !important; top:20mm !important; left:50% !important;
          transform:translateX(-50%) !important; width:100mm !important; max-width:none !important;
          margin:0 !important; border:2px solid #173e59 !important; border-radius:12px !important;
          padding:22px !important; text-align:center !important; background:#fff !important; color:#173e59 !important;
          box-sizing:border-box !important;
        }
        #tableContainer .fa-asset-label > strong { font-size:14px !important; font-weight:950 !important; }
        #tableContainer .fa-asset-label h3 { margin:12px 0 8px !important; font-size:19px !important; font-weight:950 !important; }
        #tableContainer .fa-asset-label p { font-size:13px !important; }
        #tableContainer .fa-asset-label small { display:block !important; margin-top:8px !important; color:#647b89 !important; font-size:10px !important; }
        #tableContainer .fa-code39 { display:block !important; width:100% !important; height:66px !important; margin:12px auto 4px !important; }
        @media print { @page { size:A4 portrait; margin:10mm; } }
      `,
      defaultOrientation: "portrait",
      defaultPageSize: "A4",
      defaultMarginMm: 10,
    });
    if (!opened) {
      try { preopenedWindow?.close(); } catch {}
      toast.error("تعذر تجهيز معاينة بطاقة الأصل");
    }
  };

  const openMovementPrintPreview = () => {
    if (!movementAsset) return;
    const preopenedWindow = reserveBrowserPrintPreviewWindow();
    if (!Capacitor.isNativePlatform() && !preopenedWindow) {
      toast.error("تعذر فتح نافذة المعاينة. يرجى السماح بالنوافذ المنبثقة للموقع.");
      return;
    }
    const escapeMovementHtml = (value: unknown) => escapeHtml(value, "—");
    const handover = movementType === "handover";
    const documentTitle = handover ? "محضر تسليم واستلام عهدة" : "محضر نقل أصل ثابت";
    const reportDate = formatLocalDate(movementForm.date || today());
    const oldCustodian = movementAsset.custodian || "غير محدد";
    const newCustodian = movementForm.custodian || "غير محدد";
    const oldLocation = movementAsset.location || "غير محدد";
    const newLocation = movementForm.location || "غير محدد";
    const tableHtml = `
      <article class="fa-official-minutes" dir="rtl">
        <header class="minutes-header">
          <div class="minutes-brand">
            <div class="minutes-emblem">م</div>
            <div><strong>المجلس الطبي</strong><span>الإدارة المالية والإدارية</span><span>سجل الأصول الثابتة والعهد</span></div>
          </div>
          <div class="minutes-document-ref">
            <span>رقم المحضر</span><b>${escapeMovementHtml(movementForm.referenceNumber || "................")}</b>
            <span>التاريخ</span><b>${escapeMovementHtml(reportDate)}</b>
          </div>
        </header>
        <div class="minutes-title-band"><small>وثيقة إدارية رسمية</small><h1>${documentTitle}</h1><p>خاص بتوثيق حركة أصل من الأصول الثابتة وحفظ مسؤولية العهدة</p></div>
        <section class="minutes-section">
          <h2><span>01</span> بيانات الأصل</h2>
          <div class="minutes-data-grid">
            <div><label>رقم الأصل</label><b dir="ltr">${escapeMovementHtml(movementAsset.code)}</b></div>
            <div><label>اسم الأصل</label><b>${escapeMovementHtml(movementAsset.name)}</b></div>
            <div><label>التصنيف</label><b>${escapeMovementHtml(categoryLabel(movementAsset.category))}</b></div>
            <div><label>الرقم التسلسلي</label><b>${escapeMovementHtml(movementAsset.serialNumber || "غير محدد")}</b></div>
            <div><label>الكمية</label><b>${escapeMovementHtml(formatMoney(assetQuantity(movementAsset)))}</b></div>
            <div><label>نوع الوحدة</label><b>${escapeMovementHtml(movementAsset.unitType || "قطعة")}</b></div>
          </div>
        </section>
        <section class="minutes-section">
          <h2><span>02</span> تفاصيل ${handover ? "التسليم والاستلام" : "النقل والتحديث"}</h2>
          <table class="minutes-table">
            <tbody>
              ${
                handover
                  ? `
                <tr><th>المسلم / المسؤول السابق</th><td>${escapeMovementHtml(oldCustodian)}</td></tr>
                <tr><th>المستلم / المسؤول الجديد</th><td>${escapeMovementHtml(newCustodian)}</td></tr>
              `
                  : `
                <tr><th>الموقع السابق</th><td>${escapeMovementHtml(oldLocation)}</td></tr>
                <tr><th>الموقع الجديد</th><td>${escapeMovementHtml(newLocation)}</td></tr>
                <tr><th>المسؤول عن العهدة</th><td>${escapeMovementHtml(newCustodian)}</td></tr>
              `
              }
              <tr><th>الإدارة</th><td>${escapeMovementHtml(movementForm.department || "غير محددة")}</td></tr>
              <tr><th>القسم</th><td>${escapeMovementHtml(movementForm.section || "غير محدد")}</td></tr>
              <tr><th>الموقع المعتمد</th><td>${escapeMovementHtml(movementForm.location || "غير محدد")}</td></tr>
            </tbody>
          </table>
        </section>
        <section class="minutes-declaration">
          <h2>إقرار واستلام</h2>
          <p>${
            handover
              ? "أقرّ أنا المستلم الموضح اسمي أعلاه باستلام الأصل المبين في هذا المحضر، وأتعهد بالمحافظة عليه واستخدامه في الأغراض المخصصة له، وإبلاغ الإدارة عن أي تلف أو فقد أو تغيير في حالته."
              : "تم توثيق نقل الأصل الموضح أعلاه إلى الموقع والإدارة المحددين في هذا المحضر، وتحديث بيانات المسؤولية والعهدة وفق الإجراءات الإدارية المعتمدة."
          }</p>
          <div class="minutes-notes"><b>ملاحظات إضافية:</b><span>${escapeMovementHtml(movementForm.notes || "لا توجد ملاحظات")}</span></div>
        </section>
        <section class="minutes-signatures">
          <div><b>${handover ? "المسلم" : "المسؤول السابق"}</b><span>الاسم: ........................................</span><span>التوقيع: ......................................</span><span>التاريخ: .......................................</span></div>
          <div><b>${handover ? "المستلم" : "المسؤول المستلم"}</b><span>الاسم: ........................................</span><span>التوقيع: ......................................</span><span>التاريخ: .......................................</span></div>
          <div><b>اعتماد الإدارة</b><span>الاسم والصفة: ...............................</span><span>التوقيع والختم: ............................</span><span>التاريخ: .......................................</span></div>
        </section>
        <footer class="minutes-footer"><span>المجلس الطبي — سجل الأصول الثابتة</span><span>تحفظ نسخة ضمن ملف الأصل وسجل حركاته</span></footer>
      </article>`;
    const opened = openBrowserPrintPreview({
      preopenedWindow,
      title: documentTitle,
      preparePdfExport: true,
      downloadFileName: `${handover ? "محضر-تسليم-واستلام-عهدة" : "محضر-نقل-أصل-ثابت"}-${movementAsset.code}-${movementForm.date || today()}.pdf`,
      tableHtml,
      contentCss: reportDocumentCss,
      finalCss: `
        #tableContainer { max-width: 100% !important; margin: 0 auto !important; padding: 12mm 14mm 10mm !important; background:#fff !important; }
        .fa-official-minutes { color:#203746; font-family:"Cairo","Tahoma",sans-serif; font-size:12px; line-height:1.8; }
        .minutes-header { display:flex; justify-content:space-between; align-items:center; gap:20px; padding-bottom:13px; border-bottom:3px double #9a783b; }
        .minutes-brand { display:flex; align-items:center; gap:12px; color:#174c68; }
        .minutes-emblem { width:54px; height:54px; display:grid; place-items:center; border:2px solid #b18a3d; border-radius:50%; color:#174c68; font-size:24px; font-weight:950; }
        .minutes-brand strong { display:block; font-size:21px; font-weight:950; }
        .minutes-brand span { display:block; color:#687d89; font-size:10px; font-weight:800; }
        .minutes-document-ref { display:grid; grid-template-columns:auto auto; gap:3px 12px; min-width:175px; padding:8px 11px; border:1px solid #c8d5dc; background:#f5f8fa; border-radius:6px; font-size:10px; }
        .minutes-document-ref span { color:#637784; font-weight:800; } .minutes-document-ref b { color:#173f57; }
        .minutes-title-band { text-align:center; margin:18px 0 17px; padding:13px 10px; border:1px solid #d7c69d; border-right:5px solid #b18a3d; background:linear-gradient(100deg,#f7f9fa,#f5f0e4); }
        .minutes-title-band small { color:#9a783b; font-size:10px; font-weight:900; }
        .minutes-title-band h1 { margin:2px 0; color:#153f58; font-size:23px; font-weight:950; }
        .minutes-title-band p { margin:0; color:#6a7d87; font-size:10px; font-weight:750; }
        .minutes-section { margin:15px 0; break-inside:avoid; }
        .minutes-section h2,.minutes-declaration h2 { display:flex; align-items:center; gap:8px; margin:0 0 9px; color:#174c68; font-size:13px; font-weight:950; }
        .minutes-section h2 span { display:inline-grid; place-items:center; width:25px; height:25px; border-radius:5px; background:#174c68; color:#fff; font-size:10px; }
        .minutes-data-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); border:1px solid #b9c9d1; border-radius:6px; overflow:hidden; }
        .minutes-data-grid div { min-height:55px; padding:7px 9px; border-left:1px solid #d5dfe4; border-bottom:1px solid #d5dfe4; }
        .minutes-data-grid div:nth-child(3n) { border-left:0; }
        .minutes-data-grid label { display:block; color:#71838d; font-size:9px; font-weight:800; }
        .minutes-data-grid b { display:block; color:#1e3d50; font-size:11px; font-weight:900; }
        .minutes-table { width:100%; border-collapse:collapse; }
        .minutes-table th,.minutes-table td { padding:8px 10px; border:1px solid #b9c9d1; text-align:right; }
        .minutes-table th { width:34%; background:#eef3f5; color:#294f63; font-weight:900; }
        .minutes-table td { color:#263f4d; font-weight:750; }
        .minutes-declaration { margin:17px 0 12px; padding:11px 13px; border:1px solid #d5dfe4; border-right:4px solid #b18a3d; background:#fbfcfc; break-inside:avoid; }
        .minutes-declaration p { margin:0; text-align:justify; font-weight:700; line-height:2.1; }
        .minutes-notes { display:flex; gap:8px; min-height:36px; margin-top:9px; padding-top:7px; border-top:1px dashed #c5d1d7; }
        .minutes-notes b { white-space:nowrap; color:#174c68; } .minutes-notes span { font-weight:700; }
        .minutes-signatures { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:13px; margin-top:28px; break-inside:avoid; }
        .minutes-signatures div { min-height:115px; padding:9px; border:1px solid #bdcbd2; border-top:3px solid #174c68; border-radius:4px; }
        .minutes-signatures b { display:block; margin-bottom:12px; color:#174c68; text-align:center; font-size:11px; }
        .minutes-signatures span { display:block; margin:7px 0; color:#405865; font-size:9px; font-weight:750; }
        .minutes-footer { display:flex; justify-content:space-between; gap:10px; margin-top:24px; padding-top:8px; border-top:1px solid #c6d2d8; color:#75858d; font-size:9px; font-weight:800; }
        @media print {
          @page { size:A4 portrait; margin:10mm; }
          #tableContainer { padding:0 !important; }
          .minutes-signatures,.minutes-declaration,.minutes-section { break-inside:avoid; }
          .minutes-footer { position:fixed; bottom:0; left:0; right:0; }
        }
      `,
      defaultOrientation: "portrait",
      defaultPageSize: "A4",
      defaultMarginMm: 10,
      fitToContent: true,
      preopenedWindow,
    });
    if (!opened) {
      try {
        preopenedWindow.close();
      } catch {}
      toast.error("تعذر تجهيز معاينة المحضر.");
    }
  };

  const openMovement = (asset: FixedAsset, type: "handover" | "transfer") => {
    setMovementAsset(asset);
    setMovementType(type);
    setMovementForm({
      date: today(),
      custodian: type === "handover" ? "" : asset.custodian,
      department: asset.department,
      section: asset.section,
      location: asset.location,
      referenceNumber: "",
      notes: "",
    });
  };

  const saveMovement = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!movementAsset) return;
    if (movementType === "handover" && !movementForm.custodian.trim()) {
      toast.error("يرجى تحديد اسم مستلم العهدة.");
      return;
    }
    if (movementType === "transfer" && !movementForm.location.trim()) {
      toast.error("يرجى تحديد الموقع الجديد للأصل.");
      return;
    }
    const changes = {
      custodian: movementForm.custodian.trim(),
      department: movementForm.department.trim(),
      section: movementForm.section.trim(),
      location: movementForm.location.trim(),
    };
    updateFixedAsset(movementAsset.id, changes);
    recordFixedAssetEvent({
      assetId: movementAsset.id,
      type: movementType,
      date: movementForm.date || today(),
      summary:
        movementType === "handover"
          ? "محضر تسليم واستلام عهدة"
          : "محضر نقل أصل بين الإدارات أو المواقع",
      referenceNumber: movementForm.referenceNumber.trim(),
      notes: [
        movementType === "handover"
          ? "المسلم: " + (movementAsset.custodian || "غير محدد") + "؛ المستلم: " + changes.custodian
          : "الموقع السابق: " +
            (movementAsset.location || "غير محدد") +
            "؛ الموقع الجديد: " +
            changes.location,
        "الإدارة: " + (changes.department || "غير محددة"),
        "القسم: " + (changes.section || "غير محدد"),
        movementForm.notes.trim(),
      ]
        .filter(Boolean)
        .join("؛ "),
    });
    toast.success(movementType === "handover" ? "تم تسجيل تسليم العهدة." : "تم تسجيل نقل الأصل.");
    setMovementAsset(null);
  };

  const assetEvents = historyAsset
    ? events
        .filter((event) => event.assetId === historyAsset.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];

  return (
    <main className="fixed-assets-tab space-y-4 p-3 sm:p-5" dir="rtl">
      <section className="fa-page-heading flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="fa-heading-icon">
            <Building2 className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-black sm:text-xl">سجل الأصول الثابتة</h2>
            <p className="text-xs font-semibold text-slate-500">
              حصر ممتلكات المجلس ومتابعة مواقعها وعهدتها وحالتها
            </p>
          </div>
        </div>
        <div className="fa-action-grid">
          <button type="button" className="fa-secondary-button" onClick={openPrintPreview}>
            <Printer className="h-4 w-4" /> طباعة
          </button>
          <button
            type="button"
            className="fa-summary-button"
            onClick={() => setInventorySummaryOpen(true)}
          >
            <Layers className="h-4 w-4" /> ملخص الموجودات
          </button>
          <button type="button" className="fa-excel-button" onClick={exportToExcel}>
            <FileSpreadsheet className="h-4 w-4" /> تصدير Excel
          </button>
          <button type="button" className="fa-primary-button" onClick={openNewForm}>
            <Plus className="h-4 w-4" /> إثبات أصل جديد
          </button>
        </div>
      </section>

      <section className="fa-summary-grid">
        <article className="fa-summary-card">
          <span>إجمالي الوحدات المسجلة</span>
          <strong>{formatMoney(totalAssetCount)}</strong>
          <Package className="h-5 w-5" />
        </article>
        <article className="fa-summary-card">
          <span>الوحدات النشطة</span>
          <strong>{formatMoney(activeCount)}</strong>
          <ClipboardCheck className="h-5 w-5" />
        </article>
        <article className="fa-summary-card">
          <span>وحدات تحتاج متابعة</span>
          <strong>{formatMoney(needsAttention)}</strong>
          <Wrench className="h-5 w-5" />
        </article>
        <article className="fa-summary-card">
          <span>إجمالي القيمة المسجلة</span>
          <strong>{formatMoney(totalValue)}</strong>
          <span className="fa-summary-currency">ر.ي</span>
        </article>
      </section>

      <section className="fa-filter-panel fa-filter-grid p-3">
        <label className="fa-search-field">
          <Search className="h-4 w-4 shrink-0" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ابحث برقم الأصل أو اسمه أو الموظف أو الموقع..."
          />
        </label>
        <select
          className="fa-select"
          value={categoryFilter}
          onChange={(event) => setCategoryFilter(event.target.value)}
        >
          <option value="all">جميع التصنيفات</option>
          {CATEGORIES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <select
          className="fa-select"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option value="all">جميع الحالات</option>
          {STATUSES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </section>

      <section className="fa-table-panel fa-print-area">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-3 sm:px-4">
          <div>
            <h3 className="font-black text-slate-900">بطاقات الأصول</h3>
            <p className="text-xs font-semibold text-slate-500">
              المعروض {filteredAssets.length} بطاقة تضم {formatMoney(filteredAssetCount)} من{" "}
              {formatMoney(totalAssetCount)} وحدة
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500">
            لا يُحذف الأصل المعتمد؛ بل تُحدّث حالته إلى مستبعد أو مفقود
          </span>
        </div>
        {filteredAssets.length === 0 ? (
          <div className="fa-empty-state">
            <Package className="h-10 w-10" />
            <strong>
              {assets.length === 0 ? "لم يتم تسجيل أصول بعد" : "لا توجد نتائج مطابقة"}
            </strong>
            <span>
              {assets.length === 0
                ? "ابدأ بحصر الأصول الموجودة لدى المجلس وإثبات كل أصل في بطاقة مستقلة."
                : "غيّر كلمات البحث أو خيارات التصفية."}
            </span>
            {assets.length === 0 && (
              <button type="button" className="fa-primary-button mt-2" onClick={openNewForm}>
                <Plus className="h-4 w-4" /> إثبات أول أصل
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="fa-assets-table w-full min-w-[1580px]">
              <thead>
                <tr>
                  <th>رقم الأصل</th>
                  <th>اسم الأصل</th>
                  <th>الكمية</th>
                  <th>نوع الوحدة</th>
                  <th>التصنيف</th>
                  <th>سعر الوحدة</th>
                  <th>الإجمالي (ر.ي)</th>
                  <th>المورد</th>
                  <th>طريقة الشراء / السداد</th>
                  <th>رقم الشيك</th>
                  <th>الإدارة / القسم</th>
                  <th>المسؤول</th>
                  <th>الموقع</th>
                  <th>الحالة</th>
                  <th>الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredAssets.map((asset) => (
                  <tr key={asset.id}>
                    <td className="font-black" dir="ltr">
                      {asset.code}
                    </td>
                    <td>
                      <div className="font-black text-slate-900">{asset.name}</div>
                      {asset.serialNumber && (
                        <div className="text-[11px] text-slate-500" dir="ltr">
                          {asset.serialNumber}
                        </div>
                      )}
                    </td>
                    <td className="font-black tabular-nums" dir="ltr">
                      {formatMoney(assetQuantity(asset))}
                    </td>
                    <td>{asset.unitType || "قطعة"}</td>
                    <td>{categoryLabel(asset.category)}</td>
                    <td className="font-black tabular-nums" dir="ltr">
                      {formatMoney(assetUnitPrice(asset))}
                    </td>
                    <td className="font-black tabular-nums" dir="ltr">
                      {formatMoney(assetTotal(asset))}
                    </td>
                    <td>
                      {[asset.supplierName, asset.supplierPhone, asset.supplierAddress]
                        .filter(Boolean)
                        .join(" — ") || "—"}
                    </td>
                    <td>
                      {purchaseMethodLabel(asset.purchaseMethod)}
                      {asset.purchaseMethod === "cash_custody" && asset.cashCustodyHolder ? (
                        <div className="text-xs text-slate-600">
                          صاحب العهدة: {asset.cashCustodyHolder}
                        </div>
                      ) : null}
                      {asset.purchaseMethod === "credit" ? (
                        <div className="text-xs text-slate-600">
                          {asset.creditDueDate ? `استحقاق: ${asset.creditDueDate}` : ""}{" "}
                          {asset.creditTerms || ""}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {asset.purchaseMethod === "bank_check" ? asset.checkNumber || "—" : "—"}
                    </td>
                    <td>{[asset.department, asset.section].filter(Boolean).join(" / ") || "—"}</td>
                    <td>{asset.custodian || "—"}</td>
                    <td>{asset.location || "—"}</td>
                    <td>
                      <StatusPill status={asset.status} />
                    </td>
                    <td>
                      <div className="fa-row-action-grid">
                        <button
                          type="button"
                          className="fa-icon-button"
                          title="تعديل البطاقة"
                          onClick={() => openEditForm(asset)}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className="fa-icon-button"
                          title="تسليم العهدة"
                          onClick={() => openMovement(asset, "handover")}
                        >
                          <UserRound className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className="fa-icon-button"
                          title="نقل الأصل"
                          onClick={() => openMovement(asset, "transfer")}
                        >
                          <ArrowLeftRight className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className="fa-icon-button"
                          title="بطاقة الأصل والباركود"
                          onClick={() => setLabelAsset(asset)}
                        >
                          <BarcodeIcon className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className="fa-icon-button"
                          title="سجل حركة الأصل"
                          onClick={() => setHistoryAsset(asset)}
                        >
                          <History className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {inventorySummaryOpen && (
        <div
          className="fa-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInventorySummaryOpen(false);
          }}
        >
          <section
            className="fa-modal fa-inventory-summary-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fa-inventory-summary-title"
          >
            <header className="fa-modal-header">
              <div>
                <h3 id="fa-inventory-summary-title">ملخص إجمالي الأصول الموجودة</h3>
                <p>يعرض الكميات المسجلة، مع استبعاد الأصول المستبعدة أو المفقودة</p>
              </div>
              <button
                type="button"
                className="fa-icon-button fa-close-button"
                onClick={() => setInventorySummaryOpen(false)}
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="fa-inventory-summary-body">
              <div className="fa-inventory-stats">
                <article>
                  <span>إجمالي الكميات الموجودة</span>
                  <strong>{formatMoney(inventorySummaryQuantity)}</strong>
                </article>
                <article>
                  <span>بطاقات الأصول الموجودة</span>
                  <strong>{formatMoney(inventorySummaryAssets.length)}</strong>
                </article>
                <article>
                  <span>
                    {inventorySummaryMode === "grouped"
                      ? "الأصناف بعد التجميع"
                      : "تفاصيل الصنف والموقع"}
                  </span>
                  <strong>{formatMoney(inventorySummaryRows.length)}</strong>
                </article>
              </div>
              <div
                className="fa-summary-mode-switch"
                role="tablist"
                aria-label="طريقة عرض ملخص الأصول"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inventorySummaryMode === "grouped"}
                  className={inventorySummaryMode === "grouped" ? "is-active" : ""}
                  onClick={() => setInventorySummaryMode("grouped")}
                >
                  <Layers className="h-4 w-4" /> تجميع الأصناف المتشابهة
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inventorySummaryMode === "location"}
                  className={inventorySummaryMode === "location" ? "is-active" : ""}
                  onClick={() => setInventorySummaryMode("location")}
                >
                  <MapPin className="h-4 w-4" /> تفصيل حسب الموقع
                </button>
              </div>
              {inventorySummaryRows.length === 0 ? (
                <div className="fa-empty-state">
                  <Package className="h-9 w-9" />
                  <strong>لا توجد أصول موجودة لعرضها</strong>
                  <span>أضف بطاقات الأصول أو حدّث حالتها لتظهر في هذا الملخص.</span>
                </div>
              ) : (
                <div className="fa-inventory-table-wrap">
                  <table className="fa-inventory-table">
                    <thead>
                      <tr>
                        {inventorySummaryMode === "location" && (
                          <>
                            <th>الإدارة / القسم</th>
                            <th>الموقع</th>
                          </>
                        )}
                        <th>الصنف</th>
                        <th>التصنيف</th>
                        <th>الكمية</th>
                        <th>الوحدة</th>
                        <th>عدد البطاقات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inventorySummaryRows.map((row) => (
                        <tr
                          key={JSON.stringify([
                            row.name,
                            row.category,
                            row.unit,
                            row.department,
                            row.section,
                            row.location,
                          ])}
                        >
                          {inventorySummaryMode === "location" && (
                            <>
                              <td>{[row.department, row.section].join(" / ")}</td>
                              <td>{row.location}</td>
                            </>
                          )}
                          <td className="font-black">{row.name}</td>
                          <td>{row.category}</td>
                          <td className="font-black tabular-nums" dir="ltr">
                            {formatMoney(row.quantity)}
                          </td>
                          <td>{row.unit}</td>
                          <td className="tabular-nums" dir="ltr">
                            {formatMoney(row.cards)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th colSpan={inventorySummaryMode === "location" ? 4 : 2}>الإجمالي</th>
                        <th dir="ltr">{formatMoney(inventorySummaryQuantity)}</th>
                        <th>وحدات</th>
                        <th dir="ltr">{formatMoney(inventorySummaryAssets.length)}</th>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
            <footer className="fa-modal-footer">
              <button
                type="button"
                className="fa-primary-button"
                onClick={() => setInventorySummaryOpen(false)}
              >
                إغلاق
              </button>
            </footer>
          </section>
        </div>
      )}

      {formOpen && (
        <div
          className="fa-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeForm();
          }}
        >
          <section
            className="fa-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fa-form-title"
          >
            <header className="fa-modal-header">
              <div>
                <h3 id="fa-form-title">
                  {editingAsset ? "تعديل بطاقة الأصل" : "إثبات أصل ثابت جديد"}
                </h3>
                <p>{editingAsset ? editingAsset.code : "سيتم إنشاء رقم أصل تلقائي عند الحفظ"}</p>
              </div>
              <button
                type="button"
                className="fa-icon-button fa-close-button"
                onClick={closeForm}
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <form onSubmit={handleSubmit} className="fa-modal-body">
              <div className="fa-form-section">
                <h4>
                  <Package className="h-4 w-4" /> البيانات الأساسية
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="اسم الأصل *">
                    <input
                      required
                      value={form.name}
                      onChange={(event) => updateField("name", event.target.value)}
                      placeholder="مثلاً: جهاز حاسوب مكتبي"
                    />
                  </Field>
                  <Field label="تصنيف الأصل">
                    <select
                      value={form.category}
                      onChange={(event) => updateField("category", event.target.value)}
                    >
                      {CATEGORIES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="الرقم التسلسلي / رقم المصنع">
                    <input
                      value={form.serialNumber}
                      onChange={(event) => updateField("serialNumber", event.target.value)}
                      dir="ltr"
                      placeholder="Serial / Model"
                    />
                  </Field>
                  <Field label="حالة الأصل">
                    <select
                      value={form.status}
                      onChange={(event) => updateField("status", event.target.value)}
                    >
                      {STATUSES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="الكمية / عدد الوحدات *">
                    <input
                      required
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      value={form.quantity}
                      onChange={(event) => updateField("quantity", Number(event.target.value))}
                    />
                  </Field>
                  <Field label="نوع الوحدة">
                    <select
                      value={form.unitType || "قطعة"}
                      onChange={(event) => updateField("unitType", event.target.value)}
                    >
                      {[
                        "قطعة",
                        "كرسي",
                        "ماسة",
                        "طاولة",
                        "درج",
                        "جهاز",
                        "مجموعة",
                        "طقم",
                        "صندوق",
                        "متر",
                        "لتر",
                        "كيلوجرام",
                        "أخرى",
                      ].map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </div>
              <div className="fa-form-section">
                <h4>
                  <CalendarDays className="h-4 w-4" /> بيانات التملك والقيمة
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="تاريخ الشراء / التملك / الحصر">
                    <input
                      type="date"
                      value={form.acquisitionDate}
                      onChange={(event) => updateField("acquisitionDate", event.target.value)}
                    />
                  </Field>
                  <Field label="مصدر التملك">
                    <select
                      value={form.acquisitionType}
                      onChange={(event) => updateField("acquisitionType", event.target.value)}
                    >
                      {ACQUISITION_TYPES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="سعر الوحدة بالريال اليمني">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={form.unitPrice ?? 0}
                      onChange={(event) => updateField("unitPrice", Number(event.target.value))}
                    />
                  </Field>
                  <Field label="الإجمالي (الكمية × سعر الوحدة)">
                    <input
                      type="text"
                      readOnly
                      value={
                        formatMoney((Number(form.quantity) || 0) * (Number(form.unitPrice) || 0)) +
                        " ر.ي"
                      }
                    />
                  </Field>
                  <Field label="مصدر القيمة">
                    <select
                      value={form.valueBasis}
                      onChange={(event) => updateField("valueBasis", event.target.value)}
                    >
                      {VALUE_BASES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={form.purchaseMethod === "credit" ? "اسم المورد *" : "اسم المورد"}>
                    <input
                      required={form.purchaseMethod === "credit"}
                      value={form.supplierName || ""}
                      onChange={(event) => updateField("supplierName", event.target.value)}
                      placeholder="اسم المورد أو الجهة الموردة"
                    />
                  </Field>
                  {
                    <>
                      <Field label="هاتف المورد">
                        <input
                          value={form.supplierPhone || ""}
                          onChange={(event) => updateField("supplierPhone", event.target.value)}
                          placeholder="رقم التواصل"
                          dir="ltr"
                        />
                      </Field>
                      <Field label="عنوان المورد">
                        <input
                          value={form.supplierAddress || ""}
                          onChange={(event) => updateField("supplierAddress", event.target.value)}
                          placeholder="عنوان المورد"
                        />
                      </Field>
                    </>
                  }
                  <Field label="طريقة الشراء / السداد">
                    <select
                      value={form.purchaseMethod || "unspecified"}
                      onChange={(event) =>
                        updateField(
                          "purchaseMethod",
                          (event.target.value as NewFixedAsset["purchaseMethod"]) ?? "unspecified",
                        )
                      }
                    >
                      <option value="unspecified">حدد طريقة الشراء / السداد</option>
                      <option value="bank_check">شيك بنكي</option>
                      <option value="cash_custody">عهدة نقدية</option>
                      <option value="credit">آجل</option>
                    </select>
                  </Field>
                  {form.purchaseMethod === "bank_check" && (
                    <Field label="رقم الشيك البنكي *">
                      <input
                        required
                        value={form.checkNumber || ""}
                        onChange={(event) => updateField("checkNumber", event.target.value)}
                        placeholder="أدخل رقم الشيك"
                        dir="ltr"
                      />
                    </Field>
                  )}
                  {form.purchaseMethod === "cash_custody" && (
                    <Field label="اسم صاحب العهدة / السلفة *">
                      <input
                        required
                        value={form.cashCustodyHolder || ""}
                        onChange={(event) => updateField("cashCustodyHolder", event.target.value)}
                        placeholder="اسم الشخص الذي صُرفت من عهدته أو سلفته"
                      />
                    </Field>
                  )}
                  {form.purchaseMethod === "credit" && (
                    <>
                      <Field label="هاتف المورد">
                        <input
                          value={form.supplierPhone || ""}
                          onChange={(event) => updateField("supplierPhone", event.target.value)}
                          placeholder="رقم التواصل"
                          dir="ltr"
                        />
                      </Field>
                      <Field label="عنوان المورد">
                        <input
                          value={form.supplierAddress || ""}
                          onChange={(event) => updateField("supplierAddress", event.target.value)}
                          placeholder="عنوان المورد"
                        />
                      </Field>
                      <Field label="تاريخ استحقاق المبلغ">
                        <input
                          type="date"
                          value={form.creditDueDate || ""}
                          onChange={(event) => updateField("creditDueDate", event.target.value)}
                        />
                      </Field>
                      <Field label="شروط / تفاصيل الشراء الآجل" className="fa-field-full">
                        <textarea
                          rows={2}
                          value={form.creditTerms || ""}
                          onChange={(event) => updateField("creditTerms", event.target.value)}
                          placeholder="مدة السداد، طريقة الاتفاق، تفاصيل الفاتورة أو أي ملاحظات"
                        />
                      </Field>
                    </>
                  )}
                  <Field label="رقم الفاتورة / محضر الحصر / المستند" className="fa-field-full">
                    <input
                      value={form.sourceDocument}
                      onChange={(event) => updateField("sourceDocument", event.target.value)}
                      placeholder="رقم المستند أو مرجعه"
                    />
                  </Field>
                </div>
                <p className="fa-hint">
                  عند إثبات أصل قديم دون فاتورة، اختر «حصر أصل موجود» وحدد القيمة التقديرية أو
                  اتركها غير محددة. لا ينشأ عن ذلك قيد شراء تلقائي.
                </p>
              </div>
              <div className="fa-form-section">
                <h4>
                  <UserRound className="h-4 w-4" /> الموقع والعهدة
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="الإدارة">
                    <input
                      value={form.department}
                      onChange={(event) => updateField("department", event.target.value)}
                      placeholder="الإدارة المستفيدة"
                    />
                  </Field>
                  <Field label="القسم">
                    <input
                      value={form.section}
                      onChange={(event) => updateField("section", event.target.value)}
                      placeholder="القسم"
                    />
                  </Field>
                  <Field label="الموقع / الغرفة">
                    <input
                      value={form.location}
                      onChange={(event) => updateField("location", event.target.value)}
                      placeholder="المبنى، الدور، الغرفة"
                    />
                  </Field>
                  <Field label="الموظف المسؤول عن العهدة">
                    <input
                      value={form.custodian}
                      onChange={(event) => updateField("custodian", event.target.value)}
                      placeholder="اسم الموظف"
                    />
                  </Field>
                </div>
              </div>
              <div className="fa-form-section">
                <h4>
                  <FileText className="h-4 w-4" /> ملاحظات
                </h4>
                <Field label="الوصف والملاحظات">
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(event) => updateField("notes", event.target.value)}
                    placeholder="الماركة والموديل والحالة عند الحصر وأي ملاحظات..."
                  />
                </Field>
              </div>
              <footer className="fa-modal-footer">
                <button type="button" className="fa-secondary-button" onClick={closeForm}>
                  إلغاء
                </button>
                <button type="submit" className="fa-primary-button">
                  {editingAsset ? "حفظ التعديلات" : "حفظ وإثبات الأصل"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {movementAsset && (
        <div
          className="fa-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMovementAsset(null);
          }}
        >
          <section
            className="fa-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fa-movement-title"
          >
            <header className="fa-modal-header">
              <div>
                <h3 id="fa-movement-title">
                  {movementType === "handover" ? "محضر تسليم واستلام عهدة" : "محضر نقل أصل"}
                </h3>
                <p>
                  {movementAsset.code} — {movementAsset.name}
                </p>
              </div>
              <button
                type="button"
                className="fa-icon-button fa-close-button"
                onClick={() => setMovementAsset(null)}
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <form className="fa-modal-body" onSubmit={saveMovement}>
              <div className="fa-form-section">
                <h4>
                  <ClipboardCheck className="h-4 w-4" /> بيانات المحضر
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="تاريخ المحضر">
                    <input
                      type="date"
                      required
                      value={movementForm.date}
                      onChange={(e) => setMovementForm((v) => ({ ...v, date: e.target.value }))}
                    />
                  </Field>
                  <Field label="رقم المحضر">
                    <input
                      value={movementForm.referenceNumber}
                      onChange={(e) =>
                        setMovementForm((v) => ({ ...v, referenceNumber: e.target.value }))
                      }
                      placeholder="يُترك فارغاً إن لم يوجد"
                    />
                  </Field>
                  <Field
                    label={
                      movementType === "handover"
                        ? "اسم مستلم العهدة *"
                        : "المسؤول الحالي عن العهدة"
                    }
                  >
                    <input
                      value={movementForm.custodian}
                      onChange={(e) =>
                        setMovementForm((v) => ({ ...v, custodian: e.target.value }))
                      }
                      required={movementType === "handover"}
                    />
                  </Field>
                  <Field label="الإدارة">
                    <input
                      value={movementForm.department}
                      onChange={(e) =>
                        setMovementForm((v) => ({ ...v, department: e.target.value }))
                      }
                    />
                  </Field>
                  <Field label="القسم">
                    <input
                      value={movementForm.section}
                      onChange={(e) => setMovementForm((v) => ({ ...v, section: e.target.value }))}
                    />
                  </Field>
                  <Field label={movementType === "transfer" ? "الموقع الجديد *" : "الموقع"}>
                    <input
                      value={movementForm.location}
                      onChange={(e) => setMovementForm((v) => ({ ...v, location: e.target.value }))}
                      required={movementType === "transfer"}
                    />
                  </Field>
                  <Field label="ملاحظات المحضر" className="sm:col-span-2">
                    <textarea
                      rows={2}
                      value={movementForm.notes}
                      onChange={(e) => setMovementForm((v) => ({ ...v, notes: e.target.value }))}
                    />
                  </Field>
                </div>
              </div>
              <div className="fa-minutes-preview-note">
                <ClipboardCheck className="h-4 w-4" />
                <span>
                  سيتم إنشاء محضر رسمي منسق بحجم A4 داخل معاينة الطباعة، متضمناً بيانات الأصل
                  والإقرار والتوقيعات.
                </span>
              </div>
              <footer className="fa-modal-footer">
                <button
                  type="button"
                  className="fa-secondary-button"
                  onClick={openMovementPrintPreview}
                >
                  <Printer className="h-4 w-4" /> معاينة المحضر وطباعته
                </button>
                <button
                  type="button"
                  className="fa-secondary-button"
                  onClick={() => setMovementAsset(null)}
                >
                  إلغاء
                </button>
                <button type="submit" className="fa-primary-button">
                  <CheckCircle2 className="h-4 w-4" /> حفظ الحركة
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {labelAsset && (
        <div
          className="fa-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setLabelAsset(null);
          }}
        >
          <section
            className="fa-modal fa-label-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fa-label-title"
          >
            <header className="fa-modal-header">
              <div>
                <h3 id="fa-label-title">بطاقة تعريف الأصل</h3>
                <p>{labelAsset.code}</p>
              </div>
              <button
                type="button"
                className="fa-icon-button fa-close-button"
                onClick={() => setLabelAsset(null)}
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="fa-modal-body">
              <div className="fa-asset-label" dir="rtl">
                <strong>المجلس الطبي</strong>
                <h3>{labelAsset.name}</h3>
                <p>
                  رقم الأصل: <b>{labelAsset.code}</b>
                </p>
                <p>
                  الكمية: <b>{formatMoney(assetQuantity(labelAsset))}</b>
                </p>
                <Code39Barcode value={labelAsset.code} />
                <small>يُستخدم رقم الأصل للبحث والتتبع في السجل</small>
              </div>
            </div>
            <footer className="fa-modal-footer">
              <button type="button" className="fa-secondary-button" onClick={printAssetLabel}>
                <Printer className="h-4 w-4" /> طباعة البطاقة
              </button>
              <button
                type="button"
                className="fa-primary-button"
                onClick={() => setLabelAsset(null)}
              >
                إغلاق
              </button>
            </footer>
          </section>
        </div>
      )}

      {historyAsset && (
        <div
          className="fa-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHistoryAsset(null);
          }}
        >
          <section
            className="fa-modal fa-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fa-history-title"
          >
            <header className="fa-modal-header">
              <div>
                <h3 id="fa-history-title">سجل حركة الأصل</h3>
                <p>
                  {historyAsset.code} — {historyAsset.name}
                </p>
              </div>
              <button
                type="button"
                className="fa-icon-button fa-close-button"
                onClick={() => setHistoryAsset(null)}
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="fa-history-body">
              <div className="fa-history-meta-grid">
                <span>
                  <UserRound className="ml-1 inline h-3.5 w-3.5" />{" "}
                  {historyAsset.custodian || "لا يوجد مسؤول محدد"}
                </span>
                <span>
                  <Building2 className="ml-1 inline h-3.5 w-3.5" />{" "}
                  {historyAsset.department || "لا توجد إدارة محددة"}
                </span>
                <span>
                  <MapPin className="ml-1 inline h-3.5 w-3.5" />{" "}
                  {historyAsset.location || "لا يوجد موقع محدد"}
                </span>
              </div>
              {assetEvents.length === 0 ? (
                <div className="fa-empty-state">
                  <Clock3 className="h-8 w-8" />
                  <span>لا توجد حركات مسجلة لهذا الأصل.</span>
                </div>
              ) : (
                <ol className="fa-history-list">
                  {assetEvents.map((event: FixedAssetEvent) => (
                    <li key={event.id}>
                      <span className="fa-history-dot" />
                      <div>
                        <strong>{event.summary}</strong>
                        <time>{formatLocalDate(event.date)}</time>
                        {event.notes && <p>{event.notes}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <footer className="fa-modal-footer">
              <button
                type="button"
                className="fa-secondary-button"
                onClick={() => setHistoryAsset(null)}
              >
                إغلاق
              </button>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
