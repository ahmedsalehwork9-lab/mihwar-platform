// =============================================================
// src/pages/accounting/budget/BudgetTab.tsx — الموازنات التقديرية مقابل الفعلي.
// تقرير (مقدّر/فعلي/انحراف) + إدخال شهري لكل حساب وفرع + تعبئة من فعلي السنة السابقة + تصدير Excel.
// عربي/إنجليزي RTL/LTR، بحث ذكي، فاتح/داكن. الحفظ عبر RPC على الخادم (يتحقق من الصلاحية).
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, ClipboardEdit, Download, Eraser, History, Loader2, RefreshCw, Save, Search, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { useAuth } from "../../../context/AuthContext";
import { notify } from "../../../components/Toaster";
import ActionMenu from "../../../components/ui/ActionMenu";
import SearchSelect from "../../../components/ui/SearchSelect";
import { smartMatch } from "../../lib/smartSearch";
import type { GLAccount } from "../../lib/accountingDb";
import { fetchYearLines, listBudgets, saveBudgets } from "./budgetApi";
import {
  aggregateActuals, buildReport, dirtyCells, dirtyCount, gridFromCells, isBudgetable, parseAmount, prefillFromActuals, r2, rowTotal, spreadEven,
  type ActualLine, type BranchScope, type BudgetCell, type Grid, type ReportRow,
} from "./budgetLogic";

