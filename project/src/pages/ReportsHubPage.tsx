// =============================================================
// src/pages/ReportsHubPage.tsx
// مركز التقارير (Reporting Center) بنمط لوحة بيانات: شريط جانبي للتصنيفات + فلاتر الفترة/الفرع +
// مؤشرات ورسوم (من القيود المرحّلة والفواتير) + قائمة تقارير جدولية. ثنائي اللغة (ar/en) وRTL.
// كل تقرير يفتح وجهة حقيقية (صفحة/قسم) أو يصدّر PDF/Excel، أو يُعلَّم «قريبًا».
// =============================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search, RefreshCw, Star, Clock, Scale, BookOpen,
  TrendingUp, ShoppingCart, Package, Users, Activity, BarChart3, Wallet,
  ArrowLeft, ArrowRight, Download, LayoutDashboard, DollarSign, Receipt, Settings2, FileText, FileBarChart,
} from "lucide-react";
import { Page } from "../components/Layout";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import { EXPORTERS, exportConsolidated, ExportMode, BranchRef } from "./lib/cafeExports";
import { BrandMark } from "./reports/brand";
import { BarsH, CARD, Kpi, Warn, money } from "./reports/reportingKit";
import * as DB from "./lib/accountingDb";
import { fetchEntriesPaged } from "./accounting/journal/journalApi";
import { fetchProductsPaged, fetchPurchasesPaged, fetchSalesPaged } from "./reports/reportsApi";
import { isLiveInvoice } from "./reports/reportsLogic";
import { changePct } from "./accounting/statements/statementsLogic";
import { computeDash, type DashData } from "./accounting/dash/dashLogic";
import type { JEntry } from "./accounting/journal/reviewLogic";
import { hubRange, listFor, lowStockCount, salesByBranch, sideCounts, type HubRangeKey } from "./reports/hubLogic";
import SearchSelect from "../components/ui/SearchSelect";
import DatePicker from '../components/ui/DatePicker';

type Props = { setPage: (p: Page) => void; setAccSection?: (s: string) => void };

type Cat = "analytics" | "financial" | "sales" | "purchases" | "inventory" | "parties" | "operational";
const CATS: { k: Cat; en: string; ar: string; icon: any; color: string }[] = [
  { k: "analytics", en: "Business Analytics", ar: "تحليلات الأعمال", icon: BarChart3, color: "text-purple-400" },
  { k: "financial", en: "Financial Reports", ar: "التقارير المالية", icon: Scale, color: "text-blue-400" },
  { k: "sales", en: "Sales Reports", ar: "تقارير المبيعات", icon: TrendingUp, color: "text-emerald-400" },
  { k: "purchases", en: "Purchase Reports", ar: "تقارير المشتريات", icon: ShoppingCart, color: "text-sky-400" },
  { k: "inventory", en: "Inventory Reports", ar: "تقارير المخزون", icon: Package, color: "text-amber-400" },
  { k: "parties", en: "Customers & Suppliers", ar: "العملاء والموردون", icon: Users, color: "text-indigo-400" },
  { k: "operational", en: "Operational", ar: "تقارير تشغيلية", icon: Activity, color: "text-rose-400" },
];

type Rpt = { id: string; en: string; ar: string; dEn: string; dAr: string; cat: Cat; icon: any; page?: Page; section?: string; exportId?: string; soon?: boolean; permKey?: Page };

