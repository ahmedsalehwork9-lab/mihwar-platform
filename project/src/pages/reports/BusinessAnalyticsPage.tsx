// =============================================================
// src/pages/reports/BusinessAnalyticsPage.tsx
// لوحة تحليلات الأعمال — للإدارة واتخاذ القرار. بيانات حقيقية فقط (بلا أرقام تجريبية).
// مؤشرات الربح من قائمة الدخل المحاسبية (القيود المُرحّلة، نفس منطق «الحسابات») فلا يحدث ازدواج في التكلفة؛
// ومؤشرات المبيعات/المشتريات من الفواتير، مع بطاقة مطابقة تكشف أي فرق بين الفواتير والدفتر.
// ثنائي اللغة · الثيمان · فترات جاهزة · تحميل بصفحات مع تحذير القصّ · تصدير Excel وطباعة.
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DollarSign, TrendingUp, TrendingDown, ShoppingCart, Receipt, Package, Layers, Users, BarChart3, Building2, Boxes, Scale, Percent, CheckCircle2, AlertTriangle,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLang } from "../../context/LanguageContext";
import * as DB from "../lib/accountingDb";
import { fetchEntriesPaged } from "../accounting/journal/journalApi";
import { previousPeriod, changePct } from "../accounting/statements/statementsLogic";
import type { Page } from "../../components/Layout";
import { ymd } from "../alerts/alertsLogic";
import { money, fmtInt, CARD, Loading, Warn, SectionCard, Kpi, LineDual, Donut, DataTable, PeriodBar, OutBtns, PageHead } from "./reportingKit";
import { aggregateAnalytics, dailySalesAvg, dayExtremes, inventoryHealth, periodIncome, reconcileRevenue, rangeFor, type RangeKey } from "./reportsLogic";
import { fetchJournalPurchaseScope, fetchJournalSaleScope, fetchProductsPaged, fetchPurchasesPaged, fetchSalesPaged, type Paged } from "./reportsApi";
import CogsEntryDialog from "./cogsEntry/CogsEntryDialog";
import { descendantsOf, journalSales, ledgerSalesReturns, revenueFamily } from "./journalSales";
import { journalPurchases, netPurchaseRows, purchaseScope, sumTotal } from "./journalPurchases";
import { exportBook, printReportDoc, stamp } from "./reportsOut";

type Props = { onNavigate?: (p: Page) => void; onSection?: (s: string) => void };
const KEYS: RangeKey[] = ["month", "prev_month", "quarter", "year", "last_year", "custom"];
const PAY: Record<string, [string, string]> = { cash: ["Cash", "نقدي"], credit: ["Credit", "آجل"], partial: ["Partial", "جزئي"], card: ["Card", "بطاقة"], split: ["Split", "مقسّم"], journal: ["Journal entries", "قيود يومية"] };
const PAY_COLORS = ["#10b981", "#3b82f6", "#f59e0b", "#a855f7", "#ef4444", "#06b6d4"];

