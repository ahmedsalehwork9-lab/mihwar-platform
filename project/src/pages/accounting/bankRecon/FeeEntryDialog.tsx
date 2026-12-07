// =============================================================
// src/pages/accounting/bankRecon/FeeEntryDialog.tsx
// إنشاء قيود (مسودات) للرسوم والعمولات والضرائب البنكية غير المطابقة من كشف البنك:
//   لكل سطر بنكي: مدين حساب المصروف (مصروفات بنكية ورسوم) / دائن حساب الخزينة بنفس المبلغ،
//   فيطابق سطر الدائن سطر الكشف تلقائيًا (1:1) بعد الترحيل. قيد لكل يوم (تاريخ القيد = تاريخ الكشف).
// لا يرحّل شيئًا: القيود تُحفظ مسودات لتراجعها وترحّلها (يمكن الترحيل بالجملة من القيود اليومية).
// لا تكرار: external_ref = BANKFEE:<statement>:<date>، وما أُنشئ سابقًا يُتخطّى.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { X, FilePlus2 } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { notify } from "../../../components/Toaster";
import { useLang } from "../../../context/LanguageContext";
import { supabase } from "../../lib/supabase";
import * as DB from "../../lib/accountingDb";
import * as JAPI from "../journal/journalApi";
import { inferAccount, type InfAccount } from "../journal/accountInference";
import { pickCurrency } from "../journal/journalImportLogic";
import type { BankLine, ExistingLine } from "./bankReconLogic";
import type { TreasuryLite } from "./bankReconApi";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const m2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Props = { org: { id: number; name: string }; tr: TreasuryLite; statementId: number; lines: BankLine[]; dups: { line: BankLine; with: ExistingLine }[]; onClose: () => void; onDone: (created: number) => void | Promise<void> };