const REPORTS: Rpt[] = [
  // Analytics
  { id: "report-builder", en: "Report Builder", ar: "مُنشئ التقارير", dEn: "Explore data and build custom charts & dashboards", dAr: "استكشف البيانات وابنِ رسومًا ولوحات مخصّصة", cat: "analytics", icon: Settings2, page: "report-builder", permKey: "report-builder" },
  { id: "biz-performance", en: "Business Performance", ar: "أداء الأعمال", dEn: "Overall KPIs with period comparison", dAr: "مؤشرات الأداء العامة مع مقارنة الفترات", cat: "analytics", icon: LayoutDashboard, page: "business-analytics", permKey: "business-analytics" },
  { id: "branch-performance", en: "Branch Performance", ar: "أداء الفروع", dEn: "Compare sales, profit and expenses across branches", dAr: "مقارنة المبيعات والربح والمصروفات بين الفروع", cat: "analytics", icon: BarChart3, page: "business-analytics", permKey: "business-analytics" },
  { id: "revenue-analysis", en: "Revenue Analysis", ar: "تحليل الإيرادات", dEn: "Revenue trend over time", dAr: "اتجاه الإيرادات عبر الزمن", cat: "analytics", icon: TrendingUp, page: "business-analytics", permKey: "business-analytics" },
  { id: "profitability", en: "Profitability", ar: "تحليل الربحية", dEn: "Gross profit and margins", dAr: "مجمل الربح وهامش الربح", cat: "analytics", icon: Activity, page: "business-analytics", permKey: "business-analytics" },

  // Financial
  { id: "pnl", en: "Income Statement (P&L)", ar: "قائمة الدخل (ربح/خسارة)", dEn: "Accounting P&L from posted entries with comparison", dAr: "قائمة دخل محاسبية من القيود المُرحّلة مع مقارنة الفترات", cat: "financial", icon: FileText, page: "monthly-financial", permKey: "monthly-financial" },
  { id: "balance-sheet", en: "Balance Sheet", ar: "الميزانية العمومية", dEn: "Assets, liabilities and equity", dAr: "الأصول والخصوم وحقوق الملكية", cat: "financial", icon: Scale, page: "accounting", section: "statements", permKey: "accounting" },
  { id: "trial", en: "Trial Balance", ar: "ميزان المراجعة", dEn: "Debit/credit balances of all accounts", dAr: "أرصدة كل الحسابات مدين/دائن", cat: "financial", icon: Scale, page: "accounting", section: "trial", permKey: "accounting" },
  { id: "ledger", en: "General Ledger", ar: "دفتر الأستاذ العام", dEn: "Movement of any account over a period", dAr: "حركة أي حساب خلال فترة", cat: "financial", icon: BookOpen, page: "accounting", section: "ledger", permKey: "accounting" },
  { id: "ar", en: "Accounts Receivable", ar: "الذمم المدينة (العملاء)", dEn: "Customer balances and aging", dAr: "أرصدة العملاء وأعمار الديون", cat: "financial", icon: Users, page: "accounting", section: "parties", permKey: "accounting" },
  { id: "ap", en: "Accounts Payable", ar: "الذمم الدائنة (الموردون)", dEn: "Outstanding supplier balances", dAr: "أرصدة الموردين المستحقة", cat: "financial", icon: Users, page: "accounting", section: "parties", permKey: "accounting" },
  { id: "monthly-fin", en: "Monthly Financial (Accounting)", ar: "التقرير المالي الشهري (محاسبي)", dEn: "P&L and margins from posted entries + print/PDF", dAr: "قائمة الدخل وهوامش الربح من القيود المُرحّلة + طباعة/PDF", cat: "financial", icon: FileBarChart, page: "monthly-financial", permKey: "monthly-financial" },
  { id: "ops-fin", en: "Operational Report (Delivery)", ar: "التقرير التشغيلي (التوصيل)", dEn: "Operational P&L + delivery channels & commissions + export", dAr: "ربح/خسارة تشغيلي + قنوات التوصيل والعمولات + تصدير", cat: "financial", icon: FileBarChart, page: "financial-report", exportId: "financial-report", permKey: "financial-report" },
  { id: "cashflow", en: "Cash Flow Statement", ar: "قائمة التدفقات النقدية", dEn: "Operating / investing / financing flows (in Accounting → Statements)", dAr: "التدفقات التشغيلية/الاستثمارية/التمويلية (في الحسابات ← القوائم المالية)", cat: "financial", icon: Wallet, page: "accounting", section: "statements", permKey: "accounting" },
  { id: "acc-dashboard", en: "Accounting Dashboard", ar: "لوحة تحكم الحسابات", dEn: "Liquidity, receivables, payables, assets and alerts", dAr: "السيولة والذمم والأصول والتنبيهات المحاسبية", cat: "financial", icon: LayoutDashboard, page: "accounting", section: "dashboard", permKey: "accounting" },
  { id: "journal-center", en: "Journal Entries Center", ar: "مركز القيود المحاسبية", dEn: "Entries, approvals, reversals, recurring and review", dAr: "القيود والاعتماد والعكس والمتكررة والمراجعة", cat: "financial", icon: BookOpen, page: "accounting", section: "journal", permKey: "accounting" },

  // Sales
  { id: "sales-recon", en: "Sales Reconciliation", ar: "تسوية المبيعات", dEn: "System vs collection + VAT and channel shares", dAr: "مطابقة السيستم بالتحصيل + الضريبة ونِسَب القنوات", cat: "sales", icon: BarChart3, page: "sales-reconciliation", exportId: "sales-reconciliation", permKey: "sales-reconciliation" },
  { id: "sales-summary", en: "Sales Summary", ar: "ملخص المبيعات", dEn: "Sales and order totals", dAr: "إجماليات المبيعات والطلبات", cat: "sales", icon: TrendingUp, page: "reports", permKey: "reports" },
  { id: "sales-by-branch", en: "Sales by Branch", ar: "المبيعات حسب الفرع", dEn: "Sales distribution across branches", dAr: "توزيع المبيعات على الفروع", cat: "sales", icon: BarChart3, page: "business-analytics", permKey: "business-analytics" },
  { id: "sales-returns", en: "Sales Returns", ar: "مرتجعات المبيعات", dEn: "Returns and their revenue impact", dAr: "المرتجعات وأثرها على الإيراد", cat: "sales", icon: ShoppingCart, page: "accounting", section: "sales", permKey: "accounting" },

  // Purchases
  { id: "purchase-invoices", en: "Purchase Invoices", ar: "فواتير المشتريات", dEn: "All purchase invoices in the period", dAr: "كل فواتير الشراء خلال الفترة", cat: "purchases", icon: FileText, page: "purchase-invoices", permKey: "purchase-invoices" },
  { id: "purchase-returns", en: "Purchase Returns", ar: "مرتجعات المشتريات", dEn: "Supplier returns", dAr: "مرتجعات الموردين", cat: "purchases", icon: ShoppingCart, page: "purchase-returns", permKey: "purchase-returns" },
  { id: "supplier-payments", en: "Supplier Payments", ar: "مدفوعات الموردين", dEn: "Payment vouchers and invoice settlement", dAr: "سندات الصرف وتسوية الفواتير", cat: "purchases", icon: Wallet, page: "supplier-payments", permKey: "supplier-payments" },
  { id: "supplier-balances", en: "Supplier Balances", ar: "أرصدة الموردين", dEn: "Outstanding per supplier", dAr: "المستحق لكل مورد", cat: "purchases", icon: Users, page: "accounting", section: "parties", permKey: "accounting" },
  { id: "purchases-report", en: "Purchases Report", ar: "تقرير المشتريات", dEn: "Purchase analysis + price changes + categories", dAr: "تحليل الشراء + تغيّر الأسعار + التصنيفات", cat: "purchases", icon: FileBarChart, page: "purchases", exportId: "purchases", permKey: "purchases" },

  // Inventory
  { id: "inv-valuation", en: "Inventory Valuation", ar: "تقييم المخزون", dEn: "Stock value at cost per item", dAr: "قيمة المخزون بالتكلفة لكل صنف", cat: "inventory", icon: Package, page: "inventory", permKey: "inventory" },
  { id: "stock-movement", en: "Stock Movement", ar: "حركة المخزون", dEn: "Items in/out", dAr: "دخول/خروج الأصناف", cat: "inventory", icon: Activity, page: "inventory", permKey: "inventory" },
  { id: "low-stock", en: "Low Stock", ar: "أصناف منخفضة المخزون", dEn: "Items needing reorder", dAr: "ما يحتاج إعادة طلب", cat: "inventory", icon: Package, page: "inventory", permKey: "inventory" },
  { id: "out-stock", en: "Out of Stock", ar: "أصناف نافدة", dEn: "Items that reached zero", dAr: "الأصناف التي بلغ رصيدها صفرًا", cat: "inventory", icon: Package, page: "inventory", permKey: "inventory" },
  { id: "stock-adjust", en: "Stock Adjustments", ar: "تسويات المخزون", dEn: "Counts and documented adjustments", dAr: "الجرد والتسويات الموثّقة", cat: "inventory", icon: Activity, page: "stock-adjustments", permKey: "stock-adjustments" },

  // Parties
  { id: "customers", en: "Customers", ar: "العملاء", dEn: "Customer list and balances", dAr: "قائمة العملاء وأرصدتهم", cat: "parties", icon: Users, page: "accounting", section: "parties", permKey: "accounting" },
  { id: "suppliers", en: "Suppliers", ar: "الموردون", dEn: "Supplier list and balances", dAr: "قائمة الموردين وأرصدتهم", cat: "parties", icon: Users, page: "accounting", section: "parties", permKey: "accounting" },
  { id: "statement", en: "Account Statement", ar: "كشف حساب", dEn: "Customer/supplier movement over a period", dAr: "حركة عميل/مورد خلال فترة", cat: "parties", icon: BookOpen, page: "accounting", section: "ledger", permKey: "accounting" },

  // Operational
  { id: "fixed-exp", en: "Fixed Expenses", ar: "المصروفات الثابتة", dEn: "Salaries, expenses and break-even", dAr: "الرواتب والمصروفات ونقطة التعادل", cat: "operational", icon: Wallet, page: "fixed-expenses", exportId: "fixed-expenses", permKey: "fixed-expenses" },
  { id: "branch-compare", en: "Branch Comparison", ar: "مقارنة الفروع", dEn: "Branch performance side by side", dAr: "أداء الفروع جنبًا إلى جنب", cat: "operational", icon: BarChart3, page: "business-analytics", permKey: "business-analytics" },
  { id: "daily-ops", en: "Daily Operations", ar: "العمليات اليومية", dEn: "Today's activity across modules", dAr: "نشاط اليوم عبر الوحدات", cat: "operational", icon: Activity, page: "reports", permKey: "reports" },
];

