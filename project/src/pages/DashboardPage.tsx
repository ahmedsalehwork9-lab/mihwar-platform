// =============================================================
// src/pages/DashboardPage.tsx
// الصفحة الرئيسية — نقطة انطلاق للعمل، وليست تقريرًا.
// لا تكرّر أي مؤشر/رسم موجود في المبيعات أو المشتريات أو التقارير أو الحسابات
// (تلك الأرقام صارت في مركز التقارير وتحليلات الأعمال والتقرير المالي الشهري).
// تعرض: إجراءات سريعة حسب الصلاحيات · ما يحتاج انتباهك (عدّادات فقط مع رابط) ·
//        آخر الصفحات التي فتحتها · قائمة إعداد المنشأة (تختفي عند الاكتمال).
// ثنائي اللغة · RTL · الثيمان · بيانات حقيقية فقط (لا أرقام تجريبية).
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Briefcase, ShieldAlert, Store, RefreshCw, Receipt, ShoppingCart, BookOpen, ClipboardCheck, Search, CreditCard, History, BellRing, CheckCircle2, Circle, ArrowUpLeft, Inbox, FileEdit, Sparkles, AlertTriangle, Calculator, Package, Landmark, ListTree, Users, FileBarChart, ArrowLeftRight, Bell, Settings, LayoutGrid,
} from "lucide-react";
import { supabase } from "./lib/supabase";
import * as DB from "./lib/accountingDb";
import { useAuth } from "../context/AuthContext";
import { isEntryBlocked } from "./lib/readOnlyPages";
import { useLang } from "../context/LanguageContext";
import type { Page } from "../components/Layout";
import { readRecent, greetingKey } from "./home/recentPages";
import InspirationBar from "../components/InspirationBar";
import { fetchTransferEvents } from "./alerts/alertsApi";
import { fetchDayRows, fetchOfficeAttention } from "./office/officeApi";
import { fetchPendingCount } from "./inventory/reorder/requestsApi";
import { daySummary, hasActivity, type DaySummary } from "./office/dailyLogic";
import type { OfficeAttention } from "./office/collectionLogic";
import { alertCount, alertHasErrors, alertKey, alertSub, isFresh, parseAlert, summarizeAlert, type IntegrityAlert } from "./accounting/integrity/integrityAlert";
import { fetchAlertData } from "./settings/zatca/readinessApi";
import { buildReadiness, parseZatcaAlert, summarizeZatcaAlert, zatcaAlertCount, zatcaAlertFresh, zatcaAlertKey, zatcaAlertSevere, zatcaAlertSub, type ZatcaAlert } from "./settings/zatca/readinessLogic";
import { transferAlerts, type Alert as TrAlert } from "./alerts/alertsLogic";

type Props = { onNavigate?: (p: Page) => void; onSection?: (s: string) => void };
type Org = { id: number; name: string } | null;
type Go = { page: Page; section?: string; /** مفتاح/قيمة تُحفظ في sessionStorage قبل الانتقال (لفتح تبويب معيّن) */ store?: [string, string] };
const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";

const PAGE_LABEL: Partial<Record<Page, [string, string]>> = {
  search: ["Store", "المتجر"], inventory: ["Inventory", "المخزون"], "stock-adjustments": ["Stock adjustments", "الجرد والتسويات"], "item-movement": ["Item movement", "حركة الصنف"],
  "inventory-analytics": ["Inventory analytics", "مركز تقارير المخزون"], orders: ["Orders", "الطلبات"], reports: ["Reports", "التقارير"], pos: ["POS", "نقاط البيع"],
  "sales-invoice": ["New sales invoice", "فاتورة مبيعات جديدة"], "sales-reconciliation": ["Sales reconciliation", "تسوية المبيعات"], quotation: ["Quotation", "عرض سعر"],
  purchases: ["Purchases", "المشتريات"], "purchase-invoices": ["Purchase invoices", "فواتير المشتريات"], "purchase-returns": ["Purchase returns", "مرتجعات المشتريات"],
  "supplier-payments": ["Supplier payments", "مدفوعات الموردين"], "fixed-expenses": ["Fixed expenses", "المصروفات الثابتة"], "reports-center": ["Reports center", "مركز التقارير"],
  "business-analytics": ["Business analytics", "تحليلات الأعمال"], "monthly-financial": ["Monthly financial", "التقرير المالي الشهري"], "report-builder": ["Report builder", "مُنشئ التقارير"],
  accounting: ["Accounting", "الحسابات"], "branch-transfer": ["Branch transfer", "التحويل بين الفروع"], alerts: ["Alerts", "التنبيهات"], office: ["Office Center", "مركز المكتب"], "shop-settings": ["Company settings", "إعدادات الشركة والفروع"],
};
const labelOf = (p: string, t: (e: string, a: string) => string): string => { const l = PAGE_LABEL[p as Page]; return l ? t(l[0], l[1]) : p; };



