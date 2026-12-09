// =============================================================
// ManagerDashboardPage.tsx — لوحة المدير: نظرة واحدة على المبيعات والنقد والذمم والمخزون عبر الوحدات.
// لا تكرّر القوائم المالية (الإيرادات/المصروفات في الحسابات والتقرير الشهري). كل بطاقة تقرأ من مصدرها وتفتح صفحته.
// كل قسم يُحمَّل مستقلًا: فشل قسم لا يُسقط البقية. بيانات حقيقية فقط. عربي/إنجليزي، RTL، الثيمان.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpLeft, Banknote, PackageX, RefreshCw, TrendingDown, TrendingUp, Users } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLang } from "../../context/LanguageContext";
import type { Page } from "../../components/Layout";
import * as DB from "../lib/accountingDb";
import { fetchEntriesPaged } from "../accounting/journal/journalApi";
import { fetchJournalSaleScope } from "../reports/reportsApi";
import { descendantsOf, journalSales, revenueFamily } from "../reports/journalSales";
import { buildPartyRows } from "../accounting/parties/partiesLogic";
import { fetchSalesAgg, fetchStockRows } from "../inventory/reorder/reorderApi";
import { DEFAULT_PARAMS, computeSuggestions } from "../inventory/reorder/reorderLogic";
import { cashSummary, dailySeries, receivablesOf, salesStats, stockCounts, windowsOf, type CashRow, type Receivables, type SalesStats, type StockCounts, type DayPoint } from "./managerLogic";

type Props = { onNavigate?: (p: Page) => void; onSection?: (s: string) => void };
type Sec<T> = { state: "loading" } | { state: "error" } | { state: "ok"; data: T };
const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const money = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (d: Date): string => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };

function Spark({ pts }: { pts: DayPoint[] }): JSX.Element {
  const max = Math.max(1, ...pts.map((p) => p.value)); const w = 100 / Math.max(1, pts.length);
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="w-full h-16" role="img" aria-label="daily sales" data-testid="mgr-spark">
      {pts.map((p, i) => <rect key={p.date} x={i * w + w * 0.12} width={w * 0.76} y={32 - (p.value / max) * 30 - 1} height={Math.max(1, (p.value / max) * 30)} rx="0.6" className="fill-blue-500" opacity={p.value > 0 ? 0.95 : 0.25} />)}
    </svg>
  );
}

