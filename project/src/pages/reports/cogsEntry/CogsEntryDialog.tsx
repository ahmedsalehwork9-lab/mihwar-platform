// =============================================================
// src/pages/reports/cogsEntry/CogsEntryDialog.tsx
// إنشاء مسودة قيد تكلفة المبيعات لكل فرع عن فترة التحليلات: مدين تكلفة المبيعات / دائن المخزون.
// طريقتان: من فواتير المبيعات (كمية × تكلفة الصنف) أو من قيود المبيعات اليومية (نسبة تكلفة من صافيها).
// مسودات فقط (لا ترحيل تلقائي)، ولا تكرار: external_ref = COGS:<فرع>:<من>:<إلى>.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { X, FilePlus2 } from "lucide-react";
import { notify } from "../../../components/Toaster";
import { useLang } from "../../../context/LanguageContext";
import { supabase } from "../../lib/supabase";
import * as JAPI from "../../accounting/journal/journalApi";
import { pickCurrency } from "../../accounting/journal/journalImportLogic";
import { fetchCogsRoles } from "../reportsApi";
import { cogsLines, cogsRef, costFromInvoices, costFromRatio, pickRoleAccount, type CogsMethod, type CostInvoice, type RoleRow } from "./cogsEntryLogic";

const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const m2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Props = {
  org: { id: number }; from: string; to: string; today: string;
  invoices: CostInvoice[]; journalRows: Array<{ branch_id: number | null; subtotal?: number | null }>;
  costById: Map<number, number>; branchName: (id: number | null) => string; onClose: () => void; onDone: () => void;
};