type Counts = { orders: number | null; drafts: number | null };
type TrDash = { incoming: TrAlert[]; short: TrAlert[]; ok: TrAlert[] };
type Setup = { accounts: number; products: number; invoices: number; entries: number };

export default function DashboardPage({ onNavigate, onSection }: Props) {
  const { user, ownedShopId, isAdmin, permissions, branchFilter, branches, readOnly, can: authCan } = (useAuth() as unknown as { can?: (page: string, action: "approve") => boolean; readOnly: boolean; user: { email?: string; user_metadata?: { full_name?: string } } | null; ownedShopId: number | null; isAdmin: boolean; permissions: string[] | null; branchFilter: number | null; branches: { id: number; name: string }[] }) ?? ({} as never);
  const { t, lang, isRTL } = useLang();
  const [shopName, setShopName] = useState<string>("");
  const [org, setOrg] = useState<Org | undefined>(undefined);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [tr, setTr] = useState<TrDash | null>(null);
  const [off, setOff] = useState<OfficeAttention | null>(null);
  const [integ, setInteg] = useState<IntegrityAlert | null>(null);
  const [zat, setZat] = useState<ZatcaAlert | null>(null);
  const [rrPending, setRrPending] = useState<number>(0);
  const [day, setDay] = useState<DaySummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [recent, setRecent] = useState<string[]>(() => readRecent());

  const can = useCallback((id: string) => !isEntryBlocked(id, readOnly, !!isAdmin) && (!!isAdmin || !permissions || permissions.includes(id)), [isAdmin, permissions, readOnly]);
  const go = useCallback((g: Go) => { if (g.store) { try { sessionStorage.setItem(g.store[0], g.store[1]); } catch { /* ignore */ } } if (g.section) onSection?.(g.section); onNavigate?.(g.page); }, [onNavigate, onSection]);

  const load = useCallback(async () => {
    setLoading(true); setErr(null); setRecent(readRecent());
    try {
      if (ownedShopId == null) { setOrg(null); setLoading(false); return; }
      const [shopRes, o] = await Promise.all([supabase.from("shops").select("shop_name").eq("id", ownedShopId).maybeSingle(), DB.getOrgForBranch(ownedShopId)]);
      setShopName(((shopRes.data as { shop_name?: string } | null)?.shop_name) || ""); setOrg(o);
      if (!o) { setLoading(false); return; }
      const cnt = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> => { const r = await q; if (r.error) throw new Error(r.error.message); return r.count ?? 0; };
      // لا نجلب إلا ما تسمح به الصلاحيات (مسؤول المبيعات فقط لا تُجلب له أرقام الحسابات)
      const zero = Promise.resolve(0);
      const [orders, drafts, accounts, products, invoices, entries] = await Promise.all([
        can("orders") ? cnt(supabase.from("orders").select("id", { count: "exact", head: true }).eq("to_shop_id", ownedShopId).eq("status", "pending")) : zero,
        can("accounting") ? cnt(supabase.from("gl_journal_entries").select("id", { count: "exact", head: true }).eq("organization_id", o.id).eq("status", "draft")) : zero,
        can("accounting") ? cnt(supabase.from("gl_accounts").select("id", { count: "exact", head: true }).eq("organization_id", o.id)) : zero,
        can("inventory") ? cnt(supabase.from("products").select("id", { count: "exact", head: true }).eq("shop_id", ownedShopId)) : zero,
        can("sales-invoice") ? cnt(supabase.from("gl_sales_invoices").select("id", { count: "exact", head: true }).eq("organization_id", o.id)) : zero,
        can("accounting") ? cnt(supabase.from("gl_journal_entries").select("id", { count: "exact", head: true }).eq("organization_id", o.id).eq("status", "posted")) : zero,
      ]);
      setCounts({ orders, drafts }); setSetup({ accounts, products, invoices, entries });
      const offAtt = can("office") || can("accounting") ? await fetchOfficeAttention(o.id) : null; setOff(offAtt);
      try {
        const wantS = can("sales-invoice"); const wantP = can("purchase-invoices"); const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
        if (wantS || wantP || offAtt) { const r = await fetchDayRows(o.id, today, wantS, wantP); setDay(daySummary(r.sales, r.purchases, offAtt)); } else setDay(null);
      } catch { setDay(null); }
      if (can("branch-transfer") || can("inventory")) {
        try {
          const evs = await fetchTransferEvents(o.id); const mine = (branches || []).map((b) => Number(b.id)); const day = new Date().toISOString().slice(0, 10);
          const all = transferAlerts(evs, mine, day);
          setTr({ incoming: all.filter((a) => a.kind === "tr_incoming"), short: all.filter((a) => a.kind === "tr_short"), ok: all.filter((a) => a.kind === "tr_ok") });
        } catch { setTr(null); }
      } else setTr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setCounts(null); setSetup(null); }
    setLoading(false);
  }, [ownedShopId, can, branches]);

  // تنبيه الفوترة الإلكترونية (إنتاج/محاكاة فقط): مستندات مرفوضة/بخطأ أو شهادة منتهية/قريبة الانتهاء. صامت عند الفشل.
  useEffect(() => {
    if (!org || !can("accounting")) { setZat(null); return; }
    let dead = false; const key = zatcaAlertKey(org.id); const now = Date.now();
    let cached: ZatcaAlert | null = null; try { cached = parseZatcaAlert(localStorage.getItem(key)); } catch { cached = null; }
    if (cached) setZat(cached);
    if (zatcaAlertFresh(cached, now)) return;
    void (async () => {
      try {
        const r = await fetchAlertData(org.id); if (dead || r.error) return;
        const names = (branches || []).map((b) => ({ id: Number(b.id), name: String((b as { name?: string }).name ?? b.id) }));
        const a = summarizeZatcaAlert(buildReadiness(names, r.units, r.docs, new Date()), Date.now()); setZat(a);
        try { localStorage.setItem(key, JSON.stringify(a)); } catch { /* التخزين غير متاح */ }
      } catch { /* صامت */ }
    })();
    return () => { dead = true; };
  }, [org, can, branches]);

  // طلبات إعادة الطلب بانتظار الاعتماد (لمن يملك صلاحية الاعتماد فقط). أي فشل (مثل جدول غير منشأ) = لا بند.
  useEffect(() => {
    if (!org || !authCan?.("reorder", "approve")) { setRrPending(0); return; }
    let dead = false;
    void fetchPendingCount(org.id).then((n) => { if (!dead) setRrPending(n ?? 0); }).catch(() => { if (!dead) setRrPending(0); });
    return () => { dead = true; };
  }, [org, authCan]);

  // تنبيه سلامة البيانات: من الذاكرة المؤقتة فورًا، ويُحدَّث بصمت في الخلفية إن مضت ساعة. أي فشل = لا بند.
  useEffect(() => {
    if (!org || !can("accounting")) { setInteg(null); return; }
    let dead = false; const key = alertKey(org.id); const now = Date.now();
    let cached: IntegrityAlert | null = null; try { cached = parseAlert(localStorage.getItem(key)); } catch { cached = null; }
    if (cached) setInteg(cached);
    if (isFresh(cached, now)) return;
    void (async () => {
      try {
        const [{ loadIntegrityData }, { runChecks }] = await Promise.all([import("./accounting/integrity/integrityApi"), import("./accounting/integrity/integrityLogic")]);
        const accs = await DB.fetchAccounts(org.id);
        const r = await loadIntegrityData(org.id, accs, (branches || []).length, new Date().toISOString().slice(0, 10));
        if (dead || !r.data) return;
        const a = summarizeAlert(runChecks(r.data), Date.now()); setInteg(a);
        try { localStorage.setItem(key, JSON.stringify(a)); } catch { /* التخزين غير متاح */ }
      } catch { /* صامت */ }
    })();
    return () => { dead = true; };
  }, [org, can, branches]);
  useEffect(() => { void load(); }, [load]);

  // العنوان الفرعي تحت الترحيب: كل الفروع → اسم المجموعة، وفرع محدّد من الفلتر → اسم ذلك الفرع، وإلا فرعك الحالي
  const scopeLabel = branchFilter == null ? (org?.name || shopName) : ((branches || []).find((b) => Number(b.id) === Number(branchFilter))?.name || shopName);
  const now = new Date();
  const g = greetingKey(now.getHours());
  const greet = g === "morning" ? t("Good morning", "صباح الخير") : g === "afternoon" ? t("Good afternoon", "طاب يومك") : t("Good evening", "مساء الخير");
  // الاسم المعروض: الاسم الكامل من الملف الشخصي، ثم من بيانات الحساب، وأخيرًا بداية البريد كحل أخير
  const [profileName, setProfileName] = useState<string>("");
  const uid = (user as { id?: string } | null)?.id;
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    void supabase.from("profiles").select("full_name").eq("id", uid).maybeSingle().then(({ data }) => {
      const n = String((data as { full_name?: string | null } | null)?.full_name ?? "").trim();
      if (alive && n) setProfileName(n);
    });
    return () => { alive = false; };
  }, [uid]);
  const person = profileName || user?.user_metadata?.full_name || (user?.email ? user.email.split("@")[0] : "");
  const dateTxt = new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);

  const ACTIONS = useMemo(() => ([
    { id: "sales-invoice", icon: Receipt, en: "New sales invoice", ar: "فاتورة مبيعات جديدة", go: { page: "sales-invoice" } as Go, tone: "text-emerald-400" },
    { id: "pos", icon: CreditCard, en: "Point of sale", ar: "نقطة بيع", go: { page: "pos" } as Go, tone: "text-blue-400" },
    { id: "purchase-invoices", icon: ShoppingCart, en: "Purchase invoice", ar: "فاتورة مشتريات", go: { page: "purchase-invoices" } as Go, tone: "text-amber-400" },
    { id: "accounting", icon: BookOpen, en: "Journal entry", ar: "قيد يومية", go: { page: "accounting", section: "journal" } as Go, tone: "text-purple-400" },
    { id: "stock-adjustments", icon: ClipboardCheck, en: "Stock count", ar: "جرد المخزون", go: { page: "stock-adjustments" } as Go, tone: "text-sky-400" },
    { id: "search", icon: Search, en: "Browse the store", ar: "تصفّح المتجر", go: { page: "search" } as Go, tone: "text-indigo-400" },
  ].filter((a) => can(a.id))), [can]);

  // شبكة التطبيقات (على طريقة أودو): أيقونة كبيرة لكل وحدة، تظهر حسب الصلاحيات
  const APPS = useMemo(() => ([
    { id: "sales-invoice", icon: Receipt, en: "Sales", ar: "المبيعات", go: { page: "sales-invoice" } as Go, bg: "from-emerald-500 to-emerald-700" },
    { id: "pos", icon: CreditCard, en: "Point of sale", ar: "نقاط البيع", go: { page: "pos" } as Go, bg: "from-blue-500 to-blue-700" },
    { id: "purchase-invoices", icon: ShoppingCart, en: "Purchases", ar: "المشتريات", go: { page: "purchase-invoices" } as Go, bg: "from-amber-500 to-orange-600" },
    { id: "inventory", icon: Package, en: "Inventory", ar: "المخزون", go: { page: "inventory" } as Go, bg: "from-sky-500 to-cyan-700" },
    { id: "orders", icon: Inbox, en: "Orders", ar: "الطلبات", go: { page: "orders" } as Go, bg: "from-rose-500 to-pink-700", badge: counts?.orders ?? 0 },
    { id: "search", icon: Search, en: "Store", ar: "المتجر", go: { page: "search" } as Go, bg: "from-indigo-500 to-indigo-700" },
    { id: "accounting", icon: Calculator, en: "Accounting", ar: "الحسابات", go: { page: "accounting", section: "dashboard" } as Go, bg: "from-purple-500 to-purple-700" },
    { id: "accounting", key: "journal", icon: BookOpen, en: "Journal entries", ar: "القيود اليومية", go: { page: "accounting", section: "journal" } as Go, bg: "from-fuchsia-500 to-purple-700", badge: counts?.drafts ?? 0 },
    { id: "accounting", key: "treasury", icon: Landmark, en: "Treasury & banks", ar: "الخزن والبنوك", go: { page: "accounting", section: "treasury" } as Go, bg: "from-teal-500 to-teal-700" },
    { id: "accounting", key: "chart", icon: ListTree, en: "Chart of accounts", ar: "دليل الحسابات", go: { page: "accounting", section: "chart" } as Go, bg: "from-violet-500 to-violet-700" },
    { id: "accounting", key: "parties", icon: Users, en: "Customers & suppliers", ar: "العملاء والموردون", go: { page: "accounting", section: "parties" } as Go, bg: "from-lime-500 to-green-700" },
    { id: "branch-transfer", icon: ArrowLeftRight, en: "Branch transfers", ar: "التحويل بين الفروع", go: { page: "branch-transfer" } as Go, bg: "from-cyan-500 to-blue-700" },
    { id: "reports-center", icon: FileBarChart, en: "Reports", ar: "التقارير", go: { page: "reports-center" } as Go, bg: "from-yellow-500 to-amber-700" },
    { id: "office", icon: Briefcase, en: "Office Center", ar: "مركز المكتب", go: { page: "office" } as Go, bg: "from-indigo-500 to-blue-700", badge: (off?.tasks ?? 0) + (off?.docs ?? 0) },
    { id: "alerts", icon: Bell, en: "Alerts", ar: "التنبيهات", go: { page: "alerts" } as Go, bg: "from-red-500 to-red-700" },
    { id: "shop-settings", icon: Settings, en: "Company & branch settings", ar: "إعدادات الشركة والفروع", go: { page: "shop-settings" } as Go, bg: "from-slate-500 to-slate-700" },
  ] as { id: string; key?: string; icon: typeof Inbox; en: string; ar: string; go: Go; bg: string; badge?: number }[]).filter((a) => can(a.id) || (a.id === "office" && can("accounting"))), [can, counts, off]);

  const attention = useMemo(() => {
    if (!counts) return [];
    const list: { id: string; icon: typeof Inbox; en: string; ar: string; n: number; go: Go; sub?: string; red?: boolean }[] = [];
    if (can("orders")) list.push({ id: "orders", icon: Inbox, en: "Incoming orders awaiting your decision", ar: "طلبات واردة بانتظار قرارك", n: counts.orders ?? 0, go: { page: "orders" } });
    if (can("accounting")) list.push({ id: "drafts", icon: FileEdit, en: "Draft journal entries not yet posted", ar: "قيود مسودة لم تُرحَّل بعد", n: counts.drafts ?? 0, go: { page: "accounting", section: "journal" } });
    if (can("accounting") && integ && alertCount(integ) > 0) list.push({ id: "integrity", icon: ShieldAlert, en: "Data integrity findings", ar: "ملاحظات سلامة البيانات", n: alertCount(integ), go: { page: "accounting", section: "integrity" }, sub: alertSub(integ, isRTL), red: alertHasErrors(integ) });
    if (can("accounting") && zat && zatcaAlertCount(zat) > 0) list.push({ id: "zatca", icon: ShieldAlert, en: "E-invoicing (ZATCA) needs attention", ar: "الفوترة الإلكترونية تحتاج انتباهًا", n: zatcaAlertCount(zat), go: { page: "zatca" }, sub: zatcaAlertSub(zat, isRTL), red: zatcaAlertSevere(zat) });
    if (rrPending > 0) list.push({ id: "reorder-requests", icon: Inbox, en: "Reorder requests awaiting approval", ar: "طلبات إعادة الطلب بانتظار اعتمادك", n: rrPending, go: { page: "reorder", store: ["mihwar_reorder_tab", "requests"] } });
    if (off && (can("office") || can("accounting"))) {
      list.push({ id: "office-tasks", icon: Briefcase, en: "Office tasks overdue or due today", ar: "مهام مكتب متأخرة أو مستحقة اليوم", n: off.tasks, go: { page: "office" } });
      list.push({ id: "office-docs", icon: Briefcase, en: "Documents expired or expiring within 30 days", ar: "مستندات منتهية أو تنتهي خلال 30 يومًا", n: off.docs, go: { page: "office" } });
    }
    return list;
  }, [counts, can, off, integ, zat, isRTL, rrPending]);
  const attentionTotal = attention.reduce((s, a) => s + a.n, 0);

  const steps = useMemo(() => {
    if (!setup) return [];
    return [
      { id: "accounts", done: setup.accounts > 0, en: "Set up the chart of accounts", ar: "تجهيز دليل الحسابات", go: { page: "accounting", section: "chart" } as Go, perm: "accounting" },
      { id: "products", done: setup.products > 0, en: "Add your first products", ar: "إضافة أول المنتجات", go: { page: "inventory" } as Go, perm: "inventory" },
      { id: "invoice", done: setup.invoices > 0, en: "Issue your first sales invoice", ar: "إصدار أول فاتورة مبيعات", go: { page: "sales-invoice" } as Go, perm: "sales-invoice" },
      { id: "entry", done: setup.entries > 0, en: "Post your first journal entry", ar: "ترحيل أول قيد يومية", go: { page: "accounting", section: "journal" } as Go, perm: "accounting" },
    ].filter((s) => can(s.perm));
  }, [setup, can]);
  const stepsDone = steps.filter((s) => s.done).length;
  const showSetup = steps.length > 0 && stepsDone < steps.length;
  const recentItems = recent.filter((p) => p in PAGE_LABEL && can(p)).slice(0, 6);

  return (
    <div data-rpt data-testid="home-page" dir={isRTL ? "rtl" : "ltr"} className="min-h-screen bg-slate-950 text-white pb-12">
      <div className="w-full max-w-none space-y-5 p-4 lg:p-8">
        <InspirationBar page="dashboard" />
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/50 pb-6">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#002B5B]/40 border border-[#002B5B]/60 flex items-center justify-center shrink-0"><Store size={24} className="text-[#00A86B]" /></div>
            <div className="min-w-0">
              <h1 data-testid="home-greeting" className="text-2xl lg:text-3xl font-black text-white tracking-tight truncate">{greet}{person ? `${lang === "ar" ? "،" : ","} ${person}` : ""}</h1>
              <p className="text-slate-500 text-xs font-medium mt-1 truncate"><span data-testid="home-shop">{scopeLabel || t("My store", "متجري")}</span> · <span data-testid="home-date">{dateTxt}</span></p>
            </div>
          </div>
          <button data-testid="home-refresh" onClick={() => void load()} disabled={loading} className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/50 rounded-xl px-4 py-2.5 active:scale-95 group self-start md:self-auto disabled:opacity-50">
            <RefreshCw size={16} className={`text-slate-400 ${loading ? "animate-spin" : "group-hover:rotate-180 transition-transform duration-500"}`} /><span className="text-slate-300 text-sm font-semibold">{t("Refresh", "تحديث")}</span>
          </button>
        </header>

        {err && <div data-testid="home-error" role="alert" className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"><AlertTriangle size={15} className="mt-0.5 shrink-0" /><span>{t("Could not load your work summary: ", "تعذّر تحميل ملخّص العمل: ")}{err}</span></div>}
        {org === null && !loading && <div data-testid="home-noorg" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">{t("This account is not linked to a company yet, so the work summary is unavailable. Quick actions still work.", "هذا الحساب غير مرتبط بمنشأة بعد، لذا لا يتوفر ملخّص العمل. الإجراءات السريعة تعمل كالمعتاد.")}</div>}

        {/* التطبيقات */}
        <section aria-labelledby="h-apps" data-testid="home-apps">
          <h2 id="h-apps" className="text-sm font-black text-white mb-3 flex items-center gap-2"><LayoutGrid size={15} className="text-emerald-400" />{t("Apps", "التطبيقات")}</h2>
          {APPS.length === 0 ? <p className="text-xs text-slate-500">{t("No apps are available for your permissions.", "لا توجد تطبيقات ضمن صلاحياتك.")}</p> : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-8 gap-3">
              {APPS.map((a) => { const I = a.icon; const k = a.key ?? a.id; return (
                <button key={k} data-testid={`app-${k}`} onClick={() => go(a.go)} className={`${CARD} relative p-3 pt-4 flex flex-col items-center gap-2.5 text-center hover:border-blue-500/50 hover:-translate-y-0.5 active:scale-[0.97] transition-all`}>
                  <span className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${a.bg} flex items-center justify-center text-white shadow-lg shadow-black/30`}><I size={26} /></span>
                  <span className="text-xs font-bold text-slate-200 leading-snug min-h-[2.5em] flex items-center">{t(a.en, a.ar)}</span>
                  {!!a.badge && a.badge > 0 && <bdi dir="ltr" data-testid={`app-${k}-badge`} className="absolute top-2 end-2 min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-black flex items-center justify-center">{a.badge}</bdi>}
                </button>); })}
            </div>)}
        </section>

        {/* إجراءات سريعة */}
        <section aria-labelledby="h-actions">
          <h2 id="h-actions" className="text-sm font-black text-white mb-3 flex items-center gap-2"><Sparkles size={15} className="text-blue-400" />{t("Start something", "ابدأ عملًا")}</h2>
          {ACTIONS.length === 0 ? <p data-testid="home-no-actions" className="text-xs text-slate-500">{t("No quick actions are available for your permissions.", "لا توجد إجراءات سريعة ضمن صلاحياتك.")}</p> : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              {ACTIONS.map((a) => { const I = a.icon; return (
                <button key={a.id} data-testid={`act-${a.id}`} onClick={() => go(a.go)} className={`${CARD} p-4 text-start hover:border-blue-500/50 active:scale-[0.98] transition-all flex flex-col gap-3 min-h-[96px]`}>
                  <span className={`w-9 h-9 rounded-xl bg-slate-800/60 flex items-center justify-center ${a.tone}`}><I size={18} /></span>
                  <span className="text-sm font-bold text-slate-200">{t(a.en, a.ar)}</span>
                </button>); })}
            </div>)}
        </section>

        {day && hasActivity(day) && (
          <section aria-label={t("Today at a glance", "ملخص اليوم")} className={`${CARD} p-5`} data-testid="day-summary">
            <h2 className="text-sm font-black text-white mb-3">{t("Today at a glance", "ملخص اليوم")}</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {([
                [t("Sales", "المبيعات"), day.salesCount > 0 ? `${day.salesTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—", t(`${day.salesCount} invoice(s)`, `${day.salesCount} فاتورة`), "text-emerald-400"],
                [t("Purchases", "المشتريات"), day.purchCount > 0 ? `${day.purchTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—", t(`${day.purchCount} invoice(s)`, `${day.purchCount} فاتورة`), "text-amber-400"],
                [t("Tasks due", "مهام مستحقة"), String(day.tasks), t("overdue or today", "متأخرة أو اليوم"), day.tasks > 0 ? "text-red-400" : "text-slate-300"],
                [t("Documents", "مستندات"), String(day.docs), t("expired / within 30 days", "منتهية أو خلال 30 يومًا"), day.docs > 0 ? "text-amber-400" : "text-slate-300"],
              ] as [string, string, string, string][]).map(([l, v, sub, tone], i) => (
                <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 p-3"><div className="text-[11px] font-bold text-slate-400">{l}</div><div className={`text-lg font-black font-mono tabular-nums ${tone}`} dir="ltr">{v}</div><div className="text-[10px] text-slate-400">{sub}</div></div>
              ))}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* ما يحتاج انتباهك */}
          <section aria-labelledby="h-attn" className={`${CARD} p-5 lg:col-span-7`}>
            <div className="flex items-center justify-between mb-3 gap-2">
              <h2 id="h-attn" className="text-sm font-black text-white flex items-center gap-2"><BellRing size={15} className="text-amber-400" />{t("Needs your attention", "تحتاج انتباهك")}</h2>
              {can("alerts") && <button data-testid="go-alerts" onClick={() => go({ page: "alerts" })} className="text-xs font-bold text-blue-400 hover:underline inline-flex items-center gap-1">{t("Alerts center", "مركز التنبيهات")}<ArrowUpLeft size={12} className="rtl:rotate-0 ltr:rotate-90" /></button>}
            </div>
            {loading && !counts ? <p data-testid="home-loading" className="text-xs text-slate-500">{t("Loading…", "جارٍ التحميل…")}</p>
              : !counts ? <p className="text-xs text-slate-500">{t("Unavailable right now.", "غير متاح حاليًا.")}</p>
              : attention.length === 0 ? <p className="text-xs text-slate-500">{t("Nothing to show for your permissions.", "لا يوجد ما يُعرض ضمن صلاحياتك.")}</p>
              : attentionTotal === 0 ? <div data-testid="attn-clear" className="flex items-center gap-2 text-sm text-emerald-400 py-4"><CheckCircle2 size={18} />{t("All clear — nothing is waiting on you.", "كل شيء على ما يرام — لا شيء ينتظرك.")}</div>
              : <ul className="space-y-2">{attention.map((a) => { const I = a.icon; return (
                  <li key={a.id}><button data-testid={`attn-${a.id}`} onClick={() => go(a.go)} disabled={a.n === 0} className="w-full flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3 text-start hover:border-blue-500/50 disabled:opacity-60 disabled:hover:border-slate-800">
                    <I size={16} className="text-slate-400 shrink-0" /><span className="flex-1 min-w-0"><span className="block text-sm text-slate-200">{t(a.en, a.ar)}</span>{a.sub && <span data-testid={`attn-${a.id}-sub`} className="block text-[11px] text-slate-400 truncate">{a.sub}</span>}</span>
                    <bdi dir="ltr" data-testid={`attn-${a.id}-n`} className={`font-mono font-black text-sm ${a.n > 0 ? (a.red ? "text-red-400" : "text-amber-400") : "text-slate-500"}`}>{a.n}</bdi></button></li>); })}</ul>}
          </section>

          {/* التحويلات بين الفروع */}
          {tr && (tr.incoming.length + tr.short.length + tr.ok.length > 0) && (
            <section aria-labelledby="h-tr" data-testid="home-transfers" className={`${CARD} p-5 lg:col-span-12`}>
              <div className="flex items-center justify-between mb-3 gap-2">
                <h2 id="h-tr" className="text-sm font-black text-white flex items-center gap-2"><Inbox size={15} className="text-sky-400" />{t("Branch transfers", "التحويلات بين الفروع")}</h2>
                <button onClick={() => go({ page: "branch-transfer" })} className="text-xs font-bold text-blue-400 hover:underline inline-flex items-center gap-1">{t("Open transfers", "فتح التحويلات")}<ArrowUpLeft size={12} /></button>
              </div>
              <ul className="space-y-2">
                {tr.incoming.map((a) => (<li key={a.id}><button onClick={() => go({ page: "branch-transfer" })} className="w-full flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-start" data-testid="tr-incoming">
                  <span className="flex-1 text-sm text-slate-200">{t(`Incoming ${a.ref} from ${a.name.split(" → ")[0]} — ${a.qty} pcs, confirm receipt`, `تحويل وارد ${a.ref} من ${a.name.split(" → ")[0]} — ${a.qty} قطعة، أكّد الاستلام`)}</span><bdi dir="ltr" className="font-mono text-xs text-amber-300">{a.days ?? 0}d</bdi></button></li>))}
                {tr.short.map((a) => (<li key={a.id}><button onClick={() => go({ page: "branch-transfer" })} className="w-full flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-start" data-testid="tr-short">
                  <span className="flex-1 text-sm text-slate-200">{t(`${a.ref} (${a.name}): received ${a.qty} of ${a.threshold} sent — shortage returned to the sender`, `${a.ref} (${a.name}): استُلم ${a.qty} من أصل ${a.threshold} مرسلة — عاد النقص للمرسِل`)}</span></button></li>))}
                {tr.ok.map((a) => (<li key={a.id}><div className="w-full flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3" data-testid="tr-ok">
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0" /><span className="flex-1 text-sm text-slate-200">{t(`${a.ref} (${a.name}) received in full — ${a.qty} pcs`, `${a.ref} (${a.name}) استُلم كاملًا — ${a.qty} قطعة`)}</span></div></li>))}
              </ul>
            </section>)}

          {/* آخر الصفحات */}
          <section aria-labelledby="h-recent" className={`${CARD} p-5 lg:col-span-5`}>
            <h2 id="h-recent" className="text-sm font-black text-white mb-3 flex items-center gap-2"><History size={15} className="text-sky-400" />{t("Continue where you left off", "أكمل من حيث توقفت")}</h2>
            {recentItems.length === 0 ? <p data-testid="recent-empty" className="text-xs text-slate-500">{t("Pages you open will appear here.", "ستظهر هنا الصفحات التي تفتحها.")}</p>
              : <ul className="space-y-1.5">{recentItems.map((p) => (<li key={p}><button data-testid="recent-item" onClick={() => go({ page: p as Page })} className="w-full text-start rounded-xl px-3 py-2.5 text-sm text-slate-200 bg-slate-950/40 border border-slate-800 hover:border-blue-500/50">{labelOf(p, t)}</button></li>))}</ul>}
          </section>
        </div>

        {/* إعداد المنشأة */}
        {showSetup && (
          <section data-testid="home-setup" aria-labelledby="h-setup" className={`${CARD} p-5`}>
            <div className="flex items-center justify-between mb-3 gap-2"><h2 id="h-setup" className="text-sm font-black text-white">{t("Get your company ready", "جهّز منشأتك")}</h2><bdi dir="ltr" data-testid="setup-progress" className="text-xs font-mono text-slate-400">{stepsDone}/{steps.length}</bdi></div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-4"><div className="h-full bg-emerald-500 rounded-full" style={{ width: `${(stepsDone / steps.length) * 100}%` }} /></div>
            <ul className="grid sm:grid-cols-2 gap-2">{steps.map((s) => (
              <li key={s.id}><button data-testid={`step-${s.id}`} data-done={s.done} onClick={() => go(s.go)} className="w-full flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3 text-start hover:border-blue-500/50">
                {s.done ? <CheckCircle2 size={17} className="text-emerald-400 shrink-0" /> : <Circle size={17} className="text-slate-500 shrink-0" />}
                <span className={`text-sm ${s.done ? "text-slate-500 line-through" : "text-slate-200"}`}>{t(s.en, s.ar)}</span></button></li>))}</ul>
          </section>)}
      </div>
    </div>
  );
}