export default function ManagerDashboardPage({ onNavigate, onSection }: Props): JSX.Element {
  const { t } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branchFilter: number | null; branches: { id: number }[] };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [sales, setSales] = useState<Sec<{ stats: SalesStats; series: DayPoint[] }>>({ state: "loading" });
  const [cash, setCash] = useState<Sec<{ total: number; negative: CashRow[]; top: CashRow[] }>>({ state: "loading" });
  const [recv, setRecv] = useState<Sec<Receivables>>({ state: "loading" });
  const [stock, setStock] = useState<Sec<StockCounts>>({ state: "loading" });
  const [tick, setTick] = useState(0);
  const branchId = auth.branchFilter ?? null;

  useEffect(() => { let on = true; void (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (on && o) setOrg(o); })(); return () => { on = false; }; }, [auth.ownedShopId, auth.branches]);

  const load = useCallback(async () => {
    if (!org) return; const today = ymd(new Date()); const w = windowsOf(today);
    const setAll = (s: "loading"): void => { setSales({ state: s }); setCash({ state: s }); setRecv({ state: s }); setStock({ state: s }); };
    setAll("loading");
    void (async () => { try { const [inv, ret] = await Promise.all([DB.fetchSalesInvoices(org.id, w.prevFrom, today, branchId), DB.fetchSalesReturns(org.id)]);
      const rets = ret.filter((r) => branchId == null || r.branch_id == null || r.branch_id === branchId);
      // قيود المبيعات اليومية المُرحّلة غير المرتبطة بفاتورة تُضاف للمبيعات (المسودات خارج الحساب)؛ فشلها لا يُسقط البطاقة
      let all: Array<{ date: string; total: number; status?: string | null }> = inv;
      try {
        const [ent, accs, sc] = await Promise.all([fetchEntriesPaged(org.id, w.prevFrom, today, branchId), DB.fetchAccounts(org.id), fetchJournalSaleScope(org.id)]);
        const linked = new Set<number>(sc.returnEntryIds); for (const x of inv) if (x.entry_id != null) linked.add(Number(x.entry_id));
        all = [...inv, ...journalSales(ent.rows, revenueFamily(sc.rev, accs), descendantsOf(sc.vat, accs), linked, w.prevFrom, today, branchId).map((j) => ({ date: j.date, total: j.total ?? 0, status: j.status }))];
      } catch { /* نكتفي بالفواتير */ }
      setSales({ state: "ok", data: { stats: salesStats(all, w, rets), series: dailySeries(all, w) } }); } catch { setSales({ state: "error" }); } })();
    void (async () => { try {
      const trs = (await DB.fetchTreasuries(org.id, branchId)).filter((x) => x.is_active !== false && x.account_id != null);
      const rows: CashRow[] = await Promise.all(trs.map(async (x) => ({ name: x.name, kind: x.kind || "cash", balance: await DB.fetchAccountNet(org.id, x.account_id as number, branchId, today) })));
      setCash({ state: "ok", data: cashSummary(rows) });
    } catch { setCash({ state: "error" }); } })();
    void (async () => { try {
      const ps = await DB.fetchParties(org.id, "customer", branchId);
      const ids = Array.from(new Set(ps.map((p) => p.account_id).filter((x): x is number => !!x)));
      const ls = ids.length ? await DB.fetchLedgerMulti(org.id, ids, "2000-01-01", today, branchId) : [];
      setRecv({ state: "ok", data: receivablesOf(buildPartyRows(ps, ls, today, DB.partyAging)) });
    } catch { setRecv({ state: "error" }); } })();
    void (async () => { try {
      const ids = branchId != null ? [branchId] : auth.branches.map((b) => b.id); if (!ids.length) { setStock({ state: "ok", data: stockCounts([]) }); return; }
      const st = await fetchStockRows(ids); if (st.error) throw new Error(st.error);
      const codeOf = new Map(st.rows.map((r) => [r.productId, r.code] as const));
      const sa = await fetchSalesAgg(org.id, ymd(new Date(Date.now() - DEFAULT_PARAMS.days * 86400000)), codeOf);
      setStock({ state: "ok", data: stockCounts(computeSuggestions(st.rows, sa.agg, today, DEFAULT_PARAMS).suggestions) });
    } catch { setStock({ state: "error" }); } })();
  }, [org, branchId, auth.branches]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load, tick]);

  const go = (p: Page, section?: string): void => { if (section) onSection?.(section); onNavigate?.(p); };
  const Err = useMemo(() => function ErrBox(): JSX.Element { return <div className="text-xs text-amber-300 flex items-center gap-1.5"><AlertTriangle size={13} />{t("Could not load this section.", "تعذّر تحميل هذا القسم.")}</div>; }, [t]);
  const Load = (): JSX.Element => <div className="h-14 rounded-lg bg-slate-800/60 animate-pulse" aria-busy="true" />;
  const Head = ({ icon, title, to }: { icon: JSX.Element; title: string; to: () => void }): JSX.Element => (
    <div className="flex items-center justify-between mb-3"><div className="flex items-center gap-2 text-sm font-black text-white">{icon}{title}</div>
      <button type="button" onClick={to} className="text-[11px] font-bold text-blue-300 hover:text-blue-200 inline-flex items-center gap-1">{t("Open", "فتح")}<ArrowUpLeft size={12} /></button></div>
  );

  return (
    <div className="space-y-4" data-testid="manager-dashboard">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-white">{t("Manager dashboard", "لوحة المدير")}</h2>
        <button type="button" onClick={() => setTick((x) => x + 1)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-200 hover:bg-slate-700" data-testid="mgr-refresh"><RefreshCw size={13} />{t("Refresh", "تحديث")}</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${CARD} p-4 lg:col-span-2`} aria-label={t("Sales", "المبيعات")} data-testid="mgr-sales">
          <Head icon={<TrendingUp size={15} className="text-blue-400" />} title={t("Net sales this month", "صافي مبيعات الشهر")} to={() => go("business-analytics")} />
          {sales.state === "loading" ? <Load /> : sales.state === "error" ? <Err /> : (
            <div className="grid gap-4 sm:grid-cols-[auto_1fr] items-end">
              <div className="grid grid-cols-3 sm:grid-cols-1 gap-3">
                <div><div className="text-[11px] font-bold text-slate-400">{t("Today", "اليوم")}</div><div className="text-xl font-black font-mono text-white" dir="ltr" data-testid="mgr-sales-today">{money(sales.data.stats.netToday)}</div><div className="text-[11px] text-slate-400">{sales.data.stats.todayCount} {t("invoice(s)", "فاتورة")}</div></div>
                <div><div className="text-[11px] font-bold text-slate-400">{t("This month", "هذا الشهر")}</div><div className="text-xl font-black font-mono text-white" dir="ltr" data-testid="mgr-sales-month">{money(sales.data.stats.netMonth)}</div><div className="text-[11px] text-slate-400" dir="ltr" data-testid="mgr-sales-breakdown">{money(sales.data.stats.month)} − {money(sales.data.stats.returnsMonth)} {t("returns", "مرتجعات")} · {sales.data.stats.monthCount} {t("invoice(s)", "فاتورة")}</div></div>
                <div><div className="text-[11px] font-bold text-slate-400">{t("vs same period last month", "مقابل نفس الفترة الشهر السابق")}</div>
                  {sales.data.stats.delta == null ? <div className="text-sm text-slate-400 mt-1">{t("No baseline", "لا أساس للمقارنة")}</div> : (
                    <div className={`text-xl font-black font-mono inline-flex items-center gap-1 ${sales.data.stats.delta >= 0 ? "text-emerald-300" : "text-red-300"}`} dir="ltr" data-testid="mgr-sales-delta">{sales.data.stats.delta >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}{sales.data.stats.delta}%</div>)}
                  <div className="text-[11px] text-slate-400" dir="ltr">{money(sales.data.stats.netPrev)}</div></div>
              </div>
              <div><Spark pts={sales.data.series} /><div className="text-[11px] text-slate-500">{t("Net sales (after returns) in the cards; the chart shows daily gross invoices.", "البطاقات بصافي المبيعات بعد المرتجعات؛ الرسم يعرض إجمالي الفواتير اليومي.")}</div></div>
            </div>)}
        </section>

        <section className={`${CARD} p-4`} aria-label={t("Cash and banks", "النقد والبنوك")} data-testid="mgr-cash">
          <Head icon={<Banknote size={15} className="text-emerald-400" />} title={t("Cash and banks", "النقد والبنوك")} to={() => go("accounting", "treasury")} />
          {cash.state === "loading" ? <Load /> : cash.state === "error" ? <Err /> : (<>
            <div className="text-2xl font-black font-mono text-white" dir="ltr" data-testid="mgr-cash-total">{money(cash.data.total)}</div>
            {cash.data.negative.length > 0 && <div className="mt-2 text-xs text-red-300 flex items-center gap-1.5" role="alert"><AlertTriangle size={13} />{t("Negative balance: ", "رصيد سالب: ")}{cash.data.negative.map((x) => x.name).join("، ")}</div>}
            <ul className="mt-3 space-y-1">{cash.data.top.map((x) => <li key={x.name} className="flex justify-between text-xs"><span className="text-slate-300">{x.name}</span><span className={`font-mono ${x.balance < 0 ? "text-red-300" : "text-slate-100"}`} dir="ltr">{money(x.balance)}</span></li>)}</ul>
          </>)}
        </section>

        <section className={`${CARD} p-4`} aria-label={t("Receivables", "الذمم المدينة")} data-testid="mgr-recv">
          <Head icon={<Users size={15} className="text-amber-400" />} title={t("Customer receivables", "ذمم العملاء")} to={() => go("accounting", "parties")} />
          {recv.state === "loading" ? <Load /> : recv.state === "error" ? <Err /> : (<>
            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-[11px] font-bold text-slate-400">{t("Outstanding", "المستحق")}</div><div className="text-xl font-black font-mono text-white" dir="ltr" data-testid="mgr-recv-total">{money(recv.data.total)}</div></div>
              <div><div className="text-[11px] font-bold text-slate-400">{t("Overdue", "المتأخر")} · {recv.data.overdueCount}</div><div className="text-xl font-black font-mono text-amber-300" dir="ltr" data-testid="mgr-recv-overdue">{money(recv.data.overdue)}</div></div>
            </div>
            <ul className="mt-3 space-y-1">{recv.data.top.map((x) => <li key={x.name} className="flex justify-between text-xs"><span className="text-slate-300 truncate me-2">{x.name}</span><span className="font-mono text-amber-300 shrink-0" dir="ltr">{money(x.overdue)}</span></li>)}
              {recv.data.top.length === 0 && <li className="text-xs text-slate-400">{t("No overdue customers.", "لا يوجد عملاء متأخرون.")}</li>}</ul>
          </>)}
        </section>

        <section className={`${CARD} p-4 lg:col-span-2`} aria-label={t("Stock", "المخزون")} data-testid="mgr-stock">
          <Head icon={<PackageX size={15} className="text-red-400" />} title={t("Items needing reorder", "أصناف تحتاج إعادة طلب")} to={() => go("reorder")} />
          {stock.state === "loading" ? <Load /> : stock.state === "error" ? <Err /> : (
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3"><div className="text-2xl font-black font-mono text-red-300" data-testid="mgr-stock-out">{stock.data.out}</div><div className="text-[11px] font-bold text-slate-300">{t("Out of stock", "نفد")}</div></div>
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3"><div className="text-2xl font-black font-mono text-amber-300" data-testid="mgr-stock-critical">{stock.data.critical}</div><div className="text-[11px] font-bold text-slate-300">{t("Critical", "حرج")}</div></div>
              <div className="rounded-xl bg-slate-800/60 border border-slate-700 p-3"><div className="text-2xl font-black font-mono text-slate-100" data-testid="mgr-stock-low">{stock.data.low}</div><div className="text-[11px] font-bold text-slate-300">{t("Low", "منخفض")}</div></div>
            </div>)}
        </section>
      </div>
    </div>
  );
}
