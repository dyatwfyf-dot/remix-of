import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import seedTrainees from "@/data/trainees.json";
import seedInstallments from "@/data/installments.json";
import seedTraineeFinancialDatabase from "@/data/traineeFinancialDatabase.json";
import { INSTALLMENT_MONTHS } from "./installmentMonths";
export { INSTALLMENT_MONTHS } from "./installmentMonths";

// ==========================================
// 1. تعريف الأنواع (Types)
// ==========================================

export type Trainee = { name: string; batch: string; specialty: string };
export type TraineeFinancialRecord = Record<string, string | number>;

// أول سنة مالية يدعمها النظام (السنة التي بدأ فيها التطبيق)
export const FIRST_FISCAL_YEAR = 2026;

export type InstallmentCustomColumn = {
  name: string;
  type: "text" | "select" | "formula";
  options?: string[];
  formula?: string;
};

export type InstallmentConditionalRule = { text: string; color: string };

export type Installment = {
  no?: number | null;
  name: string;
  batch: string;
  specialty: string;
  fees: number;
  prevDue: number;
  payments: Record<string, number>;
  totalPaid: number;
  remaining: number;
  notes: string;
  phone: string;
  customData?: Record<string, string | number>;
};

export type Hafiza = {
  id: string;
  name: string;
  batch: string;
  specialty: string;
  date: string;
  hafizaNo: string;
  description: string;
  hafizaAmount: number;
  notifyDate?: string;
  notifyNo?: string;
  notifyAmount?: number;
  income?: number;
};

export type Account = {
  id: string;
  date: string;
  hafizaNo: string;
  notifyNo: string;
  notifyDate: string;
  checkNo: string;
  checkDate: string;
  description: string;
  specialty: string;
  name: string;
  hafizaAmount: number;
  income: number;
  expense: number;
  sourceHafizaId?: string;
  sourceExpenseId?: string;
  revenueKey?: string;
};

export type Journal = {
  id: string;
  transactionId?: string;
  date: string;
  formNo: string;
  settlement?: string;
  description: string;
  debit: number;
  credit: number;
  account: string;
  debitAccount?: string;
  creditAccount?: string;
  debitCol?: string;
  creditCol?: string;
};

export type RevenueMap = Record<string, number>;

export type CustomTab = {
  id: string;
  name: string;
  columns: string[];
  rows: Record<string, string | number>[];
};

export type FixedAssetStatus =
  "active" | "maintenance" | "damaged" | "out-of-service" | "disposed" | "missing";
export type FixedAssetAcquisitionType =
  "purchase" | "donation" | "grant" | "transfer" | "inventory";
export type FixedAssetValueBasis = "invoice" | "estimated" | "unknown";
export type FixedAsset = {
  id: string;
  code: string;
  name: string;
  category: string;
  serialNumber: string;
  acquisitionDate: string;
  acquisitionType: FixedAssetAcquisitionType;
  quantity: number;
  acquisitionValue: number;
  unitType?: string;
  unitPrice?: number;
  supplierName?: string;
  supplierPhone?: string;
  supplierAddress?: string;
  purchaseMethod?: "bank_check" | "cash_custody" | "credit" | "unspecified";
  checkNumber?: string;
  cashCustodyHolder?: string;
  creditDueDate?: string;
  creditTerms?: string;
  valueBasis: FixedAssetValueBasis;
  sourceDocument: string;
  department: string;
  section: string;
  location: string;
  custodian: string;
  status: FixedAssetStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
};
export type NewFixedAsset = Omit<FixedAsset, "id" | "code" | "createdAt" | "updatedAt"> & {
  code?: string;
};
export type FixedAssetEvent = {
  id: string;
  assetId: string;
  type:
    | "created"
    | "updated"
    | "custody-change"
    | "status-change"
    | "inventory"
    | "maintenance"
    | "disposed"
    | "handover"
    | "transfer";
  date: string;
  summary: string;
  notes: string;
  referenceNumber?: string;
};