const loadLS = (k: string): string[] => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } };
const saveLS = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* noop */ } };
const todayStr = (): string => new Date().toISOString().slice(0, 10);
const RANGES: { k: HubRangeKey; en: string; ar: string }[] = [
  { k: "month", en: "This month", ar: "هذا الشهر" }, { k: "last_month", en: "Last month", ar: "الشهر الماضي" },
  { k: "quarter", en: "Quarter", ar: "الربع" }, { k: "year", en: "Year", ar: "السنة" }, { k: "custom", en: "Custom", ar: "نطاق مخصص" },
];
const MONTHS_AR = ["ينا", "فبر", "مار", "أبر", "ماي", "يون", "يول", "أغس", "سبت", "أكت", "نوف", "ديس"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function ReportsHubPage({ setPage, setAccSection }: Props) {
  const { t, lang, isRTL } = useLang();
  const { permissions, ownedShopId, branches } = (useAuth() as any) ?? {};
  const allowed = (p?: Page) => !p || !permissions || permissions.includes(p);
  const Arrow = isRTL ? ArrowLeft : ArrowRight;
  const rT = (r: Rpt) => (lang === "ar" ? r.ar : r.en);
  const rD = (r: Rpt) => (lang === "ar" ? r.dAr : r.dEn);

  const allBranches: BranchRef[] = Array.isArray(branches) ? branches : [];
  const multiBranch = allBranches.length > 1;
  const branchName = (id: number) => allBranches.find((x) => Number(x.id) === id)?.name || `#${id}`;

  // ── الفترة والفرع ──
  const [rkey, setRkey] = useState<HubRangeKey>("month");
  const [cFrom, setCFrom] = useState(""); const [cTo, setCTo] = useState("");
  const range = useMemo(() => hubRange(rkey, todayStr(), cFrom && cTo ? { from: cFrom, to: cTo } : undefined), [rkey, cFrom, cTo]);
  const rangeFrom = range.from, rangeTo = range.to;
  const [branchSel, setBranchSel] = useState<number | "">("");
  const branchId = multiBranch && branchSel !== "" ? Number(branchSel) : null;
  const chosen: BranchRef[] = useMemo(() => (branchId != null ? allBranches.filter((x) => Number(x.id) === branchId) : allBranches), [branchId, allBranches]);

  // ── الشريط الجانبي والبحث والمفضلة ──
  const [side, setSide] = useState<string>("dashboard");
  const [q, setQ] = useState("");
  const [fav, setFav] = useState<string[]>(() => loadLS("mihwar_rpt_fav"));
  const [recent, setRecent] = useState<string[]>(() => loadLS("mihwar_rpt_recent"));
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ t: "ok" | "err"; x: string } | null>(null);
  const toggleFav = (id: string) => setFav((p) => { const n = p.includes(id) ? p.filter((x) => x !== id) : [...p, id]; saveLS("mihwar_rpt_fav", n); return n; });
  const addRecent = (id: string) => setRecent((p) => { const n = [id, ...p.filter((x) => x !== id)].slice(0, 6); saveLS("mihwar_rpt_recent", n); return n; });
  const byId = (id: string) => REPORTS.find((r) => r.id === id);

  const open = (r: Rpt) => {
    if (r.soon) { setMsg({ t: "err", x: t("This report is under development — coming soon.", "هذا التقرير قيد التطوير — قريبًا بإذن الله.") }); return; }
    addRecent(r.id);
    if (r.section) { setAccSection?.(r.section); setPage("accounting"); }
    else if (r.page) { try { sessionStorage.setItem("mihwar_open_tab", r.page); } catch { /* noop */ } setPage(r.page); }
  };
  const openId = (id: string) => { const r = byId(id); if (r) open(r); };

  const runExport = async (r: Rpt, mode: ExportMode) => {
    const fn = r.exportId ? EXPORTERS[r.exportId] : undefined;
    if (!fn) return;
    setBusy(`${r.id}-${mode}`); setMsg(null);
    try {
      const picks = chosen.length ? chosen : (ownedShopId ? [{ id: ownedShopId, name: "" }] : []);
      let res;
      if (picks.length === 0) res = { ok: false, rows: 0, msg: t("Select at least one branch.", "اختر فرعًا واحدًا على الأقل.") };
      else if (picks.length === 1) res = await fn(picks[0].id, rangeFrom, rangeTo, mode);
      else res = await exportConsolidated(r.exportId!, picks, rangeFrom, rangeTo, mode);
      if (!res.ok) setMsg({ t: "err", x: res.msg || t("Could not generate the report.", "تعذّر إنشاء التقرير.") });
      else setMsg({ t: "ok", x: `${t("Report generated", "تم إنشاء التقرير")} (${res.rows}) ${rangeFrom} → ${rangeTo}.` });
    } catch (e: any) { setMsg({ t: "err", x: t("Export error: ", "خطأ أثناء التصدير: ") + (e?.message || e) }); }
    finally { setBusy(""); }
  };

  // ── بيانات اللوحة: تُحمَّل مرة (قيود/حسابات/أطراف/خزائن/أصول) وتُحسب بحسب الفترة والفرع ──
  type Base = { orgId: number; accounts: Awaited<ReturnType<typeof DB.fetchAccounts>>; parties: Awaited<ReturnType<typeof DB.fetchParties>>; treasuries: Awaited<ReturnType<typeof DB.fetchTreasuries>>; assets: Awaited<ReturnType<typeof DB.fetchAssets>>; entries: JEntry[]; truncated: boolean; error: string | null };
  const [base, setBase] = useState<Base | null>(null);
  const [tick, setTick] = useState(0);
  const [baseLoading, setBaseLoading] = useState(true);
  useEffect(() => {
    let alive = true; setBaseLoading(true);
    (async () => {
      try {
        const org = await DB.getOrgForBranch(ownedShopId ?? null); if (!org || !alive) { if (alive) setBaseLoading(false); return; }
        const [es, accounts, parties, treasuries, assets] = await Promise.all([fetchEntriesPaged(org.id, "2000-01-01", "2099-12-31", null), DB.fetchAccounts(org.id), DB.fetchParties(org.id), DB.fetchTreasuries(org.id), DB.fetchAssets(org.id, null)]);
        if (!alive) return;
        setBase({ orgId: org.id, accounts, parties, treasuries, assets, entries: es.rows as unknown as JEntry[], truncated: es.truncated, error: es.error });
      } catch (e) { if (alive) setBase(null); setMsg({ t: "err", x: String((e as Error)?.message || e) }); }
      if (alive) setBaseLoading(false);
    })();
    return () => { alive = false; };
  }, [ownedShopId, tick]);

  const d: DashData | null = useMemo(() => base ? computeDash({ entries: base.entries, accounts: base.accounts, parties: base.parties, treasuries: base.treasuries, assets: base.assets as never, from: rangeFrom, to: rangeTo, branchId, truncated: base.truncated, today: todayStr(), accName: (a) => (lang === "ar" ? a.name : a.name_en || a.name) }) : null, [base, rangeFrom, rangeTo, branchId, lang]);

  type Inv = { sales: number; purchases: number; byBranch: { label: string; value: number }[]; lowStock: number; truncated: boolean; error: string | null };
  const [inv, setInv] = useState<Inv | null>(null);
  const shopIds = useMemo(() => (branchId != null ? [branchId] : allBranches.length ? allBranches.map((x) => Number(x.id)) : ownedShopId ? [Number(ownedShopId)] : []), [branchId, allBranches, ownedShopId]);
  useEffect(() => {
    if (!base) return; let alive = true; setInv(null);
    (async () => {
      const [sl, pu, pr] = await Promise.all([fetchSalesPaged(base.orgId, rangeFrom, rangeTo, branchId), fetchPurchasesPaged(base.orgId, rangeFrom, rangeTo, branchId), fetchProductsPaged(shopIds)]);
      if (!alive) return;
      const sum = (rows: { status?: string | null; total?: number | null }[]) => rows.filter((x) => isLiveInvoice(x.status)).reduce((a, x) => a + (Number(x.total) || 0), 0);
      setInv({ sales: sum(sl.rows), purchases: sum(pu.rows), byBranch: salesByBranch(sl.rows, isLiveInvoice, branchName), lowStock: lowStockCount(pr.rows), truncated: sl.truncated || pu.truncated || pr.truncated, error: sl.error || pu.error || pr.error });
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, rangeFrom, rangeTo, branchId, shopIds]);

  const refresh = useCallback(() => { setTick((x) => x + 1); setMsg(null); }, []);

  // ── قوائم التقارير ──
  const ok = (r: Rpt) => allowed(r.permKey);
  const list = useMemo(() => listFor(REPORTS, side, q, fav, ok), [side, q, fav, permissions]);
  const counts = useMemo(() => sideCounts(REPORTS, fav, ok), [fav, permissions]);
  const favReports = fav.map(byId).filter((r): r is Rpt => !!r && ok(r));
  const recentReports = recent.map(byId).filter((r): r is Rpt => !!r && ok(r));
  const showList = side !== "dashboard" || q.trim() !== "";
  const catOf = (k: string) => CATS.find((c) => c.k === k);

  const Row = ({ r }: { r: Rpt }) => {
    const Icon = r.icon; const isFav = fav.includes(r.id); const hasExport = !!(r.exportId && EXPORTERS[r.exportId]);
    return (
      <div className="flex flex-wrap items-center gap-3 px-3 py-2.5 border-b border-slate-800 last:border-0 hover:bg-slate-800/40" data-testid={`hub-row-${r.id}`}>
        <span className="w-9 h-9 rounded-xl bg-slate-800/60 border border-slate-700 flex items-center justify-center text-blue-400 shrink-0"><Icon size={16} /></span>
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex items-center gap-1.5"><h3 className="text-sm font-bold text-white truncate">{rT(r)}</h3>{r.soon && <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-bold shrink-0">{t("Soon", "قريبًا")}</span>}</div>
          <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">{rD(r)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={() => open(r)} disabled={r.soon} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/90 text-white text-xs font-bold hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed">{t("Open", "فتح")} <Arrow size={13} /></button>
          {hasExport && (<>
            <button onClick={() => runExport(r, "pdf")} disabled={!!busy} title="PDF" className="px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-300 text-[11px] font-bold disabled:opacity-40">{busy === `${r.id}-pdf` ? "…" : "PDF"}</button>
            <button onClick={() => runExport(r, "excel")} disabled={!!busy} title="Excel" className="px-2 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 disabled:opacity-40"><Download size={13} /></button>
          </>)}
          <button onClick={() => toggleFav(r.id)} title={t("Favorite", "مفضّلة")} aria-pressed={isFav} className={isFav ? "text-amber-400" : "text-slate-500 hover:text-slate-300"}><Star size={16} fill={isFav ? "currentColor" : "none"} /></button>
        </div>
      </div>
    );
  };

  const sideItem = (k: string, label: string, Icon: any, color: string, n?: number) => (
    <button key={k} type="button" onClick={() => { setSide(k); setQ(""); setMsg(null); }} data-testid={`hub-side-${k}`} aria-current={side === k && !q ? "page" : undefined}
      className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-start whitespace-nowrap ${side === k && !q ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}>
      <Icon size={15} className={side === k && !q ? "text-white" : color} /><span className="flex-1 truncate">{label}</span>
      {n != null && <span className={`text-[10px] tabular-nums ${side === k && !q ? "text-blue-100" : "text-slate-500"}`}>{n}</span>}
    </button>
  );

  const loading = baseLoading || !d;
  const incomeMonths = d?.monthly ?? [];
  const maxM = Math.max(1, ...incomeMonths.map((m) => Math.max(m.revenue, m.expense)));
  const err = base?.error || inv?.error || null;

  return (
    <div className="p-4 lg:p-6 min-h-screen" dir={isRTL ? "rtl" : "ltr"} data-rpt data-testid="hub-page">
      <header className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark size={36} />
          <div className="min-w-0"><h1 className="text-xl font-black text-white leading-tight">{t("Reporting Center", "مركز التقارير")}</h1>
            <p className="text-slate-400 text-xs mt-0.5">{t("Dashboard and all reports in one place.", "لوحة بيانات وكل التقارير في مكان واحد.")}</p></div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={15} className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input data-testid="hub-search" aria-label={t("Search reports", "ابحث عن تقرير")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search reports…", "ابحث عن تقرير…")} className="bg-slate-900 border border-slate-700 rounded-xl text-white ps-3 pe-9 py-2 text-sm w-56 outline-none focus:border-blue-500" />
          </div>
          <button onClick={refresh} title={t("Refresh", "تحديث")} aria-label={t("Refresh", "تحديث")} data-testid="hub-reset" className="p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"><RefreshCw size={15} className={baseLoading ? "animate-spin" : ""} /></button>
        </div>
      </header>

      <div className="flex flex-col md:flex-row gap-4 items-start">
        {/* الشريط الجانبي (يمين في العربية) */}
        <nav aria-label={t("Report categories", "تصنيفات التقارير")} className={`${CARD} p-2 md:w-56 w-full shrink-0 flex md:flex-col gap-1 overflow-x-auto md:overflow-visible md:sticky md:top-4`} data-testid="hub-side">
          {sideItem("dashboard", t("Dashboard", "لوحة عامة"), LayoutDashboard, "text-blue-400")}
          {sideItem("favorites", t("Favorites", "المفضّلة"), Star, "text-amber-400", counts.favorites ?? 0)}
          <div className="hidden md:block h-px bg-slate-800 my-1" />
          {CATS.map((c) => sideItem(c.k, lang === "ar" ? c.ar : c.en, c.icon, c.color, counts[c.k] ?? 0))}
        </nav>

        <main className="flex-1 min-w-0 w-full space-y-4">
          {/* شريط الفلاتر */}
          <div className={`${CARD} p-3 flex flex-wrap items-end gap-3`} data-testid="hub-filters">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Period", "الفترة")}>
              {RANGES.map((r) => (
                <button key={r.k} type="button" aria-pressed={rkey === r.k} onClick={() => setRkey(r.k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${rkey === r.k ? "bg-blue-600 text-white border-blue-500" : "bg-slate-950 text-slate-300 border-slate-700 hover:text-white"}`}>{lang === "ar" ? r.ar : r.en}</button>
              ))}
            </div>
            {rkey === "custom" && (<>
              <div className="flex flex-col gap-1"><label className="text-[10px] text-slate-400 font-bold">{t("From", "من")}</label><DatePicker value={cFrom} onChange={(e) => setCFrom(e.target.value)} /></div>
              <div className="flex flex-col gap-1"><label className="text-[10px] text-slate-400 font-bold">{t("To", "إلى")}</label><DatePicker value={cTo} onChange={(e) => setCTo(e.target.value)} /></div>
            </>)}
            {multiBranch && (
              <div className="min-w-[170px]"><SearchSelect<number> value={branchSel} onChange={(v) => setBranchSel(v === "" ? "" : Number(v))} emptyLabel={t("All branches", "كل الفروع")} className="bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-xs flex items-center justify-between gap-2 text-start" testId="hub-branch" options={allBranches.map((x) => ({ value: Number(x.id), label: x.name }))} /></div>
            )}
            <div className="ms-auto text-[11px] text-slate-400">{t("Period", "الفترة")}: <b className="text-slate-200 [direction:ltr] inline-block">{rangeFrom} → {rangeTo}</b></div>
          </div>

          {err && <Warn>{t("Some figures could not be loaded: ", "تعذّر تحميل بعض الأرقام: ")}{err}</Warn>}
          {(base?.truncated || inv?.truncated) && <div data-testid="hub-truncated"><Warn>{t("Data volume exceeds the loading limit — figures may be incomplete.", "حجم البيانات يتجاوز حدّ التحميل — قد تكون الأرقام ناقصة.")}</Warn></div>}
          {msg && <div className={`rounded-xl px-4 py-2.5 text-sm font-bold border ${msg.t === "ok" ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-300" : "bg-amber-500/10 border-amber-500/20 text-amber-300"}`}>{msg.t === "ok" ? "✓ " : "⚠️ "}{msg.x}</div>}

          {showList ? (
            <section className={`${CARD} overflow-hidden`} aria-label={t("Reports", "التقارير")}>
              <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2">
                <h2 className="text-sm font-black text-white">{q.trim() ? t("Search results", "نتائج البحث") : side === "favorites" ? t("Favorites", "المفضّلة") : (lang === "ar" ? catOf(side)?.ar : catOf(side)?.en)}</h2>
                <span className="text-[11px] text-slate-500">({list.length})</span>
              </div>
              {list.length === 0 ? <div className="p-10 text-center text-slate-400 text-sm">{side === "favorites" && !q.trim() ? t("No favorites yet — tap the star on any report.", "لا توجد مفضّلة بعد — اضغط النجمة على أي تقرير.") : t("No matching reports.", "لا توجد تقارير مطابقة.")}</div> : list.map((r) => <Row key={r.id} r={r} />)}
            </section>
          ) : (<>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5" data-testid="hub-head">
              <Kpi id="hk-revenue" label={t("Revenue (ledger)", "الإيراد (الدفتر)")} value={loading ? "…" : money(d!.income.revenue.total)} tone="emerald" icon={DollarSign} deltaPct={d ? changePct(d.income.revenue.total, d.income.revenue.prevTotal) ?? undefined : undefined} onClick={() => openId("pnl")} />
              <Kpi id="hk-net" label={t("Net profit (ledger)", "صافي الربح (الدفتر)")} value={loading ? "…" : money(d!.income.net)} tone={d && d.income.net < 0 ? "red" : "blue"} icon={TrendingUp} deltaPct={d ? changePct(d.income.net, d.income.prevNet) ?? undefined : undefined} onClick={() => openId("pnl")} />
              <Kpi id="hk-sales" label={t("Sales invoices", "فواتير المبيعات")} value={inv ? money(inv.sales) : "…"} tone="sky" icon={Receipt} onClick={() => setPage("business-analytics")} />
              <Kpi id="hk-purch" label={t("Purchase invoices", "فواتير المشتريات")} value={inv ? money(inv.purchases) : "…"} tone="amber" icon={ShoppingCart} onClick={() => setPage("purchase-invoices")} />
              <Kpi id="hk-ar" label={t("Customer receivables", "ذمم العملاء")} value={loading ? "…" : money(d!.receivables.total)} hint={d ? `${d.receivables.holders} ${t("customers", "عميل")}` : undefined} tone="indigo" icon={Users} onClick={() => openId("ar")} />
              <Kpi id="hk-ap" label={t("Supplier payables", "ذمم الموردين")} value={loading ? "…" : money(d!.payables.total)} hint={d ? `${d.payables.holders} ${t("suppliers", "مورد")}` : undefined} tone="red" icon={Users} onClick={() => openId("ap")} />
              <Kpi id="hk-cash" label={t("Liquidity (cash & banks)", "السيولة (نقد وبنوك)")} value={loading ? "…" : money(d!.liquidity.total)} tone={d && d.liquidity.total < 0 ? "red" : "emerald"} icon={Wallet} onClick={() => openId("acc-dashboard")} />
              <Kpi id="hk-low" label={t("Low-stock items", "أصناف منخفضة المخزون")} value={inv ? String(inv.lowStock) : "…"} tone={inv && inv.lowStock > 0 ? "amber" : "slate"} icon={Package} onClick={() => openId("low-stock")} />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              <section className={`${CARD} p-4`} aria-label={t("Revenue vs expenses", "الإيراد مقابل المصروفات")}>
                <div className="flex items-center justify-between mb-3"><h2 className="text-sm font-black text-white">{t("Revenue vs expenses (by month)", "الإيراد مقابل المصروفات (شهريًا)")}</h2>
                  <span className="flex items-center gap-3 text-[10px] text-slate-400"><span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-blue-500 inline-block" />{t("Revenue", "الإيراد")}</span><span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-slate-500 inline-block" />{t("Expenses", "المصروفات")}</span></span></div>
                <div className="flex items-end gap-1.5 h-36" dir="ltr" data-testid="hub-monthly">
                  {incomeMonths.map((m) => (
                    <div key={m.month} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${(lang === "ar" ? MONTHS_AR : MONTHS_EN)[m.month - 1]}: ${money(m.revenue)} / ${money(m.expense)}`}>
                      <div className="flex items-end gap-0.5 h-28 w-full justify-center">
                        <i className="w-2 rounded-t bg-blue-500 block" style={{ height: `${Math.round((m.revenue / maxM) * 100)}%` }} />
                        <i className="w-2 rounded-t bg-slate-500 block" style={{ height: `${Math.round((m.expense / maxM) * 100)}%` }} />
                      </div>
                      <span className="text-[9px] text-slate-400">{(lang === "ar" ? MONTHS_AR : MONTHS_EN)[m.month - 1]}</span>
                    </div>
                  ))}
                  {!incomeMonths.length && <div className="m-auto text-xs text-slate-500">{loading ? t("Loading…", "جارٍ التحميل…") : t("No data", "لا بيانات")}</div>}
                </div>
              </section>
              <section className={`${CARD} p-4`} aria-label={t("Sales by branch", "المبيعات حسب الفرع")}>
                <h2 className="text-sm font-black text-white mb-3">{t("Sales by branch", "المبيعات حسب الفرع")}</h2>
                {inv ? (inv.byBranch.length ? <BarsH data={inv.byBranch} /> : <p className="text-xs text-slate-500">{t("No sales in this period.", "لا مبيعات في هذه الفترة.")}</p>) : <p className="text-xs text-slate-500">{t("Loading…", "جارٍ التحميل…")}</p>}
              </section>
              <section className={`${CARD} p-4`} aria-label={t("Top expenses", "أعلى المصروفات")}>
                <h2 className="text-sm font-black text-white mb-3">{t("Top expenses", "أعلى المصروفات")}</h2>
                {d ? (d.expenseTop.length ? <BarsH data={d.expenseTop.slice(0, 5)} color="#f59e0b" /> : <p className="text-xs text-slate-500">{t("No expenses in this period.", "لا مصروفات في هذه الفترة.")}</p>) : <p className="text-xs text-slate-500">{t("Loading…", "جارٍ التحميل…")}</p>}
              </section>
              <section className={`${CARD} p-4`} aria-label={t("Highest customer balances", "أعلى أرصدة العملاء")}>
                <h2 className="text-sm font-black text-white mb-3">{t("Highest customer balances", "أعلى أرصدة العملاء")}</h2>
                {d ? (d.receivables.top.length ? <BarsH data={d.receivables.top.slice(0, 5).map((p) => ({ label: p.name, value: p.balance }))} color="#6366f1" /> : <p className="text-xs text-slate-500">{t("No receivables.", "لا ذمم مدينة.")}</p>) : <p className="text-xs text-slate-500">{t("Loading…", "جارٍ التحميل…")}</p>}
              </section>
            </div>

            {(favReports.length > 0 || recentReports.length > 0) && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {favReports.length > 0 && <section className={`${CARD} overflow-hidden`}><div className="px-4 py-2.5 border-b border-slate-800 flex items-center gap-2 text-xs font-black text-white"><Star size={14} className="text-amber-400" />{t("Favorites", "المفضّلة")}</div>{favReports.slice(0, 4).map((r) => <Row key={r.id} r={r} />)}</section>}
                {recentReports.length > 0 && <section className={`${CARD} overflow-hidden`}><div className="px-4 py-2.5 border-b border-slate-800 flex items-center gap-2 text-xs font-black text-white"><Clock size={14} className="text-blue-400" />{t("Recently used", "المستخدَمة مؤخرًا")}</div>{recentReports.slice(0, 4).map((r) => <Row key={r.id} r={r} />)}</section>}
              </div>
            )}
          </>)}
        </main>
      </div>
    </div>
  );
}
