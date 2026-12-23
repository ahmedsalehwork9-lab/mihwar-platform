import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import OtherBranchStockHint from "../sales/OtherBranchStockHint";
import SubstituteHint from "../sales/SubstituteHint";
import { fetchRules } from "../sales/discounts/discountApi";
import { suggestDiscount, type Rule as DiscRule } from "../sales/discounts/discountEngine";
import { Search, Barcode, Trash2, Plus, Minus, ShoppingCart, X, Printer, Wallet, Clock, RotateCcw, LayoutGrid, List, PauseCircle, User, Store, Tag, Percent, PlayCircle, Power, Banknote, AlertTriangle } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useOrgConfig } from "../../context/OrgConfigContext";
import { useLang } from "../../context/LanguageContext";
import * as DB from "../lib/accountingDb";
import { creditCheck, creditMessage, fetchMyCreditLimit, friendlyCreditError } from "../lib/creditLimit";
import { friendlyBranchAccountError } from "../lib/branchAccountGuard";
import { supabase } from "../lib/supabase";
import { ensureZatcaQr, type ZatcaQrState } from "../lib/zatcaClient";
import { cashBankOptions } from "../lib/cashAccounts";
import { channelAssigned, limitToChannel } from "../lib/channelTreasury";
import { fetchAccountMap } from "../sales/salesInvoiceApi";
import { posRevenueAccountId } from "../lib/branchAccounts";
import type { MapRow } from "../sales/salesInvoiceApi";
const PosReturnsDialog = lazy(() => import("./AccountingPage").then((m) => ({ default: m.PosReturnsDialog })));
import { checkIssue, issueMessage } from "../print/issueReadiness";
import { buildReceiptHTML, sellerFrom, type ReceiptItem } from "./pos/receiptHtml";
import type { IssueSnapshot } from "../sales/issueSnapshot";
import type { GLAccount, GLParty, GLTreasury, POSProduct, SalesItem, ShopInfo } from "../lib/accountingDb";
import SearchSelect, { type SearchSelectHandle } from "../../components/ui/SearchSelect";
import { smartMatch } from "../lib/smartSearch";
import { saveCache, loadCache, cacheKey } from "../../lib/offline/cache";
import { isNetworkError, newOpId, listOps, syncQueue } from "../../lib/offline/queue";
import { posInitKey, queuePosInvoice } from "./pos/offlinePos";
import { deductPosLocal, posTotal, estimateShiftSummary, belongsToShift, isLocalShift, type PosRpcPayload, type PosTender } from "./pos/offlinePosLogic";
import { ShiftsReport } from "./pos/ShiftsReport";
import { queueShiftExpense, queuedExpensesTotal, postShiftExpenseRpc, type ShiftExpenseRpcPayload } from "./pos/offlineShiftExpense";
import { parkLocally, dropLocalParked, loadLocalParked, unparkLater, serverParkedKey, type LocalParked } from "./pos/offlineParked";
import PartyQuickEditor from "../lib/PartyQuickEditor";
import QuickProductDialog, { type NewProduct } from "../../components/QuickProductDialog";
import { appendToCachedList } from "../lib/offlineEntities";
import { queueOpenShift, queueCloseShift, shiftSummaryKey, type LocalShift } from "./pos/offlineShift";
import { notify } from '../../components/Toaster';

const today = () => new Date().toISOString().slice(0, 10);
const fmt = (n: number) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

type PosInit = { org: { id: number; name: string }; prods: POSProduct[]; accs: GLAccount[]; treas: GLTreasury[]; pps: GLParty[]; sh: ShopInfo | null; cm: MapRow[] };
type CartLine = { product: POSProduct; qty: number; disc: number };
const PAGE = 60;