// ==========================================
// 2. واجهة حالة المتجر (State Interface)
// ==========================================
type State = {
  trainees: Trainee[];
  traineeFinancialRecords: TraineeFinancialRecord[];
  traineeFinancialCustomColumns: string[];
  traineeFinancialHiddenColumns: string[];
  traineeBatchStudyStartDates: Record<string, string>;
  hafiza: Hafiza[];
  hafizas: Hafiza[];
  accounts: Account[];
  journal: Journal[];
  installments: Installment[]; // جدول أقساط عام 2026 (كما كان)
  installments2025: Installment[];
  openingBalance: number; // الرصيد الافتتاحي لعام 2026 (كما كان)
  revenue: RevenueMap;
  customTabs: CustomTab[];
  fixedAssets: FixedAsset[];
  fixedAssetEvents: FixedAssetEvent[];
  installmentCustomColumns2026: InstallmentCustomColumn[];
  installmentConditionalRules2026: InstallmentConditionalRule[];

  // ===== دعم السنوات المتعددة (جديد) =====
  selectedYear: number;
  installmentsByYear: Record<string, Installment[]>; // أقساط السنوات 2027 وما بعدها
  installmentCustomColumnsByYear: Record<string, InstallmentCustomColumn[]>;
  installmentConditionalRulesByYear: Record<string, InstallmentConditionalRule[]>;
  openingBalanceByYear: Record<string, number>;

  setSelectedYear: (year: number) => void;
  getInstallmentsForYear: (year: number) => Installment[];
  setInstallmentsForYear: (year: number, list: Installment[]) => void;
  getCustomColumnsForYear: (year: number) => InstallmentCustomColumn[];
  setCustomColumnsForYear: (year: number, columns: InstallmentCustomColumn[]) => void;
  getConditionalRulesForYear: (year: number) => InstallmentConditionalRule[];
  setConditionalRulesForYear: (year: number, rules: InstallmentConditionalRule[]) => void;
  getOpeningBalanceForYear: (year: number) => number;
  setOpeningBalanceForYear: (year: number, amount: number) => void;
  // إنشاء سنة جديدة: ينسخ المتدربين والأعمدة والقواعد من السنة السابقة ويرحّل المتبقي
  startNewYear: (year: number) => void;

  addTrainee: (t: Trainee) => void;
  updateTrainee: (index: number, t: Trainee) => void;
  deleteTrainee: (index: number) => void;
  importTrainees: (trainees: Trainee[]) => void;
  setTraineeFinancialRecords: (records: TraineeFinancialRecord[]) => void;
  setTraineeFinancialCustomColumns: (columns: string[]) => void;
  setTraineeFinancialHiddenColumns: (columns: string[]) => void;
  setTraineeBatchStudyStartDates: (dates: Record<string, string>) => void;

  addHafiza: (h: Omit<Hafiza, "id">) => Hafiza;
  updateHafiza: (id: string, h: Partial<Hafiza>) => void;
  deleteHafiza: (id: string) => void;
  clearHafiza: (year?: number) => void;

  addAccount: (a: Omit<Account, "id">) => Account;
  updateAccount: (id: string, a: Partial<Account>) => void;
  deleteAccount: (id: string) => void;
  clearAccounts: (year?: number) => void;

  addJournal: (j: Omit<Journal, "id">) => Journal;
  updateJournal: (id: string, j: Partial<Journal>) => void;
  deleteJournal: (id: string) => void;
  clearJournal: (year?: number) => void;

  addInstallment: (i: Omit<Installment, "totalPaid" | "remaining">, year?: number | "2025") => void;
  updateInstallment: (index: number, i: Partial<Installment>, year?: number | "2025") => void;
  updateInstallmentPayment: (
    index: number,
    month: string,
    amount: number,
    year?: number | "2025",
  ) => void;
  deleteInstallment: (index: number, year?: number | "2025") => void;
  clearInstallments: (year?: number | "2025") => void;
  recalcAllInstallments: () => void;
  setInstallmentCustomColumns2026: (columns: InstallmentCustomColumn[]) => void;
  setInstallmentConditionalRules2026: (rules: InstallmentConditionalRule[]) => void;

  setOpeningBalance: (n: number) => void;
  setRevenue: (year: number, month: number, itemKey: string, amount: number) => void;
  addFixedAsset: (asset: NewFixedAsset) => FixedAsset;
  updateFixedAsset: (id: string, changes: Partial<NewFixedAsset>) => void;
  recordFixedAssetEvent: (event: Omit<FixedAssetEvent, "id">) => void;

  importData: (d: any) => void;
  exportAllData: () => any;
  clearAll: () => void;
  clearTab: (tab: string) => void;

  addCustomTab: (name: string) => CustomTab;
  renameCustomTab: (id: string, name: string) => void;
  deleteCustomTab: (id: string) => void;
  addCustomColumn: (id: string, col: string) => void;
  removeCustomColumn: (id: string, col: string) => void;
  addCustomRow: (id: string, row: Record<string, string | number>) => void;
  updateCustomRow: (id: string, index: number, row: Record<string, string | number>) => void;
  deleteCustomRow: (id: string, index: number) => void;

  getHafizaById: (id: string) => Hafiza | undefined;
  getAccountById: (id: string) => Account | undefined;
  getTotalIncome: () => number;
  getTotalExpenses: () => number;
  getOverdueInstallments: (year?: number | "2025") => Installment[];
  getInstallmentByIndex: (index: number, year?: number | "2025") => Installment | undefined;

  syncHafizaToAccount: (hafiza: Hafiza) => void;
  syncExpenseToAccount: (expense: {
    sourceExpenseId: string;
    date: string;
    description: string;
    amount: number;
  }) => void;
};

// ==========================================
// 3. دوال مساعدة محلية (Local Helpers)
// ==========================================
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const getToday = () => new Date().toISOString().split("T")[0];

// أصغر سنة افتراضية: 2026 أو السنة الحالية إن كانت أحدث
const getDefaultYear = () => Math.max(FIRST_FISCAL_YEAR, new Date().getFullYear());

// استخراج السنة من تاريخ نصي (2027-03-15 أو 15/03/2027 ...) — يعيد null إن لم يُفهم
export const getYearFromDate = (value: string | undefined | null): number | null => {
  if (!value) return null;
  const text = String(value).trim();
  const match = text.match(/(?:^|[^0-9])(20\d{2})(?:[^0-9]|$)/);
  if (match) return Number(match[1]);
  const d = new Date(text);
  const y = d.getFullYear();
  return Number.isFinite(y) ? y : null;
};

let pendingStorageWrite: { name: string; value: string } | null = null;
let storageWriteTimer: ReturnType<typeof setTimeout> | null = null;
const STORAGE_WRITE_DELAY_MS = 1200;

const flushStorageWrite = () => {
  if (!pendingStorageWrite || typeof window === "undefined") return;
  const pending = pendingStorageWrite;
  pendingStorageWrite = null;
  storageWriteTimer = null;
  try {
    window.localStorage.setItem(pending.name, pending.value);
  } catch (error) {
    console.error("[Storage] Failed to persist application data", error);
    window.dispatchEvent(
      new CustomEvent("mizan:storage-error", {
        detail: {
          message: error instanceof Error ? error.message : String(error),
          recoverable: true,
        },
      }),
    );
  }
};

const deferredStorage: StateStorage = {
  getItem: (name) => (typeof window === "undefined" ? null : window.localStorage.getItem(name)),
  setItem: (name, value) => {
    pendingStorageWrite = { name, value };
    if (storageWriteTimer) clearTimeout(storageWriteTimer);
    storageWriteTimer = setTimeout(flushStorageWrite, STORAGE_WRITE_DELAY_MS);
  },
  removeItem: (name) => {
    if (pendingStorageWrite?.name === name) pendingStorageWrite = null;
    if (storageWriteTimer) {
      clearTimeout(storageWriteTimer);
      storageWriteTimer = null;
    }
    if (typeof window !== "undefined") window.localStorage.removeItem(name);
  },
};

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushStorageWrite);
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushStorageWrite();
  });
}

const recalcInstallment = (i: Installment, year: number | string = 2026): Installment => {
  const totalPaid = Object.values(i.payments || {}).reduce((s, v) => s + (Number(v) || 0), 0);
  const fees = Number(i.fees) || 0;
  const prevDue = Number(i.prevDue) || 0;
  const totalDue = Number(year) === 2025 ? fees : prevDue + fees;
  return { ...i, fees, prevDue, totalPaid, remaining: Math.max(0, totalDue - totalPaid) };
};

const recalculateRevenueMap = (accounts: Account[]): RevenueMap => {
  const newRevenue: RevenueMap = {};
  accounts.forEach((acc) => {
    if (acc.revenueKey && acc.income > 0) {
      const dateStr = acc.notifyDate || acc.date;
      const d = new Date(dateStr);
      const year = isNaN(d.getFullYear()) ? getDefaultYear() : d.getFullYear();
      const month = isNaN(d.getMonth()) ? 1 : d.getMonth() + 1;
      const compositeKey = `${year}-${month}-${acc.revenueKey}`;
      newRevenue[compositeKey] = (newRevenue[compositeKey] || 0) + acc.income;
    }
  });
  return newRevenue;
};

