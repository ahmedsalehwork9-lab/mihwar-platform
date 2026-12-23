// =============================================================
// src/pages/accounting/statements/BranchComparison.tsx
// «مقارنة الفروع» — قائمة دخل بأعمدة الفروع. قراءة فقط؛ تعتمد على القيود المحمَّلة في التبويب الأم.
// Branch-by-branch income statement view (read-only).
// =============================================================
import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, Printer } from "lucide-react";
import { buildReportHTML, openPrint } from "../shared/printReport";
import type { ReportCol } from "../shared/printReport";
import type { GLAccount } from "../../lib/accountingDb";
import { buildBranchComparison, COMPARE_ROWS } from "./branchCompare";
import { auditBranches } from "./branchAudit";
import type { FindingKind } from "./branchAudit";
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
  const audit = useMemo(() => auditBranches(entries, accById, from, to, drafts, new Map(branches.map((b) => [b.id, b.name] as const))), [entries, accById, from, to, drafts, branches]);
  const [showAudit, setShowAudit] = useState(false);
  const kindLabel: Record<FindingKind, string> = { account_branch: t("Branch account used by another branch", "حساب فرع استُخدم لفرع آخر / بلا فرع"), line_entry_branch: t("Line branch differs from entry branch", "فرع السطر يخالف فرع القيد"), unbranched: t("Entry without a branch", "قيد بلا فرع") };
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
      <div className="border-t border-slate-800" data-testid="bc-audit">
        <button type="button" onClick={() => setShowAudit((v) => !v)} className="w-full px-4 py-2.5 flex items-center gap-2 text-start text-xs font-bold text-slate-300 hover:text-white" aria-expanded={showAudit} data-testid="bc-audit-toggle">
          <span>{showAudit ? "▾" : "▸"}</span><span>{t("Branch attribution check", "فحص توزيع القيود على الفروع")}</span>
          <span className={`ms-1 px-2 py-0.5 rounded-full text-[10px] ${audit.findings.length ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300"}`} data-testid="bc-audit-count">{audit.findings.length ? audit.findings.length : t("clean", "سليم")}</span>
          <span className="ms-auto text-[10px] font-normal text-slate-500">{t("read-only", "قراءة فقط")}</span>
        </button>
        {showAudit && (
          <div className="px-4 pb-3 space-y-2">
            <p className="text-[11px] text-slate-500">{t("Opening/closing entries and reversed pairs are skipped. Fix by reversing and re-posting — posted entries are never edited here.", "تُتجاوز قيود الافتتاح والإقفال وأزواج العكس. التصحيح بقيد عكسي وإعادة ترحيل؛ لا تُعدَّل قيود مرحَّلة من هنا.")} · {t("skipped", "متجاوَز")}: {audit.skipped.opening} / {audit.skipped.reversed}</p>
            {audit.findings.length === 0 ? <div className="text-xs text-emerald-400" data-testid="bc-audit-clean">{t("No cross-branch postings found in this period.", "لا توجد قيود موزّعة بشكل خاطئ في هذه الفترة.")}</div> : (
              <div className="overflow-x-auto"><table className="w-full text-[12px]">
                <thead><tr className="text-[10px] text-slate-400"><th className="px-2 py-1 text-start">{t("Entry", "القيد")}</th><th className="px-2 py-1 text-start">{t("Date", "التاريخ")}</th><th className="px-2 py-1 text-start">{t("Finding", "الملاحظة")}</th><th className="px-2 py-1 text-start">{t("Details", "التفاصيل")}</th><th className="px-2 py-1 text-end">{t("Amount", "المبلغ")}</th></tr></thead>
                <tbody>{audit.findings.map((f, i) => (
                  <tr key={`${f.entryId}-${i}`} className="border-t border-slate-800/60" data-testid="bc-audit-row" data-kind={f.kind}>
                    <td className="px-2 py-1.5 font-mono" dir="ltr">{f.entryNo != null ? `JV-${f.entryYear ?? ""}-${String(f.entryNo).padStart(4, "0")}` : `#${f.entryId}`}</td>
                    <td className="px-2 py-1.5 font-mono" dir="ltr">{f.date}</td>
                    <td className="px-2 py-1.5">{kindLabel[f.kind]}<div className="text-[10px] text-slate-500 truncate max-w-[260px]">{f.description}</div></td>
                    <td className="px-2 py-1.5 text-slate-400" dir="auto">{f.detail}</td>
                    <td className="px-2 py-1.5 font-mono text-end" dir="ltr">{fmt(f.amount)}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </div>
        )}
      </div>
      {cmp.hasUnallocated && <div className="px-4 py-2 text-[11px] text-slate-500">{t("“Unallocated” = entries with no branch; columns always add up to the Total.", "«غير موزّع» = قيود بلا فرع؛ مجموع الأعمدة يساوي الإجمالي دائمًا.")}</div>}
    </div>
  );
}