export default function POSPage() {
  const { ownedShopId, branches, user, can } = (useAuth() as any) ?? {};
  // تقرير الإغلاقات للإدارة فقط: يتطلب صلاحية صفحة «الحسابات» (الكاشير لا يملكها)
  const canClosings: boolean = typeof can === "function" ? !!can("accounting", "export") : false;
  const { cfg } = useOrgConfig();
  const { t, isRTL } = useLang();
  const taxRate = Number(cfg?.default_tax_rate ?? 15); // نسبة الضريبة حسب إعداد الشركة (14 مصر / 15 سعودية …)
  const dir = isRTL ? "rtl" : "ltr";
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [products, setProducts] = useState<POSProduct[]>([]);
  const [accounts, setAccounts] = useState<GLAccount[]>([]);
  const [treasuries, setTreasuries] = useState<GLTreasury[]>([]);
  const [parties, setParties] = useState<GLParty[]>([]);
  const [showNewParty, setShowNewParty] = useState(false); const [showNewProd, setShowNewProd] = useState(false);
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [offlineMode, setOfflineMode] = useState(false);   // التهيئة جاءت من النسخة المحلية (بلا إنترنت)
  const [cacheAt, setCacheAt] = useState<number | null>(null);
  const [offNotice, setOffNotice] = useState("");

  const [rawSearch, setRawSearch] = useState("");
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState<string>("");
  const [view, setView] = useState<"grid" | "table">("grid");
  const [visible, setVisible] = useState(PAGE);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("0");
  const [discRules, setDiscRules] = useState<DiscRule[]>([]);   // قواعد خصم فعّالة (اقتراح فقط؛ غياب الجدول = لا قواعد)
  const [payType, setPayType] = useState<"cash" | "card" | "credit" | "split">("cash");
  const [splCash, setSplCash] = useState("");
  const [splCard, setSplCard] = useState("");
  const [splCredit, setSplCredit] = useState("");
  const [custId, setCustId] = useState<number | "">("");
  const [revAcc, setRevAcc] = useState<number | "">("");
  const [vatAcc, setVatAcc] = useState<number | "">("");
  const [cashTreas, setCashTreas] = useState<number | "">("");
  const [cardTreas, setCardTreas] = useState<number | "">("");
  const [chanMap, setChanMap] = useState<MapRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [postErr, setPostErr] = useState<string>("");              // رسالة التحقق قبل الترحيل (بدل alert)
  const [showToday, setShowToday] = useState(false);
  const [todayList, setTodayList] = useState<DB.GLSalesInvoice[]>([]);
  type QueuedInv = { key: string; offlineNo: string; payload: PosRpcPayload; failed: boolean; error?: string };
  const [todayQueued, setTodayQueued] = useState<QueuedInv[]>([]);
  const [todayCached, setTodayCached] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [held, setHeld] = useState<DB.GLParked[]>([]);
  const [showHeld, setShowHeld] = useState(false);

  // رصيد العميل المحسوب من دفتر ذمته (قراءة فقط)
  const [custBalance, setCustBalance] = useState<number | null>(null);

  // الورديات
  const [shift, setShift] = useState<LocalShift | null>(null);
  const [shiftModal, setShiftModal] = useState<null | "open" | "expense" | "close">(null);
  const expKey = useRef<string>(newOpId());
  const [retOpen, setRetOpen] = useState(false);
  const [openCash, setOpenCash] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expReason, setExpReason] = useState("");
  const [expAcc, setExpAcc] = useState<number | "">("");
  const [closeCash, setCloseCash] = useState("");
  const [summary, setSummary] = useState<DB.ShiftSummary | null>(null);

  const rcptTenders = useRef<{ method: string; amount: number }[] | null>(null);   // تفصيل الدفع لإيصال آخر فاتورة
  const rpcMissing = useRef(false);   // دالة post_pos_invoice غير مُركَّبة → المسار القديم
  const searchRef = useRef<HTMLInputElement>(null);
  const custRef = useRef<SearchSelectHandle>(null);
  const discRef = useRef<HTMLInputElement>(null);

  const branchName = useMemo(() => (branches || []).find((b: any) => b.id === ownedShopId)?.name || t("Branch", "الفرع"), [branches, ownedShopId, t]);

  // تسمية ثنائية اللغة لأنواع الدفع (للواجهة فقط — الطباعة تستخدم DB.PAYTYPE_LABEL)
  const payLabel = (pt: string) => pt === "cash" ? t("Cash", "نقدي") : pt === "card" ? t("Card", "شبكة") : pt === "credit" ? t("Credit", "آجل") : t("Split", "تقسيم");

  // debounce للبحث (الباركود يعمل فورًا عبر Enter بلا انتظار)
  useEffect(() => { const t2 = setTimeout(() => setSearch(rawSearch), 140); return () => clearTimeout(t2); }, [rawSearch]);
  useEffect(() => { setVisible(PAGE); }, [search, brand]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const apply = (b: PosInit) => {
        setOrg(b.org); setProducts(b.prods); setAccounts(b.accs); setTreasuries(b.treas); setParties(b.pps); setShop(b.sh); setChanMap(b.cm);
        const cb0 = cashBankOptions(b.accs, b.treas.filter((tr) => tr.branch_id == null || tr.branch_id === Number(ownedShopId)), "all", { branchOnly: !!ownedShopId });
        const cb = [...limitToChannel(cb0, "cash", channelAssigned(b.cm, Number(ownedShopId), "pos_cash")), ...limitToChannel(cb0, "bank", channelAssigned(b.cm, Number(ownedShopId), "pos_bank"))];
        const revId = posRevenueAccountId(b.accs, b.cm, Number(ownedShopId));
        const vat = b.accs.find((a) => a.type === "liability" && !a.is_group && /ضريبة|مخرجات|vat|tax/i.test(a.name));
        setRevAcc(revId ?? ""); setVatAcc(vat?.id ?? "");
        setCashTreas(cb.find((o) => o.kind === "cash")?.id ?? ""); setCardTreas(cb.find((o) => o.kind === "bank")?.id ?? "");
      };
      if (!ownedShopId) { setOrg(null); setProducts([]); setAccounts([]); setTreasuries([]); setParties([]); setLoading(false); return; }
      try {
        if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("Failed to fetch");
        const o = await DB.getOrgForBranch(ownedShopId ?? null);
        if (!alive) return;
        if (!o) { setOrg(null); setProducts([]); setAccounts([]); setTreasuries([]); setParties([]); setLoading(false); return; }
        const [prods, accs, treas, pps, sh] = await Promise.all([
          DB.fetchProducts(Number(ownedShopId)),
          DB.fetchAccounts(o.id),
          DB.fetchTreasuries(o.id),
          DB.fetchParties(o.id, "customer"),
          DB.fetchShopInfo(Number(ownedShopId), o.id),
        ]);
        const cm = (await fetchAccountMap(o.id)).rows;
        if (!alive) return;
        const bundle: PosInit = { org: o, prods, accs, treas, pps, sh, cm };
        apply(bundle); setOfflineMode(false);
        saveCache(posInitKey(Number(ownedShopId)), bundle).catch(() => {});
      } catch (e) {
        const cached = await loadCache<PosInit>(posInitKey(Number(ownedShopId)));
        if (!alive) return;
        if (cached && (isNetworkError(e) || navigator.onLine === false)) { apply(cached.data); setOfflineMode(true); setCacheAt(cached.savedAt); }
        else { console.error("POS init", e); setOrg(null); }
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [ownedShopId]);

  useEffect(() => {
    if (!(org && ownedShopId)) { setShift(null); return; }
    const k = posInitKey(Number(ownedShopId)) + ":shift";
    const offlineNow = offlineMode || (typeof navigator !== "undefined" && navigator.onLine === false);
    let alive = true;
    (async () => {
      const cached = (await loadCache<LocalShift | null>(k))?.data ?? null;
      if (offlineNow) { if (alive) setShift(cached); return; }
      // وردية فُتحت بلا إنترنت: ارفعها أولًا ثم اقرأ الوردية الحقيقية
      if (cached?.local_key) { try { await syncQueue(); } catch { /* يبقى في الطابور */ } }
      try {
        const sh = await DB.fetchOpenShift(org.id, Number(ownedShopId));
        if (!alive) return;
        if (!sh && cached?.local_key && (await listOps()).some((o) => o.id === cached.local_key)) { setShift(cached); return; } // لم تُرفع بعد
        setShift(sh); saveCache(k, sh ?? null).catch(() => {});
        if (sh) DB.shiftSummary(org.id, sh).then((sm) => saveCache(shiftSummaryKey(sh.id), sm)).catch(() => {});
      } catch { if (alive) setShift(cached); }
    })();
    return () => { alive = false; };
  }, [org, ownedShopId, offlineMode]);

  // رصيد العميل عند اختياره (صافي حركة حساب الذمة من القيود المرحّلة)
  useEffect(() => {
    let alive = true;
    const party = custId === "" ? undefined : parties.find((x) => x.id === Number(custId));
    const accId = party ? (party.account_id ?? (party.parent_id ? parties.find((x) => x.id === party.parent_id)?.account_id ?? null : null)) : null;
    if (!org || custId === "" || !accId) { setCustBalance(null); return; }
    setCustBalance(null);
    DB.fetchAccountNet(org.id, accId).then((n) => { if (alive) setCustBalance(Number(n) || 0); }).catch(() => { if (alive) setCustBalance(null); });
    return () => { alive = false; };
  }, [custId, org, parties]);

  const expenseAccounts = useMemo(() => accounts.filter((a) => a.type === "expense" && !a.is_group), [accounts]);

  const reloadProducts = useCallback(async () => { if (ownedShopId) setProducts(await DB.fetchProducts(Number(ownedShopId))); }, [ownedShopId]);
  const loadToday = useCallback(async () => {
    if (!org) return;
    const shopN = ownedShopId ? Number(ownedShopId) : null;
    const k = cacheKey("pos-today", shopN, today());
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("Failed to fetch");
      const list = await DB.fetchSalesInvoices(org.id, today(), today(), shopN);
      setTodayList(list); setTodayCached(false); saveCache(k, list).catch(() => {});
    } catch {
      const c = await loadCache<DB.GLSalesInvoice[]>(k);
      setTodayList(c?.data ?? []); setTodayCached(true);
    }
    // فواتير محفوظة بلا إنترنت ولم تُرفع بعد (أو فشلت وتحتاج مراجعة)
    try {
      const ops = (await listOps()).filter((o) => o.type === "pos_invoice");
      setTodayQueued(ops.map((o) => { const b = o.payload as { payload: PosRpcPayload; offlineNo: string }; return { key: o.id, offlineNo: b.offlineNo, payload: b.payload, failed: o.status === "failed", error: o.error }; })
        .filter((q) => q.payload.branch_id === shopN && q.payload.date === today()));
    } catch { setTodayQueued([]); }
  }, [org, ownedShopId]);

  const brandList = useMemo(() => { const s = new Set<string>(); products.forEach((p) => { if (p.brand) s.add(p.brand); }); return [...s].sort(); }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (brand && p.brand !== brand) return false;
      if (!q) return true;
      return smartMatch(q, p.product_name, p.product_code, p.barcode, p.brand);
    });
  }, [products, search, brand]);
  const shown = useMemo(() => filtered.slice(0, visible), [filtered, visible]);

  const stockInCart = (id: number) => cart.find((l) => l.product.id === id)?.qty ?? 0;
  const addToCart = (p: POSProduct) => {
    setCart((c) => {
      const i = c.findIndex((l) => l.product.id === p.id);
      if (i >= 0) {
        if (c[i].qty >= p.quantity) return c;               // لا تتجاوز المتاح
        const n = [...c]; n[i] = { ...n[i], qty: n[i].qty + 1 }; return n;
      }
      if (p.quantity <= 0) return c;
      return [...c, { product: p, qty: 1, disc: 0 }];
    });
  };
  const setQty = (id: number, qty: number) => setCart((c) => c.map((l) => (l.product.id === id ? { ...l, qty: Math.min(Math.max(1, qty), l.product.quantity || 1) } : l)));
  const setLineDisc = (id: number, d: number) => setCart((c) => c.map((l) => (l.product.id === id ? { ...l, disc: Math.max(0, d) } : l)));
  const removeLine = (id: number) => setCart((c) => c.filter((l) => l.product.id !== id));
  const clearCart = () => { setCart([]); setDiscount("0"); setCustId(""); setPayType("cash"); setSplCash(""); setSplCard(""); setSplCredit(""); setPostErr(""); };

  // تعليق الفاتورة (محفوظ في قاعدة البيانات — يبقى بعد إغلاق المتصفّح)
  const loadParked = useCallback(async () => {
    if (!org) return;
    const bid = ownedShopId ? Number(ownedShopId) : null;
    const local = await loadLocalParked(org.id, bid);
    if (!navigator.onLine) { const c = await loadCache<DB.GLParked[]>(serverParkedKey(org.id, bid)); setHeld([...local, ...(c?.data ?? [])]); return; }
    const srv = await DB.fetchParked(org.id, bid);
    void saveCache(serverParkedKey(org.id, bid), srv);
    setHeld([...local.filter((x) => !srv.some((s) => s.data?.opKey && s.data.opKey === x.opKey)), ...srv]);
  }, [org, ownedShopId]);
  useEffect(() => { loadParked(); }, [loadParked]);
  const holdCart = async () => {
    if (!org || !cart.length) return;
    const custName = custId === "" ? "" : parties.find((p) => p.id === Number(custId))?.name || "";
    const data: DB.ParkedData = { items: cart.map((l) => ({ productId: l.product.id, qty: l.qty, disc: l.disc })), discount, custId, payType: payType === "split" ? "cash" : payType };
    const bid = ownedShopId ? Number(ownedShopId) : null;
    const label = custName || t(`${cart.length} items`, `${cart.length} صنف`);
    const holdLocal = async () => { await parkLocally(org.id, bid, { cashier: user?.email ?? null, label, data }); clearCart(); await loadParked(); };
    if (!navigator.onLine) { await holdLocal(); return; }
    const res = await DB.parkInvoice(org.id, { branch_id: bid, cashier: user?.email ?? null, label, data });
    if (!res.ok) { if (isNetworkError(res.error)) { await holdLocal(); return; } setPostErr(t("Could not hold the invoice: ", "تعذّر التعليق: ") + (res.error || "")); return; }
    clearCart(); await loadParked();
  };
  const restoreHeld = async (h: DB.GLParked) => {
    const d = h.data || ({} as DB.ParkedData);
    const lines: CartLine[] = (d.items || []).map((it) => { const p = products.find((x) => x.id === it.productId); return p ? { product: p, qty: Math.max(1, Math.min(it.qty, p.quantity || it.qty)), disc: it.disc || 0 } : null; }).filter(Boolean) as CartLine[];
    setCart(lines); setDiscount(d.discount || "0"); setCustId(d.custId ?? ""); setPayType((d.payType as any) || "cash");
    await removeHeld(h); setShowHeld(false); await loadParked();
  };
  // حذف معلّقة: محلية → إلغاء عملية رفعها؛ من الخادم → حذف فوري أونلاين أو عملية حذف في الطابور بلا إنترنت
  const removeHeld = async (h: DB.GLParked) => {
    if (!org) return; const bid = ownedShopId ? Number(ownedShopId) : null;
    if (h.id < 0) { await dropLocalParked(org.id, bid, h as LocalParked); return; }
    if (!navigator.onLine) { await unparkLater(org.id, bid, h.id); return; }
    await DB.deleteParked(h.id);
  };

  const onSearchEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    const q = rawSearch.trim().toLowerCase();
    if (!q) return;
    const hit = products.find((p) => (p.barcode || "").toLowerCase() === q || (p.product_code || "").toLowerCase() === q)
      || (filtered.length === 1 ? filtered[0] : null);
    if (hit) { addToCart(hit); setRawSearch(""); }
  };

  // الإجماليات (مع خصم الصنف وخصم الفاتورة)
  const t2 = useMemo(() => {
    const gross = cart.reduce((s, l) => s + DB.posPrice(l.product) * l.qty, 0);
    const lineDisc = cart.reduce((s, l) => s + Math.min(Math.max(l.disc, 0), DB.posPrice(l.product) * l.qty), 0);
    const invDisc = Math.min(Math.max(Number(discount) || 0, 0), Math.max(0, gross - lineDisc));
    const net = r2(gross - lineDisc - invDisc);
    const vat = r2(net * (taxRate / 100));
    return { gross: r2(gross), lineDisc: r2(lineDisc), invDisc: r2(invDisc), net, vat, total: r2(net + vat) };
  }, [cart, discount, taxRate]);

  useEffect(() => { let alive = true; if (org) void fetchRules(org.id, true).then((r) => { if (alive) setDiscRules(r.rows); }); return () => { alive = false; }; }, [org]);
  const discSug = useMemo(() => suggestDiscount(cart.map((l) => ({ code: l.product.product_code ?? "", qty: l.qty, unit: DB.posPrice(l.product), disc: l.disc })), discRules, new Date().toISOString().slice(0, 10), ownedShopId ? Number(ownedShopId) : null), [cart, discRules, ownedShopId]);

  const custAccountOf = (p: GLParty | undefined) => (!p ? null : (p.account_id ?? (p.parent_id ? parties.find((x) => x.id === p.parent_id)?.account_id ?? null : null)));
  const custParty = custId === "" ? undefined : parties.find((x) => x.id === Number(custId));
  const creditDays = Number(custParty?.credit_days ?? 0);
  const dueDate = useMemo(() => { const d = new Date(); d.setDate(d.getDate() + creditDays); return d.toISOString().slice(0, 10); }, [creditDays]);
  // الحساب التجميعي لا يظهر؛ الصندوق/البنك غير التجميعي يظهر — كل القيم أرقام حسابات في الدليل.
  const cashBank = useMemo(() => cashBankOptions(accounts, treasuries.filter((x) => x.branch_id == null || x.branch_id === Number(ownedShopId)), "all", { branchOnly: !!ownedShopId }), [accounts, treasuries, ownedShopId]);
  const cashOptions = useMemo(() => limitToChannel(cashBank, "cash", channelAssigned(chanMap, Number(ownedShopId), "pos_cash")), [cashBank, chanMap, ownedShopId]);
  const cardOptions = useMemo(() => limitToChannel(cashBank, "bank", channelAssigned(chanMap, Number(ownedShopId), "pos_bank")), [cashBank, chanMap, ownedShopId]);
  const treasAccOf = (id: number | ""): number | null => (id === "" ? null : Number(id));

  const checkout = async () => {
    if (!org || !cart.length || saving) return;
    setPostErr("");
    // ── التحقق قبل الترحيل (رسائل واضحة بدل النوافذ المنبثقة) ──
    if (revAcc === "") { setPostErr(t("Sales revenue account is not set — configure it in the chart of accounts.", "حساب إيراد المبيعات غير محدد — اضبطه من دليل الحسابات.")); return; }
    if (t2.vat > 0 && vatAcc === "") { setPostErr(t("Output VAT account is not set.", "حساب الضريبة المستحقة (المخرجات) غير محدد.")); return; }
    for (const l of cart) { const live = products.find((p) => p.id === l.product.id); if (live && l.qty > live.quantity) { setPostErr(t(`Quantity of "${l.product.product_name}" exceeds available (${live.quantity}).`, `الكمية المطلوبة من «${l.product.product_name}» تتجاوز المتاح (${live.quantity}).`)); return; } }
    const custAccResolved = custAccountOf(custParty);

    const items: SalesItem[] = cart.map((l) => {
      const gross = DB.posPrice(l.product) * l.qty;
      const d = Math.min(Math.max(l.disc, 0), gross);
      const netLine = r2(gross - d);
      return { product_id: l.product.id, description: l.product.product_name + (l.product.product_code ? ` (${l.product.product_code})` : ""), qty: l.qty, unit_price: l.qty ? r2(netLine / l.qty) : 0, line_total: netLine };
    });
    if (t2.invDisc > 0) items.push({ description: t("Invoice discount", "خصم على الفاتورة"), qty: 1, unit_price: -t2.invDisc, line_total: -t2.invDisc });

    // بوابة الإصدار (ZATCA م1): نوع الفاتورة من المعاملة + منع الإصدار عند نقص البيانات الإلزامية (يشمل الأوفلاين)
    {
      const bAddr = custParty ? ((custParty.address ?? "").trim() || [custParty.street_name, custParty.building_number, custParty.district, custParty.city].filter((x) => (x ?? "").toString().trim()).join("، ")) : "";
      const chk = checkIssue({ channel: "pos", seller: { name: shop?.legal_name || shop?.shop_name || org.name, taxNumber: shop?.tax_number ?? null, country: shop?.country ?? null, address: shop?.address ?? null }, buyer: custParty ? { name: custParty.name, taxNumber: custParty.tax_number, address: bAddr } : null, lines: items, total: t2.total });
      if (chk.type === "standard" && (shop?.country ?? "").toUpperCase() === "SA") { setPostErr(isRTL ? "العميل لديه رقم ضريبي: هذه فاتورة ضريبية قياسية (B2B) ولا تُصدر من الكاشير المبسّط. أصدرها من «فاتورة مبيعات» أو أزل العميل لبيع مبسّط." : "This customer has a VAT number: a standard (B2B) tax invoice cannot be issued from the simplified cashier. Use Sales Invoice, or remove the customer for a simplified sale."); return; }
      if (chk.errors.length) { setPostErr(issueMessage(chk, isRTL)); return; }
    }

    const finish = async (res: { ok: boolean; error?: string; invoiceNo?: number; warning?: string; invoiceId?: number }) => {
      if (!res.ok) { setSaving(false); setPostErr(t("Could not issue the invoice: ", "تعذّر إصدار الفاتورة: ") + (res.error || "")); return; }
      // الجرد المستمر: الخصم من المخزون وقيد التكلفة يتمان في الخادم (apply_sale_inventory)؛ وإن تعذّرا يظهر تحذير صريح.
      setSaving(false); setPostErr(res.warning ? t("Invoice issued, but stock/cost was NOT recorded: ", "صدرت الفاتورة لكن لم يُسجَّل المخزون/التكلفة: ") + res.warning : "");
      // وقت الإصدار ولقطة البائع كما خُزّنا في الخادم (فتطابق إعادة الطباعة الأصل ويطابقهما الـQR)
      let stored: { at: string; snap: IssueSnapshot | null } | null = null;
      if (res.invoiceId) { try { const { data: row } = await supabase.from("gl_sales_invoices").select("issued_at, created_at, issue_snapshot").eq("id", res.invoiceId).maybeSingle(); const r0 = row as { issued_at?: string | null; created_at?: string | null; issue_snapshot?: IssueSnapshot | null } | null; if (r0 && (r0.issued_at || r0.created_at)) stored = { at: (r0.issued_at || r0.created_at) as string, snap: r0.issue_snapshot ?? null }; } catch { stored = null; } }
      const zq = res.invoiceId ? await ensureZatcaQr(Number(ownedShopId), res.invoiceId) : ({ state: "off" } as ZatcaQrState);
      if (zq.state === "failed") setPostErr(t("Invoice issued, but the e-invoice QR (ZATCA) failed: ", "صدرت الفاتورة لكن تعذّر إصدار QR الفاتورة الإلكترونية: ") + zq.error);
      printReceipt(res.invoiceNo || 0, items, stored, zq);
      clearCart(); await reloadProducts(); if (showToday) await loadToday();
    };

    // ── بلا إنترنت: حفظ في الطابور ثم الرفع تلقائيًا عند عودة الاتصال ──
    const viaQueue = (typeof navigator !== "undefined" && navigator.onLine === false) || isLocalShift(shift);
    if (viaQueue || !rpcMissing.current) {
      const tenders: PosTender[] = [];
      const grand = posTotal(items, taxRate);
      if (payType === "split") {
        const nC = Number(splCash) || 0, nK = Number(splCard) || 0, nR = Number(splCredit) || 0;
        if (nC > 0 && !treasAccOf(cashTreas)) { setPostErr(t("Cash drawer is not set for this branch.", "خزنة النقد غير محددة لهذا الفرع.")); return; }
        if (nK > 0 && !treasAccOf(cardTreas)) { setPostErr(t("Card/bank account is not set.", "حساب الشبكة/البنك غير محدد.")); return; }
        if (nR > 0 && !custAccResolved) { setPostErr(t("Select a customer with a receivable account for the credit part (F3).", "اختر عميلًا بحساب ذمة للجزء الآجل (F3).")); return; }
        if (Math.abs(r2(nC + nK + nR) - grand) > 0.05) { setPostErr(t(`Payments total ${fmt(r2(nC + nK + nR))} does not equal the invoice total ${fmt(grand)}.`, `مجموع المدفوعات ${fmt(r2(nC + nK + nR))} لا يساوي الإجمالي ${fmt(grand)}.`)); return; }
        if (nC > 0) tenders.push({ method: "cash", account_id: treasAccOf(cashTreas) as number, amount: nC });
        if (nK > 0) tenders.push({ method: "card", account_id: treasAccOf(cardTreas) as number, amount: nK });
        if (nR > 0) tenders.push({ method: "credit", account_id: custAccResolved as number, party_id: custId === "" ? null : Number(custId), amount: nR });
      } else if (payType === "cash") {
        if (!treasAccOf(cashTreas)) { setPostErr(t("Cash drawer is not set for this branch.", "خزنة النقد غير محددة لهذا الفرع.")); return; }
        tenders.push({ method: "cash", account_id: treasAccOf(cashTreas) as number, amount: grand });
      } else if (payType === "card") {
        if (!treasAccOf(cardTreas)) { setPostErr(t("Card/bank account is not set.", "حساب الشبكة/البنك غير محدد.")); return; }
        tenders.push({ method: "card", account_id: treasAccOf(cardTreas) as number, amount: grand });
      } else {
        if (!custAccResolved) { setPostErr(t("Select a customer linked to a receivable account for credit sale.", "اختر عميلًا مرتبطًا بحساب ذمة للبيع الآجل.")); return; }
        { const cc = creditCheck(grand, await fetchMyCreditLimit(org.id)); if (!cc.ok) { setPostErr(creditMessage(cc, isRTL)); return; } }   // سقف الآجل لموظف الفرع
        tenders.push({ method: "credit", account_id: custAccResolved, party_id: custId === "" ? null : Number(custId), amount: grand });
      }
      const payload: PosRpcPayload = {
        idempotency_key: newOpId(), branch_id: Number(ownedShopId), date: today(),
        party_id: custId === "" ? null : Number(custId), customer_name: custParty?.name ?? null,
        revenue_account_id: Number(revAcc), tax_account_id: vatAcc === "" ? null : Number(vatAcc),
        tax_rate: taxRate, shift_id: shift && shift.id > 0 ? shift.id : null, shift_local_key: shift && shift.id < 0 ? (shift.local_key ?? null) : null, items, tenders, expected_total: grand, offline: true,
      };
      setSaving(true);
      rcptTenders.current = tenders;
      // أونلاين: ترحيل ذرّي واحد في الخادم (فاتورة + دفعات + مخزون + تكلفة + قيد الوردية)
      if (!viaQueue) {
        const { data, error } = await supabase.rpc("post_pos_invoice", { p_org: org.id, p: { ...payload, offline: false } });
        if (!error) {
          setSaving(false);
          const r = (data ?? {}) as { invoice_no?: number; id?: number };
          await finish({ ok: true, invoiceNo: r.invoice_no, invoiceId: r.id });
          if (shift && shift.id > 0) DB.shiftSummary(org.id, shift).then((sm) => saveCache(shiftSummaryKey(shift.id), sm)).catch(() => {});
          return;
        }
        if ((error as { code?: string }).code === "PGRST202") { rpcMissing.current = true; setSaving(false); void checkout(); return; }
        if (!isNetworkError(error.message)) { setSaving(false); setPostErr(friendlyCreditError(error.message, isRTL) ?? friendlyBranchAccountError(error.message, isRTL) ?? (t("Could not issue the invoice: ", "تعذّر إصدار الفاتورة: ") + error.message)); return; }
        // انقطع الاتصال أثناء الإرسال: نفس المفتاح يُحفظ في الطابور فلا تتكرر الفاتورة
      }
      try {
        const { offlineNo } = await queuePosInvoice(org.id, payload);
        const nextProducts = deductPosLocal(products, items);
        setProducts(nextProducts);
        saveCache(posInitKey(Number(ownedShopId)), { org, prods: nextProducts, accs: accounts, treas: treasuries, pps: parties, sh: shop, cm: chanMap } as PosInit).catch(() => {});
        printHTML(receiptHTML("provisional", String(offlineNo), new Date().toISOString(), null, items, t2.net, t2.vat, t2.total, payText(payType, tenders)));
        setOffNotice(t(`Saved offline as ${offlineNo} — it will post automatically when the connection returns.`, `حُفظت بلا إنترنت برقم ${offlineNo} — ستُرحَّل تلقائيًا عند عودة الاتصال.`));
        clearCart();
        if (typeof navigator !== "undefined" && navigator.onLine) syncQueue().catch(() => {});
      } catch (e) {
        setPostErr(t("Could not save offline: ", "تعذّر الحفظ بلا إنترنت: ") + (e instanceof Error ? e.message : String(e)));
      }
      setSaving(false);
      return;
    }

    // ── تقسيم الدفع ──
    if (payType === "split") {
      const cashAcc = treasAccOf(cashTreas), cardAcc = treasAccOf(cardTreas);
      const nC = Number(splCash) || 0, nK = Number(splCard) || 0, nR = Number(splCredit) || 0;
      if (nC > 0 && !cashAcc) { setPostErr(t("Cash drawer is not set for this branch.", "خزنة النقد غير محددة لهذا الفرع.")); return; }
      if (nK > 0 && !cardAcc) { setPostErr(t("Card/bank account is not set.", "حساب الشبكة/البنك غير محدد.")); return; }
      if (nR > 0 && !custAccResolved) { setPostErr(t("Select a customer with a receivable account for the credit part (F3).", "اختر عميلًا بحساب ذمة للجزء الآجل (F3).")); return; }
      if (Math.abs(r2(nC + nK + nR) - t2.total) > 0.05) { setPostErr(t(`Payments total ${fmt(r2(nC + nK + nR))} does not equal the invoice total ${fmt(t2.total)}.`, `مجموع المدفوعات ${fmt(r2(nC + nK + nR))} لا يساوي الإجمالي ${fmt(t2.total)}.`)); return; }
      const tenders: DB.SalesTender[] = [];
      rcptTenders.current = tenders;
      if (nC > 0) tenders.push({ method: "cash", account_id: cashAcc as number, amount: nC });
      if (nK > 0) tenders.push({ method: "card", account_id: cardAcc as number, amount: nK });
      if (nR > 0) tenders.push({ method: "credit", account_id: custAccResolved as number, party_id: custId === "" ? null : Number(custId), amount: nR });
      setSaving(true);
      await finish(await DB.createSalesInvoiceMulti(org.id, {
        branch_id: ownedShopId ? Number(ownedShopId) : null, date: today(),
        party_id: custId === "" ? null : Number(custId), customer_name: custParty?.name ?? null,
        revenue_account_id: Number(revAcc), tax_account_id: vatAcc === "" ? null : Number(vatAcc),
        tax_rate: taxRate, tax_inclusive: false, items, notes: null, shift_id: shift?.id ?? null, source: "pos",
      }, tenders));
      return;
    }

    // ── دفع مفرد ──
    let collectAcc: number | null = null; let custAcc: number | null = null;
    if (payType === "cash") { collectAcc = treasAccOf(cashTreas); if (!collectAcc) { setPostErr(t("Cash drawer is not set for this branch.", "خزنة النقد غير محددة لهذا الفرع.")); return; } }
    if (payType === "card") { collectAcc = treasAccOf(cardTreas); if (!collectAcc) { setPostErr(t("Card/bank account is not set — create a bank treasury in «Treasuries & Banks».", "حساب الشبكة/البنك غير محدد — أنشئ خزنة بنك في «الخزن والبنوك».")); return; } }
    if (payType === "credit") { custAcc = custAccResolved; if (!custAcc) { setPostErr(t("Select a customer linked to a receivable account for credit sale.", "اختر عميلًا مرتبطًا بحساب ذمة للبيع الآجل.")); return; } }
    setSaving(true);
    await finish(await DB.createSalesInvoice(org.id, {
      branch_id: ownedShopId ? Number(ownedShopId) : null, date: today(),
      party_id: custId === "" ? null : Number(custId), customer_name: custParty?.name ?? null,
      payment_type: payType, treasury_account_id: collectAcc,
      customer_account_id: custAcc, revenue_account_id: Number(revAcc), tax_account_id: vatAcc === "" ? null : Number(vatAcc),
      tax_rate: taxRate, tax_inclusive: false, items, paid_amount: payType === "credit" ? 0 : t2.total, notes: null, shift_id: shift?.id ?? null, source: "pos",
    }));
  };

  // ── إجراءات الوردية ──
  const doOpenShift = async () => {
    if (!org) return;
    const args = { branch_id: ownedShopId ? Number(ownedShopId) : null, cashier: user?.email ?? null, opening_cash: Number(openCash) || 0 };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (shift) { notify(t("A shift is already open.", "توجد وردية مفتوحة بالفعل.")); return; }
      const ls = await queueOpenShift(org.id, args);
      setShift(ls); saveCache(posInitKey(Number(ownedShopId)) + ":shift", ls).catch(() => {});
      setShiftModal(null); setOpenCash(""); setOffNotice(t("Shift opened offline — it will be created on the server when the connection returns.", "فُتحت الوردية بلا إنترنت — ستُنشأ في الخادم عند عودة الاتصال."));
      return;
    }
    const res = await DB.openShift(org.id, args);
    if (!res.ok) { notify.error(res.error || ""); return; }
    setShift(res.shift ?? null); saveCache(posInitKey(Number(ownedShopId)) + ":shift", res.shift ?? null).catch(() => {}); setShiftModal(null); setOpenCash("");
  };
  const doExpense = async () => {
    if (!org || !shift) return;
    const cashAcc = treasAccOf(cashTreas);
    if (!cashAcc) { notify(t("Cash account is not set for this branch.", "حساب الصندوق غير محدد لهذا الفرع.")); return; }
    if (expAcc === "") { notify(t("Select the expense account.", "اختر حساب المصروف.")); return; }
    const amount = Math.round((Number(expAmount) || 0) * 100) / 100;
    if (amount <= 0) { notify(t("Enter a valid amount.", "أدخل مبلغًا صحيحًا.")); return; }
    const payload: ShiftExpenseRpcPayload = {
      idempotency_key: expKey.current, shift_id: shift.id > 0 ? shift.id : null, shift_local_key: shift.id > 0 ? null : (shift as LocalShift).local_key ?? null,
      branch_id: ownedShopId ? Number(ownedShopId) : null, date: today(), amount, reason: expReason || null, expense_account_id: Number(expAcc), cash_account_id: cashAcc,
    };
    const queueIt = async (): Promise<{ ok: boolean; error?: string; queued?: boolean }> => { try { await queueShiftExpense(org.id, payload); return { ok: true, queued: true }; } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; } };
    let res: { ok: boolean; error?: string; queued?: boolean };
    if (!navigator.onLine || isLocalShift(shift)) res = await queueIt();
    else {
      const r = await postShiftExpenseRpc(org.id, payload);
      if (r.ok) res = { ok: true };
      else if (r.missing) res = await DB.addShiftExpense(org.id, { shift_id: shift.id, branch_id: payload.branch_id, date: payload.date, amount, reason: payload.reason, expense_account_id: payload.expense_account_id, cash_account_id: cashAcc });
      else if (isNetworkError(r.error)) res = await queueIt();
      else res = { ok: false, error: r.error };
    }
    if (!res.ok) { notify.error(res.error || ""); return; }
    expKey.current = newOpId();
    if (res.queued) { notify(t("Saved offline — will post when internet returns.", "حُفظ المصروف بدون إنترنت — سيُرحَّل تلقائيًا عند عودة الاتصال.")); setShiftModal(null); setExpAmount(""); setExpReason(""); return; }
    notify(t("Expense recorded and deducted from the drawer.", "تم تسجيل المصروف وخصمه من الصندوق.")); setShiftModal(null); setExpAmount(""); setExpReason("");
  };
  const [summaryEst, setSummaryEst] = useState(false);   // الملخص تقديري (بلا إنترنت)
  const offlineSummary = async (sh: LocalShift): Promise<DB.ShiftSummary> => {
    const base = sh.id > 0 ? (await loadCache<DB.ShiftSummary>(shiftSummaryKey(sh.id)))?.data ?? null : null;
    const queued = (await listOps()).filter((o) => o.type === "pos_invoice").map((o) => (o.payload as { payload: PosRpcPayload }).payload).filter((p) => belongsToShift(p, sh));
    return estimateShiftSummary(base, sh.opening_cash, queued, await queuedExpensesTotal(sh));
  };
  const openClose = async () => {
    if (!org || !shift) return;
    const off = (typeof navigator !== "undefined" && navigator.onLine === false) || isLocalShift(shift);
    if (off) { setSummary(await offlineSummary(shift)); setSummaryEst(true); }
    else { try { setSummary(await DB.shiftSummary(org.id, shift)); setSummaryEst(false); } catch { setSummary(await offlineSummary(shift)); setSummaryEst(true); } }
    setCloseCash(""); setShiftModal("close");
  };
  const doClose = async () => {
    if (!org || !shift || !summary) return;
    const actual = Number(closeCash) || 0;
    if (summaryEst) {
      // بلا إنترنت (أو وردية محلية): تُسجَّل العملية ويحسب الخادم المتوقّع الدقيق عند الرفع
      await queueCloseShift(org.id, shift, actual, summary.expected);
      printZ(shift, summary, actual, true);
      saveCache(posInitKey(Number(ownedShopId)) + ":shift", null).catch(() => {});
      setShift(null); setShiftModal(null); setSummary(null);
      setOffNotice(t("Shift close saved — exact expected cash is calculated when it syncs.", "حُفظ إغلاق الوردية — يُحسب النقد المتوقّع الدقيق عند الرفع."));
      if (typeof navigator !== "undefined" && navigator.onLine) syncQueue().catch(() => {});
      return;
    }
    const res = await DB.closeShift(org.id, shift.id, actual, summary.expected);
    if (!res.ok) { notify.error(res.error || ""); return; }
    printZ(shift, summary, actual);
    saveCache(posInitKey(Number(ownedShopId)) + ":shift", null).catch(() => {});
    setShift(null); setShiftModal(null); setSummary(null);
  };
  const printZ = (sh: DB.GLShift, sm: DB.ShiftSummary, actual: number, estimated = false) => {
    const diff = r2(actual - sm.expected);
    const A = isRTL ? "right" : "left", E = isRTL ? "left" : "right", loc = isRTL ? "ar-SA" : "en-GB";
    const line = (k: string, v: string, b = false) => `<tr><td style="text-align:${A};padding:3px 6px;${b ? "font-weight:800" : ""}">${k}</td><td style="text-align:${E};padding:3px 6px;direction:ltr;${b ? "font-weight:800" : ""}">${v}</td></tr>`;
    const html = `<html dir="${dir}"><head><meta charset="UTF-8"><title>${t("Shift report", "تقرير وردية")}</title></head><body style="font-family:'Segoe UI',Tahoma,sans-serif;width:300px;margin:0 auto;color:#111">
      <h3 style="text-align:center;margin:6px 0 2px">${shop?.shop_name || org?.name || ""}</h3>
      <div style="text-align:center;font-size:12px;font-weight:700">${t("Shift close report (Z)", "تقرير إغلاق وردية (Z)")}${estimated ? t(" — estimate", " — تقديري") : ""}</div>${estimated ? '<div style="text-align:center;font-size:10px;color:#a60">أُغلقت بلا إنترنت؛ الأرقام تقديرية وتُسوّى عند الرفع</div>' : ""}
      <div style="text-align:center;font-size:11px">${branchName} · ${t("Cashier", "الكاشير")}: ${sh.cashier || "—"}</div>
      <div style="text-align:center;font-size:11px;color:#555">${t("Opened", "فتح")}: <bdi dir="ltr">${new Date(sh.opened_at).toLocaleString(loc)}</bdi><br/>${t("Closed", "إغلاق")}: <bdi dir="ltr">${new Date().toLocaleString(loc)}</bdi></div>
      <hr/><table style="width:100%;font-size:12px">
        ${line(t("Invoices", "عدد الفواتير"), String(sm.count))}
        ${line(t("Total sales", "إجمالي المبيعات"), fmt(sm.salesTotal))}
        ${line(t("Cash", "نقدي"), fmt(sm.cashCollected))}
        ${line(t("Card", "شبكة"), fmt(sm.cardCollected))}
        ${line(t("Credit", "آجل"), fmt(sm.creditTotal))}
      </table><hr/><table style="width:100%;font-size:12px">
        ${line(t("Opening balance", "رصيد افتتاحي"), fmt(sh.opening_cash))}
        ${line(t("+ Cash sales", "+ مبيعات نقدية"), fmt(sm.cashCollected))}
        ${line(t("− Cash expenses", "− مصروفات نقدية"), fmt(sm.expenses))}
        ${line(t("Expected cash", "النقد المتوقّع"), fmt(sm.expected), true)}
        ${line(t("Actual cash (counted)", "النقد الفعلي (الجرد)"), fmt(actual), true)}
        ${line(diff === 0 ? t("Balanced", "مطابق") : diff > 0 ? t("Over", "زيادة") : t("Short", "عجز"), fmt(Math.abs(diff)), true)}
      </table><hr/>
      <div style="text-align:center;font-size:11px">${t("Prepared by", "إعداد")}: ${sh.cashier || user?.email || "—"}</div>
      </body></html>`;
    printHTML(html);
  };

  // إيصال الكاشير: ضريبية مبسّطة صادرة (QR + وقت الإصدار المخزَّن) أو تذكرة مؤقتة أوفلاين (ليست فاتورة ضريبية). البناء في pos/receiptHtml.ts
  const liveSeller = () => ({ name: shop?.legal_name || shop?.shop_name || org?.name || "", taxNumber: shop?.tax_number ?? null, country: (shop?.country ?? null) as string | null, commercialRegistration: shop?.commercial_registration ?? null, address: shop?.address ?? null, logoUrl: shop?.logo_url ?? null, branchName });
  const receiptHTML = (kind: "tax" | "provisional", number: string, issuedAt: string, snap: IssueSnapshot | null, items: SalesItem[], sub: number, tax: number, tot: number, method: string, zq?: ZatcaQrState) =>
    buildReceiptHTML({ kind, number, issuedAt, seller: sellerFrom(snap, liveSeller()), items: items as ReceiptItem[], subtotal: sub, tax, total: tot, taxRate: sub > 0 ? Math.round((tax / sub) * 10000) / 100 : 0, paymentHtml: method, zatcaQr: zq?.state === "ok" ? zq.qr : null, qr: zq?.state === "failed" ? false : undefined });
  // الطباعة عبر iframe مخفي — لا تعتمد على نوافذ منبثقة (تعمل بعد الحفظ غير المتزامن)
  const printHTML = (html: string) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("style", "position:fixed;right:0;bottom:0;width:0;height:0;border:0;");
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) { try { document.body.removeChild(iframe); } catch {} return; }
    doc.open(); doc.write(html); doc.close();
    setTimeout(() => {
      try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch {}
      setTimeout(() => { try { document.body.removeChild(iframe); } catch {} }, 1500);
    }, 350);
  };
  // نص طريقة الدفع في الإيصال: عند التقسيم يُفصَّل كل مبلغ (نقدي/شبكة/آجل)
  const payText = (pt: string, tenders?: { method: string; amount: number }[] | null): string => {
    const lbl = (m: string) => (m === "cash" ? t("Cash", "نقدي") : m === "card" ? t("Card", "شبكة") : m === "credit" ? t("Credit", "آجل") : m);
    if (pt === "split" && tenders && tenders.length) return t("Split", "تقسيم") + "<br/>" + tenders.map((x) => `${lbl(x.method)}: ${fmt(x.amount)}`).join("<br/>");
    const key = pt as keyof typeof DB.PAYTYPE_LABEL;
    const en: Record<string, string> = { cash: "Cash", credit: "Credit", partial: "Partial", card: "Card", split: "Split" };
    return t(en[pt] ?? pt, DB.PAYTYPE_LABEL[key] ?? pt);
  };
  const printReceipt = (no: number, items: SalesItem[], stored: { at: string; snap: IssueSnapshot | null } | null, zq?: ZatcaQrState) => printHTML(receiptHTML("tax", String(no), stored?.at ?? new Date().toISOString(), stored?.snap ?? null, items, t2.net, t2.vat, t2.total, payText(payType, rcptTenders.current), zq));
  const reprint = async (inv: DB.GLSalesInvoice) => {
    let pays: { method: string; amount: number }[] | null = null;
    if (inv.payment_type === "split") { try { pays = await DB.fetchInvoicePayments(inv.id); } catch { pays = null; } }
    const zq = await ensureZatcaQr(inv.branch_id, inv.id);
    if (zq.state === "failed") setPostErr(t("Could not issue the e-invoice QR (ZATCA): ", "تعذّر إصدار QR الفاتورة الإلكترونية: ") + zq.error);
    printHTML(receiptHTML("tax", String(inv.invoice_no), inv.issued_at || inv.created_at || inv.date, (inv.issue_snapshot as IssueSnapshot | null | undefined) ?? null, inv.items || [], inv.subtotal, inv.tax_amount, inv.total, payText(inv.payment_type, pays), zq));
  };

  // اختصارات لوحة المفاتيح
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "F9") { e.preventDefault(); checkout(); }
      else if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === "F3") { e.preventDefault(); custRef.current?.open(); }
      else if (e.key === "F6") { e.preventDefault(); discRef.current?.focus(); discRef.current?.select(); }
      else if (e.key === "F8") { e.preventDefault(); holdCart(); }
      else if (e.key === "Escape") { if (showReport) setShowReport(false); else if (showToday) setShowToday(false); else if (showHeld) setShowHeld(false); else if (rawSearch) setRawSearch(""); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }); // eslint-disable-line

  if (!ownedShopId) return <div className="p-10 text-center text-slate-400" dir={dir}>{t("Select a branch from the top to start selling.", "اختر فرعًا من الأعلى لبدء البيع.")}</div>;

  const PayPanel = (
    <>
      <div className="inline-flex gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1 w-full">
        {(["cash", "card", "credit", "split"] as const).map((pt) => (
          <button key={pt} onClick={() => setPayType(pt)} className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] font-bold ${payType === pt ? "bg-blue-600 text-[#fff]" : "text-slate-400"}`}>{payLabel(pt)}</button>
        ))}
      </div>
      {payType === "split" && (() => {
        const nC = Number(splCash) || 0, nK = Number(splCard) || 0, nR = Number(splCredit) || 0;
        const paid = r2(nC + nK + nR); const remain = r2(t2.total - paid);
        const row = (label: string, val: string, set: (v: string) => void, hint?: string) => (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400 w-10">{label}</span>
            <input type="number" step="0.01" value={val} onChange={(e) => set(e.target.value)} placeholder="0.00" className="flex-1 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs text-center [direction:ltr] outline-none focus:border-blue-500" />
            {hint && <span className="text-[9px] text-amber-400 w-16 truncate">{hint}</span>}
          </div>
        );
        return (
          <div className="space-y-1.5 bg-slate-950 border border-slate-800 rounded-xl p-2">
            {row(t("Cash", "نقدي"), splCash, setSplCash)}
            {row(t("Card", "شبكة"), splCard, setSplCard, cardOptions.length ? "" : t("No bank account", "لا حساب بنك"))}
            {row(t("Credit", "آجل"), splCredit, setSplCredit, custId === "" ? t("Select a customer", "اختر عميلًا") : "")}
            <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-800">
              <button onClick={() => { if (remain > 0) setSplCash(String(r2((Number(splCash) || 0) + remain))); }} className="text-blue-300 font-bold">{t("Remainder as cash", "الباقي نقدي")}</button>
              <span className={remain === 0 ? "text-emerald-400 font-bold" : "text-amber-400"}>{remain === 0 ? t("✓ Complete", "✓ مكتمل") : t(`Remaining: ${fmt(remain)}`, `متبقٍّ: ${fmt(remain)}`)}</span>
            </div>
          </div>
        );
      })()}
      {payType === "cash" && (cashOptions.length > 1 ? (
        <SearchSelect<number> value={cashTreas} onChange={(v) => setCashTreas(v === "" ? "" : Number(v))} className="w-full bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-2 text-xs outline-none focus:border-blue-500 flex items-center justify-between gap-2 text-start" testId="pos-cash-treasury" options={cashOptions.map((x) => ({ value: x.id, label: x.name }))} />
      ) : cashOptions.length === 0 ? <div className="text-[11px] text-amber-400 text-center">{t("No cash drawer for this branch.", "لا يوجد صندوق نقدي لهذا الفرع.")}</div> : null)}
      {payType === "card" && (cardOptions.length ? (
        <SearchSelect<number> value={cardTreas} onChange={(v) => setCardTreas(v === "" ? "" : Number(v))} className="w-full bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-2 text-xs outline-none focus:border-blue-500 flex items-center justify-between gap-2 text-start" testId="pos-card-treasury" options={cardOptions.map((x) => ({ value: x.id, label: x.name }))} />
      ) : <div className="text-[11px] text-amber-400 text-center leading-5">{t("No bank/card account. Create a «bank» treasury in «Treasuries & Banks».", "لا يوجد حساب بنك/شبكة. أنشئ خزنة نوعها «بنك» في «الخزن والبنوك».")}</div>)}
    </>
  );

  return (
    <div dir={dir} className="flex flex-col lg:flex-row gap-3 p-3 min-h-screen">
      {/* ملف الكاتالوج 65% */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* رأس الشاشة */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2.5 mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className="flex items-center gap-1.5 text-slate-200 font-bold"><Store size={14} className="text-blue-400" /> {shop?.shop_name || org?.name} — {branchName}</span>
          <span className="text-slate-500">{t("Warehouse", "المستودع")}: {branchName}</span>
          {user?.email && <span className="flex items-center gap-1 text-slate-400"><User size={12} /> {user.email}</span>}
          <span className="flex items-center gap-1 text-slate-400"><Tag size={12} /> {t("Price list: Retail", "قائمة الأسعار: قطاعي")}</span>
          <button onClick={() => setRetOpen(true)} disabled={!org || !ownedShopId} data-testid="pos-return-btn" className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-bold hover:bg-amber-500/25 flex items-center gap-1 disabled:opacity-40"><RotateCcw size={13} /> {t("Sales return", "مرتجع مبيعات")}</button>
          {shift ? (
            <span className="flex items-center gap-2">
              <span className="flex items-center gap-1 text-emerald-300"><PlayCircle size={13} /> {t("Shift open · opening", "وردية مفتوحة · افتتاحي")} {fmt(shift.opening_cash)}</span>
              <button onClick={() => { setExpAcc(expenseAccounts[0]?.id ?? ""); setShiftModal("expense"); }} className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-bold hover:bg-slate-700 flex items-center gap-1"><Banknote size={12} /> {t("Expense", "مصروف")}</button>
              <button onClick={openClose} className="px-2 py-1 rounded-lg bg-red-500/10 text-red-300 text-[11px] font-bold hover:bg-red-500/20 flex items-center gap-1"><Power size={12} /> {t("Close shift", "إغلاق الوردية")}</button>
            </span>
          ) : (
            <button onClick={() => setShiftModal("open")} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-[#fff] text-[11px] font-bold flex items-center gap-1"><PlayCircle size={13} /> {t("Open shift", "فتح وردية")}</button>
          )}
          <div className="ms-auto w-[220px] max-w-[45vw]"><SearchSelect<number> ref={custRef} value={custId} onChange={(v) => setCustId(v === "" ? "" : Number(v))} className="w-full bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs outline-none focus:border-blue-500 flex items-center justify-between gap-2 text-start" emptyLabel={t("Walk-in / cash customer (F3)", "عميل نقدي/عابر (F3)")} testId="pos-customer"
            options={parties.map((p) => ({ value: p.id, label: p.name, hint: p.phone ?? undefined, keywords: p.tax_number ?? "" }))} /></div>
          <button type="button" onClick={() => setShowNewParty(true)} className="px-2 py-1.5 rounded-lg bg-slate-800 text-blue-300 text-[11px] font-bold hover:bg-slate-700 whitespace-nowrap" data-testid="new-customer">+ {t("Customer", "عميل")}</button>
        </div>

        {/* لوحة معلومات العميل (رصيد + مدة سداد + تاريخ استحقاق) */}
        {custId !== "" && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-300 font-bold"><User size={13} className="text-blue-400" /> {custParty?.name}</span>
            <span className="text-slate-400">{t("Balance", "الرصيد")}:
              <b className={`ms-1 font-mono [direction:ltr] ${custBalance == null ? "text-slate-500" : custBalance > 0 ? "text-amber-300" : "text-emerald-300"}`}>{custBalance == null ? "…" : fmt(custBalance)}</b>
              {custBalance != null && custBalance > 0 && <span className="text-slate-500"> ({t("due on customer", "على العميل")})</span>}
            </span>
            <span className="text-slate-400">{t("Terms", "مدة السداد")}: <b className="text-slate-200">{creditDays} {t("days", "يوم")}</b></span>
            {(payType === "credit" || payType === "split") && (
              <span className="text-slate-400">{t("Due date", "تاريخ الاستحقاق")}: <b className="text-sky-300 font-mono [direction:ltr]">{dueDate}</b></span>
            )}
          </div>
        )}

        {/* بحث + أدوات العرض */}
        <div className="flex gap-2 mb-3">
          <div className="relative flex-1">
            <Search size={16} className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input ref={searchRef} value={rawSearch} onChange={(e) => setRawSearch(e.target.value)} onKeyDown={onSearchEnter} placeholder={t("Search by name, code, brand or scan barcode… (F2)", "ابحث بالاسم أو الكود أو العلامة أو امسح الباركود… (F2)")} className="w-full bg-slate-900 border border-slate-700 rounded-xl text-white pe-10 ps-9 py-2.5 text-sm outline-none focus:border-blue-500" />
            <Barcode size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-slate-600" />
          </div>
          <button type="button" onClick={() => setShowNewProd(true)} className="px-3 py-2.5 rounded-xl bg-slate-800 text-blue-300 text-xs font-bold hover:bg-slate-700 whitespace-nowrap" data-testid="new-product">+ {t("New item", "صنف جديد")}</button>
          {showNewParty && org && <PartyQuickEditor open onClose={() => setShowNewParty(false)} orgId={org.id} branchId={Number(ownedShopId)} type="customer" accounts={accounts} onSaved={(p: GLParty) => { setParties((prev) => [...prev.filter((x) => x.id !== p.id), p]); setCustId(p.id); void appendToCachedList(posInitKey(Number(ownedShopId)), "pps", p); }} />}
          {showNewProd && org && <QuickProductDialog orgId={org.id} shopId={Number(ownedShopId)} onClose={() => setShowNewProd(false)} onCreated={(np: NewProduct) => {
            const pp: POSProduct = { id: np.id, product_code: np.product_code, product_name: np.product_name, brand: np.brand, barcode: np.barcode, price: np.cost, selling_price: np.selling_price, quantity: np.quantity, product_image_url: null };
            setProducts((prev) => [...prev.filter((x) => x.id !== pp.id), pp]); void appendToCachedList(posInitKey(Number(ownedShopId)), "prods", pp);
            setShowNewProd(false); setRawSearch(np.product_code); searchRef.current?.focus();
          }} />}
          <div className="inline-flex bg-slate-900 border border-slate-700 rounded-xl p-1">
            <button onClick={() => setView("grid")} className={`w-9 h-9 rounded-lg flex items-center justify-center ${view === "grid" ? "bg-blue-600 text-[#fff]" : "text-slate-400"}`}><LayoutGrid size={16} /></button>
            <button onClick={() => setView("table")} className={`w-9 h-9 rounded-lg flex items-center justify-center ${view === "table" ? "bg-blue-600 text-[#fff]" : "text-slate-400"}`}><List size={16} /></button>
          </div>
        </div>
        {brandList.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-2 mb-3">
            <button onClick={() => setBrand("")} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${brand === "" ? "bg-blue-600 text-[#fff]" : "bg-slate-800 text-slate-300"}`}>{t("All", "الكل")}</button>
            {brandList.map((b) => <button key={b} onClick={() => setBrand(b)} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${brand === b ? "bg-blue-600 text-[#fff]" : "bg-slate-800 text-slate-300"}`}>{b}</button>)}
          </div>
        )}

        <div className="flex-1">
          {(offlineMode || offNotice) && (
            <div data-testid="pos-offline" className="mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 px-3 py-2 text-[11px] font-bold">
              {offlineMode && <div>{t("Offline mode — products and prices come from the last saved copy", "وضع بلا إنترنت — الأصناف والأسعار من آخر نسخة محفوظة")}{cacheAt ? <> <bdi dir="ltr" className="font-mono">({new Date(cacheAt).toLocaleString("en-GB")})</bdi></> : null}. {t("Sales, shifts, cash expenses, returns and parked invoices all work offline and upload automatically when the connection returns.", "المبيعات والورديات والمصروفات النقدية والمرتجعات والفواتير المعلّقة تعمل كلها بلا إنترنت وتُرفع تلقائيًا عند عودة الاتصال.")}</div>}
              {offNotice && <div data-testid="pos-offline-notice">{offNotice}</div>}
            </div>
          )}
          {!loading && org && search.trim() !== "" && filtered.filter((p) => p.quantity <= 0).length > 0 && filtered.length <= 6 && (
            <div className="mb-2 rounded-xl border border-sky-500/30 bg-sky-500/5 p-2 space-y-1" data-testid="pos-other-branches">
              {filtered.filter((p) => p.quantity <= 0).slice(0, 3).map((p) => (
                <div key={p.id} className="text-[11px] text-slate-300"><b className="text-slate-100">{p.product_name}</b>{" — "}<OtherBranchStockHint orgId={org.id} branchId={Number(ownedShopId)} code={p.product_code} /><div className="mt-0.5"><SubstituteHint branchId={Number(ownedShopId)} code={p.product_code} /></div></div>
              ))}
            </div>
          )}
          {loading ? <div className="p-10 text-center text-slate-500">{t("Loading products…", "جارٍ تحميل المنتجات…")}</div>
          : filtered.length === 0 ? <div className="p-10 text-center text-slate-500">{products.length === 0 ? t("No products for this branch in stock.", "لا منتجات لهذا الفرع في المخزون.") : t("No matching results.", "لا نتائج مطابِقة.")}</div>
          : view === "grid" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2.5">
              {shown.map((p) => {
                const out = p.quantity <= 0; const inCart = stockInCart(p.id); const maxed = inCart >= p.quantity;
                return (
                  <button key={p.id} onClick={() => !out && !maxed && addToCart(p)} disabled={out || maxed} className={`text-start bg-slate-900 border rounded-xl overflow-hidden transition-colors ${out || maxed ? "opacity-50 cursor-not-allowed border-slate-800" : "border-slate-800 hover:border-blue-500/60 active:scale-[0.98]"}`}>
                    <div className="flex">
                      <div className="w-14 h-14 bg-slate-950 flex items-center justify-center shrink-0 overflow-hidden">
                        {p.product_image_url ? <img src={p.product_image_url} alt="" className="w-full h-full object-cover" /> : <ShoppingCart size={18} className="text-slate-700" />}
                      </div>
                      <div className="p-2 min-w-0 flex-1">
                        <div className="text-[11px] font-bold text-slate-100 line-clamp-2 leading-tight">{p.product_name}</div>
                        <div className="text-[9px] text-slate-500 truncate [direction:ltr] text-start">{p.product_code || p.barcode || ""}{p.brand ? ` · ${p.brand}` : ""}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between px-2 pb-1.5">
                      <span className="text-sm font-black text-blue-400 font-mono [direction:ltr]">{fmt(DB.posPrice(p))}</span>
                      <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${out ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"}`}>{out ? t("Out", "نفد") : t(`Avail ${p.quantity}`, `متاح ${p.quantity}`)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead><tr className="bg-slate-950 text-slate-500">{[t("Item", "الصنف"), t("Code/Brand", "الكود/العلامة"), t("Price", "السعر"), t("Available", "المتاح"), ""].map((h, i) => <th key={i} className="px-3 py-2 text-[10px] whitespace-nowrap border-b border-slate-800">{h}</th>)}</tr></thead>
                <tbody>
                  {shown.map((p) => { const out = p.quantity <= 0; const maxed = stockInCart(p.id) >= p.quantity; return (
                    <tr key={p.id} className="border-b border-slate-800/60 hover:bg-white/[0.02]">
                      <td className="px-3 py-2 text-slate-200">{p.product_name}</td>
                      <td className="px-3 py-2 text-slate-500 [direction:ltr] text-start">{p.product_code || "—"}{p.brand ? ` · ${p.brand}` : ""}</td>
                      <td className="px-3 py-2 text-center font-mono text-blue-400 [direction:ltr]">{fmt(DB.posPrice(p))}</td>
                      <td className="px-3 py-2 text-center"><span className={`text-[10px] px-1.5 py-0.5 rounded-full ${out ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"}`}>{out ? t("Out", "نفد") : p.quantity}</span></td>
                      <td className="px-3 py-2 text-center"><button onClick={() => addToCart(p)} disabled={out || maxed} className="px-3 py-1 rounded-lg bg-blue-600 text-[#fff] text-[11px] font-bold disabled:opacity-40">{t("Add", "إضافة")}</button></td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
          )}
          {!loading && filtered.length > visible && (
            <button onClick={() => setVisible((v) => v + PAGE)} className="w-full mt-3 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700">{t(`Show more (${filtered.length - visible})`, `عرض المزيد (${filtered.length - visible})`)}</button>
          )}
        </div>

        {/* شريط الاختصارات */}
        <div className="hidden lg:flex items-center gap-4 mt-3 px-2 text-[10px] text-slate-600">
          {[["F2", t("Search", "بحث")], ["F3", t("Customer", "عميل")], ["F6", t("Discount", "خصم")], ["F8", t("Hold", "تعليق")], ["F9", t("Collect", "تحصيل")], ["Esc", t("Clear", "مسح")]].map(([k, v]) => (
            <span key={k}><kbd className="px-1.5 py-0.5 bg-slate-800 rounded text-slate-400 font-mono">{k}</kbd> {v}</span>
          ))}
        </div>
      </div>

      {/* السلة 35% */}
      <div className="lg:w-[380px] shrink-0 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col lg:max-h-[calc(100vh-1.5rem)] lg:sticky lg:top-3">
        <div className="p-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2"><span className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center"><ShoppingCart size={18} /></span>
            <div><div className="text-sm font-bold text-white">{t("Sales cart", "سلة البيع")}</div><div className="text-[10px] text-slate-500">{t(`${cart.length} items`, `${cart.length} صنف`)}</div></div>
          </div>
          <div className="flex gap-1">
            <button onClick={() => setShowHeld(true)} title={t("Held", "المعلّقة")} className="relative w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><PauseCircle size={15} />{held.length > 0 && <span className="absolute -top-1 -right-1 w-4 h-4 bg-amber-500 text-[9px] text-black rounded-full flex items-center justify-center font-bold">{held.length}</span>}</button>
            {canClosings && <button onClick={() => setShowReport(true)} title={t("Shift closings report", "تقرير الإغلاقات")} data-testid="pos-shifts-report-btn" className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Banknote size={15} /></button>}
            <button onClick={() => { setShowToday(true); loadToday(); }} title={t("Today's invoices", "فواتير اليوم")} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Clock size={15} /></button>
            <button onClick={clearCart} title={t("Empty", "إفراغ")} disabled={!cart.length} className="w-8 h-8 rounded-lg bg-red-500/10 text-red-400 flex items-center justify-center hover:bg-red-500/20 disabled:opacity-40"><RotateCcw size={15} /></button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto min-h-[120px]">
          {cart.length === 0 ? <div className="p-8 text-center text-slate-600 text-sm">{t("Cart is empty — tap a product to add it.", "السلة فارغة — اضغط منتجًا لإضافته.")}</div>
          : cart.map((l) => {
            const price = DB.posPrice(l.product); const lineNet = r2(price * l.qty - Math.min(l.disc, price * l.qty));
            return (
              <div key={l.product.id} className="px-3 py-2 border-b border-slate-800/60">
                <div className="flex items-center gap-2">
                  <button onClick={() => removeLine(l.product.id)} className="w-6 h-6 rounded-md bg-red-500/10 text-red-400 flex items-center justify-center shrink-0"><Trash2 size={12} /></button>
                  <div className="flex-1 min-w-0 text-xs text-slate-200 truncate">{l.product.product_name}</div>
                  <div className="text-xs font-mono text-emerald-300 [direction:ltr] shrink-0">{fmt(lineNet)}</div>
                </div>
                <div className="flex items-center gap-2 mt-1.5 pe-8">
                  <div className="flex items-center gap-1">
                    <button onClick={() => setQty(l.product.id, l.qty - 1)} className="w-6 h-6 rounded-md bg-slate-800 text-slate-300 flex items-center justify-center"><Minus size={11} /></button>
                    <span className="w-7 text-center text-xs font-bold text-white">{l.qty}</span>
                    <button onClick={() => setQty(l.product.id, l.qty + 1)} disabled={l.qty >= l.product.quantity} className="w-6 h-6 rounded-md bg-slate-800 text-slate-300 flex items-center justify-center disabled:opacity-30"><Plus size={11} /></button>
                  </div>
                  <span className="text-[10px] text-slate-500 [direction:ltr]">× {fmt(price)}</span>
                  <div className="flex items-center gap-1 ms-auto">
                    <Percent size={11} className="text-slate-500" />
                    <input type="number" step="0.01" value={l.disc || ""} onChange={(e) => setLineDisc(l.product.id, Number(e.target.value) || 0)} placeholder={t("Disc", "خصم")} className="w-16 bg-slate-950 border border-slate-700 rounded-md text-white px-1.5 py-0.5 text-[11px] text-center [direction:ltr] outline-none focus:border-blue-500" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-3 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400"><span>{t("Subtotal", "الإجمالي الفرعي")}</span><span className="font-mono text-slate-200 [direction:ltr]">{fmt(t2.gross)}</span></div>
          {t2.lineDisc > 0 && <div className="flex items-center justify-between text-xs text-slate-400"><span>{t("Items discount", "خصم الأصناف")}</span><span className="font-mono text-red-300 [direction:ltr]">-{fmt(t2.lineDisc)}</span></div>}
          {discSug.total > 0 && Math.abs(discSug.total - (Number(discount) || 0)) > 0.004 && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11px] text-emerald-200 flex items-center justify-between gap-2" data-testid="pos-disc-sug">
              <span className="min-w-0 truncate">{t("Discount available", "خصم متاح")}: {discSug.applied.map((a) => a.name).join("، ")} — <b className="font-mono">{fmt(discSug.total)}</b></span>
              <button type="button" onClick={() => setDiscount(String(discSug.total))} className="shrink-0 rounded-md bg-emerald-600 px-2 py-1 font-bold text-white hover:bg-emerald-500" data-testid="pos-disc-apply">{t("Apply", "تطبيق")}</button>
            </div>
          )}
          <div className="flex items-center justify-between text-xs text-slate-400"><span>{t("Invoice discount (F6)", "خصم الفاتورة (F6)")}</span>
            <input ref={discRef} type="number" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-24 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1 text-xs text-left [direction:ltr] outline-none focus:border-blue-500" />
          </div>
          <div className="flex items-center justify-between text-xs text-slate-400"><span>{t("VAT", "ضريبة")} {taxRate}%</span><span className="font-mono text-amber-300 [direction:ltr]">{fmt(t2.vat)}</span></div>
          <div className="flex items-center justify-between text-lg font-black text-white border-t border-slate-800 pt-2"><span>{t("Total", "الإجمالي")}</span><span className="font-mono text-emerald-400 [direction:ltr]">{fmt(t2.total)}</span></div>

          {PayPanel}
          {payType === "credit" && custId === "" && <div className="text-[11px] text-amber-400 text-center">{t("Select the credit customer from the top (F3).", "اختر العميل الآجل من الأعلى (F3).")}</div>}

          {/* رسالة التحقق قبل الترحيل */}
          {postErr && (
            <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl px-3 py-2 text-[11px] font-bold">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" /> <span>{postErr}</span>
            </div>
          )}

          <div className="flex gap-2">
            <button onClick={holdCart} disabled={!cart.length} title={t("Hold (F8)", "تعليق (F8)")} className="px-3 py-3 rounded-xl bg-amber-500/10 text-amber-300 font-bold text-sm hover:bg-amber-500/20 disabled:opacity-40"><PauseCircle size={16} /></button>
            <button onClick={checkout} disabled={saving || !cart.length} className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-[#fff] font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40">
              <Wallet size={16} /> {saving ? t("Processing…", "جارٍ…") : t(`Collect (F9) · ${fmt(t2.total)}`, `تحصيل (F9) · ${fmt(t2.total)}`)}
            </button>
          </div>
        </div>
      </div>

      {/* المعلّقة */}
      {showHeld && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" dir={dir} onClick={() => setShowHeld(false)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md max-h-[80vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="p-3 border-b border-slate-800 flex items-center justify-between"><span className="text-sm font-bold text-white">{t("Held invoices", "فواتير معلّقة")}</span><button onClick={() => setShowHeld(false)} className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center"><X size={14} /></button></div>
            <div className="overflow-y-auto">
              {held.length === 0 ? <div className="p-6 text-center text-slate-500 text-sm">{t("No held invoices.", "لا فواتير معلّقة.")}</div> : held.map((h) => (
                <div key={h.id} className="flex items-center gap-2 px-4 py-3 border-b border-slate-800/60 hover:bg-white/[0.03]">
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-slate-200 truncate">{h.label || t(`${h.data?.items?.length ?? 0} items`, `${h.data?.items?.length ?? 0} صنف`)}</div>
                    <div className="text-[10px] text-slate-500">{t(`${h.data?.items?.length ?? 0} items`, `${h.data?.items?.length ?? 0} صنف`)}{h.created_at ? ` · ${new Date(h.created_at).toLocaleTimeString("ar-SA")}` : ""}</div>
                  </div>
                  <button onClick={() => restoreHeld(h)} className="px-3 py-1.5 rounded-lg bg-blue-600 text-[#fff] text-[11px] font-bold">{t("Restore", "استعادة")}</button>
                  <button onClick={async () => { await removeHeld(h); await loadParked(); }} title={t("Delete", "حذف")} className="w-7 h-7 rounded-lg bg-red-500/10 text-red-400 flex items-center justify-center"><Trash2 size={13} /></button>
                </div>
              ))}
            </div>
            <div className="p-2 text-[10px] text-slate-500 text-center border-t border-slate-800">{t("Saved per branch — kept after closing the browser.", "محفوظة على مستوى الفرع — تبقى بعد إغلاق المتصفّح.")}</div>
          </div>
        </div>
      )}

      {/* فتح وردية */}
      {retOpen && org && ownedShopId && (
        <Suspense fallback={null}><PosReturnsDialog org={org} branchId={Number(ownedShopId)} accounts={accounts} parties={parties} branchName={branchName} shop={shop} onClose={() => setRetOpen(false)} /></Suspense>
      )}
      {shiftModal === "open" && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" dir={dir} onClick={() => setShiftModal(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-white font-bold text-sm mb-3 flex items-center gap-2"><PlayCircle size={16} className="text-emerald-400" /> {t("Open shift", "فتح وردية")} — {branchName}</h3>
            <label className="text-[11px] text-slate-500">{t("Opening cash balance", "الرصيد الافتتاحي للصندوق")}</label>
            <input type="number" step="0.01" value={openCash} onChange={(e) => setOpenCash(e.target.value)} placeholder="0.00" autoFocus className="w-full mt-1 bg-slate-950 border border-slate-700 rounded-lg text-white px-3 py-2 text-sm text-center [direction:ltr] outline-none focus:border-blue-500" />
            <div className="flex gap-2 justify-end mt-4">
              <button onClick={() => setShiftModal(null)} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold">{t("Cancel", "إلغاء")}</button>
              <button onClick={doOpenShift} className="px-4 py-2 rounded-lg bg-emerald-600 text-[#fff] text-xs font-bold">{t("Open shift", "فتح الوردية")}</button>
            </div>
          </div>
        </div>
      )}

      {/* مصروف نقدي */}
      {shiftModal === "expense" && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" dir={dir} onClick={() => setShiftModal(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-white font-bold text-sm flex items-center gap-2"><Banknote size={16} className="text-amber-400" /> {t("Cash expense from drawer", "مصروف نقدي من الصندوق")}</h3>
            <div><label className="text-[11px] text-slate-500">{t("Amount", "المبلغ")}</label><input type="number" step="0.01" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} placeholder="0.00" autoFocus className="w-full mt-1 bg-slate-950 border border-slate-700 rounded-lg text-white px-3 py-2 text-sm text-center [direction:ltr] outline-none focus:border-blue-500" /></div>
            <div><label className="text-[11px] text-slate-500">{t("Expense account", "حساب المصروف")}</label>
              <SearchSelect<number> value={expAcc} onChange={(v) => setExpAcc(v === "" ? "" : Number(v))} className="w-full mt-1 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-2 text-xs outline-none focus:border-blue-500 flex items-center justify-between gap-2 text-start" emptyLabel={t("— Select the expense account", "— اختر حساب المصروف")} testId="pos-expense-acc" options={expenseAccounts.map((a) => ({ value: a.id, label: a.name }))} />
            </div>
            <div><label className="text-[11px] text-slate-500">{t("Description", "البيان")}</label><input value={expReason} onChange={(e) => setExpReason(e.target.value)} placeholder={t("Expense reason", "سبب المصروف")} className="w-full mt-1 bg-slate-950 border border-slate-700 rounded-lg text-white px-3 py-2 text-xs outline-none focus:border-blue-500" /></div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShiftModal(null)} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold">{t("Cancel", "إلغاء")}</button>
              <button onClick={doExpense} className="px-4 py-2 rounded-lg bg-amber-600 text-[#fff] text-xs font-bold">{t("Record & deduct", "تسجيل وخصم")}</button>
            </div>
          </div>
        </div>
      )}

      {/* إغلاق الوردية */}
      {shiftModal === "close" && summary && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" dir={dir} onClick={() => setShiftModal(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm p-5 space-y-2" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-white font-bold text-sm flex items-center gap-2"><Power size={16} className="text-red-400" /> {t("Close shift", "إغلاق الوردية")}</h3>
            {[[t("Invoices count", "عدد الفواتير"), String(summary.count)], [t("Total sales", "إجمالي المبيعات"), fmt(summary.salesTotal)], [t("Cash", "نقدي"), fmt(summary.cashCollected)], [t("Card", "شبكة"), fmt(summary.cardCollected)], [t("Credit", "آجل"), fmt(summary.creditTotal)]].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between text-xs text-slate-400"><span>{k}</span><span className="font-mono text-slate-200 [direction:ltr]">{v}</span></div>
            ))}
            <div className="border-t border-slate-800 pt-2 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-400"><span>{t("Opening + cash − expenses", "رصيد افتتاحي + نقدي − مصروفات")}</span><span className="font-mono text-slate-300 [direction:ltr]">{fmt(summary.expenses)} −</span></div>
              <div className="flex items-center justify-between text-sm font-bold text-white"><span>{t("Expected cash", "النقد المتوقّع")}</span><span className="font-mono text-emerald-400 [direction:ltr]">{fmt(summary.expected)}</span></div>
            </div>
            {summaryEst && <div data-testid="pos-close-est" className="text-[11px] text-amber-400 font-bold">{t("Estimate (offline): exact expected cash is calculated when it syncs.", "تقديري (بلا إنترنت): النقد المتوقّع الدقيق يُحسب عند الرفع.")}</div>}
            <div><label className="text-[11px] text-slate-500">{t("Actual cash (counted)", "النقد الفعلي (الجرد)")}</label><input type="number" step="0.01" value={closeCash} onChange={(e) => setCloseCash(e.target.value)} placeholder="0.00" autoFocus className="w-full mt-1 bg-slate-950 border border-slate-700 rounded-lg text-white px-3 py-2 text-sm text-center [direction:ltr] outline-none focus:border-blue-500" /></div>
            {closeCash !== "" && (() => { const d = r2((Number(closeCash) || 0) - summary.expected); return <div className={`text-center text-xs font-bold ${d === 0 ? "text-emerald-400" : d > 0 ? "text-sky-400" : "text-red-400"}`}>{d === 0 ? t("Matches ✓", "مطابق ✓") : d > 0 ? t(`Over: ${fmt(d)}`, `زيادة: ${fmt(d)}`) : t(`Short: ${fmt(Math.abs(d))}`, `عجز: ${fmt(Math.abs(d))}`)}</div>; })()}
            <div className="flex gap-2 justify-end pt-1">
              <button onClick={() => setShiftModal(null)} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold">{t("Cancel", "إلغاء")}</button>
              <button onClick={doClose} className="px-4 py-2 rounded-lg bg-red-600 text-[#fff] text-xs font-bold">{t("Close & print Z", "إغلاق وطباعة Z")}</button>
            </div>
          </div>
        </div>
      )}

      {canClosings && showReport && org && ownedShopId && <ShiftsReport orgId={org.id} branchId={Number(ownedShopId)} branchName={branchName} shopName={shop?.shop_name || org.name} t={t} dir={dir} onClose={() => setShowReport(false)} />}

      {/* فواتير اليوم */}
      {showToday && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" dir={dir} onClick={() => setShowToday(false)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[80vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="p-3 border-b border-slate-800 flex items-center justify-between"><span className="text-sm font-bold text-white">{t("Today's invoices", "فواتير اليوم")} — {branchName}</span><button onClick={() => setShowToday(false)} className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center"><X size={14} /></button></div>
            {todayCached && <div className="px-3 py-1.5 text-[11px] font-bold text-amber-400 bg-amber-500/10 border-b border-amber-500/30">{t("Offline — showing the last saved list", "بلا إنترنت — آخر قائمة محفوظة")}</div>}
            <div className="overflow-y-auto">
              {todayQueued.map((q) => { const sub = r2(q.payload.items.reduce((a, i) => a + i.qty * i.unit_price, 0)); const tot = q.payload.expected_total; const pt = q.payload.tenders.length > 1 ? "split" : (q.payload.tenders[0]?.method ?? "cash");
                return (
                <div key={q.key} data-testid="pos-queued-inv" className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-800/60 text-xs bg-amber-500/5">
                  <span className="font-mono text-amber-300 [direction:ltr] w-24 text-[11px]">{q.offlineNo}</span>
                  <span className="text-slate-400 flex-1 truncate">{q.payload.customer_name || t("Cash", "نقدي")}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] ${q.failed ? "bg-red-500/15 text-red-300" : "bg-amber-500/15 text-amber-300"}`} title={q.error}>{q.failed ? t("Needs review", "تحتاج مراجعة") : t("Pending upload", "بانتظار الرفع")}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-700 text-slate-300">{payLabel(pt)}</span>
                  <span className="font-mono text-emerald-300 font-bold [direction:ltr] w-16 text-left">{fmt(tot)}</span>
                  <button onClick={() => printHTML(receiptHTML("provisional", String(q.offlineNo), new Date().toISOString(), null, q.payload.items as SalesItem[], sub, r2(tot - sub), tot, payText(pt, q.payload.tenders)))} title={t("Reprint", "إعادة طباعة")} className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-300 flex items-center justify-center hover:bg-blue-500/20 shrink-0"><Printer size={13} /></button>
                </div>); })}
              {todayList.length === 0 && todayQueued.length === 0 ? <div className="p-6 text-center text-slate-500 text-sm">{t("No invoices today.", "لا فواتير اليوم.")}</div> : todayList.map((inv) => (
                <div key={inv.id} className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-800/60 text-xs">
                  <span className="font-mono text-slate-300 [direction:ltr] w-10">#{inv.invoice_no}</span>
                  <span className="text-slate-400 flex-1 truncate">{inv.customer_name || t("Cash", "نقدي")}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] ${inv.payment_type === "cash" ? "bg-emerald-500/15 text-emerald-300" : inv.payment_type === "card" ? "bg-sky-500/15 text-sky-300" : "bg-amber-500/15 text-amber-300"}`}>{payLabel(inv.payment_type)}</span>
                  <span className="font-mono text-emerald-300 font-bold [direction:ltr] w-16 text-left">{fmt(inv.total)}</span>
                  <button onClick={() => reprint(inv)} title={t("Reprint", "إعادة طباعة")} className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-300 flex items-center justify-center hover:bg-blue-500/20 shrink-0"><Printer size={13} /></button>
                </div>
              ))}
            </div>
            {(todayList.length > 0 || todayQueued.length > 0) && <div className="p-3 border-t border-slate-800 flex items-center justify-between text-sm font-bold"><span className="text-slate-300">{t("Today total", "إجمالي اليوم")}{todayQueued.length ? ` (${t("incl. pending", "شامل غير المرفوع")})` : ""}</span><span className="font-mono text-emerald-400 [direction:ltr]">{fmt(todayList.reduce((s, i) => s + (Number(i.total) || 0), 0) + todayQueued.reduce((s, q) => s + q.payload.expected_total, 0))}</span></div>}
          </div>
        </div>
      )}
    </div>
  );
}