export default function BusinessAnalyticsPage({ onNavigate, onSection }: Props) {
  const { t, lang } = useLang();
  const { ownedShopId, branches } = (useAuth() as unknown as { ownedShopId: number | null; branches: { id: number; name: string }[] }) ?? { ownedShopId: null, branches: [] };
  const branchList = useMemo(() => (Array.isArray(branches) ? branches : []), [branches]);
  const branchName = useCallback((id: number | null) => (id == null ? "—" : branchList.find((b) => b.id === id)?.name || `${t("Branch", "فرع")} ${id}`), [branchList, t]);

  const today = ymd(new Date());
  const [org, setOrg] = useState<{ id: number; name: string } | null | undefined>(undefined);
  const [range, setRange] = useState<RangeKey>("month");
  const [cFrom, setCFrom] = useState(today.slice(0, 8) + "01");
  const [cTo, setCTo] = useState(today);
  const [fBranch, setFBranch] = useState("");
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const [data, setData] = useState<{ sales: Paged<DB.GLSalesInvoice>; purch: Paged<DB.GLPurchaseInvoice>; pSales: Paged<DB.GLSalesInvoice>; pPurch: Paged<DB.GLPurchaseInvoice>; ent: { rows: DB.EntryWithLines[]; truncated: boolean; error: string | null }; accounts: DB.GLAccount[]; stock: Paged<import("./reportsLogic").StockProd>; jscope: { rev: number[]; vat: number[]; returnEntryIds: number[] }; pscope: { map: { role: string; account_id: number }[]; returnEntryIds: number[] } } | null>(null);

  const { from, to } = useMemo(() => rangeFor(range, today, { from: cFrom, to: cTo }), [range, today, cFrom, cTo]);
  const branchId = fBranch ? Number(fBranch) : null;
  const scopeShops = useMemo(() => (branchId ? [branchId] : branchList.length ? branchList.map((b) => b.id) : ownedShopId ? [ownedShopId] : []), [branchId, branchList, ownedShopId]);

  useEffect(() => { let al = true; (async () => { const o = await DB.getOrgForBranch(ownedShopId ?? null); if (al) setOrg(o); })(); return () => { al = false; }; }, [ownedShopId]);

  const reload = useCallback(async () => {
    if (!org) return; const my = ++seq.current; setLoading(true);
    const pp = previousPeriod(from, to);
    const [sales, purch, pSales, pPurch, ent, accounts, stock, jscope, pscope] = await Promise.all([
      fetchSalesPaged(org.id, from, to, branchId), fetchPurchasesPaged(org.id, from, to, branchId),
      fetchSalesPaged(org.id, pp.from, pp.to, branchId), fetchPurchasesPaged(org.id, pp.from, pp.to, branchId),
      fetchEntriesPaged(org.id, pp.from, to, branchId), DB.fetchAccounts(org.id), fetchProductsPaged(scopeShops), fetchJournalSaleScope(org.id), fetchJournalPurchaseScope(org.id),
    ]);
    if (my !== seq.current) return;
    setData({ sales, purch, pSales, pPurch, ent, accounts, stock, jscope, pscope }); setLoading(false);
  }, [org, from, to, branchId, scopeShops]);
  useEffect(() => { void reload(); }, [reload]);

  const calc = useMemo(() => {
    if (!data) return null;
    const pp = previousPeriod(from, to);
    // مبيعات القيود اليومية المُرحّلة غير المرتبطة بفاتورة تُدمج مع الفواتير (المسودات خارج الحساب)
    const linked = new Set<number>(data.jscope.returnEntryIds);
    for (const x of [...data.sales.rows, ...data.pSales.rows]) if (x.entry_id != null) linked.add(Number(x.entry_id));
    const revIds = revenueFamily(data.jscope.rev, data.accounts), vatIds = descendantsOf(data.jscope.vat, data.accounts);
    const jCur = journalSales(data.ent.rows, revIds, vatIds, linked, from, to, branchId), jPrev = journalSales(data.ent.rows, revIds, vatIds, linked, pp.from, pp.to, branchId);
    const jTotal = Math.round(jCur.reduce((s, x) => s + (x.total ?? 0), 0) * 100) / 100;
    // مشتريات القيود (شراء من مخزون إلى مورد/بنك/خزنة) ومردوداتها: تُدمج صافيةً مع فواتير الشراء؛ تحويلات المخزون بين الفروع مستبعدة
    const plinked = new Set<number>(data.pscope.returnEntryIds);
    for (const x of [...data.purch.rows, ...data.pPurch.rows]) if (x.entry_id != null) plinked.add(Number(x.entry_id));
    const pset = purchaseScope(data.accounts, data.pscope.map);
    const jpCur = journalPurchases(data.ent.rows, data.accounts, pset, plinked, from, to, branchId), jpPrev = journalPurchases(data.ent.rows, data.accounts, pset, plinked, pp.from, pp.to, branchId);
    const jp = { count: jpCur.purchases.length, ret: sumTotal(jpCur.returns), retPrev: sumTotal(jpPrev.returns), retCount: jpCur.returns.length, gross: sumTotal(jpCur.purchases) };
    const agg = aggregateAnalytics([...data.sales.rows, ...jCur], [...data.purch.rows, ...netPurchaseRows(jpCur)], from, to);
    const prev = aggregateAnalytics([...data.pSales.rows, ...jPrev], [...data.pPurch.rows, ...netPurchaseRows(jpPrev)], pp.from, pp.to);
    const inc = periodIncome(data.ent.rows, data.accounts, from, to, branchId, true);
    const dAvg = dailySalesAvg([...data.sales.rows, ...jCur], from, to, today), dPrev = dailySalesAvg([...data.pSales.rows, ...jPrev], pp.from, pp.to, today);
    const fam = revenueFamily(data.jscope.rev, data.accounts);
    const retCur = ledgerSalesReturns(data.ent.rows, data.accounts, fam, from, to, branchId), retPrev = ledgerSalesReturns(data.ent.rows, data.accounts, fam, pp.from, pp.to, branchId);
    const dExt = dayExtremes([...data.sales.rows, ...jCur], from, to, today);
    const jNoVat = jCur.filter((x) => (x.subtotal ?? 0) > 0 && Math.abs(x.tax_amount ?? 0) < 0.005);
    const ledgerBranches = branchId == null && branchList.length > 1
      ? branchList.map((b) => { const bi = periodIncome(data.ent.rows, data.accounts, from, to, b.id, false); return { id: b.id, revenue: bi.revenue.total, gross: bi.grossProfit, opex: bi.opex.total, net: bi.net }; }) : [];
    return { jp, jRows: jCur, ledgerBranches, retCur, retPrev, dExt, jNoVat: jNoVat.length, jNoVatNet: Math.round(jNoVat.reduce((a, x) => a + (x.subtotal ?? 0), 0) * 100) / 100, dAvg, dPrev, jTotal, jCount: jCur.length, agg, prev, inc, recon: reconcileRevenue(agg.salesNet, inc.revenue.total), health: inventoryHealth(data.stock.rows, undefined, t("Uncategorized", "غير مصنّف")) };
  }, [data, from, to, branchId, branchList, t]);

  const [cogsOpen, setCogsOpen] = useState(false);
  const costById = useMemo(() => { const m = new Map<number, number>(); for (const p of data?.stock.rows ?? []) { const id = (p as { pid?: number }).pid; if (id != null && p.cost > 0) m.set(id, p.cost); } return m; }, [data]);
  const noCogs = !!calc && !!calc.inc && calc.inc.revenue.total > 0.005 && calc.inc.cogs.lines.length === 0;
  const payLabel = (k: string) => (PAY[k] ? t(PAY[k][0], PAY[k][1]) : k);
  const dayFmt = (k: string) => (k.length === 10 ? k.slice(8) : new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US", { month: "short", timeZone: "UTC" }).format(new Date(`${k}-15T00:00:00Z`)));
  const scope = `${from} → ${to} · ${branchId ? branchName(branchId) : t("All branches", "كل الفروع")}`;
  const go = (p: Page, sec?: string) => { if (sec) onSection?.(sec); onNavigate?.(p); };

  const summaryRows = (): (string | number | null)[][] => {
    if (!calc) return []; const { agg, prev, inc } = calc; const g = (c: number, p: number) => { const x = changePct(c, p); return x == null ? "—" : `${x >= 0 ? "+" : ""}${(Math.round(x * 10) / 10).toFixed(1)}%`; };
    return [
      [t("Total sales (incl. VAT)", "إجمالي المبيعات (شامل الضريبة)"), agg.salesTotal, prev.salesTotal, g(agg.salesTotal, prev.salesTotal)],
      [t("Net sales (excl. VAT)", "صافي المبيعات (بدون ضريبة)"), agg.salesNet, prev.salesNet, g(agg.salesNet, prev.salesNet)],
      [t("Total purchases", "إجمالي المشتريات"), agg.purchasesTotal, prev.purchasesTotal, g(agg.purchasesTotal, prev.purchasesTotal)],
      [t("Revenue per ledger", "الإيراد حسب الدفتر"), inc.revenue.total, inc.revenue.prevTotal, g(inc.revenue.total, inc.revenue.prevTotal ?? 0)],
      [t("Gross profit (ledger)", "مجمل الربح (الدفتر)"), inc.grossProfit, inc.prevGross, g(inc.grossProfit, inc.prevGross ?? 0)],
      [t("Operating expenses (ledger)", "المصروفات التشغيلية (الدفتر)"), inc.opex.total, inc.opex.prevTotal, g(inc.opex.total, inc.opex.prevTotal ?? 0)],
      [t("Net profit (ledger)", "صافي الربح (الدفتر)"), inc.net, inc.prevNet, g(inc.net, inc.prevNet ?? 0)],
      [calc.jCount > 0 ? t("Transactions count", "عدد الحركات") : t("Invoices count", "عدد الفواتير"), agg.tx, prev.tx, g(agg.tx, prev.tx)],
      [t("Average daily sales (net)", "متوسط المبيعات اليومي (بدون ضريبة)"), calc.dAvg.avg, calc.dPrev.avg, g(calc.dAvg.avg, calc.dPrev.avg)],
      [calc.jCount > 0 ? t("Average transaction", "متوسط الحركة") : t("Average invoice", "متوسط الفاتورة"), agg.avgTicket, prev.avgTicket, g(agg.avgTicket, prev.avgTicket)],
      [t("Net VAT payable", "صافي الضريبة المستحقة"), agg.vatPayable, prev.vatPayable, g(agg.vatPayable, prev.vatPayable)],
    ];
  };
  const doPrint = () => { if (!calc || !org) return; void printReportDoc({ title: t("Business Analytics Summary", "ملخص تحليلات الأعمال"), subtitle: scope, cols: [{ label: t("Indicator", "المؤشر") }, { label: t("Current", "الحالي"), num: true }, { label: t("Previous period", "الفترة السابقة"), num: true }, { label: t("Change", "التغيّر") }], rows: summaryRows(), note: t("Profit figures come from posted journal entries; sales and purchases from invoices (cancelled/draft excluded).", "مؤشرات الربح من القيود المُرحّلة، والمبيعات والمشتريات من الفواتير (الملغاة والمسودات مستبعدة).") }, { orgId: org.id, shopId: ownedShopId ?? null, orgName: org.name, lang }); };
  const doExcel = () => {
    if (!calc) return; const { agg, health } = calc; const total = agg.salesTotal || 1;
    exportBook(`business-analytics-${stamp()}`, [
      { name: t("Summary", "الملخص"), cols: [t("Indicator", "المؤشر"), t("Current", "الحالي"), t("Previous period", "الفترة السابقة"), t("Change", "التغيّر")], rows: summaryRows() },
      { name: t("Trend", "الاتجاه"), cols: [agg.grain === "day" ? t("Day", "اليوم") : t("Month", "الشهر"), t("Sales", "المبيعات"), t("Purchases", "المشتريات")], rows: agg.series.map((p) => [p.key, p.sales, p.purchases]) },
      { name: t("Branches", "الفروع"), cols: [t("Branch", "الفرع"), t("Sales", "المبيعات"), t("Purchases", "المشتريات"), t("Invoices", "الفواتير"), t("Share %", "النسبة %")], rows: agg.branchRows.map((b) => [branchName(b.branch_id), b.sales, b.purchases, b.tx, Math.round((b.sales / total) * 1000) / 10]) },
      { name: t("Payment mix", "طرق الدفع"), cols: [t("Method", "الطريقة"), t("Amount", "المبلغ")], rows: agg.payMix.map((p) => [payLabel(p.k), p.value]) },
      { name: t("Top products", "أعلى المنتجات"), cols: [t("Product", "المنتج"), t("Qty", "الكمية"), t("Sales", "المبيعات")], rows: agg.topProducts.map((p) => [p.name, p.qty, p.net]) },
      { name: t("Top customers", "أعلى العملاء"), cols: [t("Customer", "العميل"), t("Sales", "المبيعات")], rows: agg.customers.map((c) => [c.name, c.total]) },
      { name: t("Top suppliers", "أعلى الموردين"), cols: [t("Supplier", "المورد"), t("Purchases", "المشتريات")], rows: agg.suppliers.map((c) => [c.name, c.total]) },
      { name: t("Inventory", "المخزون"), cols: [t("Indicator", "المؤشر"), t("Value", "القيمة")], rows: [[t("Stock value", "قيمة المخزون"), health.value], [t("Items", "الأصناف"), health.items], [t("Low stock", "منخفض"), health.low.length], [t("Out of stock", "نافد"), health.out.length]] },
    ], lang === "ar");
  };

  const truncated = !!data && (data.sales.truncated || data.purch.truncated || data.pSales.truncated || data.pPurch.truncated || data.ent.truncated || data.stock.truncated);
  const errors = data ? [data.sales.error, data.purch.error, data.ent.error, data.stock.error].filter(Boolean) as string[] : [];
  const A = calc?.agg, P = calc?.prev, I = calc?.inc, H = calc?.health, R = calc?.recon;

  return (
    <div className="p-4 lg:p-6 min-h-screen" dir={lang === "ar" ? "rtl" : "ltr"} data-rpt data-testid="analytics-page">
      <PageHead icon={BarChart3} tone="purple" title={t("Business Analytics", "لوحة تحليلات الأعمال")} sub={`${t("Management indicators from sales, purchases, the ledger and stock", "مؤشرات الإدارة من المبيعات والمشتريات والدفتر والمخزون")} — ${scope}`}>
        <PeriodBar range={range} onRange={setRange} from={cFrom} to={cTo} onFrom={setCFrom} onTo={setCTo} branches={branchList} branch={fBranch} onBranch={setFBranch} loading={loading} onRefresh={() => void reload()} keys={KEYS} />
        <OutBtns onExcel={doExcel} onPrint={doPrint} disabled={!calc || loading} />
      </PageHead>

      {org === undefined ? <Loading /> : org === null ? (
        <div className={`${CARD} p-10 text-center text-amber-400 text-sm`}>{t("The current branch is not linked to an organization — link it to enable analytics.", "الفرع الحالي غير مرتبط بمؤسسة — اربطه بمؤسسة لتفعيل التحليلات.")}</div>
      ) : loading || !calc || !A || !P || !I || !H || !R ? (
        <Loading label={t("Compiling analytics…", "جارٍ تجميع التحليلات…")} />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            {errors.length > 0 && <div data-testid="warn-error"><Warn>{t("Some data could not be loaded: ", "تعذّر تحميل بعض البيانات: ")}{errors[0]}</Warn></div>}
            {truncated && <div data-testid="warn-truncated"><Warn>{t("Data volume exceeds the loading limit — figures may be incomplete. Narrow the period or branch.", "حجم البيانات يتجاوز حدّ التحميل — قد تكون الأرقام ناقصة. ضيّق الفترة أو الفرع.")}</Warn></div>}
            {noCogs && <div data-testid="warn-cogs" className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 text-xs text-amber-300 space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-400"><AlertTriangle size={15} /> {t("Gross profit is overstated: no cost of sales recorded", "مجمل الربح مُبالَغ فيه: لا توجد تكلفة مبيعات مسجّلة")}</div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-black/5 py-1.5"><div className="text-[10px] text-slate-400">{t("Revenue (ledger)", "الإيراد (الدفتر)")}</div><div className="font-mono font-bold"><bdi dir="ltr">{money(I.revenue.total)}</bdi></div></div>
                <div className="rounded-lg bg-black/5 py-1.5"><div className="text-[10px] text-slate-400">{t("Cost of sales (51…)", "تكلفة المبيعات (51…)")}</div><div className="font-mono font-bold"><bdi dir="ltr">{money(0)}</bdi></div></div>
                <div className="rounded-lg bg-black/5 py-1.5"><div className="text-[10px] text-slate-400">{t("Gross margin shown", "هامش المجمل الظاهر")}</div><div className="font-mono font-bold"><bdi dir="ltr">100%</bdi></div></div>
              </div>
              <p className="leading-relaxed">{calc.jCount > 0
                ? t("Invoice sales on perpetual inventory post cost of sales automatically, but daily journal sales entries do not — the cost of goods sold for them must be recorded by a journal entry (opening stock + purchases − closing stock, or the item cost). Until then profit figures here are before cost of goods sold.", "مبيعات الفواتير مع المخزون المستمر تُرحّل تكلفتها تلقائيًا، أما قيود المبيعات اليومية فلا تُسجّل تكلفة بضاعتها: يلزم قيد تكلفة (مخزون أول + مشتريات − مخزون آخر، أو تكلفة الأصناف). إلى ذلك الحين أرقام الربح هنا قبل تكلفة البضاعة المباعة.")
                : t("No cost-of-sales account (51…) has movement in this period, so profit figures are before cost of goods sold.", "لا حركة على حسابات تكلفة المبيعات (51…) في هذه الفترة، فأرقام الربح قبل تكلفة البضاعة المباعة.")}</p>
              <button type="button" onClick={() => setCogsOpen(true)} data-testid="cogs-open" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-amber-500/20 text-amber-300 hover:bg-amber-500/30">{t("Create cost-of-sales draft…", "إنشاء مسودة قيد تكلفة المبيعات…")}</button>
            </div>}
            {cogsOpen && org && data && calc && <CogsEntryDialog org={{ id: org.id }} from={from} to={to} today={today} invoices={data.sales.rows as unknown as import("./cogsEntry/cogsEntryLogic").CostInvoice[]} journalRows={calc.jRows} costById={costById} branchName={branchName} onClose={() => setCogsOpen(false)} onDone={() => { void reload(); }} />}
            {calc.jNoVat > 0 && <div data-testid="warn-journal-novat"><Warn>{t(`${calc.jNoVat} daily sales journal entries (${money(calc.jNoVatNet)} net) have no output VAT. If the establishment is VAT-registered, review them before filing the VAT return.`, `${calc.jNoVat} قيد مبيعات يومي (${money(calc.jNoVatNet)} صافي) بدون ضريبة مخرجات. إن كانت المنشأة مسجّلة في ضريبة القيمة المضافة فراجعها قبل الإقرار الضريبي.`)}</Warn></div>}
            {calc.jCount > 0 && <div data-testid="note-journal-sales" className="text-[11px] text-slate-400 px-1">{t(`Sales include ${calc.jCount} posted journal entries without an invoice (${money(calc.jTotal)} incl. VAT). Drafts are excluded.`, `المبيعات تشمل ${calc.jCount} قيدًا مُرحّلًا بدون فاتورة (${money(calc.jTotal)} شامل الضريبة). المسودات مستبعدة.`)}</div>}
            {R.level === "warn" && <div data-testid="warn-recon"><Warn>{t(`Invoiced net sales differ from ledger revenue by ${money(Math.abs(R.diff))} (${R.diffPct}%). Review the sales reconciliation.`, `صافي مبيعات الفواتير يختلف عن إيراد الدفتر بمقدار ${money(Math.abs(R.diff))} (${R.diffPct}%). راجع تسوية المبيعات.`)}</Warn></div>}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
            <Kpi id="k-sales" label={t("Total sales (incl. VAT)", "إجمالي المبيعات (شامل الضريبة)")} value={money(A.salesTotal)} tone="emerald" icon={DollarSign} deltaPct={changePct(A.salesTotal, P.salesTotal) ?? undefined} prev={money(P.salesTotal)} onClick={() => go("sales-reconciliation")} />
            <Kpi id="k-snet" label={t("Net sales (excl. VAT)", "صافي المبيعات (بدون ضريبة)")} value={money(A.salesNet)} tone="emerald" icon={TrendingUp} deltaPct={changePct(A.salesNet, P.salesNet) ?? undefined} />
            <Kpi id="k-davg" label={t("Average daily sales (net)", "متوسط المبيعات اليومي (بدون ضريبة)")} value={money(calc.dAvg.avg)} tone="emerald" icon={TrendingUp} deltaPct={changePct(calc.dAvg.avg, calc.dPrev.avg) ?? undefined} hint={t(`Over ${calc.dAvg.days} day(s). Selling days only: ${money(calc.dAvg.avgActive)} (${calc.dAvg.activeDays} day(s))`, `على ${calc.dAvg.days} يوم. أيام البيع الفعلية فقط: ${money(calc.dAvg.avgActive)} (${calc.dAvg.activeDays} يوم)`)} />
            <Kpi id="k-returns" label={t("Sales returns (ledger)", "مردودات المبيعات (الدفتر)")} value={money(calc.retCur.amount)} tone="red" icon={TrendingDown} deltaPct={changePct(calc.retCur.amount, calc.retPrev.amount) ?? undefined} hint={A.salesNet + calc.retCur.amount > 0 ? t(`${Math.round((calc.retCur.amount / (A.salesNet + calc.retCur.amount)) * 1000) / 10}% of gross sales · ${calc.retCur.count} entr${calc.retCur.count === 1 ? "y" : "ies"}`, `${Math.round((calc.retCur.amount / (A.salesNet + calc.retCur.amount)) * 1000) / 10}% من المبيعات قبل المردودات · ${calc.retCur.count} قيد`) : undefined} />
            <Kpi id="k-gross" label={t("Gross profit (ledger)", "مجمل الربح (الدفتر)")} value={money(I.grossProfit)} tone="blue" icon={BarChart3} deltaPct={changePct(I.grossProfit, I.prevGross) ?? undefined} hint={I.grossMargin != null ? `${I.grossMargin}%${noCogs ? t(" · before cost of goods", " · قبل تكلفة البضاعة") : ""}` : undefined} onClick={() => go("monthly-financial")} />
            <Kpi id="k-net" label={t("Net profit (ledger)", "صافي الربح (الدفتر)")} value={money(I.net)} tone={I.net >= 0 ? "emerald" : "red"} icon={I.net >= 0 ? TrendingUp : TrendingDown} deltaPct={changePct(I.net, I.prevNet) ?? undefined} hint={I.netMargin != null ? `${I.netMargin}%${noCogs ? t(" · before cost of goods", " · قبل تكلفة البضاعة") : ""}` : undefined} onClick={() => go("monthly-financial")} />
            <Kpi id="k-purch" label={t("Total purchases (net of returns)", "إجمالي المشتريات (صافي المردودات)")} value={money(A.purchasesTotal)} tone="sky" icon={ShoppingCart} deltaPct={changePct(A.purchasesTotal, P.purchasesTotal) ?? undefined} prev={money(P.purchasesTotal)} hint={calc.jp.count > 0 || calc.jp.retCount > 0 ? t(`Includes ${calc.jp.count} journal purchase entr${calc.jp.count === 1 ? "y" : "ies"} (before returns ${money(calc.jp.gross)})`, `تشمل ${calc.jp.count} قيد مشتريات يومي (قبل المردودات ${money(calc.jp.gross)})`) : undefined} onClick={() => go("purchase-invoices")} />
            <Kpi id="k-preturns" label={t("Purchase returns (journal)", "مردودات المشتريات (القيود)")} value={money(calc.jp.ret)} tone="red" icon={TrendingDown} deltaPct={changePct(calc.jp.ret, calc.jp.retPrev) ?? undefined} hint={calc.jp.retCount > 0 ? t(`${calc.jp.retCount} return entr${calc.jp.retCount === 1 ? "y" : "ies"} · inventory → supplier/bank/cash`, `${calc.jp.retCount} قيد مردود · من المخزون إلى مورد/بنك/خزنة`) : t("Inter-branch stock transfers are excluded", "تحويلات المخزون بين الفروع مستبعدة")} />
            <Kpi id="k-opex" label={t("Operating expenses (ledger)", "المصروفات التشغيلية (الدفتر)")} value={money(I.opex.total)} tone="amber" icon={Receipt} deltaPct={changePct(I.opex.total, I.opex.prevTotal) ?? undefined} onClick={() => go("fixed-expenses")} />
            <Kpi id="k-tx" label={calc.jCount > 0 ? t("Transactions · average", "عدد الحركات · متوسط الحركة") : t("Invoices · average", "الفواتير · المتوسط")} value={`${fmtInt(A.tx)} · ${money(A.avgTicket)}`} tone="slate" icon={Receipt} deltaPct={changePct(A.tx, P.tx) ?? undefined} />
            <Kpi id="k-vat" label={t("Net VAT payable", "صافي الضريبة المستحقة")} value={money(A.vatPayable)} tone="purple" icon={Percent} hint={t("sales VAT − purchase VAT", "ضريبة المبيعات − ضريبة المشتريات")} />
          </div>
          {(calc.dExt.best || calc.dExt.forecast != null) && <div data-testid="day-extremes" className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-slate-400 px-1 -mt-1">
            {calc.dExt.forecast != null && <span>{t("Projected month-end sales (net)", "المتوقع لنهاية الشهر (صافي)")}: <b className="font-mono text-slate-200"><bdi dir="ltr">{money(calc.dExt.forecast)}</bdi></b> <span className="text-slate-500">({t(`daily avg × ${calc.dExt.monthDays} days`, `المتوسط اليومي × ${calc.dExt.monthDays} يوم`)})</span></span>}
            {calc.dExt.best && <span>{t("Best day", "أفضل يوم")}: <b className="font-mono text-emerald-500"><bdi dir="ltr">{calc.dExt.best.date}</bdi> · {money(calc.dExt.best.net)}</b></span>}
            {calc.dExt.worst && <span>{t("Weakest day", "أضعف يوم")}: <b className="font-mono text-amber-500"><bdi dir="ltr">{calc.dExt.worst.date}</bdi> · {money(calc.dExt.worst.net)}</b></span>}
          </div>}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2" data-testid="a-trend">
              <SectionCard title={A.grain === "day" ? t("Sales & purchases — daily", "المبيعات والمشتريات — يوميًا") : t("Sales & purchases — monthly", "المبيعات والمشتريات — شهريًا")} icon={TrendingUp}>
                <LineDual step={A.grain === "day" ? 30 : 52} labels={A.series.map((p) => dayFmt(p.key))} a={A.series.map((p) => p.sales)} b={A.series.map((p) => p.purchases)} aName={t("Sales", "المبيعات")} bName={t("Purchases", "المشتريات")} aColor="#10b981" bColor="#3b82f6" />
              </SectionCard>
            </div>
            <SectionCard title={t("Payment methods", "طرق الدفع")} icon={Layers}>
              <Donut data={A.payMix.map((p, i) => ({ label: payLabel(p.k), value: p.value, color: PAY_COLORS[i % PAY_COLORS.length] }))} />
            </SectionCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2" data-testid="a-branches">
              {calc.ledgerBranches.length > 0 && <SectionCard title={t("Branch comparison (ledger)", "مقارنة الفروع (الدفتر)")} icon={Building2} pad={false}>
                <div data-testid="branch-ledger"><DataTable
                  cols={[
                    { k: "name", label: t("Branch", "الفرع") },
                    { k: "revenue", label: t("Revenue", "الإيراد"), align: "l", fmt: (v) => money(v) },
                    { k: "gross", label: t("Gross profit", "مجمل الربح"), align: "l", fmt: (v) => money(v) },
                    { k: "opex", label: t("Expenses", "المصروفات"), align: "l", fmt: (v) => money(v) },
                    { k: "net", label: t("Net", "الصافي"), align: "l", fmt: (v) => <span className={v >= 0 ? "text-emerald-400" : "text-red-400"}>{money(v)}</span> },
                  ]}
                  rows={[...calc.ledgerBranches.map((b) => ({ name: branchName(b.id), revenue: b.revenue, gross: b.gross, opex: b.opex, net: b.net })),
                    { name: t("Not allocated to a branch", "غير موزّع على فرع"), revenue: Math.round((I.revenue.total - calc.ledgerBranches.reduce((x, b) => x + b.revenue, 0)) * 100) / 100, gross: Math.round((I.grossProfit - calc.ledgerBranches.reduce((x, b) => x + b.gross, 0)) * 100) / 100, opex: Math.round((I.opex.total - calc.ledgerBranches.reduce((x, b) => x + b.opex, 0)) * 100) / 100, net: Math.round((I.net - calc.ledgerBranches.reduce((x, b) => x + b.net, 0)) * 100) / 100 }]
                    .filter((r) => r.name !== t("Not allocated to a branch", "غير موزّع على فرع") || Math.abs(r.revenue) + Math.abs(r.opex) > 0.005)}
                /></div>
              </SectionCard>}
              <SectionCard title={t("Branch performance", "أداء الفروع")} icon={Building2} pad={false}>
                <DataTable onRow={() => go("sales-reconciliation")}
                  cols={[
                    { k: "name", label: t("Branch", "الفرع") },
                    { k: "tx", label: t("Invoices", "الفواتير"), align: "c", fmt: (v) => fmtInt(v) },
                    { k: "sales", label: t("Sales", "المبيعات"), align: "l", fmt: (v) => money(v) },
                    { k: "davg", label: t("Daily avg", "متوسط يومي"), align: "l", fmt: (v) => money(v) },
                    { k: "share", label: t("Share", "النسبة"), align: "l", fmt: (v) => `${v}%` },
                    { k: "purchases", label: t("Purchases", "المشتريات"), align: "l", fmt: (v) => money(v) },
                    { k: "net", label: t("Sales − purchases", "مبيعات − مشتريات"), align: "l", fmt: (v) => <span className={v >= 0 ? "text-emerald-400" : "text-red-400"}>{money(v)}</span> },
                  ]}
                  rows={A.branchRows.map((b) => ({ name: branchName(b.branch_id), tx: b.tx, sales: b.sales, davg: calc.dAvg.days ? Math.round((b.sales / calc.dAvg.days) * 100) / 100 : 0, share: A.salesTotal ? Math.round((b.sales / A.salesTotal) * 1000) / 10 : 0, purchases: b.purchases, net: Math.round((b.sales - b.purchases) * 100) / 100 }))} />
              </SectionCard>
            </div>
            <div className="space-y-3">
              <div data-testid="a-recon"><SectionCard title={t("Invoices vs ledger", "الفواتير مقابل الدفتر")} icon={Scale}
                extra={<span data-testid="recon-badge" className={`inline-flex items-center gap-1 text-[11px] font-bold ${R.level === "ok" ? "text-emerald-400" : "text-amber-400"}`}>{R.level === "ok" ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}{R.level === "ok" ? t("Matches", "متطابق") : t("Review", "للمراجعة")}</span>}>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between gap-2"><dt className="text-slate-400">{t("Net sales per invoices", "صافي المبيعات حسب الفواتير")}</dt><dd className="font-mono text-slate-200"><bdi dir="ltr">{money(R.invoiceNet)}</bdi></dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-400">{t("Revenue per ledger", "الإيراد حسب الدفتر")}</dt><dd className="font-mono text-slate-200"><bdi dir="ltr">{money(R.glRevenue)}</bdi></dd></div>
                  <div className="flex justify-between gap-2 pt-2 border-t border-slate-800"><dt className="font-bold text-slate-300">{t("Difference", "الفرق")}</dt><dd className={`font-mono font-bold ${R.level === "ok" ? "text-emerald-400" : "text-amber-400"}`}><bdi dir="ltr">{money(R.diff)}</bdi></dd></div>
                </dl>
                <p className="text-[10px] text-slate-500 mt-2">{t("Differences may come from returns, other revenue accounts or entries not yet posted.", "قد ينشأ الفرق من المرتجعات أو حسابات إيراد أخرى أو قيود لم تُرحَّل بعد.")}</p>
                <button data-testid="go-recon" onClick={() => go("sales-reconciliation")} className="w-full mt-2.5 px-3 py-2 rounded-xl bg-slate-800/60 border border-slate-700 text-slate-300 text-xs font-bold hover:text-white">{t("Open sales reconciliation", "فتح تسوية المبيعات")}</button>
              </SectionCard></div>
              <div data-testid="a-inventory"><SectionCard title={t("Inventory health", "صحة المخزون")} icon={Package}>
                <div className="grid grid-cols-2 gap-2">
                  <div className={`${CARD} p-3`}><div className="text-[10px] text-slate-500 font-bold">{t("Stock value", "قيمة المخزون")}</div><div className="text-base font-black text-emerald-400 mt-1"><bdi dir="ltr">{money(H.value)}</bdi></div></div>
                  <div className={`${CARD} p-3`}><div className="text-[10px] text-slate-500 font-bold">{t("Items", "الأصناف")}</div><div className="text-base font-black text-blue-400 mt-1">{fmtInt(H.items)}</div></div>
                  <div className={`${CARD} p-3`}><div className="text-[10px] text-slate-500 font-bold">{t("Low stock", "منخفض")}</div><div data-testid="inv-low" className="text-base font-black text-amber-400 mt-1">{fmtInt(H.low.length)}</div></div>
                  <div className={`${CARD} p-3`}><div className="text-[10px] text-slate-500 font-bold">{t("Out of stock", "نافد")}</div><div data-testid="inv-out" className="text-base font-black text-red-400 mt-1">{fmtInt(H.out.length)}</div></div>
                </div>
                <button onClick={() => go("inventory")} className="w-full mt-2.5 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/60 border border-slate-700 text-slate-300 text-xs font-bold hover:text-white"><Boxes size={14} /> {t("Open inventory", "فتح المخزون")}</button>
              </SectionCard></div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <SectionCard title={t("Top products by sales", "أعلى المنتجات مبيعًا")} icon={Package} pad={false}>
              <DataTable cols={[{ k: "name", label: t("Product", "المنتج") }, { k: "qty", label: t("Qty", "الكمية"), align: "c", fmt: (v) => fmtInt(v) }, { k: "net", label: t("Sales", "المبيعات"), align: "l", fmt: (v) => money(v) }]} rows={A.topProducts} maxH={320} />
            </SectionCard>
            <SectionCard title={t("Top customers", "أعلى العملاء")} icon={Users} pad={false}>
              <DataTable cols={[{ k: "name", label: t("Customer", "العميل") }, { k: "total", label: t("Sales", "المبيعات"), align: "l", fmt: (v) => money(v) }]} rows={A.customers} maxH={320} />
            </SectionCard>
            <SectionCard title={t("Top suppliers", "أعلى الموردين")} icon={Users} pad={false}>
              <DataTable cols={[{ k: "name", label: t("Supplier", "المورد") }, { k: "total", label: t("Purchases", "المشتريات"), align: "l", fmt: (v) => money(v) }]} rows={A.suppliers} maxH={320} />
            </SectionCard>
          </div>

          <p className="text-[11px] text-slate-500 text-center pt-1">{t("Sales and purchases = invoice values (not collections), cancelled and draft invoices excluded. Profit figures come from posted journal entries. Stock is a current snapshot at weighted-average cost.", "المبيعات والمشتريات = قيمة الفواتير (ليست التحصيل) مع استبعاد الملغاة والمسودات. مؤشرات الربح من القيود المُرحّلة. المخزون لقطة حالية بالمتوسط المرجّح.")}</p>
        </div>
      )}
    </div>
  );
}