// حساب قائمة السنوات المتاحة من البيانات المحفوظة + السنة الحالية + السنة المختارة
export const computeAvailableYears = (src: {
  accounts?: Account[];
  journal?: Journal[];
  hafiza?: Hafiza[];
  installmentsByYear?: Record<string, Installment[]>;
  openingBalanceByYear?: Record<string, number>;
  revenue?: RevenueMap;
  selectedYear?: number;
}): number[] => {
  const years = new Set<number>([2025, FIRST_FISCAL_YEAR, getDefaultYear()]);
  if (src.selectedYear) years.add(src.selectedYear);
  (src.accounts || []).forEach((a) => {
    const y = getYearFromDate(a.date) ?? getYearFromDate(a.notifyDate);
    if (y && y >= 2000 && y <= 2100) years.add(y);
  });
  (src.journal || []).forEach((j) => {
    const y = getYearFromDate(j.date);
    if (y && y >= 2000 && y <= 2100) years.add(y);
  });
  (src.hafiza || []).forEach((h) => {
    const y = getYearFromDate(h.notifyDate) ?? getYearFromDate(h.date);
    if (y && y >= 2000 && y <= 2100) years.add(y);
  });
  Object.keys(src.openingBalanceByYear || {}).forEach((k) => {
    const y = Number(k);
    if (Number.isFinite(y)) years.add(y);
  });
  Object.keys(src.revenue || {}).forEach((key) => {
    const y = Number(key.split("-")[0]);
    if (Number.isFinite(y)) years.add(y);
  });
  Object.keys(src.installmentsByYear || {}).forEach((k) => {
    const y = Number(k);
    if (Number.isFinite(y)) years.add(y);
  });
  return Array.from(years).sort((a, b) => a - b);
};