type Props = { org: { id: number; name: string }; accounts: GLAccount[]; branches: { id: number; name?: string | null }[] | undefined };
const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const FIELD = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LBL = "text-[10px] text-slate-400 font-bold mb-1 block";
const BTN = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 hover:text-white font-bold text-xs transition-colors disabled:opacity-50";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-[#fff] font-bold text-xs transition-colors disabled:opacity-50";
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export default function BudgetTab({ org, accounts, branches }: Props) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const { readOnly } = (useAuth() as unknown as { readOnly?: boolean }) ?? {};
  const now = new Date(); const curYear = now.getFullYear();
  const [year, setYear] = useState(curYear);
  const [scopeV, setScopeV] = useState<string>("all"); // "all" | "org" | branchId
  const [mode, setMode] = useState<"report" | "entry">("report");
  const [fromM, setFromM] = useState(1); const [toM, setToM] = useState(year === curYear ? now.getMonth() + 1 : 12);
  const [q, setQ] = useState("");
  const [cells, setCells] = useState<BudgetCell[]>([]);
  const [lines, setLines] = useState<ActualLine[]>([]);
  const [prevLines, setPrevLines] = useState<ActualLine[] | null>(null);
  const [loading, setLoading] = useState(false); const [err, setErr] = useState(""); const [missing, setMissing] = useState(false);
  const [grid, setGrid] = useState<Grid>(new Map()); const [saved, setSaved] = useState<Grid>(new Map());
  const [saving, setSaving] = useState(false);
  const [pctAsk, setPctAsk] = useState<string | null>(null);

  const monthName = (m: number) => (isRTL ? MONTHS_AR : MONTHS_EN)[m - 1];
  const scope: BranchScope = scopeV === "all" ? "all" : scopeV === "org" ? "org" : Number(scopeV);
  const entryScope: "org" | number | null = scope === "all" ? null : scope;
  const budgetable = useMemo(() => accounts.filter((a) => isBudgetable(a as never)), [accounts]);
  const accType = useMemo(() => new Map(accounts.map((a) => [a.id, a.type as string])), [accounts]);
  const branchOpts = useMemo(() => [
    { value: "all", label: t("All branches (combined)", "كل الفروع (مجمّعة)") },
    { value: "org", label: t("Company-wide only (no branch)", "موحّدة للمنشأة (بلا فرع)") },
    ...(branches || []).map((b) => ({ value: String(b.id), label: b.name || `#${b.id}` })),
  ], [branches, t]);

  const load = useCallback(async () => {
    setLoading(true); setErr(""); setMissing(false);
    const [b, a] = await Promise.all([listBudgets(org.id, year), fetchYearLines(org.id, year)]);
    if (!b.ok) { setMissing(!!b.missing); setErr(b.missing ? "" : b.error); setCells([]); } else setCells(b.data);
    if (!a.ok) setErr(a.error); else setLines(a.data);
    setPrevLines(null); setLoading(false);
  }, [org.id, year]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setToM(year === curYear ? new Date().getMonth() + 1 : 12); setFromM(1); }, [year, curYear]);
  useEffect(() => { if (entryScope == null) { setGrid(new Map()); setSaved(new Map()); return; } const g = gridFromCells(cells, entryScope); setSaved(g); setGrid(new Map(g)); }, [cells, entryScope]);

  const actuals = useMemo(() => aggregateActuals(lines, accType, scope), [lines, accType, scope]);
  const report = useMemo(() => buildReport(accounts as never, cells, actuals, scope, fromM, toM), [accounts, cells, actuals, scope, fromM, toM]);
  const match = (r: ReportRow) => smartMatch(q, r.code, r.name);
  const dirty = useMemo(() => dirtyCount(grid, saved), [grid, saved]);
  const entryRows = useMemo(() => budgetable.filter((a) => smartMatch(q, a.code, a.name, a.name_en)).sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true })), [budgetable, q]);

  const setCell = (id: number, mi: number, v: string) => setGrid((g) => { const n = new Map(g); const row = [...(n.get(id) ?? Array<number>(12).fill(0))]; row[mi] = parseAmount(v); n.set(id, row); return n; });
  const setTotal = (id: number, v: string) => setGrid((g) => { const n = new Map(g); n.set(id, spreadEven(parseAmount(v))); return n; });
  const clearAll = () => setGrid((g) => { const n = new Map<number, number[]>(); for (const id of g.keys()) n.set(id, Array<number>(12).fill(0)); return n; });

  const save = async () => {
    if (entryScope == null || !dirty) return;
    const cs = dirtyCells(grid, saved, entryScope);
    setSaving(true); const r = await saveBudgets(org.id, year, cs); setSaving(false);
    if (!r.ok) { notify.error(r.missing ? t("Budgets are not enabled yet (database update pending).", "الموازنات غير مفعّلة بعد (تحديث قاعدة البيانات معلّق).") : r.error); return; }
    notify.success(t("Budget saved", "تم حفظ الموازنة")); await load();
  };
  const fillPrev = async (pct: number) => {
    let pl = prevLines;
    if (!pl) { const r = await fetchYearLines(org.id, year - 1); if (!r.ok) { notify.error(r.error); return; } pl = r.data; setPrevLines(pl); }
    const g = prefillFromActuals(aggregateActuals(pl, accType, scope), accounts as never, pct);
    setGrid(g); setPctAsk(null);
  };

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const head = [t("Code", "الكود"), t("Account", "الحساب"), t("Budget", "المقدّر"), t("Actual", "الفعلي"), t("Variance", "الانحراف"), "%"];
    const body = (rows: ReportRow[]) => rows.map((r) => [r.code, r.name, r.budget, r.actual, r.variance, r.pct ?? ""]);
    const tt = report.totals;
    const aoa: (string | number)[][] = [
      [t("Budget vs actual", "الموازنة مقابل الفعلي")], [`${org.name} — ${year} — ${monthName(Math.min(fromM, toM))} → ${monthName(Math.max(fromM, toM))} — ${branchOpts.find((o) => o.value === scopeV)?.label ?? ""}`], [],
      [t("Revenue", "الإيرادات")], head, ...body(report.revenue), [t("Total revenue", "إجمالي الإيرادات"), "", tt.revBudget, tt.revActual, r2(tt.revActual - tt.revBudget), ""], [],
      [t("Expenses", "المصروفات")], head, ...body(report.expense), [t("Total expenses", "إجمالي المصروفات"), "", tt.expBudget, tt.expActual, r2(tt.expBudget - tt.expActual), ""], [],
      [t("Net", "الصافي"), "", tt.netBudget, tt.netActual, tt.netVariance, ""],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [{ wch: 12 }, { wch: 38 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 8 }];
    const wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: isRTL }] }; XLSX.utils.book_append_sheet(wb, ws, t("Budget vs actual", "الموازنة").slice(0, 31));
    XLSX.writeFile(wb, `${t("Budget_vs_actual", "الموازنة_مقابل_الفعلي")}_${year}.xlsx`);
  };

  const varCls = (v: number) => (v > 0 ? "text-emerald-400" : v < 0 ? "text-red-400" : "text-slate-400");
  const Section = ({ title, rows, totalLabel, bud, act, varTotal }: { title: string; rows: ReportRow[]; totalLabel: string; bud: number; act: number; varTotal: number }) => (
    <>
      <tr className="bg-slate-800/60"><td colSpan={5} className="px-3 py-1.5 text-[11px] font-black text-slate-200">{title}</td></tr>
      {rows.filter(match).map((r) => (
        <tr key={r.id} data-testid="bud-row" className="border-b border-slate-800/70">
          <td className="px-3 py-2 text-xs text-slate-100"><span className="font-mono text-slate-400 me-2" dir="ltr">{r.code}</span>{r.name}</td>
          <td className="px-3 py-2 text-end font-mono text-xs text-slate-200" dir="ltr">{fmt(r.budget)}</td>
          <td className="px-3 py-2 text-end font-mono text-xs text-slate-200" dir="ltr">{fmt(r.actual)}</td>
          <td className={`px-3 py-2 text-end font-mono text-xs font-bold ${varCls(r.variance)}`} dir="ltr">{r.variance > 0 ? "+" : ""}{fmt(r.variance)}</td>
          <td className={`px-3 py-2 text-end font-mono text-[11px] ${varCls(r.variance)}`} dir="ltr">{r.pct == null ? "—" : `${r.pct > 0 ? "+" : ""}${fmt(r.pct)}%`}</td>
        </tr>))}
      <tr className="bg-slate-800/30 font-bold"><td className="px-3 py-2 text-xs text-slate-100">{totalLabel}</td>
        <td className="px-3 py-2 text-end font-mono text-xs text-slate-100" dir="ltr">{fmt(bud)}</td><td className="px-3 py-2 text-end font-mono text-xs text-slate-100" dir="ltr">{fmt(act)}</td>
        <td className={`px-3 py-2 text-end font-mono text-xs ${varCls(varTotal)}`} dir="ltr">{varTotal > 0 ? "+" : ""}{fmt(varTotal)}</td><td /></tr>
    </>
  );
  const tt = report.totals;

  return (
    <div dir={dir} className="space-y-3" data-testid="budget-tab">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-400"><BarChart3 size={18} /></span>
        <div className="flex-1 min-w-[200px]"><h2 className="font-bold text-white">{t("Budgets", "الموازنات التقديرية")}</h2>
          <p className="text-[11px] text-slate-400">{t("Plan revenue and expenses by month, then compare to actual postings. A positive variance is in your favor.", "قدّر الإيرادات والمصروفات شهريًا وقارنها بالفعلي المرحّل. الانحراف الموجب لصالحك.")}</p></div>
        <div className="inline-flex gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1" role="tablist">
          <button role="tab" aria-selected={mode === "report"} data-testid="bud-mode-report" onClick={() => setMode("report")} className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${mode === "report" ? "bg-blue-600 text-[#fff]" : "text-slate-300"}`}><BarChart3 size={14} />{t("Report", "التقرير")}</button>
          <button role="tab" aria-selected={mode === "entry"} data-testid="bud-mode-entry" onClick={() => setMode("entry")} className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${mode === "entry" ? "bg-blue-600 text-[#fff]" : "text-slate-300"}`}><ClipboardEdit size={14} />{t("Enter budget", "إدخال الموازنة")}</button>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className={BTN} data-testid="bud-reload">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{t("Refresh", "تحديث")}</button>
      </div>

      {missing && <div className={`${CARD} p-4 text-sm text-amber-300`} role="status" data-testid="bud-missing">{t("Budgets need a one-time database update that has not been applied yet. Ask your administrator.", "الموازنات تحتاج تحديثًا لمرة واحدة في قاعدة البيانات لم يُطبَّق بعد. راجع مدير النظام.")}</div>}
      {err && <div role="alert" className="px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs font-bold" data-testid="bud-err">{err}</div>}

      <div className={`${CARD} p-3`}>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={LBL}>{t("Fiscal year", "السنة")}</label>
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={FIELD} data-testid="bud-year">{[curYear + 1, curYear, curYear - 1, curYear - 2].map((y) => <option key={y} value={y}>{y}</option>)}</select></div>
          <div className="min-w-[220px]"><label className={LBL}>{t("Branch", "الفرع")}</label>
            <SearchSelect<string> value={scopeV} onChange={(v) => setScopeV(String(v || "all"))} className={`${FIELD} flex items-center justify-between gap-2 text-start`} testId="bud-branch" options={branchOpts} /></div>
          {mode === "report" && <>
            <div><label className={LBL}>{t("From month", "من شهر")}</label><select value={fromM} onChange={(e) => setFromM(Number(e.target.value))} className={FIELD} data-testid="bud-from">{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{monthName(i + 1)}</option>)}</select></div>
            <div><label className={LBL}>{t("To month", "إلى شهر")}</label><select value={toM} onChange={(e) => setToM(Number(e.target.value))} className={FIELD} data-testid="bud-to">{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{monthName(i + 1)}</option>)}</select></div>
          </>}
          <div className="flex-1 min-w-[180px]"><label className={LBL}>{t("Search account", "بحث بالحساب")}</label>
            <div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
              <input value={q} onChange={(e) => setQ(e.target.value)} className={`${FIELD} ps-9`} placeholder={t("Code or name…", "الكود أو الاسم…")} data-testid="bud-search" aria-label={t("Search account", "بحث بالحساب")} />
              {q && <button type="button" aria-label={t("Clear", "مسح")} onClick={() => setQ("")} className="absolute top-1/2 -translate-y-1/2 end-2 text-slate-500 hover:text-white"><X size={13} /></button>}</div></div>
          {mode === "report"
            ? <button type="button" onClick={() => void exportExcel()} className={BTN} data-testid="bud-excel"><Download size={14} />Excel</button>
            : <>
              <button type="button" onClick={() => void save()} disabled={!dirty || saving || !!readOnly || entryScope == null} className={BTN_BLUE} data-testid="bud-save">{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{t("Save", "حفظ")}{dirty > 0 && <span className="px-1.5 rounded-full bg-white/20 text-[10px]">{dirty}</span>}</button>
              <ActionMenu className="px-3 py-2" testId="bud-actions" groups={[{ id: "fill", title: t("Fill", "تعبئة"), items: [
                { id: "prev", label: t("Fill from last year's actuals…", "تعبئة من فعلي السنة السابقة…"), icon: <History size={15} />, disabled: entryScope == null || !!readOnly, onSelect: () => setPctAsk("0") },
                { id: "clear", label: t("Clear all cells", "مسح كل الخلايا"), icon: <Eraser size={15} />, tone: "danger", disabled: entryScope == null || !!readOnly, onSelect: clearAll },
              ] }]} />
            </>}
        </div>
        {mode === "entry" && pctAsk !== null && (
          <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-800 pt-3" data-testid="bud-pct">
            <div><label className={LBL}>{t(`Change vs ${year - 1} actuals (%)`, `نسبة الزيادة/النقص عن فعلي ${year - 1} (%)`)}</label><input value={pctAsk} onChange={(e) => setPctAsk(e.target.value)} className={`${FIELD} !w-28 text-center`} dir="ltr" inputMode="decimal" data-testid="bud-pct-input" /></div>
            <button type="button" className={BTN_BLUE} onClick={() => void fillPrev(parseAmount(pctAsk))} data-testid="bud-pct-ok">{t("Fill", "تعبئة")}</button>
            <button type="button" className={BTN} onClick={() => setPctAsk(null)}>{t("Cancel", "إلغاء")}</button>
            <span className="text-[11px] text-slate-400">{t("Replaces the cells on screen; nothing is saved until you press Save.", "يستبدل خلايا الشاشة؛ لا يُحفظ شيء قبل الضغط على «حفظ».")}</span>
          </div>)}
      </div>

      {mode === "report" ? (
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full min-w-[640px]" data-testid="bud-report">
            <thead><tr className="bg-slate-800/50 text-slate-300 text-[11px]"><th className="px-3 py-2 text-start">{t("Account", "الحساب")}</th><th className="px-3 py-2 text-end">{t("Budget", "المقدّر")}</th><th className="px-3 py-2 text-end">{t("Actual", "الفعلي")}</th><th className="px-3 py-2 text-end">{t("Variance", "الانحراف")}</th><th className="px-3 py-2 text-end">%</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400 text-xs">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
              {!loading && report.revenue.length + report.expense.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400 text-xs" data-testid="bud-empty">{t("No budget or actuals for this selection. Use “Enter budget” to start.", "لا موازنة ولا فعلي لهذا الاختيار. ابدأ من «إدخال الموازنة».")}</td></tr>}
              {!loading && report.revenue.length > 0 && <Section title={t("Revenue", "الإيرادات")} rows={report.revenue} totalLabel={t("Total revenue", "إجمالي الإيرادات")} bud={tt.revBudget} act={tt.revActual} varTotal={r2(tt.revActual - tt.revBudget)} />}
              {!loading && report.expense.length > 0 && <Section title={t("Expenses", "المصروفات")} rows={report.expense} totalLabel={t("Total expenses", "إجمالي المصروفات")} bud={tt.expBudget} act={tt.expActual} varTotal={r2(tt.expBudget - tt.expActual)} />}
              {!loading && report.revenue.length + report.expense.length > 0 && (
                <tr className="bg-slate-800/60 font-black" data-testid="bud-net"><td className="px-3 py-2.5 text-xs text-white">{t("Net (revenue − expenses)", "الصافي (الإيرادات − المصروفات)")}</td>
                  <td className="px-3 py-2.5 text-end font-mono text-xs text-white" dir="ltr">{fmt(tt.netBudget)}</td><td className="px-3 py-2.5 text-end font-mono text-xs text-white" dir="ltr">{fmt(tt.netActual)}</td>
                  <td className={`px-3 py-2.5 text-end font-mono text-xs ${varCls(tt.netVariance)}`} dir="ltr">{tt.netVariance > 0 ? "+" : ""}{fmt(tt.netVariance)}</td><td /></tr>)}
            </tbody>
          </table>
        </div>
      ) : entryScope == null ? (
        <div className={`${CARD} p-6 text-center text-sm text-slate-300`} data-testid="bud-pick-branch">{t("Pick a branch, or “Company-wide only”, to enter its budget. The combined view is report-only.", "اختر فرعًا أو «موحّدة للمنشأة» لإدخال موازنته. العرض المجمّع للتقرير فقط.")}</div>
      ) : (
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full min-w-[1180px]" data-testid="bud-grid">
            <thead><tr className="bg-slate-800/50 text-slate-300 text-[11px]">
              <th className="px-3 py-2 text-start sticky start-0 bg-slate-800 z-10 min-w-[220px]">{t("Account", "الحساب")}</th>
              {Array.from({ length: 12 }, (_, i) => <th key={i} className="px-1 py-2 text-center min-w-[78px]">{monthName(i + 1)}</th>)}
              <th className="px-2 py-2 text-center min-w-[96px]">{t("Year total", "إجمالي السنة")}</th></tr></thead>
            <tbody>
              {entryRows.length === 0 && <tr><td colSpan={14} className="px-3 py-8 text-center text-slate-400 text-xs">{t("No matching accounts.", "لا حسابات مطابقة.")}</td></tr>}
              {entryRows.map((a) => {
                const row = grid.get(a.id) ?? Array<number>(12).fill(0); const isDirty = dirtyCount(new Map([[a.id, row]]), new Map(saved.has(a.id) ? [[a.id, saved.get(a.id)!]] : [])) > 0;
                return (
                  <tr key={a.id} data-testid="bud-entry-row" className={`border-b border-slate-800/70 ${isDirty ? "bg-amber-500/5" : ""}`}>
                    <td className="px-3 py-1.5 text-xs text-slate-100 sticky start-0 bg-slate-900 z-10"><span className="font-mono text-slate-400 me-2" dir="ltr">{a.code}</span>{isRTL ? a.name : a.name_en || a.name}<span className="ms-2 text-[10px] text-slate-500">{a.type === "revenue" ? t("Rev", "إيراد") : t("Exp", "مصروف")}</span></td>
                    {row.map((v, mi) => (
                      <td key={mi} className="px-0.5 py-1"><input value={v ? String(v) : ""} onChange={(e) => setCell(a.id, mi, e.target.value)} disabled={!!readOnly} inputMode="decimal" dir="ltr" aria-label={`${a.code} ${monthName(mi + 1)}`} data-testid={`bud-cell-${a.id}-${mi + 1}`} className="w-full bg-slate-950 border border-slate-700 rounded-lg text-white text-xs text-center py-1.5 outline-none focus:border-blue-500 disabled:opacity-60" /></td>))}
                    <td className="px-1 py-1"><input key={rowTotal(row)} defaultValue={rowTotal(row) ? String(rowTotal(row)) : ""} onBlur={(e) => { const nv = parseAmount(e.target.value); if (nv !== rowTotal(row)) setTotal(a.id, e.target.value); }} disabled={!!readOnly} inputMode="decimal" dir="ltr" title={t("Type a total to spread it evenly over 12 months", "اكتب إجماليًا ليُوزَّع بالتساوي على 12 شهرًا")} aria-label={`${a.code} ${t("Year total", "إجمالي السنة")}`} data-testid={`bud-total-${a.id}`} className="w-full bg-slate-950 border border-blue-500/40 rounded-lg text-white text-xs text-center font-bold py-1.5 outline-none focus:border-blue-500 disabled:opacity-60" /></td>
                  </tr>);
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