export default function CogsEntryDialog({ org, from, to, today, invoices, journalRows, costById, branchName, onClose, onDone }: Props): JSX.Element {
  const { t, lang } = useLang(); const ar = lang === "ar";
  const [roles, setRoles] = useState<RoleRow[] | null>(null);
  const [method, setMethod] = useState<CogsMethod>("ratio");
  const [pct, setPct] = useState("70");
  const [edit, setEdit] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const end = to < today ? to : today;

  useEffect(() => { let a = true; void fetchCogsRoles(org.id).then((r) => { if (a) setRoles(r); }); return () => { a = false; }; }, [org.id]);
  useEffect(() => { const h = (e: KeyboardEvent): void => { if (e.key === "Escape" && !busy) onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [busy, onClose]);

  const inv = useMemo(() => costFromInvoices(invoices, costById), [invoices, costById]);
  const rat = useMemo(() => costFromRatio(journalRows, Number(pct)), [journalRows, pct]);
  const calc = method === "invoice" ? inv.byBranch : rat.byBranch;
  const branches = useMemo(() => [...calc.keys()].sort((a, b) => a - b), [calc]);
  const amountOf = (b: number): number => { const e = edit[b]; const v = e != null && e !== "" ? Number(e) : (calc.get(b) ?? 0); return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0; };
  const plan = branches.map((b) => ({ b, amount: amountOf(b), cogs: pickRoleAccount(roles ?? [], "cogs", b), invAcc: pickRoleAccount(roles ?? [], "inventory", b) })).filter((x) => x.amount > 0);
  const missingRoles = plan.some((x) => x.cogs == null || x.invAcc == null);
  const total = plan.reduce((s, x) => s + x.amount, 0);

  const create = async (): Promise<void> => {
    if (busy || !plan.length || missingRoles) return; setBusy(true); setMsg(null);
    const caps = await JAPI.probeCaps();
    let cur = "";
    if (caps.applied) { const { data } = await supabase.from("gl_journal_entries").select("currency_code").eq("organization_id", org.id).order("id", { ascending: false }).limit(30); cur = pickCurrency(((data as { currency_code: string | null }[]) ?? []).map((x) => x.currency_code), ""); }
    const refs = plan.map((x) => cogsRef(x.b, from, end)); let existing = new Set<string>();
    if (caps.applied) { const { data } = await supabase.from("gl_journal_entries").select("external_ref").eq("organization_id", org.id).in("external_ref", refs); existing = new Set(((data as { external_ref: string }[]) ?? []).map((x) => x.external_ref)); }
    let created = 0, skipped = 0; const failed: string[] = [];
    for (const x of plan) {
      const ref = cogsRef(x.b, from, end);
      if (existing.has(ref)) { skipped++; continue; }
      const how = method === "invoice" ? (ar ? "من فواتير المبيعات (كمية × تكلفة الصنف)" : "from sales invoices (qty × item cost)") : (ar ? `بنسبة ${pct}% من صافي قيود المبيعات اليومية (تقديرية)` : `${pct}% of daily sales entries (estimate)`);
      const note = ar ? `تكلفة مبيعات ${from} → ${end}` : `Cost of sales ${from} → ${end}`;
      const header: JAPI.HeaderX = { date: end, description: ar ? `تكلفة المبيعات — ${branchName(x.b)} — ${from} → ${end}` : `Cost of sales — ${branchName(x.b)} — ${from} → ${end}`, branch_id: x.b, entry_type: "general",
        notes: ar ? `مسودة مقترحة ${how}. راجعها قبل الترحيل.` : `Suggested draft ${how}. Review before posting.`,
        ...(caps.applied ? { currency_code: cur || undefined, fx_rate: 1, external_ref: ref, project: null, cost_center: null } : {}) };
      const r = await JAPI.saveEntry(caps, org.id, null, header, cogsLines(x.amount, x.cogs as number, x.invAcc as number, x.b, note), "draft", ar);
      if (r.ok) created++; else failed.push(`${branchName(x.b)}: ${r.error ?? "error"}`);
    }
    setBusy(false);
    setMsg(t(`Created ${created} draft entr${created === 1 ? "y" : "ies"}${skipped ? `, skipped ${skipped} already created` : ""}${failed.length ? `, failed ${failed.length}: ${failed.join(" | ")}` : ""}.`, `أُنشئ ${created} قيد كمسودة${skipped ? `، وتُخطّي ${skipped} موجود مسبقًا` : ""}${failed.length ? `، وفشل ${failed.length}: ${failed.join(" | ")}` : ""}.`));
    if (created) { notify(t(`${created} cost-of-sales draft(s) created — review and post them from Journal Entries.`, `تم إنشاء ${created} مسودة تكلفة مبيعات — راجعها ورحّلها من القيود اليومية.`)); onDone(); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="cogs-dialog" dir={ar ? "rtl" : "ltr"}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-2 p-4 border-b border-slate-800">
          <h2 className="font-black text-slate-100 flex items-center gap-2"><FilePlus2 size={16} className="text-blue-400" />{t("Cost of sales entry (draft)", "قيد تكلفة المبيعات (مسودة)")}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("Close", "إغلاق")} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3 overflow-auto text-xs text-slate-300">
          <p>{t(`Debit cost of sales / credit inventory, one draft per branch for ${from} → ${end}. Nothing is posted automatically.`, `مدين تكلفة المبيعات / دائن المخزون، مسودة لكل فرع عن ${from} → ${end}. لا يُرحَّل شيء تلقائيًا.`)}</p>
          <div className="grid gap-2 md:grid-cols-2" role="radiogroup" aria-label={t("Method", "الطريقة")}>
            <label className={`rounded-lg border p-2.5 cursor-pointer ${method === "ratio" ? "border-blue-500 bg-blue-500/10" : "border-slate-700"}`}><input type="radio" name="cm" className="me-1.5" checked={method === "ratio"} onChange={() => { setMethod("ratio"); setEdit({}); }} data-testid="cogs-m-ratio" /><b>{t("From daily sales entries", "من قيود المبيعات اليومية")}</b><div className="text-[11px] text-slate-400 mt-1">{t("Cost % × net sales of the daily journal entries. An estimate to review against the stock count.", "نسبة تكلفة × صافي قيود المبيعات اليومية. تقدير يُراجع بالجرد.")}</div></label>
            <label className={`rounded-lg border p-2.5 cursor-pointer ${method === "invoice" ? "border-blue-500 bg-blue-500/10" : "border-slate-700"}`}><input type="radio" name="cm" className="me-1.5" checked={method === "invoice"} onChange={() => { setMethod("invoice"); setEdit({}); }} data-testid="cogs-m-invoice" /><b>{t("From sales invoices", "من فواتير المبيعات")}</b><div className="text-[11px] text-slate-400 mt-1">{t("Σ quantity × current item cost of the period's invoices.", "Σ الكمية × تكلفة الصنف الحالية لفواتير الفترة.")}</div></label>
          </div>
          {method === "ratio" ? (
            <div className="flex items-center gap-2"><label className="font-bold text-slate-400" htmlFor="cogs-pct">{t("Cost % of net sales", "نسبة التكلفة من صافي المبيعات")}</label>
              <input id="cogs-pct" type="number" min={0} max={100} step="0.5" dir="ltr" value={pct} onChange={(e) => { setPct(e.target.value); setEdit({}); }} className={`${INPUT} w-24`} data-testid="cogs-pct" /><span>%</span>
              {rat.unassigned > 0 && <span className="text-amber-400">{t(`${m2(rat.unassigned)} of sales has no branch and is skipped`, `${m2(rat.unassigned)} من المبيعات بلا فرع وتُتجاوز`)}</span>}</div>
          ) : (
            <div className="text-slate-400">{invoices.length === 0 ? t("No sales invoices in this period — use the daily entries method.", "لا توجد فواتير مبيعات في الفترة — استعمل طريقة القيود اليومية.") : t(`${inv.lines} invoice lines; ${inv.missing} without a cost or product link are excluded.`, `${inv.lines} سطر فاتورة؛ ${inv.missing} بلا تكلفة أو ربط بصنف مستبعد.`)}</div>
          )}
          <div className="rounded-lg border border-slate-700 overflow-hidden">
            <table className="w-full"><thead className="bg-slate-950 text-slate-400"><tr><th className="p-1.5 text-start">{t("Branch", "الفرع")}</th><th className="p-1.5 text-end">{t("Base", "الأساس")}</th><th className="p-1.5 text-end">{t("Cost amount", "مبلغ التكلفة")}</th></tr></thead>
              <tbody>{branches.length === 0 && <tr><td colSpan={3} className="p-3 text-center text-slate-500">{t("Nothing to cost for this method.", "لا شيء لحساب تكلفته بهذه الطريقة.")}</td></tr>}
                {branches.map((b) => (<tr key={b} className="border-t border-slate-800"><td className="p-1.5">{branchName(b)}</td><td className="p-1.5 text-end tabular-nums" dir="ltr">{method === "ratio" ? m2(rat.base.get(b) ?? 0) : "—"}</td>
                  <td className="p-1.5 text-end"><input type="number" min={0} step="0.01" dir="ltr" aria-label={`${branchName(b)} ${t("cost amount", "مبلغ التكلفة")}`} value={edit[b] ?? String(calc.get(b) ?? 0)} onChange={(e) => setEdit((p) => ({ ...p, [b]: e.target.value }))} className={`${INPUT} w-32 text-end`} data-testid="cogs-amount" /></td></tr>))}</tbody></table>
          </div>
          {roles && missingRoles && <div className="text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2" data-testid="cogs-no-roles">{t("Link the Cost of sales and Inventory accounts in Branch settings first.", "اربط حسابي «تكلفة المبيعات» و«المخزون» من إعدادات الفرع أولًا.")}</div>}
          {msg && <div className="text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2" role="status" data-testid="cogs-msg">{msg}</div>}
        </div>
        <div className="flex gap-2 items-center justify-between p-4 border-t border-slate-800">
          <span className="text-xs text-slate-400">{t("Total", "الإجمالي")}: <b dir="ltr" className="text-slate-100">{m2(total)}</b></span>
          <div className="flex gap-2"><button type="button" className={BTN} onClick={onClose} disabled={busy}>{t("Close", "إغلاق")}</button>
            <button type="button" className={BTN_BLUE} disabled={busy || !roles || !plan.length || missingRoles} onClick={() => void create()} data-testid="cogs-create"><FilePlus2 size={13} />{busy ? t("Creating…", "جارٍ الإنشاء…") : t(`Create ${plan.length} draft(s)`, `إنشاء ${plan.length} مسودة`)}</button></div>
        </div>
      </div>
    </div>
  );
}
