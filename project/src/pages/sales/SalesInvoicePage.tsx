// =============================================================
// src/pages/sales/SalesInvoicePage.tsx
// شاشة فاتورة المبيعات (إدخال + مسودات + سجل + طباعة).
// - نوع البيع (نقدي/آجل/آجل مع دفعة جزئية) مستقل عن طريقة الدفع (صندوق/تحويل بنكي/شبكة).
// - المستودع إلزامي من الفرع نفسه؛ الحسابات من جدول الربط gl_account_map (لا تخمين).
// - الترحيل عبر RPC ذرّية post_sales_invoice. لا تعديل مباشر لـ products.quantity.
// - اختصارات لوحة المفاتيح: F1 صنف · F2 عميل · F3 نوع البيع · F4 هامش الربح · F6 مستودع
//   F8 مسودة · F9 معاينة · F10 / Ctrl+Enter ترحيل · Esc إغلاق · ↑↓←→ تنقل بين الكمية والسعر والخصم · Enter التالي (Shift+Enter السابق).
// =============================================================
import { useLeaveGuard } from "../../components/navGuards";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Trash2, Printer, Save, X, Check, ScanLine, FileText, History, RotateCcw, Wallet, AlertTriangle, User, ChevronDown, Keyboard, TrendingUp, Truck, ClipboardList } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useOrgConfig } from "../../context/OrgConfigContext";
import { useLang } from "../../context/LanguageContext";
import * as DB from "../lib/accountingDb";
import type { GLAccount, GLParty, GLSalesInvoice, GLTreasury } from "../lib/accountingDb";
import { cashBankOptions } from "../lib/cashAccounts";
import { channelAssigned, limitToChannel } from "../lib/channelTreasury";
import * as API from "./salesInvoiceApi";
import { creditCheck, creditMessage, fetchMyCreditLimit, friendlyCreditError } from "../lib/creditLimit";
import { friendlyBranchAccountError } from "../lib/branchAccountGuard";
import type { DraftRow, MapRow, SaleProduct, WarehouseRow } from "./salesInvoiceApi";
import { VehicleFilterBar, useVehicleFilter } from "../inventory/fitment/VehicleFilter";
import { filterByCodes } from "../inventory/fitment/vehicleFilterLogic";
import { addDays, applyMarginToLines, buildTenders, computeInvoice, computeMargin, clampPct, daysBetween, priceFromMargin, priceFromProfit, r2, validateLines } from "./salesInvoiceCalc";
import type { InvoiceLine, PayMethod, SaleType } from "./salesInvoiceCalc";
import { buildInvoiceHTML, printHTML } from "./salesInvoicePrint";
import OtherBranchStockHint from "./OtherBranchStockHint";
import SubstituteHint from "./SubstituteHint";
import LineMenu, { type MenuOption } from "./lineInsights/LineMenu";
import { visibleColCount } from "./costColumns";
import CostMarginMenu from "./costMargin/CostMarginMenu";
import { useCostAccess, useCostCols } from "./costMargin/useCostAccess";
import { buildMenuOptions } from "./lineInsights/menuOptions";
import { fetchNotesForInvoices } from "./delivery/deliveryApi";
import { DELIVERY_OPEN_KEY, DELIVERY_PREFILL_KEY, deliveryState, remainingLines, STATE_LABEL, type DeliveryState } from "./delivery/deliveryLogic";
import QuickReceiptDialog from "./quickReceipt/QuickReceiptDialog";
import { clearResume, peekResume, setReturn } from "../../components/returnTo";
import LineInsightsDrawer from "./lineInsights/LineInsightsDrawer";
import { availableTabs, type InsightTab } from "./lineInsights/insightsLogic";

import { curAr, curEn } from "../lib/orgConfig";
import { smartMatch } from "../lib/smartSearch";
import EndCustomerPicker from "./endCustomers/EndCustomerPicker";
import EndVehiclePicker from "./endCustomers/EndVehiclePicker";
import { setInvoiceEndLink } from "./endCustomers/endCustomerApi";
import { saveCache, loadCache } from "../../lib/offline/cache";
import { isNetworkError } from "../../lib/offline/queue";
import { useOnline } from "../../lib/offline/useOffline";
import { initKey, whKey, productsKey, queueSalesInvoice, refreshProductSnapshot, loadProductSnapshot } from "./offlineSales";
import PartyQuickEditor from "../lib/PartyQuickEditor";
import { ensureZatcaQr } from "../lib/zatcaClient";
import { ensurePartyAccount } from "../lib/partyAutoAccount";
import * as LoyaltyAPI from "./loyalty/loyaltyApi";
import { notify } from "../../components/Toaster";
import ShareButton from "../share/ShareButton";
import ActivityButton from "../activity/ActivityButton";
import { invoiceLabelLong } from "../branchSettings/docNumbers";
import { browserStore, loadPrintPrefs } from "../branchSettings/printPrefs";
import NewCenterDialog from "./NewCenterDialog";
import AddPartyButton from "../../components/ui/AddPartyButton";
import QuickRepDialog from "./reps/QuickRepDialog";
import { fetchReps, type Rep } from "./reps/repsApi";
import { repOptions } from "./reps/repsLogic";
import QuickProductDialog, { type NewProduct } from "../../components/QuickProductDialog";
import { appendToCachedList, appendToCachedArray } from "../lib/offlineEntities";
import { localSearch, localExact } from "./offlineSalesLogic";
import { checkLimit, parseLimit } from "../accounting/parties/creditLimitLogic";
import DatePicker from '../../components/ui/DatePicker';
import SearchSelect, { type SearchSelectHandle } from '../../components/ui/SearchSelect';
import { confirmAsync, confirmChoice } from '../../components/ConfirmDialog';
import { checkIssue, issueMessage } from "../print/issueReadiness";
const today = (): string => new Date().toISOString().slice(0, 10);
const monthStart = (): string => `${today().slice(0, 8)}01`;
const fmt = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Props = { onNavigate?: (p: string) => void; onSection?: (s: string) => void };

type DraftPayload = {
  v: 2; branchId: number | null; date: string; dueDate: string; saleType: SaleType; payMethod: PayMethod; treasuryId: number | ""; paidNow: string;
  partyId: number | ""; customerRef: string; salesperson: string; warehouseId: number | ""; notes: string; taxInclusive: boolean;
  lines: InvoiceLine[];
};

const inputCls = "w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 disabled:opacity-50";
const labelCls = "block text-xs font-semibold text-slate-400 mb-1";
const cardCls = "bg-slate-900 border border-slate-800 rounded-2xl";
const kbd = "px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300";