// ==========================================
// 4. إنشاء المتجر (Store Creation)
// ==========================================
export const useStore = create<State>()(
  persist(
    (set, get) => ({
      trainees: seedTrainees as Trainee[],
      traineeFinancialRecords: (seedTraineeFinancialDatabase as { rows: TraineeFinancialRecord[] })
        .rows,
      traineeFinancialCustomColumns: ["الحالة الأكاديمية"],
      traineeFinancialHiddenColumns: [],
      // بداية الدفعة الأولى المسجلة سابقاً؛ بقية الدفعات يحدد تاريخها من واجهة التبويب.
      traineeBatchStudyStartDates: { الاولى: "2022-11-01" },
      hafiza: [],
      hafizas: [],
      accounts: [],
      journal: [],
      installments: (seedInstallments as Installment[]).map((item) =>
        recalcInstallment(item, "2026"),
      ),
      installments2025: [],
      openingBalance: 811664,
      revenue: {},
      customTabs: [],
      fixedAssets: [],
      fixedAssetEvents: [],
      installmentCustomColumns2026: [],
      installmentConditionalRules2026: [],

      selectedYear: getDefaultYear(),
      installmentsByYear: {},
      installmentCustomColumnsByYear: {},
      installmentConditionalRulesByYear: {},
      openingBalanceByYear: {},

      setSelectedYear: (year) => {
        if (!Number.isFinite(year)) return;
        set({ selectedYear: year });
      },

      getInstallmentsForYear: (year) => {
        if (year === 2025) return get().installments2025;
        if (year === 2026) return get().installments;
        return get().installmentsByYear[String(year)] || [];
      },
      setInstallmentsForYear: (year, list) => {
        if (year === 2025) set({ installments2025: list });
        else if (year === 2026) set({ installments: list });
        else
          set((s) => ({
            installmentsByYear: { ...s.installmentsByYear, [String(year)]: list },
          }));
      },

      getCustomColumnsForYear: (year) => {
        if (year === 2026) return get().installmentCustomColumns2026 || [];
        return get().installmentCustomColumnsByYear[String(year)] || [];
      },
      setCustomColumnsForYear: (year, columns) => {
        if (year === 2026) set({ installmentCustomColumns2026: columns });
        else
          set((s) => ({
            installmentCustomColumnsByYear: {
              ...s.installmentCustomColumnsByYear,
              [String(year)]: columns,
            },
          }));
      },

      getConditionalRulesForYear: (year) => {
        if (year === 2026) return get().installmentConditionalRules2026 || [];
        return get().installmentConditionalRulesByYear[String(year)] || [];
      },
      setConditionalRulesForYear: (year, rules) => {
        if (year === 2026) set({ installmentConditionalRules2026: rules });
        else
          set((s) => ({
            installmentConditionalRulesByYear: {
              ...s.installmentConditionalRulesByYear,
              [String(year)]: rules,
            },
          }));
      },

      getOpeningBalanceForYear: (year) => {
        if (year === 2026) return get().openingBalance;
        return Number(get().openingBalanceByYear[String(year)]) || 0;
      },
      setOpeningBalanceForYear: (year, amount) => {
        const value = Number(amount) || 0;
        if (year === 2026) set({ openingBalance: value });
        else
          set((s) => ({
            openingBalanceByYear: { ...s.openingBalanceByYear, [String(year)]: value },
          }));
      },

      startNewYear: (year) => {
        if (!Number.isFinite(year) || year <= FIRST_FISCAL_YEAR) {
          set({ selectedYear: Number.isFinite(year) ? year : get().selectedYear });
          return;
        }
        const state = get();
        const prev = year - 1;

        // 1) جدول الأقساط: ينسخ المتدربين ويرحّل المتبقي كمدور (إن لم تكن السنة موجودة)
        if (!state.installmentsByYear[String(year)]) {
          const prevRows = state.getInstallmentsForYear(prev);
          const newRows: Installment[] = prevRows.map((row) => {
            const carried = Math.max(0, Number(row.remaining) || 0);
            const fees = Number(row.fees) || 0;
            return {
              no: row.no ?? null,
              name: row.name,
              batch: row.batch,
              specialty: row.specialty,
              fees,
              prevDue: carried,
              payments: {},
              totalPaid: 0,
              remaining: carried + fees,
              notes: "",
              phone: row.phone || "",
              customData: {},
            };
          });
          set((s) => ({
            installmentsByYear: { ...s.installmentsByYear, [String(year)]: newRows },
          }));
        }

        // 2) الأعمدة المخصصة والقواعد الشرطية تُنسخ من السنة السابقة (إن لم تكن موجودة)
        if (!get().installmentCustomColumnsByYear[String(year)]) {
          const cols = state.getCustomColumnsForYear(prev);
          set((s) => ({
            installmentCustomColumnsByYear: {
              ...s.installmentCustomColumnsByYear,
              [String(year)]: cols.map((c) => ({ ...c })),
            },
          }));
        }
        if (!get().installmentConditionalRulesByYear[String(year)]) {
          const rules = state.getConditionalRulesForYear(prev);
          set((s) => ({
            installmentConditionalRulesByYear: {
              ...s.installmentConditionalRulesByYear,
              [String(year)]: rules.map((r) => ({ ...r })),
            },
          }));
        }

        // ترحيل الرصيد الختامي إلى افتتاحي السنة الجديدة دون تعديل سجلات السنة السابقة.
        if (get().openingBalanceByYear[String(year)] === undefined) {
          const previousOpening = state.getOpeningBalanceForYear(prev);
          const previousMovements = state.accounts
            .filter(
              (account) =>
                (getYearFromDate(account.date) ?? getYearFromDate(account.notifyDate)) === prev,
            )
            .filter((account) => {
              const description = String(account.description || "");
              return (
                !description.includes("الرصيد الافتتاحي") && !description.includes("رصيد افتتاحي")
              );
            })
            .reduce(
              (sum, account) =>
                sum + (Number(account.income) || 0) - (Number(account.expense) || 0),
              0,
            );
          set((current) => ({
            openingBalanceByYear: {
              ...current.openingBalanceByYear,
              [String(year)]: previousOpening + previousMovements,
            },
          }));
        }

        set({ selectedYear: year });
      },

      syncHafizaToAccount: (hafiza: Hafiza) => {
        const year = Number(hafiza.date?.split("-")[0]);
        if (!Number.isFinite(year) || year < FIRST_FISCAL_YEAR) return;

        let existingAccount = get().accounts.find((acc) => acc.sourceHafizaId === hafiza.id);
        if (!existingAccount && hafiza.hafizaNo) {
          existingAccount = get().accounts.find((acc) => acc.hafizaNo === hafiza.hafizaNo);
          if (existingAccount) {
            set((state) => ({
              accounts: state.accounts.map((acc) =>
                acc.id === existingAccount!.id ? { ...acc, sourceHafizaId: hafiza.id } : acc,
              ),
            }));
          }
        }

        const getNotifyAmount = (h: any): number => {
          const val = h.notifyAmount ?? h.supplyAmount ?? h.tawreedAmount ?? 0;
          const num = Number(val);
          return isNaN(num) ? 0 : num;
        };

        const mappedData = {
          date: hafiza.date,
          hafizaNo: hafiza.hafizaNo || "",
          notifyNo: hafiza.notifyNo || "",
          notifyDate: hafiza.notifyDate || "",
          description: hafiza.description,
          specialty: hafiza.specialty,
          name: hafiza.name,
          hafizaAmount: Number(hafiza.hafizaAmount) || 0,
          income: getNotifyAmount(hafiza),
          sourceHafizaId: hafiza.id,
        };

        if (!existingAccount) {
          const newAccount: Account = {
            id: uid(),
            ...mappedData,
            checkNo: "",
            checkDate: "",
            expense: 0,
            revenueKey: undefined,
          };
          set((state) => {
            const updatedAccounts = [...state.accounts, newAccount];
            return { accounts: updatedAccounts, revenue: recalculateRevenueMap(updatedAccounts) };
          });
        } else {
          const hasDiff =
            existingAccount.date !== mappedData.date ||
            existingAccount.hafizaNo !== mappedData.hafizaNo ||
            existingAccount.notifyNo !== mappedData.notifyNo ||
            existingAccount.notifyDate !== mappedData.notifyDate ||
            existingAccount.description !== mappedData.description ||
            existingAccount.specialty !== mappedData.specialty ||
            existingAccount.name !== mappedData.name ||
            existingAccount.hafizaAmount !== mappedData.hafizaAmount ||
            existingAccount.income !== mappedData.income;
          if (hasDiff) {
            set((state) => {
              const updatedAccounts = state.accounts.map((acc) =>
                acc.id === existingAccount!.id
                  ? {
                      ...acc,
                      ...mappedData,
                      revenueKey: acc.revenueKey,
                      expense: acc.expense,
                      checkNo: acc.checkNo,
                      checkDate: acc.checkDate,
                    }
                  : acc,
              );
              return { accounts: updatedAccounts, revenue: recalculateRevenueMap(updatedAccounts) };
            });
          }
        }
      },

      syncExpenseToAccount: (expense) => {
        const amount = Number(expense.amount) || 0;
        const existingAccount = get().accounts.find(
          (account) => account.sourceExpenseId === expense.sourceExpenseId,
        );

        if (amount <= 0) {
          if (!existingAccount) return;
          set((state) => {
            const updatedAccounts = state.accounts.filter(
              (account) => account.id !== existingAccount.id,
            );
            return { accounts: updatedAccounts, revenue: recalculateRevenueMap(updatedAccounts) };
          });
          return;
        }

        const mappedData = {
          sourceExpenseId: expense.sourceExpenseId,
          date: expense.date,
          description: expense.description,
          hafizaNo: "",
          notifyNo: "",
          notifyDate: "",
          checkNo: "",
          checkDate: "",
          specialty: "",
          name: "",
          hafizaAmount: 0,
          income: 0,
          expense: amount,
          revenueKey: undefined,
        };

        if (!existingAccount) {
          const newAccount: Account = { id: uid(), ...mappedData };
          set((state) => {
            const updatedAccounts = [...state.accounts, newAccount];
            return { accounts: updatedAccounts, revenue: recalculateRevenueMap(updatedAccounts) };
          });
          return;
        }

        const hasDiff =
          existingAccount.date !== mappedData.date ||
          existingAccount.description !== mappedData.description ||
          existingAccount.expense !== mappedData.expense;
        if (!hasDiff) return;

        set((state) => {
          const updatedAccounts = state.accounts.map((account) =>
            account.id === existingAccount.id
              ? {
                  ...account,
                  ...mappedData,
                  checkNo: account.checkNo,
                  checkDate: account.checkDate,
                }
              : account,
          );
          return { accounts: updatedAccounts, revenue: recalculateRevenueMap(updatedAccounts) };
        });
      },

      addTrainee: (t) => set((s) => ({ trainees: [...s.trainees, t] })),
      updateTrainee: (index, t) =>
        set((s) => ({ trainees: s.trainees.map((tr, i) => (i === index ? t : tr)) })),
      deleteTrainee: (index) =>
        set((s) => ({ trainees: s.trainees.filter((_, i) => i !== index) })),
      importTrainees: (trainees) => set((s) => ({ trainees: [...s.trainees, ...trainees] })),
      setTraineeFinancialRecords: (records) => set({ traineeFinancialRecords: records }),
      setTraineeFinancialCustomColumns: (columns) =>
        set({ traineeFinancialCustomColumns: columns }),
      setTraineeFinancialHiddenColumns: (columns) =>
        set({ traineeFinancialHiddenColumns: columns }),
      setTraineeBatchStudyStartDates: (dates) => set({ traineeBatchStudyStartDates: dates }),

      addHafiza: (h) => {
        const item: Hafiza = {
          ...h,
          id: uid(),
          date: h.date || getToday(),
          hafizaAmount: Number(h.hafizaAmount) || 0,
          notifyAmount: Number(h.notifyAmount) || 0,
        };
        set((s) => {
          const updated = [...s.hafiza, item];
          return { hafiza: updated, hafizas: updated };
        });
        get().syncHafizaToAccount(item);
        return item;
      },
      updateHafiza: (id, h) =>
        set((s) => {
          const updated = s.hafiza.map((x) => (x.id === id ? { ...x, ...h } : x));
          const updatedHafiza = updated.find((x) => x.id === id);
          if (updatedHafiza) {
            setTimeout(() => get().syncHafizaToAccount(updatedHafiza), 0);
          }
          return { hafiza: updated, hafizas: updated };
        }),
      deleteHafiza: (id) => {
        set((state) => {
          const updatedHafiza = state.hafiza.filter((x) => x.id !== id);
          const linkedAccount = state.accounts.find((acc) => acc.sourceHafizaId === id);
          if (linkedAccount) {
            const updatedAccounts = state.accounts.filter((acc) => acc.id !== linkedAccount.id);
            return {
              hafiza: updatedHafiza,
              hafizas: updatedHafiza,
              accounts: updatedAccounts,
              revenue: recalculateRevenueMap(updatedAccounts),
            };
          }
          return { hafiza: updatedHafiza, hafizas: updatedHafiza };
        });
      },
      clearHafiza: (year) => {
        set((state) => {
          const removedRows =
            year === undefined
              ? state.hafiza
              : state.hafiza.filter(
                  (row) => (getYearFromDate(row.notifyDate) ?? getYearFromDate(row.date)) === year,
                );
          const hafizaIds = new Set(removedRows.map((row) => row.id));
          const remainingHafiza = state.hafiza.filter((row) => !hafizaIds.has(row.id));
          const updatedAccounts = state.accounts.filter(
            (acc) => !acc.sourceHafizaId || !hafizaIds.has(acc.sourceHafizaId),
          );
          return {
            hafiza: remainingHafiza,
            hafizas: remainingHafiza,
            accounts: updatedAccounts,
            revenue: recalculateRevenueMap(updatedAccounts),
          };
        });
      },

      addAccount: (a) => {
        const item: Account = {
          ...a,
          id: uid(),
          date: a.date || getToday(),
          hafizaAmount: Number(a.hafizaAmount) || 0,
          income: Number(a.income) || 0,
          expense: Number(a.expense) || 0,
        };
        set((s) => {
          const newAccounts = [...s.accounts, item];
          return { accounts: newAccounts, revenue: recalculateRevenueMap(newAccounts) };
        });
        return item;
      },
      updateAccount: (id, a) =>
        set((s) => {
          const newAccounts = s.accounts.map((x) => (x.id === id ? { ...x, ...a } : x));
          return { accounts: newAccounts, revenue: recalculateRevenueMap(newAccounts) };
        }),
      deleteAccount: (id) =>
        set((s) => {
          const newAccounts = s.accounts.filter((x) => x.id !== id);
          return { accounts: newAccounts, revenue: recalculateRevenueMap(newAccounts) };
        }),
      clearAccounts: (year) =>
        set((state) => {
          const accounts =
            year === undefined
              ? []
              : state.accounts.filter(
                  (account) =>
                    (getYearFromDate(account.date) ?? getYearFromDate(account.notifyDate)) !== year,
                );
          return { accounts, revenue: recalculateRevenueMap(accounts) };
        }),

      addJournal: (j) => {
        const item: Journal = {
          ...j,
          id: uid(),
          transactionId: j.transactionId || uid(),
          date: j.date || getToday(),
          debit: Number(j.debit) || 0,
          credit: Number(j.credit) || 0,
        };
        set((s) => ({ journal: [...s.journal, item] }));
        return item;
      },
      updateJournal: (id, j) =>
        set((s) => ({
          journal: s.journal.map((x) => (x.id === id ? { ...x, ...j } : x)),
        })),
      deleteJournal: (id) =>
        set((s) => {
          const target = s.journal.find((x) => x.id === id);
          if (target && target.transactionId) {
            return { journal: s.journal.filter((x) => x.transactionId !== target.transactionId) };
          }
          return { journal: s.journal.filter((x) => x.id !== id) };
        }),
      clearJournal: (year) =>
        set((state) => ({
          journal:
            year === undefined
              ? []
              : state.journal.filter((entry) => getYearFromDate(entry.date) !== year),
        })),

      addInstallment: (i, year) => {
        const targetYear = Number(year ?? get().selectedYear);
        const newInst = recalcInstallment(
          {
            ...i,
            payments: i.payments || {},
            totalPaid: 0,
            remaining: Number(i.prevDue) || 0,
          } as Installment,
          targetYear,
        );
        get().setInstallmentsForYear(targetYear, [
          ...get().getInstallmentsForYear(targetYear),
          newInst,
        ]);
      },
      updateInstallment: (index, i, year) => {
        const targetYear = Number(year ?? get().selectedYear);
        const rows = get().getInstallmentsForYear(targetYear);
        get().setInstallmentsForYear(
          targetYear,
          rows.map((inst, idx) =>
            idx === index ? recalcInstallment({ ...inst, ...i }, targetYear) : inst,
          ),
        );
      },
      updateInstallmentPayment: (index, month, amount, year) => {
        const targetYear = Number(year ?? get().selectedYear);
        const rows = get().getInstallmentsForYear(targetYear);
        get().setInstallmentsForYear(
          targetYear,
          rows.map((inst, idx) =>
            idx === index
              ? recalcInstallment(
                  { ...inst, payments: { ...inst.payments, [month]: amount } },
                  targetYear,
                )
              : inst,
          ),
        );
      },
      deleteInstallment: (index, year) => {
        const targetYear = Number(year ?? get().selectedYear);
        get().setInstallmentsForYear(
          targetYear,
          get()
            .getInstallmentsForYear(targetYear)
            .filter((_, rowIndex) => rowIndex !== index),
        );
      },
      clearInstallments: (year) => {
        const targetYear = Number(year ?? get().selectedYear);
        get().setInstallmentsForYear(targetYear, []);
      },
      recalcAllInstallments: () =>
        set((state) => ({
          installments: state.installments.map((item) => recalcInstallment(item, 2026)),
          installments2025: state.installments2025.map((item) => recalcInstallment(item, 2025)),
          installmentsByYear: Object.fromEntries(
            Object.entries(state.installmentsByYear).map(([year, rows]) => [
              year,
              rows.map((item) => recalcInstallment(item, Number(year))),
            ]),
          ),
        })),
      setInstallmentCustomColumns2026: (columns) => set({ installmentCustomColumns2026: columns }),
      setInstallmentConditionalRules2026: (rules) =>
        set({ installmentConditionalRules2026: rules }),

      setOpeningBalance: (n) => set({ openingBalance: n }),
      setRevenue: (year, month, itemKey, amount) =>
        set((s) => ({ revenue: { ...s.revenue, [`${year}-${month}-${itemKey}`]: amount } })),

      addFixedAsset: (asset) => {
        const today = getToday();
        const item: FixedAsset = {
          ...asset,
          id: uid(),
          code: asset.code?.trim() || `FA-${String(get().fixedAssets.length + 1).padStart(6, "0")}`,
          name: asset.name.trim(),
          quantity: Math.max(1, Math.floor(Number(asset.quantity) || 1)),
          acquisitionValue: Math.max(0, Number(asset.acquisitionValue) || 0),
          createdAt: today,
          updatedAt: today,
        };
        set((state) => ({
          fixedAssets: [...state.fixedAssets, item],
          fixedAssetEvents: [
            ...state.fixedAssetEvents,
            {
              id: uid(),
              assetId: item.id,
              type: "created",
              date: today,
              summary: "إثبات الأصل في سجل الأصول الثابتة",
              notes:
                item.acquisitionType === "inventory"
                  ? "تم تسجيل الأصل من خلال حصر الأصول الموجودة."
                  : "تم إنشاء بطاقة أصل جديدة.",
            },
          ],
        }));
        return item;
      },
      updateFixedAsset: (id, changes) =>
        set((state) => {
          const current = state.fixedAssets.find((asset) => asset.id === id);
          if (!current) return state;
          const next: FixedAsset = {
            ...current,
            ...changes,
            name: changes.name !== undefined ? changes.name.trim() : current.name,
            quantity:
              changes.quantity !== undefined
                ? Math.max(1, Math.floor(Number(changes.quantity) || 1))
                : Math.max(1, Math.floor(Number(current.quantity) || 1)),
            acquisitionValue:
              changes.acquisitionValue !== undefined
                ? Math.max(0, Number(changes.acquisitionValue) || 0)
                : current.acquisitionValue,
            updatedAt: getToday(),
          };
          const events: FixedAssetEvent[] = [];
          const custodyFields = ["department", "section", "location", "custodian"] as const;
          const custodyChanges = custodyFields
            .filter((key) => changes[key] !== undefined && changes[key] !== current[key])
            .map((key) => `${key}: ${current[key] || "غير محدد"} ← ${changes[key] || "غير محدد"}`);
          const statusChanged = changes.status !== undefined && changes.status !== current.status;
          const otherChanged = Object.keys(changes).some(
            (key) =>
              ![...custodyFields, "status"].includes(
                key as (typeof custodyFields)[number] | "status",
              ) && changes[key as keyof NewFixedAsset] !== current[key as keyof FixedAsset],
          );
          if (custodyChanges.length)
            events.push({
              id: uid(),
              assetId: id,
              type: "custody-change",
              date: getToday(),
              summary: "تغيير بيانات العهدة أو موقع الأصل",
              notes: custodyChanges.join("؛ "),
            });
          if (statusChanged)
            events.push({
              id: uid(),
              assetId: id,
              type: next.status === "disposed" ? "disposed" : "status-change",
              date: getToday(),
              summary: `تغيير حالة الأصل إلى ${next.status}`,
              notes: changes.notes || "",
            });
          if (otherChanged && !custodyChanges.length && !statusChanged)
            events.push({
              id: uid(),
              assetId: id,
              type: "updated",
              date: getToday(),
              summary: "تحديث بيانات بطاقة الأصل",
              notes: "تم تعديل بيانات الأصل.",
            });
          return {
            fixedAssets: state.fixedAssets.map((asset) => (asset.id === id ? next : asset)),
            fixedAssetEvents: [...state.fixedAssetEvents, ...events],
          };
        }),
      recordFixedAssetEvent: (event) =>
        set((state) => ({
          fixedAssetEvents: [
            ...state.fixedAssetEvents,
            { ...event, id: uid(), date: event.date || getToday() },
          ],
        })),

      importData: (d) =>
        set((s) => {
          const importedAccounts = d.accounts
            ? [
                ...s.accounts,
                ...d.accounts.map((a: any) => ({
                  ...a,
                  id: a.id || uid(),
                  hafizaAmount: Number(a.hafizaAmount) || 0,
                  income: Number(a.income) || 0,
                  expense: Number(a.expense) || 0,
                })),
              ]
            : s.accounts;

          const rawHafiza = d.hafiza || d.hafizas || [];
          const importedHafiza = [
            ...s.hafiza,
            ...rawHafiza.map((h: any) => ({
              ...h,
              id: h.id || uid(),
              hafizaAmount: Number(h.hafizaAmount) || 0,
              notifyAmount: Number(h.notifyAmount) || 0,
            })),
          ];

          return {
            trainees: d.trainees ? [...s.trainees, ...d.trainees] : s.trainees,
            traineeBatchStudyStartDates:
              d.traineeBatchStudyStartDates ?? s.traineeBatchStudyStartDates,
            traineeFinancialRecords: (d.traineeFinancialRecords ?? s.traineeFinancialRecords).map(
              (record: TraineeFinancialRecord) => {
                const name = String(record["اسم المتدرب حسب الشهادة"] ?? "")
                  .trim()
                  .replace(/[ًٌٍَُِّْـ]/g, "")
                  .replace(/[إأآ]/g, "ا")
                  .replace(/\s+/g, " ");
                const batch = String(record["رقم الدفعة"] ?? "").trim();
                const unclearNames = [
                  "امجد امين غانم الشويع",
                  "ابتسام قراص علي ناصر القهالي",
                  "معين محمد محمد مجمل",
                  "مهيب احمد قاسم الحكيمي",
                  "نجيب محمد علي مقبل",
                ];
                if (unclearNames.includes(name) && (!batch || batch === "غير محدد")) {
                  return { ...record, "المستوى الحالي": "" };
                }
                return record;
              },
            ),
            traineeFinancialCustomColumns: Array.from(
              new Set([
                ...(d.traineeFinancialCustomColumns ?? s.traineeFinancialCustomColumns),
                "الحالة الأكاديمية",
              ]),
            ),
            traineeFinancialHiddenColumns:
              d.traineeFinancialHiddenColumns ?? s.traineeFinancialHiddenColumns,
            journal: d.journal
              ? [
                  ...s.journal,
                  ...d.journal.map((j: any) => ({
                    ...j,
                    id: j.id || uid(),
                    transactionId: j.transactionId || uid(),
                    debit: Number(j.debit) || 0,
                    credit: Number(j.credit) || 0,
                  })),
                ]
              : s.journal,
            hafiza: importedHafiza,
            hafizas: importedHafiza,
            accounts: importedAccounts,
            revenue: d.accounts
              ? recalculateRevenueMap(importedAccounts)
              : d.revenue
                ? { ...s.revenue, ...d.revenue }
                : s.revenue,
            installments: d.installments
              ? [
                  ...s.installments,
                  ...d.installments.map((item: Installment) => recalcInstallment(item, "2026")),
                ]
              : s.installments,
            installments2025: d.installments2025
              ? [
                  ...s.installments2025,
                  ...d.installments2025.map((item: Installment) => recalcInstallment(item, "2025")),
                ]
              : s.installments2025,
            openingBalance: d.openingBalance ?? s.openingBalance,
            selectedYear:
              d.selectedYear != null && Number.isFinite(Number(d.selectedYear))
                ? Number(d.selectedYear)
                : s.selectedYear,
            installmentCustomColumns2026:
              d.installmentCustomColumns2026 ?? s.installmentCustomColumns2026,
            installmentConditionalRules2026:
              d.installmentConditionalRules2026 ?? s.installmentConditionalRules2026,
            installmentsByYear: d.installmentsByYear
              ? { ...s.installmentsByYear, ...d.installmentsByYear }
              : s.installmentsByYear,
            installmentCustomColumnsByYear: d.installmentCustomColumnsByYear
              ? { ...s.installmentCustomColumnsByYear, ...d.installmentCustomColumnsByYear }
              : s.installmentCustomColumnsByYear,
            installmentConditionalRulesByYear: d.installmentConditionalRulesByYear
              ? { ...s.installmentConditionalRulesByYear, ...d.installmentConditionalRulesByYear }
              : s.installmentConditionalRulesByYear,
            openingBalanceByYear: d.openingBalanceByYear
              ? { ...s.openingBalanceByYear, ...d.openingBalanceByYear }
              : s.openingBalanceByYear,
            fixedAssets: d.fixedAssets
              ? (() => {
                  const merged = [...s.fixedAssets];
                  const ids = new Set(merged.map((asset) => asset.id));
                  const codes = new Set(merged.map((asset) => asset.code));
                  d.fixedAssets.forEach((asset: any) => {
                    const normalized = {
                      ...asset,
                      id: asset.id || uid(),
                      code: asset.code || `FA-IMPORT-${uid().slice(0, 6).toUpperCase()}`,
                      quantity: Math.max(1, Math.floor(Number(asset.quantity) || 1)),
                      acquisitionValue: Math.max(0, Number(asset.acquisitionValue) || 0),
                      createdAt: asset.createdAt || getToday(),
                      updatedAt: asset.updatedAt || getToday(),
                    };
                    if (ids.has(normalized.id) || codes.has(normalized.code)) return;
                    ids.add(normalized.id);
                    codes.add(normalized.code);
                    merged.push(normalized);
                  });
                  return merged;
                })()
              : s.fixedAssets,
            fixedAssetEvents: d.fixedAssetEvents
              ? (() => {
                  const merged = [...s.fixedAssetEvents];
                  const ids = new Set(merged.map((event) => event.id));
                  d.fixedAssetEvents.forEach((event: any) => {
                    const normalized = {
                      ...event,
                      id: event.id || uid(),
                      date: event.date || getToday(),
                    };
                    if (ids.has(normalized.id)) return;
                    ids.add(normalized.id);
                    merged.push(normalized);
                  });
                  return merged;
                })()
              : s.fixedAssetEvents,
          };
        }),

      exportAllData: () => ({
        trainees: get().trainees,
        traineeFinancialRecords: get().traineeFinancialRecords,
        traineeFinancialCustomColumns: get().traineeFinancialCustomColumns,
        traineeFinancialHiddenColumns: get().traineeFinancialHiddenColumns,
        traineeBatchStudyStartDates: get().traineeBatchStudyStartDates,
        hafiza: get().hafiza,
        hafizas: get().hafizas,
        accounts: get().accounts,
        journal: get().journal,
        installments: get().installments,
        installments2025: get().installments2025,
        openingBalance: get().openingBalance,
        revenue: get().revenue,
        selectedYear: get().selectedYear,
        customTabs: get().customTabs,
        installmentCustomColumns2026: get().installmentCustomColumns2026,
        installmentConditionalRules2026: get().installmentConditionalRules2026,
        installmentsByYear: get().installmentsByYear,
        installmentCustomColumnsByYear: get().installmentCustomColumnsByYear,
        installmentConditionalRulesByYear: get().installmentConditionalRulesByYear,
        openingBalanceByYear: get().openingBalanceByYear,
        fixedAssets: get().fixedAssets,
        fixedAssetEvents: get().fixedAssetEvents,
      }),
      clearAll: () =>
        set({
          hafiza: [],
          hafizas: [],
          accounts: [],
          journal: [],
          traineeFinancialRecords: [],
          traineeFinancialCustomColumns: [],
          traineeFinancialHiddenColumns: [],
          traineeBatchStudyStartDates: { الاولى: "2022-11-01" },
          installments: [],
          installments2025: [],
          installmentsByYear: {},
          revenue: {},
          fixedAssets: [],
          fixedAssetEvents: [],
        }),
      clearTab: (tab) =>
        set((s) => {
          if (tab === "fixedAssets" || tab === "fixed-assets")
            return { ...s, fixedAssets: [], fixedAssetEvents: [] };
          if (tab === "hafiza" || tab === "hafizas") return { ...s, hafiza: [], hafizas: [] };
          if (tab === "traineeFinancialRecords" || tab === "trainee-data")
            return {
              ...s,
              traineeFinancialRecords: [],
              traineeFinancialCustomColumns: [],
              traineeFinancialHiddenColumns: [],
              traineeBatchStudyStartDates: { الاولى: "2022-11-01" },
            };
          return { ...s, [tab]: [] };
        }),

      addCustomTab: (name) => {
        const tab: CustomTab = { id: uid(), name, columns: [], rows: [] };
        set((s) => ({ customTabs: [...s.customTabs, tab] }));
        return tab;
      },
      renameCustomTab: (id, name) =>
        set((s) => ({ customTabs: s.customTabs.map((t) => (t.id === id ? { ...t, name } : t)) })),
      deleteCustomTab: (id) =>
        set((s) => ({ customTabs: s.customTabs.filter((t) => t.id !== id) })),
      addCustomColumn: (id, col) =>
        set((s) => ({
          customTabs: s.customTabs.map((t) =>
            t.id === id && !t.columns.includes(col) ? { ...t, columns: [...t.columns, col] } : t,
          ),
        })),
      removeCustomColumn: (id, col) =>
        set((s) => ({
          customTabs: s.customTabs.map((t) =>
            t.id === id ? { ...t, columns: t.columns.filter((c) => c !== col) } : t,
          ),
        })),
      addCustomRow: (id, row) =>
        set((s) => ({
          customTabs: s.customTabs.map((t) => (t.id === id ? { ...t, rows: [...t.rows, row] } : t)),
        })),
      updateCustomRow: (id, index, row) =>
        set((s) => ({
          customTabs: s.customTabs.map((t) =>
            t.id === id ? { ...t, rows: t.rows.map((r, i) => (i === index ? row : r)) } : t,
          ),
        })),
      deleteCustomRow: (id, index) =>
        set((s) => ({
          customTabs: s.customTabs.map((t) =>
            t.id === id ? { ...t, rows: t.rows.filter((_, i) => i !== index) } : t,
          ),
        })),

      getHafizaById: (id) => get().hafiza.find((h) => h.id === id),
      getAccountById: (id) => get().accounts.find((a) => a.id === id),
      getTotalIncome: () =>
        get()
          .journal.filter((entry) => getYearFromDate(entry.date) === get().selectedYear)
          .reduce((sum, entry) => sum + (entry.credit || 0), 0),
      getTotalExpenses: () =>
        get()
          .journal.filter((entry) => getYearFromDate(entry.date) === get().selectedYear)
          .reduce((sum, entry) => sum + (entry.debit || 0), 0),
      getOverdueInstallments: (year) =>
        get()
          .getInstallmentsForYear(Number(year ?? get().selectedYear))
          .filter((item) => item.remaining > 0),
      getInstallmentByIndex: (index, year) =>
        get().getInstallmentsForYear(Number(year ?? get().selectedYear))[index],
    }),
    {
      name: "majlis-yemen-v1",
      // مهم: يبقى الإصدار 2 حتى لا تُمسح بيانات المستخدم المحفوظة.
      // الحقول الجديدة تأخذ قيمها الافتراضية تلقائياً إذا لم تكن موجودة في التخزين القديم.
      version: 2,
      storage: createJSONStorage(() => deferredStorage),
      partialize: (state) => ({
        trainees: state.trainees,
        traineeFinancialRecords: state.traineeFinancialRecords,
        traineeFinancialCustomColumns: state.traineeFinancialCustomColumns,
        traineeFinancialHiddenColumns: state.traineeFinancialHiddenColumns,
        traineeBatchStudyStartDates: state.traineeBatchStudyStartDates,
        hafiza: state.hafiza,
        hafizas: state.hafizas,
        accounts: state.accounts,
        journal: state.journal,
        installments: state.installments,
        installments2025: state.installments2025,
        openingBalance: state.openingBalance,
        revenue: state.revenue,
        customTabs: state.customTabs,
        installmentCustomColumns2026: state.installmentCustomColumns2026,
        installmentConditionalRules2026: state.installmentConditionalRules2026,
        selectedYear: state.selectedYear,
        installmentsByYear: state.installmentsByYear,
        installmentCustomColumnsByYear: state.installmentCustomColumnsByYear,
        installmentConditionalRulesByYear: state.installmentConditionalRulesByYear,
        openingBalanceByYear: state.openingBalanceByYear,
        fixedAssets: state.fixedAssets,
        fixedAssetEvents: state.fixedAssetEvents,
      }),
    },
  ),
);