export default function FeeEntryDialog({ org, tr, statementId, lines, dups, onClose, onDone }: Props): JSX.Element {
  const { t, lang } = useLang(); const ar = lang === "ar";
  const [accs, setAccs] = useState<DB.GLAccount[]>([]); const [expAcc, setExpAcc] = useState<number | "">("");
  const [pick, setPick] = useState<Set<number>>(() => new Set(lines.map((l) => l.id)));
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => { let a = true; void (async () => {
    const all = await DB.fetchAccounts(org.id); if (!a) return;
    const exp = all.filter((x) => x.type === "expense" && !x.is_group && x.is_active !== false); setAccs(exp);
    const pool: InfAccount[] = exp.map((x) => ({ id: x.id, code: x.code, name: x.name, nameEn: x.name_en ?? undefined, isGroup: false, active: true }));
    const r = inferAccount("مصروفات بنكية ورسوم", pool); if (r.kind === "ok") setExpAcc(r.acc.id);
  })(); return () => { a = false; }; }, [org.id]);
  useEffect(() => { const h = (e: KeyboardEvent): void => { if (e.key === "Escape" && !busy) onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [busy, onClose]);

  const chosen = useMemo(() => lines.filter((l) => pick.has(l.id)), [lines, pick]);
  const total = chosen.reduce((s, l) => s + Math.abs(l.amount), 0);
  const days = useMemo(() => [...new Set(chosen.map((l) => l.date))].sort(), [chosen]);
  const toggle = (id: number): void => setPick((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const create = async (): Promise<void> => {
    if (expAcc === "" || !chosen.length || busy) return; setBusy(true); setMsg(null);
    const caps = await JAPI.probeCaps();
    let cur = "";
    if (caps.applied) { const { data } = await supabase.from("gl_journal_entries").select("currency_code").eq("organization_id", org.id).order("id", { ascending: false }).limit(30); cur = pickCurrency(((data as { currency_code: string | null }[]) ?? []).map((x) => x.currency_code), ""); }
    const refOf = (d: string): string => `BANKFEE:${statementId}:${d}`;
    let existing = new Set<string>();
    if (caps.applied) { const { data } = await supabase.from("gl_journal_entries").select("external_ref").eq("organization_id", org.id).in("external_ref", days.map(refOf)); existing = new Set(((data as { external_ref: string }[]) ?? []).map((x) => x.external_ref)); }
    let created = 0, skipped = 0; const failed: string[] = [];
    for (const d of days) {
      if (existing.has(refOf(d))) { skipped++; continue; }
      const ls: DB.GLLine[] = chosen.filter((l) => l.date === d).flatMap((l) => { const amt = Math.round(Math.abs(l.amount) * 100) / 100; const note = (l.description || "").slice(0, 120) || null;
        return [{ account_id: Number(expAcc), debit: amt, credit: 0, branch_id: tr.branchId, note, party_id: null }, { account_id: tr.accountId, debit: 0, credit: amt, branch_id: tr.branchId, note, party_id: null }] as DB.GLLine[]; });
      const header: JAPI.HeaderX = { date: d, description: ar ? `رسوم وعمولات بنكية — ${d}` : `Bank fees & commissions — ${d}`, branch_id: tr.branchId, entry_type: "general", notes: ar ? "مُنشأ من التسوية البنكية" : "Created from bank reconciliation", status: "draft",
        ...(caps.applied ? { currency_code: cur || undefined, fx_rate: 1, external_ref: refOf(d), project: null, cost_center: null } : {}) };
      const r = await JAPI.saveEntry(caps, org.id, null, header, ls, "draft", ar);
      if (r.ok) created++; else failed.push(`${d}: ${r.error ?? "error"}`);
    }
    setBusy(false);
    setMsg(t(`Created ${created} draft entr${created === 1 ? "y" : "ies"}${skipped ? `, skipped ${skipped} already created` : ""}${failed.length ? `, failed ${failed.length}` : ""}.`, `أُنشئ ${created} قيد كمسودة${skipped ? `، وتُخطّي ${skipped} منشأ سابقًا` : ""}${failed.length ? `، وفشل ${failed.length}` : ""}.`) + (failed.length ? ` ${failed[0]}` : ""));
    if (created) { notify(t(`${created} draft entries created — post them from Journal Entries, then match.`, `تم إنشاء ${created} قيد كمسودة — رحّلها من القيود اليومية ثم طابق.`)); await onDone(created); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="br-fee-dialog" dir={ar ? "rtl" : "ltr"}>
      <div className="w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-2 p-4 border-b border-slate-800">
          <h2 className="font-black text-slate-100 flex items-center gap-2"><FilePlus2 size={16} className="text-blue-400" />{t("Entry for bank fees from the statement", "قيد الرسوم من الكشف")}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("Close", "إغلاق")} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3 overflow-auto">
          <p className="text-xs text-slate-400">{t("For each selected bank line: debit the expense account, credit the treasury account with the same amount. One draft entry per day; nothing is posted automatically. After posting, the credit lines match the statement lines automatically.", "لكل سطر بنكي محدّد: مدين حساب المصروف ودائن حساب الخزينة بنفس المبلغ. قيد مسودة لكل يوم ولا يُرحَّل شيء تلقائيًا. بعد الترحيل تُطابَق أسطر الدائن مع الكشف آليًا.")}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div><label className="text-[11px] text-slate-400 font-bold">{t("Expense account", "حساب المصروف")}</label>
              <SearchSelect<number> value={expAcc} onChange={(v) => setExpAcc(v === "" ? "" : Number(v))} options={accs.map((x) => ({ value: x.id, label: `${x.code} — ${x.name}`, keywords: x.name_en ?? "" }))} emptyLabel={t("— choose the account —", "— اختر الحساب —")} className={`${INPUT} flex items-center`} testId="br-fee-acc" /></div>
            <div className="text-xs text-slate-300 self-end pb-2">{t("Treasury", "الخزينة")}: <b>{tr.name}</b> · {t("Selected", "المحدد")}: <b dir="ltr">{chosen.length}</b> · {t("Total", "الإجمالي")}: <b dir="ltr">{m2(total)}</b></div>
          </div>
          <div className="max-h-72 overflow-auto rounded-lg border border-slate-700">
            <table className="w-full text-xs text-slate-200"><thead className="bg-slate-950 text-slate-400 sticky top-0"><tr><th className="p-1.5 w-8"><input type="checkbox" aria-label={t("Select all", "تحديد الكل")} checked={pick.size === lines.length && lines.length > 0} onChange={(e) => setPick(e.target.checked ? new Set(lines.map((l) => l.id)) : new Set())} /></th><th className="p-1.5 text-start">{t("Date", "التاريخ")}</th><th className="p-1.5 text-start">{t("Description", "البيان")}</th><th className="p-1.5 text-end">{t("Amount", "المبلغ")}</th></tr></thead>
              <tbody>{lines.map((l) => (<tr key={l.id} className="border-t border-slate-800"><td className="p-1.5"><input type="checkbox" checked={pick.has(l.id)} onChange={() => toggle(l.id)} data-testid="br-fee-pick" aria-label={l.description} /></td><td className="p-1.5 tabular-nums" dir="ltr">{l.date}</td><td className="p-1.5">{l.description || "—"}</td><td className="p-1.5 text-end tabular-nums text-red-300" dir="ltr">{m2(l.amount)}</td></tr>))}</tbody></table>
          </div>
          {lines.length === 0 && <p className="text-xs text-slate-500">{dups.length ? t("Every fee line already has an entry — nothing to create.", "كل أسطر الرسوم لها قيد موجود — لا شيء لإنشائه.") : t("No unmatched fee lines were detected in this statement.", "لا توجد أسطر رسوم غير مطابقة في هذا الكشف.")}</p>}
          {dups.length > 0 && (
            <details className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2" data-testid="br-fee-dups">
              <summary className="cursor-pointer text-xs font-bold text-emerald-300">{t(`${dups.length} fee line(s) already have an entry (skipped to avoid duplicates)`, `${dups.length} سطر رسوم لها قيد موجود (تُخطّيت لمنع التكرار)`)}</summary>
              <ul className="mt-1.5 space-y-1 text-[11px] text-slate-300">{dups.map((d) => (<li key={d.line.id} className="flex flex-wrap gap-2"><span dir="ltr" className="tabular-nums">{d.line.date}</span><span dir="ltr" className="tabular-nums text-red-300">{m2(d.line.amount)}</span><span className="font-mono" dir="ltr">{d.with.label}</span><span className="text-slate-400">{d.with.draft ? t("draft — post it, then match", "مسودة — رحّلها ثم طابق") : t("posted — match it", "مُرحَّل — طابقه")}</span></li>))}</ul>
            </details>)}
          {msg && <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2" data-testid="br-fee-msg" role="status">{msg}</div>}
        </div>
        <div className="flex gap-2 justify-end p-4 border-t border-slate-800">
          <button type="button" className={BTN} onClick={onClose} disabled={busy}>{t("Close", "إغلاق")}</button>
          <button type="button" className={BTN_BLUE} disabled={busy || expAcc === "" || chosen.length === 0} onClick={() => void create()} data-testid="br-fee-create"><FilePlus2 size={13} />{busy ? t("Creating…", "جارٍ الإنشاء…") : t(`Create ${days.length} draft entr${days.length === 1 ? "y" : "ies"}`, `إنشاء ${days.length} قيد مسودة`)}</button>
        </div>
      </div>
    </div>
  );
}