export default function SalesInvoicePage({ onNavigate, onSection }: Props) {
  const { ownedShopId, branches, user, branchFilter, isAdmin, permissions, readOnly, can } = (useAuth() as unknown as { can?: (page: string, action: string) => boolean; readOnly?: boolean; isAdmin?: boolean; permissions?: string[] | null; ownedShopId: number | null; branches: { id: number; name: string }[]; user: { email?: string | null } | null; branchFilter?: number | null }) ?? { ownedShopId: null, branches: [], user: null, branchFilter: null };
  const { cfg } = useOrgConfig();
  const { t, lang, isRTL } = useLang();
  const dir = isRTL ? "rtl" : "ltr";
  const taxRate = Number(cfg?.default_tax_rate ?? 15);
  const online = useOnline();
  const currency = cfg?.currency_symbol || ((isRTL ? curAr() : curEn()));

  const [tab, setTab] = useState<"new" | "history">("new");
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [rpcReady, setRpcReady] = useState<boolean | null>(null);
  const [accounts, setAccounts] = useState<GLAccount[]>([]);
  const [treasuries, setTreasuries] = useState<GLTreasury[]>([]);
  const [parties, setParties] = useState<GLParty[]>([]);
  const [accMap, setAccMap] = useState<MapRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [whMissing, setWhMissing] = useState(false);

  // ── حالة النموذج ──
  const [branchId, setBranchId] = useState<number | null>(ownedShopId ?? null);
  const [date, setDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [dueTouched, setDueTouched] = useState(false);
  const [saleType, setSaleType] = useState<SaleType>("cash");
  const [payMethod, setPayMethod] = useState<PayMethod>("cash");
  const [treasuryId, setTreasuryId] = useState<number | "">("");
  const [paidNow, setPaidNow] = useState("");
  const [partyId, setPartyId] = useState<number | "">("");
  const [customerRef, setCustomerRef] = useState("");
  const [endCustomerId, setEndCustomerId] = useState<number | "">("");
  const [endVehicleId, setEndVehicleId] = useState<number | "">("");
  const [salesperson, setSalesperson] = useState("");
  const [reps, setReps] = useState<Rep[]>([]); const [showNewRep, setShowNewRep] = useState(false);
  const [warehouseId, setWarehouseId] = useState<number | "">("");
  const [notes, setNotes] = useState("");
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [showMargin, setShowMargin] = useState(false);
  const [cols, setCols] = useCostCols();
  const [mDraft, setMDraft] = useState<{ key: string; f: "m" | "p"; v: string } | null>(null);
  const [insight, setInsight] = useState<{ key: string; tab: InsightTab } | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const idemKey = useRef<string>(API.newIdempotencyKey());
  const postingRef = useRef(false);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const [lastPosted, setLastPosted] = useState<{ id: number; no: number; year: number; duplicate: boolean } | null>(null);

  // ── بحث الأصناف ──
  const [prodQ, setProdQ] = useState("");
  const [prodRes, setProdRes] = useState<SaleProduct[]>([]);
  const [prodOpen, setProdOpen] = useState(false);
  const [prodBusy, setProdBusy] = useState(false);
  const [snapInfo, setSnapInfo] = useState<{ count: number; at: number } | null | undefined>(undefined);
  const [hi, setHi] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>('[data-hi="1"]')?.scrollIntoView({ block: "nearest" }); }, [hi, prodRes]);
  const searchSeq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const custRef = useRef<HTMLInputElement>(null);
  const saleTypeRef = useRef<HTMLButtonElement>(null);
  const whRef = useRef<SearchSelectHandle>(null);
  const focusAfterAdd = useRef<number | null>(null);

  // ── العميل ──
  const [custQ, setCustQ] = useState("");
  const [centerId, setCenterId] = useState<number | "">("");
  const [showNewCenter, setShowNewCenter] = useState(false);
  const [custOpen, setCustOpen] = useState(false);
  const [showNewParty, setShowNewParty] = useState(false); const [showNewProd, setShowNewProd] = useState(false);
  const [custHi, setCustHi] = useState(0);
  const [balance, setBalance] = useState<number | null>(null);

  // ── السجل والمسودات ──
  const [hFrom, setHFrom] = useState(monthStart());
  const [hTo, setHTo] = useState(today());
  const [hQ, setHQ] = useState("");
  const [history, setHistory] = useState<GLSalesInvoice[]>([]);
  const [delState, setDelState] = useState<Map<number, DeliveryState>>(new Map());
  const [hLoading, setHLoading] = useState(false);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [draftsMissing, setDraftsMissing] = useState(false);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const savedDraftId = useRef<number | null>(null);

  const branchName = useCallback((id: number | null): string => (branches || []).find((b) => b.id === id)?.name || t("Branch", "الفرع"), [branches, t]);

  // ── تحميل المراجع ──
  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      type Init = { org: { id: number; name: string }; accs: GLAccount[]; treas: GLTreasury[]; pps: GLParty[]; map: MapRow[] };
      const fromCache = async (): Promise<boolean> => {
        const c = await loadCache<Init>(initKey(ownedShopId));
        if (!c || !alive) return false;
        setOrg(c.data.org); setAccounts(c.data.accs); setTreasuries(c.data.treas); setParties(c.data.pps); setAccMap(c.data.map); setRpcReady(true);
        return true;
      };
      // بلا إنترنت: ابدأ فورًا من النسخة المحفوظة
      if (!navigator.onLine && await fromCache()) { setLoading(false); return; }
      let o: { id: number; name: string } | null = null;
      try { o = await DB.getOrgForBranch(ownedShopId ?? null); } catch { o = null; }
      if (!alive) return;
      if (!o) { if (await fromCache()) { setLoading(false); return; } }
      setOrg(o);
      if (o) {
        const [accs, treas, pps, map, ready] = await Promise.all([
          DB.fetchAccounts(o.id), DB.fetchTreasuries(o.id), DB.fetchParties(o.id, "customer"), API.fetchAccountMap(o.id), API.probeSalesRpc(),
        ]);
        if (!alive) return;
        if (!accs.length && await fromCache()) { setLoading(false); return; } // فشل جزئي بالشبكة
        setAccounts(accs); setTreasuries(treas); setParties(pps); setAccMap(map.rows); setRpcReady(ready);
        if (accs.length && !map.missing) void saveCache<Init>(initKey(ownedShopId), { org: o, accs, treas, pps, map: map.rows });
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [ownedShopId]);

  useEffect(() => { if (ownedShopId != null) setBranchId((b) => b ?? ownedShopId); }, [ownedShopId]);

  // مستودعات الفرع المحدد؛ الافتراضي يُختار تلقائيًا (والمستخدم يغيّره).
  useEffect(() => {
    let alive = true;
    if (!org || branchId == null) return;
    const wkey = whKey(org.id, branchId);
    const useRows = async (): Promise<{ rows: WarehouseRow[]; missing: boolean }> => {
      if (!navigator.onLine) { const c = await loadCache<WarehouseRow[]>(wkey); if (c) return { rows: c.data, missing: false }; }
      const r = await API.fetchBranchWarehouses(org.id, branchId);
      if (r.rows.length) void saveCache(wkey, r.rows);
      else { const c = await loadCache<WarehouseRow[]>(wkey); if (c && !r.missing) return { rows: c.data, missing: false }; }
      return r;
    };
    useRows().then((r) => {
      if (!alive) return;
      setWarehouses(r.rows); setWhMissing(r.missing);
      setWarehouseId((cur) => (cur !== "" && r.rows.some((w) => w.id === cur) ? cur : (r.rows.find((w) => w.is_default) ?? r.rows[0])?.id ?? ""));
    });
    return () => { alive = false; };
  }, [org, branchId]);

  // نسخة أصناف الفرع للعمل بلا إنترنت: تُحدَّث في الخلفية (مرة كل 10 دقائق كحد أقصى)
  useEffect(() => {
    if (branchId == null) return;
    let alive = true;
    void (async () => {
      const snap = await loadProductSnapshot(branchId);
      if (alive) setSnapInfo(snap ? { count: snap.data.length, at: snap.savedAt } : null);
      if (!online) return;
      if (snap && Date.now() - snap.savedAt < 10 * 60 * 1000) return;
      try {
        const n = await refreshProductSnapshot(branchId);
        if (alive) setSnapInfo({ count: n, at: Date.now() });
      } catch (e) { console.error("product snapshot", e); }
    })();
    return () => { alive = false; };
  }, [online, branchId]);

  const wh = useMemo(() => (warehouseId === "" ? null : warehouses.find((w) => w.id === warehouseId) ?? null), [warehouseId, warehouses]);

  // نفس منطق فاتورة المشتريات: أزرار (آجل/نقدي/جزئي/شبكة) + قائمة واحدة «الخزنة/البنك»
  // الحساب التجميعي لا يظهر، والصندوق/البنك غير التجميعي يظهر — القيمة = رقم الحساب في الدليل.
  const payMode: "credit" | "cash" | "partial" | "card" = saleType === "credit" ? "credit" : saleType === "partial_credit" ? "partial" : payMethod === "pos" ? "card" : "cash";
  const branchTreasuries = useMemo(() => treasuries.filter((x) => x.branch_id == null || x.branch_id === branchId), [treasuries, branchId]);
  const cashBank = useMemo(() => cashBankOptions(accounts, branchTreasuries, "all", { branchOnly: branchId != null }), [accounts, branchTreasuries, branchId]);
  const payOptions = useMemo(() => {
    if (branchId == null) return payMode === "card" ? cashBank.filter((o) => o.kind === "bank") : cashBank;
    const cash = limitToChannel(cashBank, "cash", channelAssigned(accMap, branchId, "sales_cash"));
    const bank = limitToChannel(cashBank, "bank", channelAssigned(accMap, branchId, "sales_bank"));
    return payMode === "card" ? bank : [...cash, ...bank];
  }, [cashBank, payMode, accMap, branchId]);
  useEffect(() => {
    if (treasuryId !== "" && !payOptions.some((o) => o.id === treasuryId)) { setTreasuryId(""); return; }
    if (treasuryId === "" && saleType !== "credit" && payOptions.length) setTreasuryId(payOptions[0].id);
  }, [payOptions, treasuryId, saleType]);
  const payOpt = useMemo(() => (treasuryId === "" ? null : payOptions.find((o) => o.id === treasuryId) ?? null), [treasuryId, payOptions]);
  // طريقة الدفع الفعلية تُستنتج: شبكة → pos، وإلا بنك → تحويل، وإلا نقدي
  // الخادم يطابق الطريقة بنوع الخزنة المسجَّلة: pos ↔ kind=pos، bank_transfer ↔ kind=bank، cash ↔ kind=cash
  const effMethod: PayMethod = payOpt?.rawKind === "pos" ? "pos" : payOpt?.kind === "bank" ? "bank_transfer" : "cash";
  const payUnbacked = saleType !== "credit" && payOpt != null && !payOpt.backed;
  const setPayMode = (m: "credit" | "cash" | "partial" | "card"): void => {
    setSaleType(m === "credit" ? "credit" : m === "partial" ? "partial_credit" : "cash");
    setPayMethod(m === "card" ? "pos" : "cash"); setPaidNow("");
  };

  const revAcc = useMemo(() => API.resolveMapped(accMap, branchId, "revenue"), [accMap, branchId]);
  const taxAcc = useMemo(() => API.resolveMapped(accMap, branchId, "output_vat"), [accMap, branchId]);
  const accName = (id: number | null): string => { const a = accounts.find((x) => x.id === id); return a ? `${a.code} — ${a.name}` : id == null ? t("Not configured", "غير مهيأ") : `#${id}`; };

  const customer = useMemo(() => (partyId === "" ? null : parties.find((p) => p.id === partyId) ?? null), [partyId, parties]);
  const receivableAcc = useMemo(() => API.receivableAccountOf(customer, parties), [customer, parties]);
  const creditDays = Number(customer?.credit_days) || 0;
  const isCredit = saleType !== "cash";

  useEffect(() => {
    let alive = true;
    setBalance(null);
    if (!org || !receivableAcc) return;
    API.customerBalance(org.id, receivableAcc).then((n) => { if (alive) setBalance(n); }).catch(() => { if (alive) setBalance(null); });
    return () => { alive = false; };
  }, [org, receivableAcc, lastPosted]);

  useEffect(() => {
    if (isCredit && !dueTouched) setDueDate(creditDays > 0 ? addDays(date, creditDays) : "");
    if (!isCredit) { setDueDate(""); setDueTouched(false); }
  }, [isCredit, creditDays, date, dueTouched]);

  // ── الحسابات ──
  const totals = useMemo(() => computeInvoice(lines, taxRate, taxInclusive), [lines, taxRate, taxInclusive]);
  const margin = useMemo(() => computeMargin(totals, taxRate, taxInclusive), [totals, taxRate, taxInclusive]);
  const issues = useMemo(() => validateLines(lines), [lines]);
  const issueOf = (key: string): string | null => {
    const i = issues.find((x) => x.key === key);
    if (!i) return null;
    if (i.code === "stock") return t(`Only ${i.max} in stock`, `المتاح ${i.max} فقط`);
    if (i.code === "qty_int") return t("Whole numbers only", "أرقام صحيحة فقط");
    if (i.code === "qty") return t("Quantity must be > 0", "الكمية يجب أن تكون أكبر من صفر");
    if (i.code === "price") return t("Invalid price", "سعر غير صالح");
    return t("Discount 0–100%", "الخصم بين 0 و100%");
  };

  const paidValue = saleType === "cash" ? totals.total : saleType === "partial_credit" ? r2(Number(paidNow) || 0) : 0;
  const remaining = r2(totals.total - paidValue);

  // ── بحث الأصناف (مؤجّل 200ms، يتجاهل الردود القديمة) ──
  const vf = useVehicleFilter(branchId); // فلتر المركبة (لشركات قطع الغيار فقط)
  useEffect(() => { if (vf.active) setProdOpen(true); }, [vf.sig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const q = prodQ.trim();
    if ((!q && !vf.active) || branchId == null || warehouseId === "") { setProdRes([]); return; }
    const seq = ++searchSeq.current;
    const h = window.setTimeout(async () => {
      setProdBusy(true);
      let res: SaleProduct[] = [];
      try {
        if (!navigator.onLine) { const snap = await loadProductSnapshot(branchId); res = snap && q ? localSearch(snap.data, q, warehouseId, Boolean(wh?.is_default)) : []; if (vf.codes) res = filterByCodes(res, vf.codes.keys); }
        else if (vf.codes) res = q ? filterByCodes(await API.searchProducts(branchId, q, warehouseId, Boolean(wh?.is_default), 300), vf.codes.keys) : await API.searchProductsByCodes(branchId, vf.codes.list, warehouseId, Boolean(wh?.is_default));
        else res = await API.searchProducts(branchId, q, warehouseId, Boolean(wh?.is_default));
      } catch (e) { console.error("product search", e); res = []; }
      if (seq === searchSeq.current) { setProdRes(res); setProdBusy(false); setHi(0); }
    }, 200);
    return () => window.clearTimeout(h);
  }, [prodQ, branchId, warehouseId, wh, vf.sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const addProduct = (p: SaleProduct): void => {
    if (p.quantity <= 0) return;
    setMsg(null);
    focusAfterAdd.current = p.id;
    setLines((cur) => {
      const ex = cur.find((l) => l.productId === p.id);
      if (ex) return cur.map((l) => (l.productId === p.id ? { ...l, qty: Math.min((Number(l.qty) || 0) + 1, Math.max(p.quantity, 1)), stock: p.quantity } : l));
      const sp = API.sellPrice(p);
      return [...cur, { key: `${p.id}-${Date.now()}`, productId: p.id, code: p.product_code, name: p.product_name, barcode: p.barcode, unit: p.unit, stock: p.quantity, cost: p.cost, qty: 1, unitPrice: sp.price, discountPct: 0 }];
    });
    setProdQ(""); setProdRes([]); setProdOpen(false);
  };

  // بعد إضافة صنف: ننقل المؤشر إلى خانة كميته ونحدّد القيمة لتُكتب فورًا
  useEffect(() => {
    const id = focusAfterAdd.current;
    if (id == null) return;
    const l = lines.find((x) => x.productId === id);
    if (!l) return;
    focusAfterAdd.current = null;
    const el = document.querySelector<HTMLInputElement>(`[data-cell="qty"][data-row="${l.key}"]`);
    el?.focus(); el?.select();
  }, [lines]);

  const onSearchKey = async (e: React.KeyboardEvent<HTMLInputElement>): Promise<void> => {
    if (e.key === "ArrowDown") { e.preventDefault(); setProdOpen(true); setHi((h) => Math.min(h + 1, Math.max(prodRes.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Escape") { setProdOpen(false); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const q = prodQ.trim();
      if (!q && vf.active && prodRes[hi]) { addProduct(prodRes[hi]); return; }
      if (!q || branchId == null || warehouseId === "") return;
      let exact: SaleProduct | null;
      if (!navigator.onLine) { const snap = await loadProductSnapshot(branchId); exact = snap ? localExact(snap.data, q, warehouseId, Boolean(wh?.is_default)) : null; }
      else exact = await API.findProductExact(branchId, q, warehouseId, Boolean(wh?.is_default));
      if (exact) { addProduct(exact); return; }
      const pick = prodRes[hi] ?? prodRes[0];
      if (pick) addProduct(pick);
    }
  };

  const patchLine = (key: string, patch: Partial<InvoiceLine>): void => setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const removeLine = (key: string): void => setLines((cur) => cur.filter((l) => l.key !== key));
  // ── درج تفاصيل الصنف (قراءة فقط؛ لا يغادر الفاتورة) ──
  const canMovement = !!isAdmin || !permissions || permissions.includes("item-movement");
  // التكلفة والهامش: عرض (sales-cost/export) وتسعير بالهامش (sales-cost/edit) — الأدمن والحسابات القديمة نعم
  const { canCost, canSetMargin } = useCostAccess();
  const marginOn = showMargin && canCost;
  const insightTabs = useMemo(() => availableTabs({ movement: canMovement, cost: marginOn }), [canMovement, marginOn]);
  const menuOptions = useMemo((): MenuOption[] => buildMenuOptions(insightTabs, t), [insightTabs, t]);
  const closeInsight = useCallback(() => setInsight(null), []);
  const addByCode = async (code: string): Promise<boolean> => {
    if (branchId == null || warehouseId === "") return false;
    const p = await API.findProductExact(branchId, code, warehouseId, Boolean(wh?.is_default));
    if (!p || p.quantity <= 0) return false;
    addProduct(p); return true;
  };

  // تنقل الشبكة: Enter يتقدّم (كمية → سعر → خصم → بحث)، الأسهم تتحرك بين الصفوف والأعمدة
  const COLS = ["qty", "price", "disc"] as const;
  const onCellKey = (e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number, col: (typeof COLS)[number]): void => {
    const go = (r: number, c: number): void => {
      const row = totals.lines[r]; if (!row) return;
      const el = document.querySelector<HTMLInputElement>(`[data-cell="${COLS[c]}"][data-row="${row.key}"]`);
      if (el) { el.focus(); el.select(); }
    };
    const c = COLS.indexOf(col);
    // اتجاه الصفحة: في العربية (RTL) اليسار = العمود التالي (كمية → سعر → خصم)، وفي الإنجليزية اليمين.
    const rtl = getComputedStyle(e.currentTarget.closest("tr") ?? e.currentTarget).direction === "rtl";
    const nextKey = rtl ? "ArrowLeft" : "ArrowRight", prevKey = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); if (c > 0) go(rowIdx, c - 1); else go(rowIdx - 1, COLS.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (c < COLS.length - 1) go(rowIdx, c + 1); else { searchRef.current?.focus(); } }
    else if (e.key === nextKey) { e.preventDefault(); if (c < COLS.length - 1) go(rowIdx, c + 1); }
    else if (e.key === prevKey) { e.preventDefault(); if (c > 0) go(rowIdx, c - 1); }
    else if (e.key === "ArrowDown") { e.preventDefault(); go(rowIdx + 1, c); }
    else if (e.key === "ArrowUp") { e.preventDefault(); go(rowIdx - 1, c); }
    else if (e.key === "Delete" && e.ctrlKey) { e.preventDefault(); removeLine(totals.lines[rowIdx].key); searchRef.current?.focus(); }
  };

  // إلغاء الفاتورة: تأكيد مع سياق ما سيُفقد + خيار «حفظ كمسودة» (حقيقي: يستدعي saveDraftClick)
  const cancelInvoice = async (): Promise<void> => {
    if (!lines.length) { resetForm(); return; }
    const sum = totals.total;
    const r = await confirmChoice({
      title: t("Cancel this invoice?", "إلغاء هذه الفاتورة؟"),
      message: t("The whole invoice will be cleared and this can't be undone. You can save it as a draft and finish later.", "سيتم تفريغ الفاتورة بالكامل، ولا يمكن التراجع بعد التأكيد. يمكنك حفظها كمسودة لتكمل لاحقًا."),
      tone: "danger", icon: "trash", confirmLabel: t("Yes, cancel invoice", "نعم، إلغاء الفاتورة"), draftLabel: t("Save as draft", "حفظ كمسودة"), cancelLabel: t("Keep editing", "متابعة التعديل"),
      chips: [t(`${lines.length} item(s)`, `${lines.length} صنف`), `${t("Total", "الإجمالي")} ${fmt(sum)}`],
    });
    if (r === "yes") resetForm();
    else if (r === "draft") { if (await saveDraftClick()) { resetForm(); setMsg({ kind: "ok", text: t("Draft saved. You can reopen it from the drafts list.", "تم حفظ المسودة. يمكنك فتحها من قائمة المسودات.") }); } }
  };
  const changeBranch = async (id: number): Promise<void> => {
    if (id === branchId) return;
    if (lines.length && !await confirmAsync(t("Changing the branch clears the lines (stock is per branch). Continue?", "تغيير الفرع يمسح الأصناف (المخزون لكل فرع). متابعة؟"))) return;
    setLines([]); setBranchId(id); setTreasuryId(""); setWarehouseId("");
  };
  const changeWarehouse = async (id: number | ""): Promise<void> => {
    if (id === warehouseId) return;
    if (lines.length && !await confirmAsync(t("Changing the warehouse clears the lines. Continue?", "تغيير المستودع يمسح الأصناف. متابعة؟"))) return;
    setLines([]); setWarehouseId(id);
  };

  const resetForm = (): void => {
    setLines([]); setPartyId(""); setCenterId(""); setEndCustomerId(""); setEndVehicleId(""); setCustQ(""); setCustomerRef(""); setSalesperson(""); setNotes(""); setPaidNow("");
    setDate(today()); setDueDate(""); setDueTouched(false); setSaleType("cash"); setDraftId(null); setTaxInclusive(false);
    idemKey.current = API.newIdempotencyKey(); setMsg(null);
  };

  useEffect(() => { let alive = true; if (org) void fetchReps(org.id).then((r) => { if (alive) setReps(r.rows); }); return () => { alive = false; }; }, [org]);

  // ── المسودات ──
  const refreshDrafts = useCallback(async () => {
    if (!org) return;
    const r = await API.listDrafts(org.id, null);
    setDrafts(r.rows); setDraftsMissing(r.missing); setDraftsLoaded(true);
  }, [org]);
  useEffect(() => { void refreshDrafts(); }, [refreshDrafts]);

  const snapshot = (): DraftPayload => ({ v: 2, branchId, date, dueDate, saleType, payMethod, treasuryId, paidNow, partyId, customerRef, salesperson, warehouseId, notes, taxInclusive, lines });

  const saveDraftClick = async (): Promise<boolean> => {
    if (!org) return false;
    if (!lines.length) { setMsg({ kind: "err", text: t("Add at least one item before saving a draft.", "أضف صنفًا واحدًا على الأقل قبل حفظ المسودة.") }); return false; }
    const title = `${customer?.name ?? t("Cash customer", "عميل نقدي")} — ${fmt(totals.total)}`;
    const r = await API.saveDraft(org.id, branchId, draftId, title, snapshot());
    if (!r.ok) { setMsg({ kind: "err", text: draftsMissing || /does not exist|schema cache/i.test(r.error || "") ? t("Drafts table is not installed yet.", "جدول المسودات غير مُركَّب بعد.") : (r.error || "") }); return false; }
    setDraftId(r.id ?? null); savedDraftId.current = r.id ?? draftId ?? null;
    setMsg({ kind: "ok", text: t("Draft saved. No stock or ledger impact.", "تم حفظ المسودة. لا أثر على المخزون أو الدفتر.") });
    void refreshDrafts();
    return true;
  };

  const openDraft = (d: DraftRow): void => {
    const p = d.payload as Partial<DraftPayload> | null;
    if (!p || p.v !== 2) { setMsg({ kind: "err", text: t("Unsupported draft format (saved by an older version).", "صيغة مسودة غير مدعومة (محفوظة بإصدار أقدم).") }); return; }
    setBranchId(p.branchId ?? ownedShopId ?? null); setDate(p.date || today()); setDueDate(p.dueDate || ""); setDueTouched(Boolean(p.dueDate));
    setSaleType(p.saleType ?? "cash"); setPayMethod(p.payMethod ?? "cash"); setTreasuryId(p.treasuryId ?? ""); setPaidNow(p.paidNow || "");
    setPartyId(p.partyId ?? ""); setCustomerRef(p.customerRef || ""); setSalesperson(p.salesperson || ""); setWarehouseId(p.warehouseId ?? "");
    setNotes(p.notes || ""); setTaxInclusive(Boolean(p.taxInclusive)); setLines(Array.isArray(p.lines) ? p.lines : []);
    setDraftId(d.id); idemKey.current = API.newIdempotencyKey(); setTab("new");
    setMsg({ kind: "warn", text: t("Draft loaded. Stock and prices are re-checked when you post.", "تم تحميل المسودة. يُعاد التحقق من المخزون عند الترحيل.") });
  };

  // ── الترحيل ──
  const post = async (): Promise<void> => {
    if (!org || branchId == null || postingRef.current) return;
    let recvAcc: number | null = receivableAcc;
    setMsg(null);
    if (!lines.length) { setMsg({ kind: "err", text: t("Add at least one item.", "أضف صنفًا واحدًا على الأقل.") }); return; }
    if (issues.length) { setMsg({ kind: "err", text: t("Fix the highlighted lines first.", "صحّح الأسطر المظلّلة أولًا.") }); return; }
    if (totals.total <= 0) { setMsg({ kind: "err", text: t("Invoice total must be greater than zero.", "إجمالي الفاتورة يجب أن يكون أكبر من صفر.") }); return; }
    if (warehouseId === "") { setMsg({ kind: "err", text: t("Select the warehouse.", "اختر المستودع.") }); return; }
    if (revAcc == null) { setMsg({ kind: "err", text: t("Sales revenue account is not mapped for this branch/organization. Posting is blocked.", "حساب إيراد المبيعات غير مربوط لهذا الفرع/المؤسسة. الترحيل ممنوع.") }); return; }
    if (totals.tax > 0 && taxAcc == null) { setMsg({ kind: "err", text: t("Output VAT account is not mapped. Posting is blocked.", "حساب ضريبة المخرجات غير مربوط. الترحيل ممنوع.") }); return; }
    if (payUnbacked) { setMsg({ kind: "err", text: t("The selected cash/bank account is not registered as a treasury for this branch. Open Company & Branch Settings → Accounting link → Cash drawer & bank account and save it, then retry.", "حساب الخزنة/البنك المختار غير مسجَّل كخزنة لهذا الفرع. افتح «إعدادات الشركة والفروع» ← «الربط المحاسبي» ← «الخزنة والحساب البنكي» واحفظه ثم أعد المحاولة.") }); return; }
    {
      // بوابة الإصدار (ZATCA م1): نوع الفاتورة من المعاملة، ويُمنع الإصدار عند نقص بيانات البائع أو المشتري الإلزامية
      let sellerInfo: API.PrintOrg | null = null;
      try { sellerInfo = await API.fetchPrintOrg(org.id, branchId); } catch { sellerInfo = null; }
      if (!sellerInfo) { setMsg({ kind: "err", text: t("Could not read the seller data — check the connection and retry.", "تعذّر قراءة بيانات البائع — تحقق من الاتصال وأعد المحاولة.") }); return; }
      const bAddr = customer ? ((customer.address ?? "").trim() || [customer.street_name, customer.building_number, customer.district, customer.city].filter((x) => (x ?? "").toString().trim()).join("، ")) : "";
      const chk = checkIssue({ channel: "invoice", seller: { name: sellerInfo.name, taxNumber: sellerInfo.tax_number, country: sellerInfo.country, address: sellerInfo.address }, buyer: customer ? { name: customer.name, taxNumber: customer.tax_number, address: bAddr } : null, lines: lines.map((l) => ({ description: l.name, qty: 1, line_total: 1 })), total: totals.total });
      const blocking = chk.errors.filter((e) => !["no_lines", "line_desc", "line_qty", "total"].includes(e.code));
      if (blocking.length) { setMsg({ kind: "err", text: issueMessage({ ...chk, errors: blocking }, isRTL) }); return; }
    }
    if (isCredit) {
      if (!customer) { setMsg({ kind: "err", text: t("Select a customer for credit sales.", "اختر العميل للبيع الآجل.") }); return; }
      if (!receivableAcc) {
        // ربط تلقائي: ننشئ حساب ذمة فرعيًا للعميل ونربطه به ثم نكمل الترحيل
        const er = await ensurePartyAccount(org.id, customer, accounts, parties);
        if (!er.ok) { setMsg({ kind: "err", text: t("Could not create a receivable account for this customer: ", "تعذّر إنشاء حساب ذمة لهذا العميل: ") + er.error }); return; }
        recvAcc = er.accountId; setParties((prev) => prev.map((x) => (x.id === customer.id ? { ...x, account_id: er.accountId } : x)));
      }
      if (creditDays <= 0 && !dueDate) { setMsg({ kind: "err", text: t("Set the customer's credit days or a due date.", "حدّد مدة ائتمان العميل أو تاريخ استحقاق.") }); return; }
      if (dueDate && daysBetween(date, dueDate) < 0) { setMsg({ kind: "err", text: t("Due date is before the invoice date.", "تاريخ الاستحقاق قبل تاريخ الفاتورة.") }); return; }
    }
    const tn = buildTenders({ saleType, total: totals.total, paidNow: paidValue, method: effMethod, paymentAccountId: payOpt?.id ?? null, receivableAccountId: recvAcc });
    if (!tn.ok) {
      const text = tn.error === "treasury" ? t("Select the payment treasury/bank/POS account.", "اختر حساب الدفع (خزنة/بنك/شبكة).") : tn.error === "receivable" ? t("Customer receivable account is missing.", "حساب ذمة العميل غير موجود.") : t("Partial payment must be greater than 0 and less than the invoice total.", "الدفعة الجزئية يجب أن تكون أكبر من صفر وأقل من إجمالي الفاتورة.");
      setMsg({ kind: "err", text }); return;
    }
    // حد الائتمان: تنبيه بتأكيد (لا منع) إذا تجاوز الرصيد + الجزء الآجل من هذه الفاتورة حدّ العميل
    if (isCredit && customer && tn.ok) {
      const lim = parseLimit(customer.credit_limit);
      if (lim != null) {
        const bal = balance ?? (recvAcc ? await API.customerBalance(org.id, recvAcc).catch(() => 0) : 0);
        const c = checkLimit(lim, bal, tn.due);
        if (c.status === "exceeded" && !(await confirmAsync({ tone: "warn", title: t("Credit limit exceeded", "تجاوز حد الائتمان"), message: t(`${customer.name}: limit ${fmt(c.limit)}, current balance ${fmt(Number(bal) || 0)}, this invoice on credit ${fmt(tn.due)} — over by ${fmt(c.over)}. Continue anyway?`, `${customer.name}: الحد ${fmt(c.limit)}، الرصيد الحالي ${fmt(Number(bal) || 0)}، الآجل من هذه الفاتورة ${fmt(tn.due)} — يتجاوز الحد بمقدار ${fmt(c.over)}. هل تتابع؟`) }))) return;
      }
    }
    // سقف الآجل لموظف الفرع المقيَّد: فحص مبكر (الفرض الحقيقي في الخادم)
    if (isCredit && tn.ok && tn.due > 0.005) {
      const cc = creditCheck(tn.due, await fetchMyCreditLimit(org.id));
      if (!cc.ok) { setMsg({ kind: "err", text: creditMessage(cc, lang === "ar") }); return; }
    }
    postingRef.current = true; setSaving(true);
    const payload: API.InvoicePayload = {
      idempotency_key: idemKey.current, branch_id: branchId, date, due_date: isCredit && dueDate ? dueDate : null,
      party_id: customer?.id ?? null, customer_name: customer?.name ?? null, customer_ref: customerRef.trim() || null, salesperson: salesperson.trim() || null,
      warehouse_id: warehouseId, notes: notes.trim() || null, tax_rate: taxRate, tax_inclusive: taxInclusive, sale_type: saleType,
      revenue_account_id: revAcc, tax_account_id: taxAcc, expected_total: totals.total, source: "sales_entry",
      items: totals.lines.map((l) => ({ product_id: l.productId, qty: l.qty, unit_price: l.unitPrice, discount_pct: clampPct(l.discountPct) })),
      tenders: tn.tenders,
    };
    // بلا إنترنت: احفظ الفاتورة محليًا وسترفع تلقائيًا (نفس مفتاح التكرار فلا تتكرر)
    const saveOffline = async (): Promise<void> => {
      const q = await queueSalesInvoice(org.id, payload);
      postingRef.current = false; setSaving(false);
      if (draftId) { try { await API.deleteDraft(org.id, draftId); } catch { /* ignore */ } }
      resetForm();
      setMsg({ kind: "ok", text: t(`Saved offline as ${q.offlineNo}. It will upload automatically when internet returns.`, `حُفظت بلا إنترنت برقم مؤقت ${q.offlineNo}. ستُرفع تلقائيًا عند عودة الإنترنت.`) });
    };
    if (!navigator.onLine) { await saveOffline(); return; }
    const res = await API.postSalesInvoice(org.id, payload);
    if (!res.ok && isNetworkError(res.error)) { await saveOffline(); return; }
    postingRef.current = false; setSaving(false);
    if (!res.ok) {
      const text = friendlyCreditError(res.error || "", lang === "ar") ?? friendlyBranchAccountError(res.error || "", lang === "ar") ?? (res.code === "not_installed" ? t("The posting function is not installed in the database. Nothing was saved.", "دالة الترحيل غير مُركَّبة في قاعدة البيانات. لم يُحفظ شيء.")
        : res.code === "stock" ? t("Insufficient stock — refresh and adjust quantities. Nothing was saved.", "المخزون غير كافٍ — حدّث وعدّل الكميات. لم يُحفظ شيء.") + ` (${res.error})`
        : res.code === "mapping" ? t("Account mapping is missing or different. Nothing was saved: ", "ربط الحسابات ناقص أو مختلف. لم يُحفظ شيء: ") + res.error
        : res.code === "warehouse" ? t("Invalid warehouse for this branch. Nothing was saved: ", "مستودع غير صالح لهذا الفرع. لم يُحفظ شيء: ") + res.error
        : res.code === "payment" ? t("Payment method/account mismatch. Nothing was saved: ", "عدم تطابق طريقة الدفع والحساب. لم يُحفظ شيء: ") + res.error
        : t("Could not post the invoice. Nothing was saved: ", "تعذّر ترحيل الفاتورة. لم يُحفظ شيء: ") + res.error);
      setMsg({ kind: "err", text }); return;
    }
    if (draftId) await API.deleteDraft(org.id, draftId);
    const linkEnd = endCustomerId === "" ? null : endCustomerId;
    const linkVeh = endVehicleId === "" ? null : endVehicleId;
    let linkFailed = false;
    if (linkEnd != null && !res.duplicate) { const lr = await setInvoiceEndLink(res.id, linkEnd, linkVeh); linkFailed = !lr.ok; }
    // نقاط الولاء: كسب تلقائي لفاتورة عميل (مرة لكل فاتورة، ولا يُفشل الفاتورة)
    if (customer && !res.duplicate) { void LoyaltyAPI.earnForInvoice(org.id, customer.id, res.id, totals.total).then((pts) => { if (pts > 0) notify(t(`${customer.name} earned ${pts} loyalty points.`, `كسب ${customer.name} ${pts} نقطة ولاء.`)); }); }
    // المرحلة 2: الإصدار والإبلاغ يبدآن عند الترحيل (لا عند الطباعة)، ولا يُفشلان الفاتورة
    if (!res.duplicate) void ensureZatcaQr(branchId, res.id);
    resetForm();
    setLastPosted({ id: res.id, no: res.invoiceNo, year: res.invoiceYear, duplicate: res.duplicate });
    setMsg({ kind: "ok", text: res.duplicate ? t(`This invoice was already posted as #${res.invoiceNo}. No duplicate was created.`, `هذه الفاتورة رُحّلت سابقًا برقم ${res.invoiceNo}. لم تُنشأ نسخة مكررة.`) : t(`Invoice #${res.invoiceNo}/${res.invoiceYear} posted.`, `تم ترحيل الفاتورة رقم ${res.invoiceNo}/${res.invoiceYear}.`) + (linkFailed ? t(" The invoice was posted but linking the center's customer failed.", " تم الترحيل لكن تعذّر ربط عميل المركز بالفاتورة.") : "") });
    void refreshDrafts();
    if (tab === "history") void loadHistory();
  };

  // ── السجل ──
  const loadHistory = useCallback(async () => {
    if (!org) return;
    setHLoading(true);
    setHistory(await API.fetchHistory(org.id, hFrom, hTo, branchFilter ?? null));
    setHLoading(false);
  }, [org, hFrom, hTo, branchFilter]);
  useEffect(() => { if (tab === "history") void loadHistory(); }, [tab, loadHistory]);

  const payLabel = (pt: string): string => pt === "cash" ? t("Cash", "نقدي") : pt === "bank_transfer" ? t("Bank transfer", "تحويل بنكي") : pt === "pos" ? t("POS / Card", "شبكة") : pt === "card" ? t("Card/Bank", "شبكة/بنك") : pt === "credit" ? t("Credit", "آجل") : pt === "partial" ? t("Partial", "جزئي") : t("Split", "مقسّم");

  const printInvoice = async (inv: GLSalesInvoice): Promise<void> => {
    if (!org) return;
    const [info, party] = await Promise.all([API.fetchPrintOrg(org.id, inv.branch_id ?? branchId), API.fetchPartyPrint(inv.party_id)]);
    const ext = inv as GLSalesInvoice & { due_date?: string | null; customer_ref?: string | null; salesperson?: string | null; discount_total?: number | null };
    // المرحلة 2: QR موقّع من الخادم إن كان الفرع مفعّلًا؛ وإن فشل الإصدار لا نطبع QR غير صالح
    const z = await ensureZatcaQr(inv.branch_id ?? branchId, inv.id);
    if (z.state === "failed") setMsg({ kind: "err", text: t("Could not issue the e-invoice QR (ZATCA): ", "تعذّر إصدار QR الفاتورة الإلكترونية: ") + z.error });
    printHTML(buildInvoiceHTML(inv, info, { zatcaQr: z.state === "ok" ? z.qr : null, zatcaFailed: z.state === "failed", dueDate: ext.due_date ?? null, customerRef: ext.customer_ref ?? null, salesperson: ext.salesperson ?? null, discountTotal: Number(ext.discount_total) || 0, customerCenter: centerOf(parties.find((x) => x.id === inv.party_id))?.name ?? null, customerTax: party?.tax_number ?? null, customerPhone: party?.phone ?? null, customerAddress: party?.address ?? null, paymentLabel: payLabel(inv.payment_type), currency, currencyCode: cfg?.currency }, lang === "ar" ? "ar" : "en"));
  };

  const previewDraft = async (): Promise<void> => {
    if (!org || !lines.length) return;
    const info = await API.fetchPrintOrg(org.id, branchId);
    const pseudo = {
      id: 0, organization_id: org.id, branch_id: branchId, invoice_no: 0, invoice_year: Number(date.slice(0, 4)), date, party_id: customer?.id ?? null,
      customer_name: customer?.name ?? null, payment_type: saleType === "cash" ? effMethod : saleType === "credit" ? "credit" : "partial", treasury_account_id: null, paid_amount: paidValue, subtotal: totals.subtotal, tax_rate: taxRate,
      tax_amount: totals.tax, tax_inclusive: taxInclusive, total: totals.total, notes: notes || null, entry_id: null, status: "draft",
      items: totals.lines.map((l) => ({ description: l.name, product_code: l.code, qty: l.qty, unit_price: l.unitPrice, line_total: l.net, discount_pct: l.discountPct, discount_amount: l.discount, list_price: l.unitPrice })),
    } as unknown as GLSalesInvoice;
    printHTML(buildInvoiceHTML(pseudo, info, { dueDate: dueDate || null, customerRef: customerRef || null, salesperson: salesperson || null, discountTotal: totals.discount, customerCenter: (centerId === "" ? centerOf(customer) : parties.find((x) => x.id === centerId) ?? null)?.name ?? null, customerTax: customer?.tax_number ?? null, customerPhone: customer?.phone ?? null, customerAddress: customer?.address ?? null, paymentLabel: payLabel(saleType === "cash" ? effMethod : saleType === "credit" ? "credit" : "partial"), currency, currencyCode: cfg?.currency }, lang === "ar" ? "ar" : "en"));
  };

  // مغادرة الفاتورة لصفحة أخرى: تُحفظ المسودة أولًا (إن كان فيها أصناف) ويظهر شريط «رجوع» يعيدها كما تُركت
  const leaveTo = async (section: string): Promise<void> => {
    let draft: number | null = null;
    if (lines.length) { savedDraftId.current = null; const ok = await saveDraftClick(); if (!ok) return; draft = savedDraftId.current; }
    setReturn({ page: "sales-invoice", labelEn: "Back to the sales invoice", labelAr: "رجوع إلى فاتورة المبيعات", draftId: draft });
    onSection?.(section); onNavigate?.("accounting");
  };
  // رجوع عام (المتصفح/زر الرجوع): احفظ المسودة قبل الخروج وأظهر شريط «رجوع»، وإن تعذّر الحفظ اسأل قبل التخلي عنها
  useLeaveGuard(async () => {
    if (!lines.length) return true;
    savedDraftId.current = null;
    const ok = await saveDraftClick();
    if (!ok) return confirmAsync({ tone: "danger", icon: "warn", title: t("The draft could not be saved", "تعذّر حفظ المسودة"), message: t("Leave and lose the invoice lines?", "هل تغادر وتفقد أسطر الفاتورة؟"), confirmLabel: t("Leave", "مغادرة"), cancelLabel: t("Stay", "البقاء") });
    setReturn({ page: "sales-invoice", labelEn: "Back to the sales invoice", labelAr: "رجوع إلى فاتورة المبيعات", draftId: savedDraftId.current });
    return true;
  });
  const goReturns = (): void => { void leaveTo("sales-returns"); };
  // مذكرات التسليم: شارة حالة التسليم لكل فاتورة في السجل + زر إنشاء مذكرة (يفتح صفحة التسليم بالفاتورة محددة)
  const canDelivery = !!isAdmin || (can ? can("delivery-notes", "create") || can("delivery-notes", "export") : true);
  const canNewDelivery = !readOnly && (!!isAdmin || (can ? can("delivery-notes", "create") : true));
  useEffect(() => {
    if (!org || !canDelivery || !history.length) { setDelState(new Map()); return; }
    let alive = true;
    void fetchNotesForInvoices(org.id, history.map((h) => Number(h.id))).then((r) => {
      if (!alive) return; const m = new Map<number, DeliveryState>();
      if (r.ok) for (const h of history) m.set(Number(h.id), deliveryState(remainingLines(h.items as unknown as { product_id?: unknown; qty?: unknown }[], r.data.filter((d) => d.invoice_id === Number(h.id)))));
      setDelState(m);
    }).catch(() => { if (alive) setDelState(new Map()); });
    return () => { alive = false; };
  }, [org, history, canDelivery]);
  const openDeliveryNotes = (invoiceId: number): void => { try { sessionStorage.setItem(DELIVERY_OPEN_KEY, String(invoiceId)); } catch { /* لا تخزين */ } onNavigate?.("delivery-notes"); };
  const newDelivery = (invoiceId: number): void => { try { sessionStorage.setItem(DELIVERY_PREFILL_KEY, String(invoiceId)); } catch { /* لا تخزين */ } onNavigate?.("delivery-notes"); };
  const canReceipt = !readOnly && (!!isAdmin || !permissions || permissions.includes("accounting"));
  // استئناف مسودة بعد الرجوع من صفحة أخرى
  useEffect(() => {
    if (!draftsLoaded) return;
    const rid = peekResume(); if (rid == null) return;
    clearResume();
    const d = drafts.find((x) => x.id === rid); if (d) openDraft(d);
  }, [draftsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownHistory = useMemo(() => {
    const q = hQ.trim().toLowerCase();
    if (!q) return history;
    return history.filter((i) => smartMatch(q, i.invoice_no, i.customer_name));
  }, [history, hQ]);

  const custList = useMemo(() => API.filterCustomers(centerId === "" ? parties : parties.filter((p) => p.parent_id === centerId || p.id === centerId), custQ), [parties, custQ, centerId]);
  // المراكز = الأطراف التي لها حساب ذمة (عملاء) ويمكن أن يتبعها عملاء فرعيون
  const centers = useMemo(() => parties.filter((p) => p.is_active && p.account_id && p.type === "customer"), [parties]);
  const centerOf = (p: GLParty | null | undefined): GLParty | null => (p?.parent_id ? parties.find((x) => x.id === p.parent_id) ?? null : null);
  const pickCustomer = (id: number | ""): void => { setPartyId(id); if (id !== "") { const pc = parties.find((x) => x.id === id); if (pc?.parent_id) setCenterId(pc.parent_id); } setEndCustomerId(""); setEndVehicleId(""); setCustOpen(false); setCustQ(""); };
  const onPartyCreated = (p0: GLParty): void => {
    let p = p0;
    if (centerId !== "" && p0.id > 0) { p = { ...p0, parent_id: centerId, account_id: null }; void DB.upsertParty({ id: p0.id, parent_id: centerId, account_id: null } as Partial<GLParty>); }
    setParties((prev) => [...prev.filter((x) => x.id !== p.id), p]); setPartyId(p.id); void appendToCachedList(initKey(ownedShopId), "pps", p); };
  const onProductCreated = (np: NewProduct): void => {
    const sp: API.SaleProduct = { id: np.id, product_code: np.product_code, product_name: np.product_name, brand: np.brand, model: np.model, barcode: np.barcode, cost: np.cost, selling_price: np.selling_price, quantity: np.quantity, unit: null, warehouse_id: np.warehouse_id, image: null };
    if (branchId != null) void appendToCachedArray(productsKey(branchId), sp);
    setShowNewProd(false); setProdQ(np.product_code); setProdOpen(true); searchRef.current?.focus();
  };

  // ── اختصارات لوحة المفاتيح العامة ──
  const postRef = useRef(post); postRef.current = post;
  const draftRef = useRef(saveDraftClick); draftRef.current = saveDraftClick;
  const previewRef = useRef(previewDraft); previewRef.current = previewDraft;
  useEffect(() => {
    if (tab !== "new") return;
    const h = (e: KeyboardEvent): void => {
      const k = e.key;
      if (k === "F1") { e.preventDefault(); searchRef.current?.focus(); setProdOpen(true); }
      else if (k === "F2") { e.preventDefault(); custRef.current?.focus(); }
      else if (k === "F3") { e.preventDefault(); saleTypeRef.current?.focus(); }
      else if (k === "F4") { e.preventDefault(); if (canCost) setShowMargin((v) => !v); }
      else if (k === "F6") { e.preventDefault(); whRef.current?.focus(); }
      else if (k === "F8") { e.preventDefault(); void draftRef.current(); }
      else if (k === "F9") { e.preventDefault(); void previewRef.current(); }
      else if (k === "F10" || (k === "Enter" && e.ctrlKey)) { e.preventDefault(); void postRef.current(); }
      else if (k === "Escape") { setProdOpen(false); setCustOpen(false); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [tab]);

  const canPost = !saving && lines.length > 0 && rpcReady !== false && !loading && warehouseId !== "";

  if (loading) return <div className="p-10 text-center text-slate-400" dir={dir}>{t("Loading…", "جارٍ التحميل…")}</div>;
  if (!org) return <div className="p-10 text-center text-slate-400" dir={dir}>{t("No organization is linked to this branch.", "لا توجد مؤسسة مرتبطة بهذا الفرع.")}</div>;

  const showPicker = prodOpen && (prodQ.trim().length > 0 || vf.active);

  return (
    <div className="p-4 lg:p-6 min-h-screen text-slate-100 space-y-4" dir={dir} data-testid="sales-invoice-page">
      {/* العنوان */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500">{t("Sales", "المبيعات")} / {t("New sales invoice", "فاتورة مبيعات جديدة")}</div>
          <h1 className="text-xl font-bold flex items-center gap-2"><FileText size={22} className="text-blue-400" />{t("New Sales Invoice", "فاتورة مبيعات جديدة")}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setTab("new")} className={`px-4 py-2 rounded-lg text-sm font-semibold border ${tab === "new" ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-800 border-slate-700 text-slate-300"}`}>{t("New invoice", "فاتورة جديدة")}</button>
          <button onClick={() => setTab("history")} data-testid="tab-history" className={`px-4 py-2 rounded-lg text-sm font-semibold border flex items-center gap-1 ${tab === "history" ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-800 border-slate-700 text-slate-300"}`}><History size={15} />{t("Invoices list", "قائمة الفواتير")}</button>
          <button onClick={goReturns} className="px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1"><RotateCcw size={15} />{t("Returns", "المرتجعات")}</button>
          {canReceipt && <button onClick={() => setShowReceipt(true)} data-testid="open-receipt" className="px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1"><Wallet size={15} />{t("Receipts", "التحصيلات")}</button>}
          <button onClick={() => setShowKeys((v) => !v)} data-testid="keys-toggle" className="px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1"><Keyboard size={15} />{t("Shortcuts", "الاختصارات")}</button>
        </div>
      </div>

      {showKeys && (
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-4" data-testid="keys-help">
          <span><span className={kbd}>F1</span> {t("Search item", "بحث صنف")}</span><span><span className={kbd}>F2</span> {t("Customer", "العميل")}</span>
          <span><span className={kbd}>F3</span> {t("Sale type", "نوع البيع")}</span>{canCost && <span><span className={kbd}>F4</span> {t("Profit margin", "هامش الربح")}</span>}
          <span><span className={kbd}>F6</span> {t("Warehouse", "المستودع")}</span><span><span className={kbd}>F8</span> {t("Save draft", "حفظ مسودة")}</span>
          <span><span className={kbd}>F9</span> {t("Print preview", "معاينة الطباعة")}</span><span><span className={kbd}>F10</span> / <span className={kbd}>Ctrl+Enter</span> {t("Post", "ترحيل")}</span>
          <span><span className={kbd}>↑ ↓</span> {t("Move in list / grid", "تنقل في القائمة/الجدول")}</span><span><span className={kbd}>Enter</span> {t("Add / next field", "إضافة / الحقل التالي")}</span>
          <span><span className={kbd}>Ctrl+Del</span> {t("Delete row", "حذف السطر")}</span><span><span className={kbd}>Esc</span> {t("Close list", "إغلاق القائمة")}</span>
        </div>
      )}

      {rpcReady === false && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-sm p-3 flex gap-2" data-testid="rpc-missing">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <span>{t("Posting is disabled: the database function post_sales_invoice is not installed.", "الترحيل معطّل: دالة قاعدة البيانات post_sales_invoice غير مُركَّبة.")}</span>
        </div>
      )}
      {msg && (
        <div data-testid="msg" className={`rounded-xl border text-sm p-3 flex items-start justify-between gap-2 ${msg.kind === "ok" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : msg.kind === "warn" ? "border-amber-500/40 bg-amber-500/10 text-amber-200" : "border-red-500/40 bg-red-500/10 text-red-200"}`}>
          <span>{msg.text}</span>
          <span className="flex gap-2 shrink-0">
            {msg.kind === "ok" && lastPosted && (
              <button className="underline" onClick={async () => { const inv = (await API.fetchHistory(org.id, `${lastPosted.year}-01-01`, `${lastPosted.year}-12-31`, null)).find((i) => i.id === lastPosted.id); if (inv) await printInvoice(inv); }}>{t("Print", "طباعة")}</button>
            )}
            <button onClick={() => setMsg(null)} aria-label="close"><X size={14} /></button>
          </span>
        </div>
      )}

      {tab === "new" ? (
        <>
          {/* رأس الفاتورة */}
          <div className={`${cardCls} p-4 grid gap-3 md:grid-cols-3 xl:grid-cols-6`}>
            <div><label className={labelCls}>{t("Invoice no.", "رقم الفاتورة")}</label><input className={inputCls} disabled value={t("Auto on posting", "تلقائي عند الترحيل")} /></div>
            <div><label className={labelCls}>{t("Invoice date", "تاريخ الفاتورة")} *</label><DatePicker className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} data-testid="inv-date" /></div>
            <div className="md:col-span-2">
              <label className={labelCls}>{t("Payment type", "نوع البيع / الدفع")} * <span className={kbd}>F3</span></label>
              <div className="grid grid-cols-4 gap-1.5" role="group" data-testid="sale-type">
                {([["credit", "Credit", "آجل"], ["cash", "Cash", "نقدي"], ["partial", "Partial", "جزئي"], ["card", "Card", "شبكة"]] as const).map(([k, en, ar]) => (
                  <button key={k} type="button" ref={k === "cash" ? saleTypeRef : undefined} onClick={() => setPayMode(k)} aria-pressed={payMode === k} data-testid={`pay-mode-${k}`}
                    className={`rounded-lg px-2 py-2 text-sm font-bold border transition-colors ${payMode === k ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500"}`}>{t(en, ar)}</button>
                ))}
              </div>
            </div>
            <div className="md:col-span-2 relative">
              <div className="flex items-center justify-between"><label className={labelCls}>{t("Customer", "العميل")} {isCredit ? "*" : ""} <span className={kbd}>F2</span></label><span className="mb-1"><AddPartyButton kind="customer" onClick={() => setShowNewParty(true)} testId="new-customer" /></span></div>
              <div className="relative">
                <User size={15} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
                <input ref={custRef} className={`${inputCls} ps-9`} data-testid="cust-input" placeholder={t("Name, phone, tax no. or id…", "الاسم أو الجوال أو الرقم الضريبي أو الرقم…")}
                  value={custOpen ? custQ : (customer?.name ?? custQ)} onFocus={() => { setCustOpen(true); setCustQ(""); setCustHi(0); }}
                  onChange={(e) => { setCustQ(e.target.value); setCustOpen(true); setCustHi(0); }} onBlur={() => window.setTimeout(() => setCustOpen(false), 150)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") { e.preventDefault(); setCustHi((h) => Math.min(h + 1, custList.length)); }
                    else if (e.key === "ArrowUp") { e.preventDefault(); setCustHi((h) => Math.max(h - 1, 0)); }
                    else if (e.key === "Enter") { e.preventDefault(); if (custHi === 0) pickCustomer(""); else if (custList[custHi - 1]) pickCustomer(custList[custHi - 1].id); searchRef.current?.focus(); }
                  }} />
                <ChevronDown size={15} className="absolute top-1/2 -translate-y-1/2 end-3 text-slate-500" />
              </div>
              {custOpen && (
                <div className="absolute z-30 mt-1 w-full max-h-64 overflow-auto bg-slate-900 border border-slate-700 rounded-xl shadow-xl" data-testid="cust-list">
                  <button type="button" className={`w-full text-start px-3 py-2 text-sm hover:bg-slate-800 text-slate-300 ${custHi === 0 ? "bg-slate-800" : ""}`} onMouseDown={(e) => { e.preventDefault(); pickCustomer(""); }}>{t("Cash customer (no account)", "عميل نقدي (بدون حساب)")}</button>
                  {custList.map((c, i) => (
                    <button type="button" key={c.id} className={`w-full text-start px-3 py-2 text-sm hover:bg-slate-800 border-t border-slate-800 ${custHi === i + 1 ? "bg-slate-800" : ""}`} onMouseDown={(e) => { e.preventDefault(); pickCustomer(c.id); }}>
                      <div className="font-semibold">{c.name}</div>
                      <div className="text-xs text-slate-500" dir="ltr">#{c.id}{c.phone ? ` · ${c.phone}` : ""}{c.tax_number ? ` · VAT ${c.tax_number}` : ""}</div>
                    </button>
                  ))}
                  {!custList.length && <div className="px-3 py-2 text-sm text-slate-500">{t("No matches", "لا نتائج")}</div>}
                </div>
              )}
            </div>
            <div data-testid="center-box">
              <div className="flex items-center justify-between"><label className={labelCls}>{t("Category / center", "الفئة / المركز")} <span className="text-slate-500 font-normal">({t("optional", "اختياري")})</span></label><button type="button" onClick={() => setShowNewCenter(true)} className="text-[11px] text-blue-400 hover:text-blue-300 font-bold mb-1" data-testid="new-center">+ {t("New", "جديد")}</button></div>
              <SearchSelect<number> value={centerId} onChange={(v) => { const n = v === "" ? "" : Number(v); setCenterId(n); if (customer && n !== "" && customer.parent_id !== n && customer.id !== n) setPartyId(""); }} className={`${inputCls} flex items-center justify-between gap-2 text-start`} testId="center-select"
                emptyLabel={t("— none —", "— بدون —")} options={centers.map((c) => ({ value: c.id, label: c.name }))} />
            </div>
            <div>
              <label className={labelCls}>{t("Branch", "الفرع")} *</label>
              <SearchSelect<number> value={branchId ?? ""} onChange={(v) => v !== "" && changeBranch(Number(v))} className={`${inputCls} flex items-center justify-between gap-2 text-start`} testId="branch" options={(branches || []).map((b) => ({ value: b.id, label: b.name }))} />
            </div>
            <div>
              <label className={labelCls}>{t("Warehouse", "المستودع")} * <span className={kbd}>F6</span></label>
              <SearchSelect<number> ref={whRef} value={warehouseId} onChange={(v) => changeWarehouse(v === "" ? "" : Number(v))} className={`${inputCls} flex items-center justify-between gap-2 text-start`} testId="warehouse" emptyLabel={!warehouses.length ? (whMissing ? t("Warehouses not installed", "المستودعات غير مُركَّبة") : t("No active warehouse in this branch", "لا يوجد مستودع نشط في هذا الفرع")) : undefined} options={warehouses.map((w) => ({ value: w.id, label: w.name, hint: w.code || undefined }))} />
            </div>
            <div><label className={labelCls}>{t("Due date", "تاريخ الاستحقاق")}</label><DatePicker className={inputCls} value={dueDate} disabled={!isCredit} onChange={(e) => { setDueDate(e.target.value); setDueTouched(true); }} data-testid="due-date" /></div>
            <div><label className={labelCls}>{t("Credit period (days)", "مدة الائتمان (يوم)")}</label><input className={inputCls} disabled dir="ltr" value={isCredit ? (customer ? String(creditDays) : "—") : "—"} /></div>
            <div>
              <label className={labelCls}>{payMode === "card" ? t("Bank / terminal", "البنك/الشبكة") : t("Treasury / bank", "الخزنة/البنك")} {saleType !== "credit" ? "*" : ""}</label>
              <SearchSelect<number> value={treasuryId} onChange={(v) => setTreasuryId(v === "" ? "" : Number(v))} disabled={saleType === "credit"} className={`${inputCls} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— choose —", "— اختر —")} testId="treasury"
                options={payOptions.map((o) => ({ value: o.id, label: o.name }))} />
              {payUnbacked && <div className="mt-1 text-[11px] text-amber-300" data-testid="pay-unbacked">{t("Not registered as a treasury for this branch — save it in Branch Settings → Accounting link.", "غير مسجَّل كخزنة لهذا الفرع — احفظه من إعدادات الفرع ← الربط المحاسبي.")}</div>}
            </div>
            {!warehouses.length && !whMissing && <div className="md:col-span-6 text-xs text-amber-300" data-testid="wh-link-hint">{t("No warehouse is linked to this branch. Open Company & Branch Settings → Warehouses and link one to this branch.", "لا يوجد مستودع مرتبط بهذا الفرع. افتح «إعدادات الشركة والفروع» ← «المخازن» واربط مستودعًا بهذا الفرع.")}</div>}
            <div><label className={labelCls}>{t("Salesperson", "مندوب المبيعات")}</label>
              <SearchSelect<string> value={salesperson} onChange={(v) => setSalesperson(v === "" ? "" : String(v))} className={`${inputCls} flex items-center justify-between gap-2 text-start`} testId="salesperson" emptyLabel={t("— none —", "— بدون —")}
                options={repOptions(reps, branchId ?? null, salesperson)} action={org ? { label: t("+ New salesperson", "+ مندوب جديد"), onClick: () => setShowNewRep(true) } : undefined} /></div>
            {org && customer && <EndCustomerPicker orgId={org.id} partyId={customer.id} value={endCustomerId} onChange={(id) => { setEndCustomerId(id); setEndVehicleId(""); }} disabled={!navigator.onLine} inputCls={inputCls} labelCls={labelCls} />}
            {org && customer && endCustomerId !== "" && <EndVehiclePicker orgId={org.id} endCustomerId={endCustomerId} value={endVehicleId} onChange={setEndVehicleId} disabled={!navigator.onLine} inputCls={inputCls} labelCls={labelCls} />}
            <div><label className={labelCls}>{t("Customer reference", "مرجع العميل")}</label><input className={inputCls} dir="ltr" value={customerRef} onChange={(e) => setCustomerRef(e.target.value)} /></div>
            <div className="flex items-end"><label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} data-testid="tax-inclusive" />{t("Prices include VAT", "الأسعار شاملة الضريبة")}</label></div>
            {customer && (
              <div className="md:col-span-3 xl:col-span-6 text-sm rounded-lg bg-slate-800/60 border border-slate-700 px-3 py-2 flex flex-wrap gap-x-6 gap-y-1" data-testid="cust-info">
                <span><b>{customer.name}</b></span>
                <span>{t("Credit days", "مدة الائتمان")}: <b dir="ltr">{creditDays}</b></span>
                {parseLimit(customer.credit_limit) != null && (() => { const c = checkLimit(customer.credit_limit, balance, isCredit ? Math.max(0, totals.total - (Number(paidValue) || 0)) : 0); return <span data-testid="cust-limit">{t("Credit limit", "حد الائتمان")}: <b dir="ltr" className={c.status === "exceeded" ? "text-red-300" : c.status === "near" ? "text-amber-300" : "text-emerald-300"}>{fmt(c.limit)} · {c.status === "exceeded" ? t(`over by ${fmt(c.over)}`, `تجاوز بمقدار ${fmt(c.over)}`) : t(`${fmt(c.remaining)} left`, `المتبقي ${fmt(c.remaining)}`)}</b></span>; })()}
                <span>{t("Balance", "الرصيد")}: <b dir="ltr" className={balance != null && balance > 0 ? "text-amber-300" : "text-emerald-300"}>{balance == null ? "…" : `${fmt(Math.abs(balance))} ${currency} ${balance > 0 ? t("(owed to us)", "(مدين)") : balance < 0 ? t("(credit)", "(دائن)") : ""}`}</b></span>
                {!receivableAcc && <span className="text-amber-300" data-testid="auto-acc-note">{t("No ledger account yet — one is created and linked automatically when you post", "لا حساب ذمة بعد — يُنشأ ويُربط تلقائيًا عند الترحيل")}</span>}
              </div>
            )}
          </div>

          {/* الأصناف — مساحة كبيرة للاختيار */}
          <div className={`${cardCls} p-4 space-y-3`}>
            <VehicleFilterBar vf={vf} selectClass={`${inputCls} flex items-center justify-between gap-2 text-start`} />
            <div className="relative">
              <Search size={18} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
              <ScanLine size={18} className="absolute top-1/2 -translate-y-1/2 end-3 text-slate-500" />
              <input ref={searchRef} className={`${inputCls} ps-10 pe-10 py-3 text-base`} data-testid="prod-search" placeholder={t("F1 · Search by code, name (Arabic/English) or barcode…", "F1 · ابحث بالكود أو الاسم (عربي/إنجليزي) أو الباركود…")}
                value={prodQ} onFocus={() => setProdOpen(true)} onChange={(e) => { setProdQ(e.target.value); setProdOpen(true); }} onKeyDown={(e) => void onSearchKey(e)} />
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-end gap-3">
              {canCost && <CostMarginMenu marginOn={marginOn} showMargin={showMargin} setShowMargin={setShowMargin} cols={cols} setCols={setCols} canSetMargin={canSetMargin} hasLines={lines.length > 0} onBulk={(pct) => setLines((cur) => applyMarginToLines(cur, pct, taxRate, taxInclusive))} />}
              <button type="button" onClick={() => setShowNewProd(true)} className="text-[11px] text-blue-400 hover:text-blue-300 font-bold" data-testid="new-product">+ {t("New item", "صنف جديد")}</button>
            </div>
            {showNewRep && org && <QuickRepDialog orgId={org.id} branchId={branchId ?? null} onClose={() => setShowNewRep(false)} onCreated={(name) => { setSalesperson(name); void fetchReps(org.id).then((r) => setReps(r.rows)); }} />}
            {showNewCenter && org && <NewCenterDialog orgId={org.id} branchId={branchId} accounts={accounts} parties={parties} inputCls={inputCls} labelCls={labelCls} onClose={() => setShowNewCenter(false)} onCreated={(c) => { setParties((prev) => [...prev.filter((x) => x.id !== c.id), c]); setCenterId(c.id); void appendToCachedList(initKey(ownedShopId), "pps", c); }} />}
            {showNewParty && org && <PartyQuickEditor open onClose={() => setShowNewParty(false)} orgId={org.id} branchId={branchId} type="customer" accounts={accounts} onSaved={onPartyCreated} />}
            {showNewProd && org && branchId != null && <QuickProductDialog orgId={org.id} shopId={branchId} warehouseId={warehouseId === "" ? null : warehouseId} onClose={() => setShowNewProd(false)} onCreated={onProductCreated} />}

            {!online && (
              <div data-testid="snap-info" role="status" className={`rounded-xl px-3 py-1.5 text-[11px] font-bold border ${snapInfo ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-red-500/40 bg-red-500/10 text-red-300"}`}>
                {snapInfo
                  ? t(`Offline — searching the local copy: ${snapInfo.count} items (saved ${new Date(snapInfo.at).toLocaleString("en-GB")}).`, `غير متصل — البحث في النسخة المحلية: ${snapInfo.count} صنف (حُفظت ${new Date(snapInfo.at).toLocaleString("en-GB")}).`)
                  : t("Offline and no local copy of this branch's items yet. Open this page once while online, wait a few seconds, then retry.", "غير متصل ولا توجد نسخة محلية لأصناف هذا الفرع. افتح هذه الصفحة مرة واحدة بإنترنت وانتظر ثوانٍ ثم أعد المحاولة.")}
              </div>
            )}

            {showPicker && (
              <div className="rounded-xl border border-blue-500/40 bg-slate-950/60 overflow-hidden" data-testid="prod-list">
                <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-slate-400 bg-slate-800/60">
                  <span>{prodBusy ? t("Searching…", "جارٍ البحث…") : t(`${prodRes.length} result(s) · ${wh?.name ?? ""}`, `${prodRes.length} نتيجة · ${wh?.name ?? ""}`)}</span>
                  <span><span className={kbd}>↑↓</span> {t("move", "تنقل")} · <span className={kbd}>Enter</span> {t("add", "إضافة")} · <span className={kbd}>Esc</span> {t("close", "إغلاق")}</span>
                </div>
                <div className="max-h-[46vh] overflow-auto" ref={listRef}>
                  {!prodBusy && !prodRes.length && <div className="px-4 py-6 text-center text-sm text-slate-500">{t("No matching products in this warehouse", "لا أصناف مطابقة في هذا المستودع")}</div>}
                  {prodRes.map((p, i) => {
                    const out = p.quantity <= 0;
                    return (
                      <button type="button" key={p.id} disabled={out} onClick={() => addProduct(p)} onMouseEnter={() => setHi(i)} data-testid="prod-item" data-hi={hi === i ? "1" : undefined} aria-selected={hi === i}
                        className={`w-full text-start px-4 py-1.5 text-sm border-t border-slate-800 first:border-t-0 disabled:opacity-40 grid grid-cols-[11rem_1fr] gap-4 items-center ${hi === i ? "bg-blue-600/25" : "hover:bg-slate-800"}`}>
                        <span className="text-xs text-slate-400 truncate" dir="ltr">{p.product_code ?? "—"}</span>
                        <span className="font-semibold truncate">{p.product_name}</span>
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const cur = prodRes[hi];
                  if (!cur) return null;
                  const sp = API.sellPrice(cur); const out = cur.quantity <= 0;
                  const mp = sp.price > 0 ? r2(((sp.price - cur.cost) / sp.price) * 100) : null;
                  return (
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 text-sm bg-slate-800/70 border-t border-slate-700" data-testid="prod-detail">
                      <span className="text-slate-400 truncate max-w-[40%]">{cur.product_name}</span>
                      <span className={`font-bold ${out ? "text-red-400" : cur.quantity <= 2 ? "text-amber-300" : "text-emerald-400"}`} data-testid="pd-stock">{out ? t("Out of stock", "نفد") : `${t("Stock", "المتاح")}: ${cur.quantity}`}</span>
                      <span className="font-bold text-slate-100" dir="ltr" data-testid="pd-price">{t("Price", "السعر")}: {fmt(sp.price)} {currency}{sp.fromCost ? ` (${t("cost", "تكلفة")})` : ""}</span>
                      {marginOn && <span className={mp != null && mp < 0 ? "text-red-400" : "text-sky-300"} dir="ltr" data-testid="pd-margin">{t("Margin", "الهامش")}: {mp == null ? "—" : `${mp}%`}</span>}
                      {(cur.brand || cur.unit) && <span className="text-slate-500 text-xs">{[cur.brand, cur.unit].filter(Boolean).join(" · ")}</span>}
                      {org && (out || cur.quantity <= 2) && <div className="basis-full"><OtherBranchStockHint orgId={org.id} branchId={branchId} code={cur.product_code} /></div>}
                      {out && <div className="basis-full"><SubstituteHint branchId={branchId} code={cur.product_code} /></div>}
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-sm min-w-[860px]" data-testid="lines-table">
                <thead className="bg-slate-800/70 text-slate-300 text-xs">
                  <tr>
                    <th className="p-2 w-10">#</th><th className="p-2 text-start">{t("Code", "الكود")}</th><th className="p-2 text-start">{t("Item", "اسم الصنف")}</th><th className="p-2">{t("Unit", "الوحدة")}</th>
                    <th className="p-2 w-24">{t("Qty", "الكمية")}</th><th className="p-2 w-28">{t("Unit price", "سعر الوحدة")}</th><th className="p-2 w-24">{t("Disc. %", "الخصم %")}</th>
                    <th className="p-2 w-24">{t("VAT", "الضريبة")}</th><th className="p-2 w-28">{t("Total", "الإجمالي")}</th>
                    {marginOn && cols.cost && <th className="p-2 w-24 text-sky-300">{t("Cost", "التكلفة")}</th>}
                    {marginOn && cols.profit && <th className="p-2 w-24 text-sky-300">{t("Profit", "الربح")}</th>}
                    {marginOn && cols.margin && <th className="p-2 w-24 text-sky-300">{t("Margin %", "الهامش %")}</th>}
                    <th className="p-2 w-20" />
                  </tr>
                </thead>
                <tbody>
                  {totals.lines.map((l, i) => {
                    const err = issueOf(l.key); const m = margin.lines[i];
                    return (
                      <tr key={l.key} className={`border-t border-slate-800 ${err ? "bg-red-500/5" : ""}`} data-testid="line-row">
                        <td className="p-2 text-center text-slate-500">{i + 1}</td>
                        <td className="p-2" dir="ltr">{l.code ?? "—"}</td>
                        <td className="p-2"><div className="font-semibold">{l.name}</div><div className="text-[11px] text-slate-500">{t("Stock", "المتاح")}: {l.stock}{canCost && l.unitPrice < l.cost ? <span className="text-amber-400"> · {t("below cost", "أقل من التكلفة")}</span> : null}</div>{err && <div className="text-[11px] text-red-400" data-testid="line-error">{err}</div>}</td>
                        <td className="p-2 text-center text-slate-400">{l.unit ?? "—"}</td>
                        <td className="p-2"><input type="number" min={1} step={1} dir="ltr" data-cell="qty" data-row={l.key} onKeyDown={(e) => onCellKey(e, i, "qty")} className={`${inputCls} text-center`} data-testid="qty" value={Number.isFinite(l.qty) ? l.qty : ""} onChange={(e) => patchLine(l.key, { qty: e.target.value === "" ? NaN : Number(e.target.value) })} /></td>
                        <td className="p-2"><input type="number" min={0} step="0.01" dir="ltr" data-cell="price" data-row={l.key} onKeyDown={(e) => onCellKey(e, i, "price")} className={`${inputCls} text-center`} data-testid="price" value={Number.isFinite(l.unitPrice) ? l.unitPrice : ""} onChange={(e) => patchLine(l.key, { unitPrice: e.target.value === "" ? NaN : Number(e.target.value) })} /></td>
                        <td className="p-2"><input type="number" min={0} max={100} step="0.01" dir="ltr" data-cell="disc" data-row={l.key} onKeyDown={(e) => onCellKey(e, i, "disc")} className={`${inputCls} text-center`} data-testid="disc" value={Number.isFinite(l.discountPct) ? l.discountPct : ""} onChange={(e) => patchLine(l.key, { discountPct: e.target.value === "" ? NaN : Number(e.target.value) })} /></td>
                        <td className="p-2 text-center" dir="ltr">{fmt(l.vat)}</td>
                        <td className="p-2 text-center font-bold" dir="ltr" data-testid="line-total">{fmt(l.total)}</td>
                        {marginOn && cols.cost && <td className="p-2 text-center text-xs text-slate-300" dir="ltr" data-testid="line-cost">{fmt(l.cost)}</td>}
                        {marginOn && cols.profit && <td className="p-2 text-center" dir="ltr">{canSetMargin && l.cost > 0 ? (
                          <input type="number" step="0.01" dir="ltr" data-testid="line-margin" title={t("Type the profit amount; the unit price is set to cost + profit (before VAT)", "اكتب مبلغ الربح فيُحدَّد سعر الوحدة = التكلفة + الربح (قبل الضريبة)")} className={`${inputCls} text-center ${m.profit < 0 ? "!text-red-400" : ""}`}
                            value={mDraft?.key === l.key && mDraft.f === "p" ? mDraft.v : m.profit}
                            onFocus={() => setMDraft({ key: l.key, f: "p", v: String(m.profit) })}
                            onBlur={() => setMDraft(null)}
                            onChange={(e) => { const v = e.target.value; setMDraft({ key: l.key, f: "p", v }); if (v === "" || v === "-") return; const np = priceFromProfit(l.cost, l.qty, Number(v), l.discountPct, taxRate, taxInclusive); if (np != null) patchLine(l.key, { unitPrice: np }); }} />
                        ) : <span className={`text-xs font-semibold ${m.profit < 0 ? "text-red-400" : "text-sky-300"}`} data-testid="line-margin">{fmt(m.profit)}</span>}</td>}
                        {marginOn && cols.margin && <td className="p-2 text-center" dir="ltr">{canSetMargin ? (
                          <input type="number" step="0.1" max={99.9} dir="ltr" data-testid="line-margin-input" title={t("Type a margin % to set the unit price", "اكتب نسبة هامش لتحديد سعر الوحدة")} className={`${inputCls} text-center ${m.pct != null && m.pct < 0 ? "!text-red-400" : ""}`}
                            value={mDraft?.key === l.key && mDraft.f === "m" ? mDraft.v : (m.pct ?? "")}
                            onFocus={() => setMDraft({ key: l.key, f: "m", v: m.pct == null ? "" : String(m.pct) })}
                            onBlur={() => setMDraft(null)}
                            onChange={(e) => { const v = e.target.value; setMDraft({ key: l.key, f: "m", v }); if (v === "" || v === "-") return; const np = priceFromMargin(l.cost, Number(v), l.discountPct, taxRate, taxInclusive); if (np != null) patchLine(l.key, { unitPrice: np }); }} />
                        ) : <span className={`text-xs ${m.pct != null && m.pct < 0 ? "text-red-400" : "text-sky-300"}`}>{m.pct == null ? "—" : `${m.pct}%`}</span>}</td>}
                        <td className="p-2 text-center whitespace-nowrap"><LineMenu options={menuOptions} onPick={(tab) => setInsight({ key: l.key, tab })} /><button className="text-red-400 hover:text-red-300 p-1.5" onClick={() => removeLine(l.key)} aria-label={t("Remove", "حذف")} data-testid="remove-line"><Trash2 size={16} /></button></td>
                      </tr>
                    );
                  })}
                  {!lines.length && <tr><td colSpan={10 + (marginOn ? visibleColCount(cols) : 0)} className="p-8 text-center text-slate-500">{t("Press F1 and search to add items.", "اضغط F1 وابحث لإضافة الأصناف.")}</td></tr>}
                </tbody>
              </table>
            </div>
            {showReceipt && org && <QuickReceiptDialog orgId={org.id} orgName={org.name} shopId={ownedShopId ?? null} branches={(branches || []).map((b) => ({ id: Number(b.id), name: b.name }))} partyId={partyId === "" ? null : partyId} onClose={() => setShowReceipt(false)} onSaved={() => { /* بقاء في الفاتورة */ }} />}
            {insight && org && (() => {
              const idx = totals.lines.findIndex((x) => x.key === insight.key); const l = totals.lines[idx]; if (!l) return null;
              const tab = insightTabs.includes(insight.tab) ? insight.tab : insightTabs[0]; if (!tab) return null;
              return <LineInsightsDrawer tab={tab} tabs={insightTabs} onTab={(x) => setInsight({ key: insight.key, tab: x })} onClose={closeInsight} line={l} margin={margin.lines[idx] ?? null} orgId={org.id} branchId={branchId}
                partyId={partyId === "" ? null : partyId} partyName={(id) => (id == null ? "" : parties.find((p) => p.id === id)?.name ?? `#${id}`)} onUsePrice={(price) => patchLine(l.key, { unitPrice: price })} onAddByCode={addByCode} />;
            })()}
          </div>

          {/* هامش الربح (F4) */}
          {marginOn && (
            <div className={`${cardCls} p-4 border-sky-500/40`} data-testid="margin-panel">
              <h3 className="font-bold mb-3 flex items-center gap-2"><TrendingUp size={16} className="text-sky-300" />{t("Profit margin", "هامش الربح")} <span className={kbd}>F4</span></h3>
              <div className="grid gap-3 sm:grid-cols-4 text-sm">
                <div className="rounded-lg bg-slate-800/60 p-3"><div className="text-xs text-slate-400">{t("Sales (before VAT)", "المبيعات (قبل الضريبة)")}</div><b dir="ltr" data-testid="m-sales">{fmt(margin.sales)}</b></div>
                <div className="rounded-lg bg-slate-800/60 p-3"><div className="text-xs text-slate-400">{t("Cost of items", "تكلفة الأصناف")}</div><b dir="ltr" data-testid="m-cost">{fmt(margin.cost)}</b></div>
                <div className="rounded-lg bg-slate-800/60 p-3"><div className="text-xs text-slate-400">{t("Invoice profit", "ربح الفاتورة")}</div><b dir="ltr" className={margin.profit < 0 ? "text-red-400" : "text-emerald-300"} data-testid="m-profit">{fmt(margin.profit)}</b></div>
                <div className="rounded-lg bg-slate-800/60 p-3"><div className="text-xs text-slate-400">{t("Invoice margin %", "هامش الفاتورة %")}</div><b dir="ltr" className={margin.profit < 0 ? "text-red-400" : "text-emerald-300"} data-testid="m-pct">{margin.pct == null ? "—" : `${margin.pct}%`}</b></div>
              </div>
              <p className="text-[11px] text-slate-500 mt-2">{t("Cost = current weighted-average cost of each item (products.price); stock account: ", "التكلفة = متوسط التكلفة المرجّح الحالي لكل صنف؛ حساب المخزون: ")}{accName(wh?.inventory_account_id ?? null)}{". "}{t(" Margin = (sales after discount − cost) ÷ sales, before VAT. Internal view — do not print.", "الهامش = (المبيعات بعد الخصم − التكلفة) ÷ المبيعات، قبل الضريبة. عرض داخلي — لا يُطبع.")}</p>
            </div>
          )}

          {/* الملخص والتحصيل والملاحظات */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className={`${cardCls} p-4`}>
              <h3 className="font-bold mb-3">{t("Notes", "ملاحظات")}</h3>
              <textarea className={`${inputCls} h-24`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("Invoice notes…", "ملاحظات على الفاتورة…")} />
              <details className="mt-3 text-sm" open={revAcc == null || (totals.tax > 0 && taxAcc == null)}>
                <summary className="cursor-pointer text-slate-400">{t("Accounting accounts (from account mapping)", "الحسابات المحاسبية (من جدول الربط)")}</summary>
                <div className="mt-2 space-y-1 text-xs" data-testid="acc-map">
                  <div className={revAcc == null ? "text-red-300" : "text-slate-300"}>{t("Sales revenue", "إيراد المبيعات")}: <b>{accName(revAcc)}</b></div>
                  <div className={totals.tax > 0 && taxAcc == null ? "text-red-300" : "text-slate-300"}>{t("Output VAT", "ضريبة المخرجات")}: <b>{accName(taxAcc)}</b></div>
                  <div className={wh?.inventory_account_id == null ? "text-amber-300" : "text-slate-300"} data-testid="inv-acc">{t("Warehouse inventory account", "حساب مخزون المستودع")}: <b>{accName(wh?.inventory_account_id ?? null)}</b></div>
                  <div className="text-slate-300">{t("Receivable", "الذمم")}: <b>{isCredit ? accName(receivableAcc) : "—"}</b></div>
                  <div className="text-slate-300">{t("Payment account", "حساب الدفع")}: <b>{saleType === "credit" ? "—" : accName(payOpt?.id ?? null)}</b></div>
                </div>
              </details>
            </div>

            <div className={`${cardCls} p-4`}>
              <h3 className="font-bold mb-3 flex items-center gap-2"><Wallet size={16} className="text-blue-400" />{t("Collection", "التحصيل")}</h3>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>{t("Paid amount", "المبلغ المدفوع")}</label>
                  <input type="number" min={0} step="0.01" dir="ltr" className={inputCls} data-testid="paid" disabled={saleType !== "partial_credit"} value={saleType === "cash" ? fmt(totals.total).replace(/,/g, "") : saleType === "credit" ? "0" : paidNow} onChange={(e) => setPaidNow(e.target.value)} /></div>
                <div><label className={labelCls}>{t("Remaining", "المتبقي")}</label>
                  <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-bold text-sm" dir="ltr" data-testid="remaining">{fmt(remaining)} {currency}</div></div>
              </div>
              {saleType === "partial_credit" && (Number(paidNow) >= totals.total && totals.total > 0) && <div className="text-xs text-red-400 mt-2">{t("Partial payment must be less than the total.", "الدفعة الجزئية يجب أن تكون أقل من الإجمالي.")}</div>}
            </div>

            <div className={`${cardCls} p-4 text-sm`} data-testid="totals">
              <div className="flex justify-between py-1.5 border-b border-slate-800"><span className="text-slate-400">{t("Items total (before VAT)", "إجمالي الأصناف (قبل الضريبة)")}</span><b dir="ltr" data-testid="t-subtotal">{fmt(totals.subtotal)}</b></div>
              <div className="flex justify-between py-1.5 border-b border-slate-800"><span className="text-slate-400">{t("Total discount", "إجمالي الخصم")}</span><b dir="ltr" className="text-red-300" data-testid="t-discount">({fmt(totals.discount)})</b></div>
              <div className="flex justify-between py-1.5 border-b border-slate-800"><span className="text-slate-400">{t(`VAT (${taxRate}%)`, `ضريبة القيمة المضافة (${taxRate}%)`)}</span><b dir="ltr" data-testid="t-vat">{fmt(totals.tax)}</b></div>
              <div className="flex justify-between mt-2 px-3 py-3 rounded-xl bg-blue-600/20 border border-blue-500/40 text-base"><b>{t("Invoice total", "إجمالي الفاتورة")}</b><b dir="ltr" data-testid="t-total">{fmt(totals.total)} {currency}</b></div>
            </div>
          </div>

          {/* شريط الإجراءات */}
          <div className="flex flex-wrap items-center justify-between gap-3 sticky bottom-0 bg-slate-950/90 backdrop-blur py-3 border-t border-slate-800">
            <div className="flex flex-wrap gap-2">
              <button className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm flex items-center gap-2" onClick={() => void previewDraft()} disabled={!lines.length} data-testid="preview"><Printer size={15} />{t("Print preview", "معاينة الطباعة")} <span className={kbd}>F9</span></button>
              <button className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm flex items-center gap-2" onClick={() => void saveDraftClick()} data-testid="save-draft"><Save size={15} />{t("Save draft", "حفظ كمسودة")} <span className={kbd}>F8</span></button>
              {canCost && <button className={`px-4 py-2 rounded-lg border text-sm flex items-center gap-2 ${marginOn ? "bg-sky-600/20 border-sky-500 text-sky-200" : "bg-slate-800 border-slate-700"}`} onClick={() => setShowMargin((v) => !v)} data-testid="margin-toggle"><TrendingUp size={15} />{t("Profit margin", "هامش الربح")} <span className={kbd}>F4</span></button>}
            </div>
            <div className="flex gap-2">
              <button className="px-4 py-2 rounded-lg border border-red-500/40 text-red-300 text-sm flex items-center gap-2" onClick={() => void cancelInvoice()} data-testid="cancel"><X size={15} />{t("Cancel", "إلغاء")}</button>
              <button className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-bold flex items-center gap-2" onClick={() => void post()} disabled={!canPost} data-testid="post"><Check size={16} />{saving ? t("Posting…", "جارٍ الترحيل…") : t("Post invoice", "ترحيل الفاتورة")} <span className={kbd}>F10</span></button>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {drafts.length > 0 && (
            <div className={`${cardCls} p-4`}>
              <h3 className="font-bold mb-2">{t("Saved drafts", "المسودات المحفوظة")}</h3>
              <div className="space-y-1">
                {drafts.map((d) => (
                  <div key={d.id} className="flex items-center justify-between text-sm border-t border-slate-800 pt-1" data-testid="draft-row">
                    <span>{d.title || `#${d.id}`} <span className="text-xs text-slate-500" dir="ltr">{d.updated_at.slice(0, 16).replace("T", " ")}</span></span>
                    <span className="flex gap-3"><button className="text-blue-400" onClick={() => openDraft(d)}>{t("Open", "فتح")}</button><button className="text-red-400" onClick={async () => { await API.deleteDraft(org.id, d.id); void refreshDrafts(); }}>{t("Delete", "حذف")}</button></span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {draftsMissing && <div className="text-xs text-amber-300">{t("Drafts table is not installed.", "جدول المسودات غير مُركَّب.")}</div>}
          <div className={`${cardCls} p-4`}>
            <div className="flex flex-wrap gap-3 items-end mb-3">
              <div><label className={labelCls}>{t("From", "من")}</label><DatePicker className={inputCls} value={hFrom} onChange={(e) => setHFrom(e.target.value)} /></div>
              <div><label className={labelCls}>{t("To", "إلى")}</label><DatePicker className={inputCls} value={hTo} onChange={(e) => setHTo(e.target.value)} /></div>
              <div className="grow"><label className={labelCls}>{t("Search", "بحث")}</label><input className={inputCls} placeholder={t("Invoice no. or customer", "رقم الفاتورة أو العميل")} value={hQ} onChange={(e) => setHQ(e.target.value)} /></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[760px]" data-testid="history-table">
                <thead className="text-xs text-slate-400 bg-slate-800/60"><tr>
                  <th className="p-2 text-start">{t("No.", "الرقم")}</th><th className="p-2 text-start">{t("Date", "التاريخ")}</th><th className="p-2 text-start">{t("Customer", "العميل")}</th><th className="p-2">{t("Payment", "الدفع")}</th>
                  <th className="p-2">{t("Total", "الإجمالي")}</th><th className="p-2">{t("Paid", "المدفوع")}</th><th className="p-2">{t("Remaining", "المتبقي")}</th>{canDelivery && <th className="p-2">{t("Delivery", "التسليم")}</th>}<th className="p-2" /></tr></thead>
                <tbody>
                  {hLoading && <tr><td colSpan={9} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
                  {!hLoading && shownHistory.map((i) => (
                    <tr key={i.id} className="border-t border-slate-800 cursor-pointer hover:bg-white/[0.03]" onClick={() => void printInvoice(i)} title={t("Click to open the invoice for printing", "اضغط لفتح الفاتورة للطباعة")} data-testid="history-row">
                      <td className="p-2" dir="ltr">{invoiceLabelLong(Number(i.invoice_no), Number(i.invoice_year), loadPrintPrefs(browserStore(), i.branch_id ?? null).invPrefix)}</td><td className="p-2" dir="ltr">{i.date}</td><td className="p-2">{i.customer_name || t("Cash customer", "عميل نقدي")}</td>
                      <td className="p-2 text-center">{payLabel(i.payment_type)}</td><td className="p-2 text-center" dir="ltr">{fmt(i.total)}</td><td className="p-2 text-center" dir="ltr">{fmt(i.paid_amount)}</td>
                      <td className="p-2 text-center" dir="ltr">{fmt(r2(i.total - i.paid_amount))}</td>
                      {canDelivery && <td className="p-2 text-center">{(() => { const st = delState.get(Number(i.id)); if (!st) return "—"; const L = STATE_LABEL[st]; return <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${L.tone}`} data-testid="delivery-chip">{t(L.en, L.ar)}</span>; })()}</td>}
                      <td className="p-2 text-center whitespace-nowrap">{canDelivery && (delState.get(Number(i.id)) === "partial" || delState.get(Number(i.id)) === "full") && <button className="text-sky-400 me-2" title={t("Delivery notes (open / reprint)", "مذكرات التسليم (فتح / إعادة طباعة)")} aria-label={t("Delivery notes", "مذكرات التسليم")} data-testid="open-delivery" onClick={(e) => { e.stopPropagation(); openDeliveryNotes(Number(i.id)); }}><ClipboardList size={15} /></button>}{canNewDelivery && delState.get(Number(i.id)) !== "full" && delState.get(Number(i.id)) !== "na" && <button className="text-emerald-400 me-2" title={t("Create delivery note", "إنشاء مذكرة تسليم")} aria-label={t("Create delivery note", "إنشاء مذكرة تسليم")} data-testid="new-delivery" onClick={(e) => { e.stopPropagation(); newDelivery(Number(i.id)); }}><Truck size={15} /></button>}<button className="text-blue-400 me-2" onClick={(e) => { e.stopPropagation(); void printInvoice(i); }}><Printer size={15} /></button>{org && <ActivityButton compact orgId={org.id} docType="sales_invoice" docId={Number(i.id)} title={invoiceLabelLong(Number(i.invoice_no), Number(i.invoice_year), loadPrintPrefs(browserStore(), i.branch_id ?? null).invPrefix)} className="text-slate-300 me-2 align-middle" />}<ShareButton compact testId="share-invoice" doc={org ? { orgId: org.id, type: "sales_invoice", id: Number(i.id) } : undefined} className="text-emerald-400 align-middle" info={{ kind: "invoice", docNo: invoiceLabelLong(Number(i.invoice_no), Number(i.invoice_year), loadPrintPrefs(browserStore(), i.branch_id ?? null).invPrefix), party: i.customer_name || t("Customer", "العميل"), orgName: org?.name ?? "", total: Number(i.total) || 0, currency, date: i.date, dueDate: (i as { due_date?: string | null }).due_date ?? null }} phone={parties.find((x) => x.id === i.party_id)?.phone ?? null} email={null} run={() => printInvoice(i)} /></td>
                    </tr>
                  ))}
                  {!hLoading && !shownHistory.length && <tr><td colSpan={9} className="p-6 text-center text-slate-500">{t("No invoices in this period.", "لا فواتير في هذه الفترة.")}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <div className="text-[11px] text-slate-600">{user?.email ? user.email : ""}{" · "}{branchName(branchId)}</div>
    </div>
  );
}
