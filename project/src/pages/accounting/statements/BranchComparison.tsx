// =============================================================
// src/pages/accounting/statements/BranchComparison.tsx
// «مقارنة الفروع» — قائمة دخل بأعمدة الفروع. قراءة فقط؛ تعتمد على القيود المحمَّلة في التبويب الأم.
// Branch-by-branch income statement view (read-only).
// =============================================================
import { useMemo } from "react";
import * as XLSX from "xlsx";
import { Download, Printer } from "lucide-react";
import { buildReportHTML, openPrint } from "../shared/printReport";
import type { ReportCol } from "../shared/printReport";
import type { GLAccount } from "../../lib/accountingDb";
import { buildBranchComparison, COMPARE_ROWS } from "./branchCompare";
import type { Figures } from "./branchCompare";
import type { StmtEntry } from "./statementsLogic";

type Props = {
  entries: StmtEntry[]; accounts: GLAccount[]; branches: { id: number; name: string }[]; from: string; to: string; drafts: boolean;
  filtered: boolean; orgName: string; dir: "rtl" | "ltr"; lang: "ar" | "en"; t: (en: string, ar: string) => string;
};
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const BTN = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-bold text-xs transition-colors";

export default function BranchComparison({ entries, accounts, branches, from, to, drafts, filtered, orgName, dir, lang, t }: Props) {
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a] as const)), [accounts]);
  const cmp = useMemo(() => buildBranchComparison(entries, accById, from, to, drafts, branches.map((b) => b.id)), [entries, accById, from, to, drafts, branches]);
  const heads = [...cmp.cols.map((c) => (c.unallocated ? t("Unallocated", "غير موزّع") : branches.find((b) => b.id === c.branchId)?.name ?? String(c.branchId))), t("Total", "الإجمالي")];
  const get = (k: string, id: keyof Figures): number | null => (k === "total" ? cmp.total[id] : cmp.figures[k][id]);
  const cell = (v: number | null, pct: boolean): string => (v == null ? "—" : pct ? `${v.toFixed(1)}%` : fmt(v));
  const keys = [...cmp.cols.map((c) => c.key), "total"];
  const rows = COMPARE_ROWS.map((r) => ({ r, vals: keys.map((k) => get(k, r.id)) }));
  const label = (r: { ar: string; en: string }): string => (lang === "en" ? r.en : r.ar);
  const sheet = (): (string | number)[][] => [[t("Item", "البند"), ...heads], ...rows.map(({ r, vals }) => [label(r), ...vals.map((v) => (v == null ? "" : v))])];
  const exportExcel = (): void => { const ws = XLSX.utils.aoa_to_sheet([[orgName, `${t("Branch comparison", "مقارنة الفروع")} — ${from} → ${to}`], [], ...sheet()]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "branches"); XLSX.writeFile(wb, `branch_comparison_${from}_${to}.xlsx`); };
  const printIt = (): void => {
    const cols: ReportCol[] = [{ label: t("Item", "البند") }, ...heads.map((h) => ({ label: h, align: "end" as const, mono: true, ltr: true }))];
    const strong = rows.flatMap(({ r }, i) => (r.kind === "sub" ? [i] : []));
    openPrint(buildReportHTML({ title: t("Branch comparison — income statement", "مقارنة الفروع — قائمة الدخل"), subtitle: `${from} → ${to}`, orgName, dir, lang, cols, rows: rows.map(({ r, vals }) => [label(r), ...vals.map((v) => cell(v, r.kind === "pct"))]), strongRows: strong }));
  };
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden" data-testid="branch-compare">
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-white">{t("Branch comparison — income statement", "مقارنة الفروع — قائمة الدخل")}</span>
        <span className="text-[11px] text-slate-500">{from} → {to}</span>
        <div className="ms-auto flex gap-2"><button type="button" onClick={exportExcel} className={BTN} data-testid="bc-export"><Download size={14} /> Excel</button><button type="button" onClick={printIt} className={BTN} data-testid="bc-print"><Printer size={14} /> {t("Print", "طباعة")}</button></div>
      </div>
      {filtered && <div className="px-4 py-2 text-[12px] text-amber-400 bg-amber-500/5 border-b border-slate-800" data-testid="bc-filtered">{t("A single branch is selected, so only it has figures. Choose “All branches” to compare.", "تم اختيار فرع واحد فلن تظهر أرقام غيره. اختر «كل الفروع» للمقارنة.")}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="bg-slate-950"><th className="px-3 py-2 text-[10px] text-slate-400 text-start">{t("Item", "البند")}</th>{heads.map((h, i) => <th key={i} className="px-3 py-2 text-[10px] text-slate-400 text-end whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(({ r, vals }) => (
              <tr key={r.id} className={`border-b border-slate-800/60 ${r.kind === "sub" ? "bg-slate-950/60 font-bold" : ""}`} data-testid={`bc-row-${r.id}`}>
                <td className={`px-3 py-2 text-xs text-start ${r.kind === "pct" ? "text-slate-400" : "text-slate-200"}`}>{label(r)}</td>
                {vals.map((v, i) => <td key={i} dir="ltr" className={`px-3 py-2 text-xs font-mono text-end ${v != null && v < 0 ? "text-red-300" : r.kind === "pct" ? "text-slate-400" : "text-slate-200"} ${i === vals.length - 1 ? "font-bold" : ""}`}>{cell(v, r.kind === "pct")}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cmp.hasUnallocated && <div className="px-4 py-2 text-[11px] text-slate-500">{t("“Unallocated” = entries with no branch; columns always add up to the Total.", "«غير موزّع» = قيود بلا فرع؛ مجموع الأعمدة يساوي الإجمالي دائمًا.")}</div>}
    </div>
  );
}
