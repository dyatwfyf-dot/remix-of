import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Building2, CalendarDays, ClipboardCheck, Clock3, FileText, History, MapPin, Package, Pencil, Plus, Search, UserRound, Wrench, X } from "lucide-react";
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
  acquisitionType: "inventory", acquisitionValue: 0, valueBasis: "unknown",
  sourceDocument: "", department: "", section: "", location: "", custodian: "",
  status: "active", notes: "",
});
const formFromAsset = (asset: FixedAsset): NewFixedAsset => ({
  code: asset.code, name: asset.name, category: asset.category, serialNumber: asset.serialNumber,
  acquisitionDate: asset.acquisitionDate, acquisitionType: asset.acquisitionType,
  acquisitionValue: asset.acquisitionValue, valueBasis: asset.valueBasis,
  sourceDocument: asset.sourceDocument, department: asset.department, section: asset.section,
  location: asset.location, custodian: asset.custodian, status: asset.status, notes: asset.notes,
});
const categoryLabel = (value: string) => CATEGORIES.find((item) => item.value === value)?.label || "أخرى";
const statusLabel = (value: FixedAssetStatus) => STATUSES.find((item) => item.value === value)?.label || value;
const formatMoney = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Number(value) || 0);
const formatDate = (value: string) => {
  if (!value) return "غير محدد";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("ar-YE");
};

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
  const updateFixedAsset = useStore((state) => state.updateFixedAsset);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<FixedAsset | null>(null);
  const [historyAsset, setHistoryAsset] = useState<FixedAsset | null>(null);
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
  const activeCount = assets.filter((asset) => asset.status === "active").length;
  const needsAttention = assets.filter((asset) =>
    ["maintenance", "damaged", "out-of-service", "missing"].includes(asset.status)).length;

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
    const normalized = {
      ...form,
      name: form.name.trim(),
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
        <button type="button" className="fa-primary-button" onClick={openNewForm}><Plus className="h-4 w-4" /> إثبات أصل جديد</button>
      </section>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <article className="fa-summary-card"><span>إجمالي الأصول المسجلة</span><strong>{formatMoney(assets.length)}</strong><Package className="h-5 w-5" /></article>
        <article className="fa-summary-card"><span>الأصول النشطة</span><strong>{formatMoney(activeCount)}</strong><ClipboardCheck className="h-5 w-5" /></article>
        <article className="fa-summary-card"><span>تحتاج متابعة</span><strong>{formatMoney(needsAttention)}</strong><Wrench className="h-5 w-5" /></article>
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

      <section className="fa-table-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-3 sm:px-4">
          <div><h3 className="font-black text-slate-900">بطاقات الأصول</h3><p className="text-xs font-semibold text-slate-500">المعروض {filteredAssets.length} من {assets.length}</p></div>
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
              <thead><tr><th>رقم الأصل</th><th>اسم الأصل</th><th>التصنيف</th><th>الإدارة / القسم</th><th>المسؤول</th><th>الموقع</th><th>القيمة (ر.ي)</th><th>الحالة</th><th>الإجراءات</th></tr></thead>
              <tbody>{filteredAssets.map((asset) => (
                <tr key={asset.id}>
                  <td className="font-black" dir="ltr">{asset.code}</td>
                  <td><div className="font-black text-slate-900">{asset.name}</div>{asset.serialNumber && <div className="text-[11px] text-slate-500" dir="ltr">{asset.serialNumber}</div>}</td>
                  <td>{categoryLabel(asset.category)}</td>
                  <td>{[asset.department, asset.section].filter(Boolean).join(" / ") || "—"}</td>
                  <td>{asset.custodian || "—"}</td><td>{asset.location || "—"}</td>
                  <td className="font-black tabular-nums" dir="ltr">{formatMoney(asset.acquisitionValue)}</td>
                  <td><StatusPill status={asset.status} /></td>
                  <td><div className="flex items-center justify-center gap-1">
                    <button type="button" className="fa-icon-button" title="تعديل البطاقة" onClick={() => openEditForm(asset)}><Pencil className="h-4 w-4" /></button>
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
