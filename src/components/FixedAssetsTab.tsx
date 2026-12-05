import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeftRight, Barcode as BarcodeIcon, Building2, CalendarDays, CheckCircle2, ClipboardCheck, Clock3, FileSpreadsheet, FileText, History, MapPin, Package, Pencil, Plus, Printer, Search, UserRound, Wrench, X } from "lucide-react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { useStore, type FixedAsset, type FixedAssetEvent, type FixedAssetStatus, type NewFixedAsset } from "@/lib/store";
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

const today = () => new Date().toISOString().slice(0, 10);
const emptyForm = (): NewFixedAsset => ({
  name: "", category: "furniture", serialNumber: "", acquisitionDate: today(),
  acquisitionType: "inventory", quantity: 1, acquisitionValue: 0, valueBasis: "unknown",
  sourceDocument: "", department: "", section: "", location: "", custodian: "",
  status: "active", notes: "",
});
const formFromAsset = (asset: FixedAsset): NewFixedAsset => ({
  code: asset.code, name: asset.name, category: asset.category, serialNumber: asset.serialNumber,
  acquisitionDate: asset.acquisitionDate, acquisitionType: asset.acquisitionType,
  quantity: Math.max(1, Math.floor(Number(asset.quantity) || 1)),
  acquisitionValue: asset.acquisitionValue, valueBasis: asset.valueBasis,
  sourceDocument: asset.sourceDocument, department: asset.department, section: asset.section,
  location: asset.location, custodian: asset.custodian, status: asset.status, notes: asset.notes,
});
const categoryLabel = (value: string) => CATEGORIES.find((item) => item.value === value)?.label || "أخرى";
const statusLabel = (value: FixedAssetStatus) => STATUSES.find((item) => item.value === value)?.label || value;
const formatMoney = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Number(value) || 0);
const assetQuantity = (asset: Pick<FixedAsset, "quantity">) => Math.max(1, Math.floor(Number(asset.quantity) || 1));
const formatDate = (value: string) => {
  if (!value) return "غير محدد";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("ar-YE");
};