// تصدير الـ Hooks المخصصة
export const useTrainees = () => useStore((s) => s.trainees);
export const useHafiza = () => useStore((s) => s.hafiza);
export const useHafizas = () => useStore((s) => s.hafizas);
export const useAccounts = () => useStore((s) => s.accounts);
export const useJournal = () => useStore((s) => s.journal);
export const useInstallments = () => useStore((s) => s.installments);
export const useInstallments2025 = () => useStore((s) => s.installments2025);
export const useCustomTabs = () => useStore((s) => s.customTabs);
export const useRevenue = () => useStore((s) => s.revenue);
export const useOpeningBalance = () => useStore((s) => s.openingBalance);

// ===== Hooks السنوات المتعددة =====
export const useSelectedYear = () => useStore((s) => s.selectedYear);

export const useAvailableYears = (): number[] => {
  const accounts = useStore((s) => s.accounts);
  const journal = useStore((s) => s.journal);
  const hafiza = useStore((s) => s.hafiza);
  const installmentsByYear = useStore((s) => s.installmentsByYear);
  const openingBalanceByYear = useStore((s) => s.openingBalanceByYear);
  const revenue = useStore((s) => s.revenue);
  const selectedYear = useStore((s) => s.selectedYear);
  return useMemo(
    () =>
      computeAvailableYears({
        accounts,
        journal,
        hafiza,
        installmentsByYear,
        openingBalanceByYear,
        revenue,
        selectedYear,
      }),
    [accounts, journal, hafiza, installmentsByYear, openingBalanceByYear, revenue, selectedYear],
  );
};
