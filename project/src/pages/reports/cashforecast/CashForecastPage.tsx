// =============================================================
// CashForecastPage.tsx — توقع التدفق النقدي الأسبوعي. عربي/إنجليزي، فاتح/داكن. قراءة فقط.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { AlertTriangle, Download, RefreshCw } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { fetchForecastInput, type ForecastInput } from "./forecastApi";
import { buildForecast } from "./forecastLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-24 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 tabular-nums";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50";
const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const num = (s: string): number => { const v = Number(s); return Number.isFinite(v) ? v : 0; };

export default function CashForecastPage(): JSX.Element {
  const { t } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[] };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [data, setData] = useState<ForecastInput | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [weeks, setWeeks] = useState("13"); const [pct, setPct] = useState("90"); const [ow, setOw] = useState("2"); const [fixed, setFixed] = useState("0");
  const start = useMemo(today, []);

  useEffect(() => { let on = true; void (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (on && o) setOrg(o); })(); return () => { on = false; }; }, [auth.ownedShopId, auth.branches]);
  const load = useCallback(async () => {
    if (!org) return; setBusy(true); setErr(null);
    try { setData(await fetchForecastInput(org.id, start)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setData(null); } finally { setBusy(false); }
  }, [org, start]);
  useEffect(() => { void load(); }, [load]);

  const f = useMemo(() => (data ? buildForecast({ startDate: start, weeks: num(weeks) || 13, openingCash: data.openingCash, receivables: data.receivables, payables: data.payables, collectPct: num(pct), overdueWeek: num(ow) || 1, weeklyFixed: num(fixed) }) : null), [data, start, weeks, pct, ow, fixed]);
  const exportXlsx = (): void => {
    if (!f) return;
    const head = [t("Week", "الأسبوع"), t("From", "من"), t("To", "إلى"), t("Inflow", "المقبوضات"), t("Outflow", "المدفوعات"), t("Fixed costs", "مصروفات ثابتة"), t("Net", "الصافي"), t("Closing cash", "النقدية آخر الأسبوع")];
    const ws = XLSX.utils.aoa_to_sheet([head, ...f.weeks.map((w) => [w.idx, w.from, w.to, w.inflow, w.outflow, w.fixed, w.net, w.closing])]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Cash forecast", "توقع النقدية")); XLSX.writeFile(wb, `cash-forecast-${start}.xlsx`);
  };
  // رسم بسيط لرصيد النهاية الأسبوعي
  const chart = useMemo(() => {
    if (!f || !data) return null; const pts = [data.openingCash, ...f.weeks.map((w) => w.closing)]; const lo = Math.min(0, ...pts); const hi = Math.max(1, ...pts); const W = 600; const H = 140; const sx = (i: number): number => (i / (pts.length - 1 || 1)) * W; const sy = (v: number): number => H - ((v - lo) / (hi - lo || 1)) * H;
    return { d: pts.map((v, i) => `${i ? "L" : "M"}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(" "), zero: sy(0), W, H };
  }, [f, data]);

  const field = (label: string, v: string, set: (s: string) => void, id: string, w?: string): JSX.Element => (<div><label className="block text-[11px] font-bold text-slate-400 mb-1">{label}</label><input className={`${INPUT} ${w ?? ""}`} inputMode="decimal" dir="ltr" value={v} onChange={(e) => set(e.target.value)} data-testid={id} /></div>);
  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="cf-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Cash flow forecast", "توقع التدفق النقدي")}</h1>
        <p className="text-xs text-slate-400">{t("Weekly outlook from open customer/supplier balances by due date and current cash.", "رؤية أسبوعية من المتبقي على العملاء والموردين بتواريخ الاستحقاق ومن النقدية الحالية.")}</p></div>
      <div className={`${CARD} p-4 space-y-3`}>
        <div className="flex flex-wrap items-end gap-3">
          {field(t("Weeks (1–52)", "عدد الأسابيع (1–52)"), weeks, setWeeks, "cf-weeks")}
          {field(t("Collection %", "نسبة التحصيل %"), pct, setPct, "cf-pct")}
          {field(t("Overdue paid in week", "المتأخر يُسوّى في الأسبوع"), ow, setOw, "cf-ow", "w-28")}
          {field(t("Weekly fixed costs", "مصروفات أسبوعية ثابتة"), fixed, setFixed, "cf-fixed", "w-32")}
          <button className={BTN} onClick={() => void load()} disabled={busy || !org} data-testid="cf-reload"><RefreshCw size={13} className={busy ? "animate-spin" : ""} />{t("Reload", "تحديث")}</button>
          <button className={BTN} onClick={exportXlsx} disabled={!f} data-testid="cf-export"><Download size={13} />Excel</button>
        </div>
        {err && <div className="text-xs text-red-400" role="alert">{err}</div>}
        {busy && !data && <div className="p-6 text-center text-slate-400 text-sm">{t("Loading…", "جارٍ التحميل…")}</div>}
        {f && data && (<>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-center" data-testid="cf-kpis">
            {([[t("Cash now", "النقدية الآن"), money(data.openingCash), ""], [t("Expected in", "مقبوضات متوقعة"), money(f.totalIn), "text-emerald-400"], [t("Expected out", "مدفوعات متوقعة"), money(f.totalOut), "text-red-400"], [t("Closing cash", "النقدية في النهاية"), money(f.weeks[f.weeks.length - 1].closing), f.weeks[f.weeks.length - 1].closing < 0 ? "text-red-400" : "text-sky-300"], [t("Lowest point", "أدنى رصيد"), money(f.minClosing), f.minClosing < 0 ? "text-red-400" : ""]] as [string, string, string][]).map(([k, v, tone], i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 py-2"><div className="text-[10px] text-slate-400 font-bold">{k}</div><div className={`font-black tabular-nums ${tone || "text-slate-100"}`} dir="ltr">{v}</div></div>))}
          </div>
          {f.firstNegative != null && <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-slate-100" role="alert" data-testid="cf-neg"><AlertTriangle size={14} className="text-red-400 shrink-0 mt-0.5" /><span>{t(`Cash goes negative in week ${f.firstNegative} under these assumptions.`, `تصبح النقدية سالبة في الأسبوع ${f.firstNegative} وفق هذه الافتراضات.`)}</span></div>}
          {chart && <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="w-full h-36 rounded-xl border border-slate-800 bg-slate-950/50" preserveAspectRatio="none" role="img" aria-label={t("Closing cash by week", "النقدية آخر كل أسبوع")}><line x1="0" x2={chart.W} y1={chart.zero} y2={chart.zero} stroke="currentColor" className="text-slate-600" strokeDasharray="4 4" /><path d={chart.d} fill="none" stroke="currentColor" className="text-sky-400" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></svg>}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr><th className="p-2 text-start">{t("Week", "الأسبوع")}</th><th className="p-2 text-start">{t("Period", "الفترة")}</th><th className="p-2 text-end">{t("Inflow", "مقبوضات")}</th><th className="p-2 text-end">{t("Outflow", "مدفوعات")}</th><th className="p-2 text-end">{t("Fixed", "ثابتة")}</th><th className="p-2 text-end">{t("Net", "الصافي")}</th><th className="p-2 text-end">{t("Closing cash", "النقدية")}</th></tr></thead>
              <tbody>{f.weeks.map((w) => (
                <tr key={w.idx} className="border-t border-slate-800" data-testid="cf-row"><td className="p-2 tabular-nums">{w.idx}</td><td className="p-2 tabular-nums" dir="ltr">{w.from} → {w.to}</td>
                  <td className="p-2 text-end tabular-nums text-emerald-400" dir="ltr">{money(w.inflow)}</td><td className="p-2 text-end tabular-nums text-red-400" dir="ltr">{money(w.outflow)}</td><td className="p-2 text-end tabular-nums" dir="ltr">{money(w.fixed)}</td>
                  <td className={`p-2 text-end tabular-nums ${w.net < 0 ? "text-red-400" : ""}`} dir="ltr">{money(w.net)}</td><td className={`p-2 text-end tabular-nums font-bold ${w.closing < 0 ? "text-red-400" : "text-slate-100"}`} dir="ltr">{money(w.closing)}</td></tr>))}</tbody>
            </table>
          </div>
          <div className="text-[11px] text-slate-400 space-y-0.5" data-testid="cf-notes">
            <div>{t(`Overdue receivables ${money(f.overdueIn)} and overdue payables ${money(f.overdueOut)} are placed in week ${num(ow) || 1}.`, `المتأخر من العملاء ${money(f.overdueIn)} ومن الموردين ${money(f.overdueOut)} وُضع في الأسبوع ${num(ow) || 1}.`)}</div>
            {(f.beyondIn > 0 || f.beyondOut > 0) && <div>{t(`Beyond the horizon: in ${money(f.beyondIn)}, out ${money(f.beyondOut)}.`, `خارج الفترة: مقبوضات ${money(f.beyondIn)}، مدفوعات ${money(f.beyondOut)}.`)}</div>}
            <div>{t(`Cash = ${data.cashAccounts} cash/bank account(s) posted balance today. Excludes VAT settlements, payroll and sales not yet invoiced unless entered as weekly fixed costs.`, `النقدية = الرصيد المرحَّل لـ ${data.cashAccounts} حساب خزينة/بنك اليوم. لا يشمل تسويات الضريبة ولا الرواتب ولا مبيعات لم تُفوتَر إلا إذا أُدخلت ضمن المصروفات الأسبوعية.`)}</div>
          </div>
        </>)}
      </div>
    </div>
  );
}