const CODE39: Record<string, string> = {
  "0":"nnnwwnwnn","1":"wnnwnnnnw","2":"nnwwnnnnw","3":"wnwwnnnnn","4":"nnnwwnnnw","5":"wnnwwnnnn","6":"nnwwwnnnn","7":"nnnwnnwnw","8":"wnnwnnwnn","9":"nnwwnnwnn",
  "A":"wnnnnwnnw","B":"nnwnnwnnw","C":"wnwnnwnnn","D":"nnnnwwnnw","E":"wnnnwwnnn","F":"nnwnwwnnn","G":"nnnnnwwnw","H":"wnnnnwwnnn","I":"nnwnnwwnnn","J":"nnnnwwwnn",
  "K":"wnnnnnnww","L":"nnwnnnnww","M":"wnwnnnnwn","N":"nnnnwnnww","O":"wnnnwnnwn","P":"nnwnwnnwn","Q":"nnnnnnwww","R":"wnnnnnwwn","S":"nnwnnnwwn","T":"nnnnwnwwn",
  "U":"wwnnnnnnw","V":"nwwnnnnnw","W":"wwwnnnnnn","X":"nwnnwnnnw","Y":"wwnnwnnnn","Z":"nwwnwnnnn","-":"nwnnnnwnw",".":"wwnnnnwnn"," ":"nwwnnnwnn","$":"nwnwnwnnn","/":"nwnwnnnwn","+":"nwnnnwnwn","%":"nnnwnwnwn","*":"nwnnwnwnn",
};
function Code39Barcode({ value }: { value: string }) {
  const encoded = "*" + value.toUpperCase().replace(/[^0-9A-Z. $/+%-]/g, "-") + "*";
  let x = 10;
  const bars: ReactNode[] = [];
  for (const character of encoded) {
    const pattern = CODE39[character] || CODE39["-"];
    pattern.split("").forEach((width, index) => {
      const size = width === "w" ? 3 : 1;
      if (index % 2 === 0) bars.push(<rect key={character + "-" + x} x={x} y="0" width={size} height="42" />);
      x += size + 1;
    });
    x += 1;
  }
  return <svg className="fa-code39" viewBox={`0 0 ${x + 10} 42`} role="img" aria-label={"باركود " + value}><g fill="#102b3b">{bars}</g></svg>;
}

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={"fa-field " + className}><span>{label}</span>{children}</label>;
}
function StatusPill({ status }: { status: FixedAssetStatus }) {
  const tone = status === "active" ? "fa-status-active"
    : status === "maintenance" ? "fa-status-warning"
    : status === "disposed" ? "fa-status-muted"
    : status === "missing" || status === "damaged" || status === "out-of-service" ? "fa-status-danger"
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
  const [movementForm, setMovementForm] = useState({ date: today(), custodian: "", department: "", section: "", location: "", referenceNumber: "", notes: "" });
  const [labelAsset, setLabelAsset] = useState<FixedAsset | null>(null);
  const [form, setForm] = useState<NewFixedAsset>(emptyForm);

  const filteredAssets = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...assets]
      .filter((asset) => categoryFilter === "all" || asset.category === categoryFilter)
      .filter((asset) => statusFilter === "all" || asset.status === statusFilter)
      .filter((asset) => !query || [
        asset.code, asset.name, asset.serialNumber, asset.department,
        asset.section, asset.location, asset.custodian,
      ].some((value) => String(value || "").toLowerCase().includes(query)))
      .sort((a, b) => a.code.localeCompare(b.code, "en"));
  }, [assets, search, categoryFilter, statusFilter]);

  const totalValue = assets.reduce((sum, asset) => asset.status === "disposed"
    ? sum : sum + (Number(asset.acquisitionValue) || 0), 0);
  const totalAssetCount = assets.reduce((sum, asset) => sum + assetQuantity(asset), 0);
  const filteredAssetCount = filteredAssets.reduce((sum, asset) => sum + assetQuantity(asset), 0);
  const activeCount = assets.reduce((sum, asset) => sum + (asset.status === "active" ? assetQuantity(asset) : 0), 0);
  const needsAttention = assets.reduce((sum, asset) =>
    sum + (["maintenance", "damaged", "out-of-service", "missing"].includes(asset.status) ? assetQuantity(asset) : 0), 0);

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
    const quantity = Math.floor(Number(form.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) {
      toast.error("يرجى إدخال كمية صحيحة لا تقل عن 1.");
      return;
    }
    const normalized = {
      ...form,
      name: form.name.trim(),
      quantity,
      acquisitionValue: Math.max(0, Number(form.acquisitionValue) || 0),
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
      "رقم الأصل": asset.code, "اسم الأصل": asset.name, "التصنيف": categoryLabel(asset.category),
      "الكمية / عدد الوحدات": assetQuantity(asset),
      "الرقم التسلسلي": asset.serialNumber, "تاريخ التملك": asset.acquisitionDate,
      "مصدر التملك": ACQUISITION_TYPES.find((item) => item.value === asset.acquisitionType)?.label || asset.acquisitionType,
      "القيمة (ر.ي)": Number(asset.acquisitionValue) || 0, "مصدر القيمة": VALUE_BASES.find((item) => item.value === asset.valueBasis)?.label || asset.valueBasis,
      "الإدارة": asset.department, "القسم": asset.section, "الموقع": asset.location,
      "المسؤول عن العهدة": asset.custodian, "الحالة": statusLabel(asset.status), "المستند": asset.sourceDocument, "ملاحظات": asset.notes,
    }));
    const eventRows = events.filter((event) => filteredAssets.some((asset) => asset.id === event.assetId)).map((event) => {
      const asset = filteredAssets.find((item) => item.id === event.assetId);
      return {
        "رقم الأصل": asset?.code || "", "الكمية / عدد الوحدات": asset ? assetQuantity(asset) : 1,
        "التاريخ": event.date, "نوع الحركة": event.type, "بيان الحركة": event.summary,
        "رقم المحضر": event.referenceNumber || "", "التفاصيل": event.notes || "",
      };
    });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "سجل الأصول");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(eventRows), "حركة الأصول");
    XLSX.writeFile(workbook, "سجل_الأصول_الثابتة.xlsx");
    toast.success("تم تصدير سجل الأصول وحركاتها إلى Excel.");
  };

  const openMovement = (asset: FixedAsset, type: "handover" | "transfer") => {
    setMovementAsset(asset);
    setMovementType(type);
    setMovementForm({
      date: today(), custodian: type === "handover" ? "" : asset.custodian,
      department: asset.department, section: asset.section, location: asset.location,
      referenceNumber: "", notes: "",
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
      assetId: movementAsset.id, type: movementType, date: movementForm.date || today(),
      summary: movementType === "handover" ? "محضر تسليم واستلام عهدة" : "محضر نقل أصل بين الإدارات أو المواقع",
      referenceNumber: movementForm.referenceNumber.trim(),
      notes: [
        movementType === "handover" ? "المسلم: " + (movementAsset.custodian || "غير محدد") + "؛ المستلم: " + changes.custodian : "الموقع السابق: " + (movementAsset.location || "غير محدد") + "؛ الموقع الجديد: " + changes.location,
        "الإدارة: " + (changes.department || "غير محددة"),
        "القسم: " + (changes.section || "غير محدد"),
        movementForm.notes.trim(),
      ].filter(Boolean).join("؛ "),
    });
    toast.success(movementType === "handover" ? "تم تسجيل تسليم العهدة." : "تم تسجيل نقل الأصل.");
    setMovementAsset(null);
  };

  const assetEvents = historyAsset
    ? events.filter((event) => event.assetId === historyAsset.id).sort((a, b) => b.date.localeCompare(a.date))
    : [];

  return (
    <main className="fixed-assets-tab space-y-4 p-3 sm:p-5" dir="rtl">
      <section className="fa-page-heading flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="fa-heading-icon"><Building2 className="h-6 w-6" /></div>
          <div className="min-w-0">
            <h2 className="text-lg font-black sm:text-xl">سجل الأصول الثابتة</h2>
            <p className="text-xs font-semibold text-slate-500">حصر ممتلكات المجلس ومتابعة مواقعها وعهدتها وحالتها</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2"><button type="button" className="fa-secondary-button" onClick={() => window.print()}><Printer className="h-4 w-4" /> طباعة</button><button type="button" className="fa-excel-button" onClick={exportToExcel}><FileSpreadsheet className="h-4 w-4" /> تصدير Excel</button><button type="button" className="fa-primary-button" onClick={openNewForm}><Plus className="h-4 w-4" /> إثبات أصل جديد</button></div>
      </section>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <article className="fa-summary-card"><span>إجمالي الوحدات المسجلة</span><strong>{formatMoney(totalAssetCount)}</strong><Package className="h-5 w-5" /></article>
        <article className="fa-summary-card"><span>الوحدات النشطة</span><strong>{formatMoney(activeCount)}</strong><ClipboardCheck className="h-5 w-5" /></article>
        <article className="fa-summary-card"><span>وحدات تحتاج متابعة</span><strong>{formatMoney(needsAttention)}</strong><Wrench className="h-5 w-5" /></article>
        <article className="fa-summary-card"><span>إجمالي القيمة المسجلة</span><strong>{formatMoney(totalValue)}</strong><span className="fa-summary-currency">ر.ي</span></article>
      </section>

      <section className="fa-filter-panel flex flex-col gap-2 p-3 sm:flex-row">
        <label className="fa-search-field min-w-0 flex-1">
          <Search className="h-4 w-4 shrink-0" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث برقم الأصل أو اسمه أو الموظف أو الموقع..." />
        </label>
        <select className="fa-select sm:w-52" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
          <option value="all">جميع التصنيفات</option>
          {CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
        <select className="fa-select sm:w-52" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
          <option value="all">جميع الحالات</option>
          {STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </section>

      <section className="fa-table-panel fa-print-area">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-3 sm:px-4">
          <div><h3 className="font-black text-slate-900">بطاقات الأصول</h3><p className="text-xs font-semibold text-slate-500">المعروض {filteredAssets.length} بطاقة تضم {formatMoney(filteredAssetCount)} من {formatMoney(totalAssetCount)} وحدة</p></div>
          <span className="text-xs font-bold text-slate-500">لا يُحذف الأصل المعتمد؛ بل تُحدّث حالته إلى مستبعد أو مفقود</span>
        </div>
        {filteredAssets.length === 0 ? (
          <div className="fa-empty-state">
            <Package className="h-10 w-10" />
            <strong>{assets.length === 0 ? "لم يتم تسجيل أصول بعد" : "لا توجد نتائج مطابقة"}</strong>
            <span>{assets.length === 0 ? "ابدأ بحصر الأصول الموجودة لدى المجلس وإثبات كل أصل في بطاقة مستقلة." : "غيّر كلمات البحث أو خيارات التصفية."}</span>
            {assets.length === 0 && <button type="button" className="fa-primary-button mt-2" onClick={openNewForm}><Plus className="h-4 w-4" /> إثبات أول أصل</button>}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="fa-assets-table w-full min-w-[980px]">
              <thead><tr><th>رقم الأصل</th><th>اسم الأصل</th><th>الكمية</th><th>التصنيف</th><th>الإدارة / القسم</th><th>المسؤول</th><th>الموقع</th><th>القيمة (ر.ي)</th><th>الحالة</th><th>الإجراءات</th></tr></thead>
              <tbody>{filteredAssets.map((asset) => (
                <tr key={asset.id}>
                  <td className="font-black" dir="ltr">{asset.code}</td>
                  <td><div className="font-black text-slate-900">{asset.name}</div>{asset.serialNumber && <div className="text-[11px] text-slate-500" dir="ltr">{asset.serialNumber}</div>}</td>
                  <td className="font-black tabular-nums" dir="ltr">{formatMoney(assetQuantity(asset))}</td>
                  <td>{categoryLabel(asset.category)}</td>
                  <td>{[asset.department, asset.section].filter(Boolean).join(" / ") || "—"}</td>
                  <td>{asset.custodian || "—"}</td><td>{asset.location || "—"}</td>
                  <td className="font-black tabular-nums" dir="ltr">{formatMoney(asset.acquisitionValue)}</td>
                  <td><StatusPill status={asset.status} /></td>
                  <td><div className="flex items-center justify-center gap-1">
                    <button type="button" className="fa-icon-button" title="تعديل البطاقة" onClick={() => openEditForm(asset)}><Pencil className="h-4 w-4" /></button>
                    <button type="button" className="fa-icon-button" title="تسليم العهدة" onClick={() => openMovement(asset, "handover")}><UserRound className="h-4 w-4" /></button>
                    <button type="button" className="fa-icon-button" title="نقل الأصل" onClick={() => openMovement(asset, "transfer")}><ArrowLeftRight className="h-4 w-4" /></button>
                    <button type="button" className="fa-icon-button" title="بطاقة الأصل والباركود" onClick={() => setLabelAsset(asset)}><BarcodeIcon className="h-4 w-4" /></button>
                    <button type="button" className="fa-icon-button" title="سجل حركة الأصل" onClick={() => setHistoryAsset(asset)}><History className="h-4 w-4" /></button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      {formOpen && (
        <div className="fa-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeForm(); }}>
          <section className="fa-modal" role="dialog" aria-modal="true" aria-labelledby="fa-form-title">
            <header className="fa-modal-header">
              <div><h3 id="fa-form-title">{editingAsset ? "تعديل بطاقة الأصل" : "إثبات أصل ثابت جديد"}</h3><p>{editingAsset ? editingAsset.code : "سيتم إنشاء رقم أصل تلقائي عند الحفظ"}</p></div>
              <button type="button" className="fa-icon-button fa-close-button" onClick={closeForm} aria-label="إغلاق"><X className="h-5 w-5" /></button>
            </header>
            <form onSubmit={handleSubmit} className="fa-modal-body">
              <div className="fa-form-section">
                <h4><Package className="h-4 w-4" /> البيانات الأساسية</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="اسم الأصل *"><input required value={form.name} onChange={(event) => updateField("name", event.target.value)} placeholder="مثلاً: جهاز حاسوب مكتبي" /></Field>
                  <Field label="تصنيف الأصل"><select value={form.category} onChange={(event) => updateField("category", event.target.value)}>{CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
                  <Field label="الرقم التسلسلي / رقم المصنع"><input value={form.serialNumber} onChange={(event) => updateField("serialNumber", event.target.value)} dir="ltr" placeholder="Serial / Model" /></Field>
                  <Field label="حالة الأصل"><select value={form.status} onChange={(event) => updateField("status", event.target.value)}>{STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
                  <Field label="الكمية / عدد الوحدات *"><input required type="number" min="1" step="1" inputMode="numeric" value={form.quantity} onChange={(event) => updateField("quantity", Number(event.target.value))} /></Field>
                </div>
              </div>
              <div className="fa-form-section">
                <h4><CalendarDays className="h-4 w-4" /> بيانات التملك والقيمة</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="تاريخ الشراء / التملك / الحصر"><input type="date" value={form.acquisitionDate} onChange={(event) => updateField("acquisitionDate", event.target.value)} /></Field>
                  <Field label="مصدر التملك"><select value={form.acquisitionType} onChange={(event) => updateField("acquisitionType", event.target.value)}>{ACQUISITION_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
                  <Field label="القيمة بالريال اليمني"><input type="number" min="0" step="1" inputMode="numeric" value={form.acquisitionValue} onChange={(event) => updateField("acquisitionValue", Number(event.target.value))} /></Field>
                  <Field label="مصدر القيمة"><select value={form.valueBasis} onChange={(event) => updateField("valueBasis", event.target.value)}>{VALUE_BASES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
                  <Field label="رقم الفاتورة / محضر الحصر / المستند" className="sm:col-span-2"><input value={form.sourceDocument} onChange={(event) => updateField("sourceDocument", event.target.value)} placeholder="رقم المستند أو مرجعه" /></Field>
                </div>
                <p className="fa-hint">عند إثبات أصل قديم دون فاتورة، اختر «حصر أصل موجود» وحدد القيمة التقديرية أو اتركها غير محددة. لا ينشأ عن ذلك قيد شراء تلقائي.</p>
              </div>
              <div className="fa-form-section">
                <h4><UserRound className="h-4 w-4" /> الموقع والعهدة</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="الإدارة"><input value={form.department} onChange={(event) => updateField("department", event.target.value)} placeholder="الإدارة المستفيدة" /></Field>
                  <Field label="القسم"><input value={form.section} onChange={(event) => updateField("section", event.target.value)} placeholder="القسم" /></Field>
                  <Field label="الموقع / الغرفة"><input value={form.location} onChange={(event) => updateField("location", event.target.value)} placeholder="المبنى، الدور، الغرفة" /></Field>
                  <Field label="الموظف المسؤول عن العهدة"><input value={form.custodian} onChange={(event) => updateField("custodian", event.target.value)} placeholder="اسم الموظف" /></Field>
                </div>
              </div>
              <div className="fa-form-section">
                <h4><FileText className="h-4 w-4" /> ملاحظات</h4>
                <Field label="الوصف والملاحظات"><textarea rows={2} value={form.notes} onChange={(event) => updateField("notes", event.target.value)} placeholder="الماركة والموديل والحالة عند الحصر وأي ملاحظات..." /></Field>
              </div>
              <footer className="fa-modal-footer">
                <button type="button" className="fa-secondary-button" onClick={closeForm}>إلغاء</button>
                <button type="submit" className="fa-primary-button">{editingAsset ? "حفظ التعديلات" : "حفظ وإثبات الأصل"}</button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {movementAsset && (
        <div className="fa-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMovementAsset(null); }}>
          <section className="fa-modal" role="dialog" aria-modal="true" aria-labelledby="fa-movement-title">
            <header className="fa-modal-header"><div><h3 id="fa-movement-title">{movementType === "handover" ? "محضر تسليم واستلام عهدة" : "محضر نقل أصل"}</h3><p>{movementAsset.code} — {movementAsset.name}</p></div><button type="button" className="fa-icon-button fa-close-button" onClick={() => setMovementAsset(null)} aria-label="إغلاق"><X className="h-5 w-5" /></button></header>
            <form className="fa-modal-body" onSubmit={saveMovement}>
              <div className="fa-form-section"><h4><ClipboardCheck className="h-4 w-4" /> بيانات المحضر</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="تاريخ المحضر"><input type="date" required value={movementForm.date} onChange={(e) => setMovementForm((v) => ({ ...v, date: e.target.value }))} /></Field>
                  <Field label="رقم المحضر"><input value={movementForm.referenceNumber} onChange={(e) => setMovementForm((v) => ({ ...v, referenceNumber: e.target.value }))} placeholder="يُترك فارغاً إن لم يوجد" /></Field>
                  <Field label={movementType === "handover" ? "اسم مستلم العهدة *" : "المسؤول الحالي عن العهدة"}><input value={movementForm.custodian} onChange={(e) => setMovementForm((v) => ({ ...v, custodian: e.target.value }))} required={movementType === "handover"} /></Field>
                  <Field label="الإدارة"><input value={movementForm.department} onChange={(e) => setMovementForm((v) => ({ ...v, department: e.target.value }))} /></Field>
                  <Field label="القسم"><input value={movementForm.section} onChange={(e) => setMovementForm((v) => ({ ...v, section: e.target.value }))} /></Field>
                  <Field label={movementType === "transfer" ? "الموقع الجديد *" : "الموقع"}><input value={movementForm.location} onChange={(e) => setMovementForm((v) => ({ ...v, location: e.target.value }))} required={movementType === "transfer"} /></Field>
                  <Field label="ملاحظات المحضر" className="sm:col-span-2"><textarea rows={2} value={movementForm.notes} onChange={(e) => setMovementForm((v) => ({ ...v, notes: e.target.value }))} /></Field>
                </div>
              </div>
              <div className="fa-print-document" dir="rtl">
                <h2>المجلس الطبي</h2><h3>{movementType === "handover" ? "محضر تسليم واستلام عهدة" : "محضر نقل أصل ثابت"}</h3>
                <p>رقم الأصل: <b>{movementAsset.code}</b> — اسم الأصل: <b>{movementAsset.name}</b></p>
                <p>الرقم التسلسلي: {movementAsset.serialNumber || "غير محدد"} — التصنيف: {categoryLabel(movementAsset.category)}</p>
                <p>التاريخ: {formatDate(movementForm.date)} — رقم المحضر: {movementForm.referenceNumber || "غير محدد"}</p>
                <p>المسؤول السابق: {movementAsset.custodian || "غير محدد"} — المسؤول/المستلم الجديد: {movementForm.custodian || "غير محدد"}</p><p>الموقع السابق: {movementAsset.location || "غير محدد"} — الموقع الجديد: {movementForm.location || "غير محدد"}</p><p>الإدارة والقسم: {[movementForm.department, movementForm.section].filter(Boolean).join(" / ") || "غير محدد"}</p><p>الموقع: {movementForm.location || "غير محدد"}</p>
                <p>ملاحظات: {movementForm.notes || "—"}</p>
                <div className="fa-signature-grid"><span>توقيع المسلم: __________________</span><span>توقيع المستلم: __________________</span><span>اعتماد الإدارة: __________________</span></div>
              </div>
              <footer className="fa-modal-footer"><button type="button" className="fa-secondary-button" onClick={() => window.print()}><Printer className="h-4 w-4" /> طباعة المحضر</button><button type="button" className="fa-secondary-button" onClick={() => setMovementAsset(null)}>إلغاء</button><button type="submit" className="fa-primary-button"><CheckCircle2 className="h-4 w-4" /> حفظ الحركة</button></footer>
            </form>
          </section>
        </div>
      )}

      {labelAsset && (
        <div className="fa-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLabelAsset(null); }}>
          <section className="fa-modal fa-label-modal" role="dialog" aria-modal="true" aria-labelledby="fa-label-title">
            <header className="fa-modal-header"><div><h3 id="fa-label-title">بطاقة تعريف الأصل</h3><p>{labelAsset.code}</p></div><button type="button" className="fa-icon-button fa-close-button" onClick={() => setLabelAsset(null)} aria-label="إغلاق"><X className="h-5 w-5" /></button></header>
            <div className="fa-modal-body"><div className="fa-asset-label" dir="rtl"><strong>المجلس الطبي</strong><h3>{labelAsset.name}</h3><p>رقم الأصل: <b>{labelAsset.code}</b></p><p>الكمية: <b>{formatMoney(assetQuantity(labelAsset))}</b></p><Code39Barcode value={labelAsset.code} /><small>يُستخدم رقم الأصل للبحث والتتبع في السجل</small></div></div>
            <footer className="fa-modal-footer"><button type="button" className="fa-secondary-button" onClick={() => window.print()}><Printer className="h-4 w-4" /> طباعة البطاقة</button><button type="button" className="fa-primary-button" onClick={() => setLabelAsset(null)}>إغلاق</button></footer>
          </section>
        </div>
      )}

      {historyAsset && (
        <div className="fa-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setHistoryAsset(null); }}>
          <section className="fa-modal fa-history-modal" role="dialog" aria-modal="true" aria-labelledby="fa-history-title">
            <header className="fa-modal-header">
              <div><h3 id="fa-history-title">سجل حركة الأصل</h3><p>{historyAsset.code} — {historyAsset.name}</p></div>
              <button type="button" className="fa-icon-button fa-close-button" onClick={() => setHistoryAsset(null)} aria-label="إغلاق"><X className="h-5 w-5" /></button>
            </header>
            <div className="fa-history-body">
              <div className="grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-3">
                <span><UserRound className="ml-1 inline h-3.5 w-3.5" /> {historyAsset.custodian || "لا يوجد مسؤول محدد"}</span>
                <span><Building2 className="ml-1 inline h-3.5 w-3.5" /> {historyAsset.department || "لا توجد إدارة محددة"}</span>
                <span><MapPin className="ml-1 inline h-3.5 w-3.5" /> {historyAsset.location || "لا يوجد موقع محدد"}</span>
              </div>
              {assetEvents.length === 0 ? (
                <div className="fa-empty-state"><Clock3 className="h-8 w-8" /><span>لا توجد حركات مسجلة لهذا الأصل.</span></div>
              ) : (
                <ol className="fa-history-list">{assetEvents.map((event: FixedAssetEvent) => (
                  <li key={event.id}><span className="fa-history-dot" /><div><strong>{event.summary}</strong><time>{formatDate(event.date)}</time>{event.notes && <p>{event.notes}</p>}</div></li>
                ))}</ol>
              )}
            </div>
            <footer className="fa-modal-footer"><button type="button" className="fa-secondary-button" onClick={() => setHistoryAsset(null)}>إغلاق</button></footer>
          </section>
        </div>
      )}
    </main>
  );
}
