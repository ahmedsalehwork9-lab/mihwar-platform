// =============================================================
// ProfitabilityPage.tsx — ربحية المبيعات بالصنف وبالعميل. عربي/إنجليزي، بحث ذكي، فاتح/داكن.
// التكلفة تقديرية (متوسط التكلفة الحالي) وتُعرض نسبة المبيعات ذات التكلفة المجهولة بوضوح.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { AlertTriangle, Download, RefreshCw, Search } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import { fetchCosts, fetchInvoices } from "./profitabilityApi";
import { computeProfitability, sortAgg, type PInvoice, type PResult, type SortKey } from "./profitabilityLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50";
const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function ProfitabilityPage(): JSX.Element {
  const { t } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[] };
  const now = new Date();
  const [from, setFrom] = useState(ymd(new Date(now.getFullYear(), now.getMonth(), 1))); const [to, setTo] = useState(ymd(now));
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [res, setRes] = useState<PResult | null>(null); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [view, setView] = useState<"item" | "customer">("item"); const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("profit"); const [dir, setDir] = useState<"asc" | "desc">("desc");

  useEffect(() => { let on = true; void (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (on && o) setOrg(o); })(); return () => { on = false; }; }, [auth.ownedShopId, auth.branches]);

  const run = useCallback(async () => {
    if (!org) return; setBusy(true); setMsg(null);
    const inv = await fetchInvoices(org.id, from, to);
    if (inv.error) { setMsg(inv.error); setRes(null); setBusy(false); return; }
    const ids = inv.rows.flatMap((r: PInvoice) => (r.items ?? []).map((i) => i.product_id).filter((x): x is number => x != null));
    const costs = await fetchCosts(ids);
    setRes(computeProfitability(inv.rows, (id) => costs.get(id) ?? null));
    if (inv.truncated) setMsg(t("Showing the first 5,000 invoices of the period — narrow the dates.", "عُرضت أول 5000 فاتورة من الفترة — ضيّق التاريخ."));
    setBusy(false);
  }, [org, from, to, t]);
  useEffect(() => { void run(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [org?.id]);

  const rows = useMemo(() => { const base = res ? (view === "item" ? res.byItem : res.byCustomer) : []; return sortAgg(base.filter((r) => !q.trim() || smartMatch(`${r.label} ${r.code ?? ""}`, q)), sort, dir); }, [res, view, q, sort, dir]);
  const setSortKey = (k: SortKey): void => { if (sort === k) setDir((d) => (d === "asc" ? "desc" : "asc")); else { setSort(k); setDir(k === "label" ? "asc" : "desc"); } };
  const exportXlsx = (): void => {
    const head = [view === "item" ? t("Item", "الصنف") : t("Customer", "العميل"), ...(view === "item" ? [t("Code", "الكود")] : []), t("Qty", "الكمية"), t("Invoices", "الفواتير"), t("Sales (ex-VAT)", "المبيعات (قبل الضريبة)"), t("Est. cost", "التكلفة التقديرية"), t("Profit", "الربح"), t("Margin %", "الهامش %")];
    const body = rows.map((r) => [r.label, ...(view === "item" ? [r.code ?? ""] : []), r.qty, r.invoices, r.sales, r.cost, r.profit, r.pct ?? ""]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Profitability", "الربحية")); XLSX.writeFile(wb, `profitability-${view}-${from}_${to}.xlsx`);
  };
  const Th = ({ k, label, num }: { k: SortKey; label: string; num?: boolean }): JSX.Element => (
    <th className={`p-2 ${num ? "text-end" : "text-start"}`}><button className="font-bold hover:text-white" onClick={() => setSortKey(k)}>{label}{sort === k ? (dir === "asc" ? " ▲" : " ▼") : ""}</button></th>
  );

  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="profit-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Sales profitability", "ربحية المبيعات")}</h1>
        <p className="text-xs text-slate-400">{t("By item and by customer, from posted sales invoices (before VAT).", "بالصنف وبالعميل، من فواتير المبيعات (قبل الضريبة).")}</p></div>
      <div className={`${CARD} p-4 space-y-3`}>
        <div className="flex flex-wrap items-end gap-2">
          <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("From", "من")}</label><DatePicker value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className={INPUT} /></div>
          <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("To", "إلى")}</label><DatePicker value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className={INPUT} /></div>
          <button className={BTN} onClick={() => void run()} disabled={busy || !org} data-testid="pf-run"><RefreshCw size={13} className={busy ? "animate-spin" : ""} />{t("Calculate", "احسب")}</button>
          <button className={BTN} onClick={exportXlsx} disabled={!rows.length} data-testid="pf-export"><Download size={13} />Excel</button>
        </div>
        {msg && <div className="text-xs text-amber-300" role="alert">{msg}</div>}
        {res && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-center" data-testid="pf-kpis">
            {([[t("Invoices", "الفواتير"), String(res.invoices), ""], [t("Sales", "المبيعات"), money(res.total.sales), ""], [t("Est. cost", "التكلفة التقديرية"), money(res.total.cost), ""], [t("Profit", "الربح"), money(res.total.profit), res.total.profit < 0 ? "text-red-400" : "text-emerald-400"], [t("Margin", "الهامش"), res.total.pct == null ? "—" : `${res.total.pct}%`, ""]] as [string, string, string][]).map(([k, v, tone], i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 py-2"><div className="text-[10px] text-slate-400 font-bold">{k}</div><div className={`font-black tabular-nums ${tone || "text-slate-100"}`} dir="ltr">{v}</div></div>))}
          </div>
        )}
        {res && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-slate-200" data-testid="pf-note">
            <AlertTriangle size={14} className="text-amber-300 shrink-0 mt-0.5" />
            <span>{t("Costs are estimates: today's average cost × quantity sold (invoices don't store cost at sale time). Sales returns are not deducted.", "التكلفة تقديرية: متوسط التكلفة الحالي × الكمية المباعة (الفاتورة لا تحفظ التكلفة وقت البيع). مرتجعات المبيعات غير مخصومة.")}{res.unknownShare > 0 && <b className="text-amber-300"> {t(`${res.unknownShare}% of sales have no known cost and show 100% margin.`, `${res.unknownShare}% من المبيعات بلا تكلفة معروفة وتظهر بهامش 100%.`)}</b>}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {(["item", "customer"] as const).map((k) => <button key={k} className={`${BTN} ${view === k ? "!bg-blue-600 !text-white !border-blue-500" : ""}`} onClick={() => setView(k)} data-testid={`pf-view-${k}`}>{k === "item" ? t("By item", "بالصنف") : t("By customer", "بالعميل")}</button>)}
          <div className="relative flex-1 min-w-[180px]"><Search size={14} className="absolute top-2.5 start-2.5 text-slate-400" /><input className={`${INPUT} w-full ps-8`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search…", "ابحث…")} data-testid="pf-search" /></div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs text-slate-200">
            <thead className="bg-slate-800/60 text-slate-400"><tr><Th k="label" label={view === "item" ? t("Item", "الصنف") : t("Customer", "العميل")} /><Th k="qty" label={t("Qty", "الكمية")} num /><th className="p-2 text-end">{t("Invoices", "الفواتير")}</th><Th k="sales" label={t("Sales", "المبيعات")} num /><th className="p-2 text-end">{t("Est. cost", "التكلفة")}</th><Th k="profit" label={t("Profit", "الربح")} num /><Th k="pct" label={t("Margin %", "الهامش %")} num /></tr></thead>
            <tbody>
              {busy && <tr><td colSpan={7} className="p-6 text-center text-slate-400">{t("Calculating…", "جارٍ الحساب…")}</td></tr>}
              {!busy && rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-400" data-testid="pf-empty">{t("No sales in this period.", "لا مبيعات في هذه الفترة.")}</td></tr>}
              {!busy && rows.slice(0, 500).map((r) => (
                <tr key={r.key} className="border-t border-slate-800" data-testid="pf-row">
                  <td className="p-2" dir="auto">{r.code && <span className="font-mono text-slate-400" dir="ltr">{r.code} </span>}{r.label}{r.unknownSales > 0 && <span className="text-[9px] text-amber-300 ms-1" title={t("Some cost unknown", "بعض التكلفة مجهولة")}>⚠</span>}</td>
                  <td className="p-2 text-end tabular-nums" dir="ltr">{r.qty}</td><td className="p-2 text-end tabular-nums" dir="ltr">{r.invoices}</td>
                  <td className="p-2 text-end tabular-nums" dir="ltr">{money(r.sales)}</td><td className="p-2 text-end tabular-nums" dir="ltr">{money(r.cost)}</td>
                  <td className={`p-2 text-end tabular-nums font-bold ${r.profit < 0 ? "text-red-400" : "text-emerald-400"}`} dir="ltr">{money(r.profit)}</td>
                  <td className="p-2 text-end tabular-nums" dir="ltr">{r.pct == null ? "—" : `${r.pct}%`}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
        {rows.length > 500 && <div className="text-[11px] text-slate-400">{t("Showing the first 500 — export Excel for all.", "تُعرض أول 500 — صدّر Excel للكل.")}</div>}
      </div>
    </div>
  );
}
