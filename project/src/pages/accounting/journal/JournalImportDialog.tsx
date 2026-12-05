// =============================================================
// src/pages/accounting/journal/JournalImportDialog.tsx
// استيراد قيود يومية من Excel/CSV: قالب للتنزيل، فحص كامل مع معاينة، ثم حفظ القيود الصالحة «مسودات» فقط.
// لا ترحيل تلقائي ولا تعديل لأي قيد قائم؛ إعادة رفع نفس الملف لا تكرر القيود (مرجع خارجي IMP:<مرجع>).
// عربي/إنجليزي، بحث ذكي في النتائج، ووضوح في الوضعين.
// =============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { supabase } from "../../lib/supabase";
import { smartMatch } from "../../lib/smartSearch";
import SearchSelect, { type SelOption } from "../../../components/ui/SearchSelect";
import { curEn } from "../../lib/orgConfig";
import type { GLAccount, GLLine } from "../../lib/accountingDb";
import * as API from "./journalApi";
import { fmtCents } from "./money";
import {
  IMPORT_ISSUE_TXT, JOURNAL_TEMPLATE_HEADERS, JOURNAL_TEMPLATE_HELP, checkJournalRows, parseJournalRows, pickCurrency,
  type ImpEntry, type ImpIssue, type ParsedRow,
} from "./journalImportLogic";

type Props = { orgId: number; accounts: GLAccount[]; caps: API.Caps; lockThrough: string | null; onClose: () => void; onDone: (range?: { from: string; to: string }) => void | Promise<void> };
const CARD = "rounded-2xl border border-slate-800 bg-slate-900";
const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const EXT_PREFIX = "IMP:";

export async function downloadJournalTemplate(lang: "ar" | "en"): Promise<void> {
  const XLSX = await import("xlsx"); const ar = lang === "ar";
  const wb = XLSX.utils.book_new();
  const data = XLSX.utils.aoa_to_sheet([[...JOURNAL_TEMPLATE_HEADERS]]); data["!cols"] = JOURNAL_TEMPLATE_HEADERS.map((h) => ({ wch: Math.max(14, h.length + 4) }));
  XLSX.utils.book_append_sheet(wb, data, "journal");
  const help = XLSX.utils.aoa_to_sheet([
    [ar ? "العمود" : "Column", ar ? "الوصف" : "Description", ar ? "مطلوب" : "Required", ar ? "مثال" : "Example"],
    ...JOURNAL_TEMPLATE_HELP.map((h) => [h.col, ar ? h.ar : h.en, h.required ? (ar ? "نعم" : "Yes") : (ar ? "لا" : "No"), h.example]),
    [], [ar ? "ملاحظة: يُقرأ الورقة الأولى فقط، والقيود تُحفظ كمسودات لتراجعها ثم ترحّلها." : "Note: only the first sheet is read. Entries are saved as drafts for you to review and post."],
  ]);
  help["!cols"] = [{ wch: 16 }, { wch: 80 }, { wch: 10 }, { wch: 16 }]; XLSX.utils.book_append_sheet(wb, help, ar ? "تعليمات" : "help");
  (wb as unknown as { Workbook: unknown }).Workbook = { Views: [{ RTL: ar }] };
  XLSX.writeFile(wb, "journal-import-template.xlsx");
}

export default function JournalImportDialog({ orgId, accounts: allAccounts, caps, lockThrough, onClose, onDone }: Props): JSX.Element {
  const { t, lang } = useLang(); const ar = lang !== "en"; const l2 = ar ? "ar" : "en";
  const [fileName, setFileName] = useState(""); const [entries, setEntries] = useState<ImpEntry[]>([]); const [issues, setIssues] = useState<ImpIssue[]>([]);
  const [headerBad, setHeaderBad] = useState(false); const [reading, setReading] = useState(false); const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null); const [q, setQ] = useState("");
  const [result, setResult] = useState<{ saved: number; failed: { ref: string; error: string }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { const h = (e: KeyboardEvent): void => { if (e.key === "Escape" && !busy) onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [busy, onClose]);

  const accounts = useMemo(() => allAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name, nameEn: a.name_en ?? undefined, isGroup: !!a.is_group, active: a.is_active !== false })), [allAccounts]);
  const [infer, setInfer] = useState(true); const parsedRef = useRef<{ rows: ParsedRow[]; existing: Set<string> } | null>(null);
  const [cur, setCur] = useState<string>(curEn()); const [curFrom, setCurFrom] = useState<"org" | "recent">("org");
  useEffect(() => { let a = true; if (!caps.applied) return; void (async () => { const { data } = await supabase.from("gl_journal_entries").select("currency_code").eq("organization_id", orgId).order("id", { ascending: false }).limit(30); const c = pickCurrency(((data as { currency_code: string | null }[]) ?? []).map((x) => x.currency_code), ""); if (a && c) { setCur(c); setCurFrom("recent"); } })(); return () => { a = false; }; }, [caps.applied, orgId]);
  const ovRef = useRef<Map<string, number>>(new Map());
  const recheck = (infOn: boolean): void => { const pr = parsedRef.current; if (!pr) return; const r = checkJournalRows(pr.rows, accounts, { lockThrough, existingRefs: pr.existing, infer: infOn, overrides: ovRef.current }); setEntries(r.entries); setIssues(r.issues); };
  const accOptions = useMemo<SelOption<number>[]>(() => allAccounts.filter((a) => !a.is_group && a.is_active !== false).sort((a, b) => a.code.localeCompare(b.code)).map((a) => ({ value: a.id, label: a.name, hint: a.code, keywords: a.name_en ?? "" })), [allAccounts]);
  const optsFor = (ids?: number[]): SelOption<number>[] => { if (!ids?.length) return accOptions; const set = new Set(ids); return [...accOptions.filter((o) => set.has(o.value)).map((o) => ({ ...o, group: t("Matching accounts", "حسابات مطابقة") })), ...accOptions.filter((o) => !set.has(o.value)).map((o) => ({ ...o, group: t("All accounts", "كل الحسابات") }))]; };
  const choose = (key: string, id: number): void => { ovRef.current = new Map(ovRef.current).set(key, id); recheck(infer); };
  const inferredLines = useMemo(() => entries.flatMap((e) => e.lines.filter((l) => l.inferred).map((l) => ({ ref: e.ref, l }))), [entries]);

  const onFile = async (f: File | undefined): Promise<void> => {
    if (!f) return; setReading(true); setResult(null); setHeaderBad(false); setFileName(f.name); setEntries([]); setIssues([]); parsedRef.current = null; ovRef.current = new Map();
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" }); const ws = wb.Sheets[wb.SheetNames[0]];
      const all = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "" });
      const p = parseJournalRows(all); if (!p.headerOk) { setHeaderBad(true); return; }
      let existing = new Set<string>();
      if (caps.applied) {
        const refs = [...new Set(p.rows.map((r) => r.ref.trim()).filter(Boolean))];
        for (let i = 0; i < refs.length; i += 100) {
          const { data } = await supabase.from("gl_journal_entries").select("external_ref").eq("organization_id", orgId).in("external_ref", refs.slice(i, i + 100).map((r) => EXT_PREFIX + r));
          for (const r of (data as { external_ref: string | null }[]) ?? []) if (r.external_ref) existing.add(r.external_ref.slice(EXT_PREFIX.length));
        }
      } else existing = new Set();
      parsedRef.current = { rows: p.rows, existing }; recheck(infer);
    } catch { notify.error(t("Could not read the file", "تعذّرت قراءة الملف")); setHeaderBad(true); }
    finally { setReading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const totalC = useMemo(() => entries.reduce((s, e) => s + e.lines.reduce((x, l) => x + l.debitC, 0), 0), [entries]);
  const shownEntries = useMemo(() => (q.trim() ? entries.filter((e) => smartMatch(q, e.ref, e.description, e.date)) : entries), [entries, q]);
  const shownIssues = useMemo(() => (q.trim() ? issues.filter((i) => smartMatch(q, i.ref, IMPORT_ISSUE_TXT[i.kind][l2], i.detail ?? "", i.line)) : issues), [issues, q, l2]);

  const doImport = async (): Promise<void> => {
    if (!entries.length || busy) return;
    const ok = await confirmAsync({ title: t("Import journal entries", "استيراد القيود"), message: t(`Save ${entries.length} entries as drafts? Nothing is posted automatically.`, `حفظ ${entries.length} قيد كمسودات؟ لا يُرحَّل شيء تلقائيًا.`), confirmLabel: t("Save drafts", "حفظ المسودات"), icon: "save" });
    if (!ok) return;
    setBusy(true); setProgress({ done: 0, total: entries.length }); const failed: { ref: string; error: string }[] = []; let saved = 0; const okDates: string[] = [];
    for (const [i, e] of entries.entries()) {
      const lines: GLLine[] = e.lines.map((l) => ({ account_id: l.accountId, debit: l.debitC / 100, credit: l.creditC / 100, branch_id: null, note: l.note || null, party_id: null }));
      const header: API.HeaderX = { date: e.date, description: e.description, branch_id: null, entry_type: "general", notes: t("Imported from Excel", "مستورد من Excel"), status: "draft", ...(caps.applied ? { currency_code: cur, fx_rate: 1, external_ref: EXT_PREFIX + e.ref, project: null, cost_center: null } : {}) };
      const r = await API.saveEntry(caps, orgId, null, header, lines, "draft", ar);
      if (r.ok) { saved++; okDates.push(e.date); } else failed.push({ ref: e.ref, error: r.error || "error" });
      setProgress({ done: i + 1, total: entries.length });
    }
    setBusy(false); setProgress(null); setResult({ saved, failed });
    if (saved) { setEntries([]); setIssues([]); notify.success(t(`${saved} draft entries saved`, `تم حفظ ${saved} قيد كمسودة`)); const ds = [...okDates].sort(); await onDone({ from: ds[0], to: ds[ds.length - 1] }); }
    if (failed.length) notify.error(t(`${failed.length} entries failed to save`, `تعذّر حفظ ${failed.length} قيد`));
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" dir={ar ? "rtl" : "ltr"} data-testid="je-import">
      <div className={`${CARD} w-full max-w-4xl max-h-[92vh] overflow-y-auto p-4`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-extrabold text-white">{t("Import journal entries from Excel", "استيراد القيود اليومية من Excel")}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("Close", "إغلاق")} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center"><X size={16} /></button>
        </div>
        <p className="text-xs text-slate-400 mb-3">{t("No account codes needed: write the account in plain words (rent, salaries, cash, bank transfer…) and the system infers it. When several accounts match, or none does, pick the account from the list. Valid entries are saved as drafts for you to review and post.", "لا حاجة لأكواد الحسابات: اكتب الحساب بالكلام العادي (إيجار، رواتب، نقدًا، تحويل بنكي…) ويستنتجه النظام. وإذا تطابق عدة حسابات أو لم يطابق شيء فاختر الحساب من القائمة. تُحفظ القيود الصالحة مسودات لتراجعها وترحّلها.")}</p>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <button type="button" className={BTN} onClick={() => void downloadJournalTemplate(l2)} data-testid="je-import-template"><Download size={14} /> {t("Download template", "تنزيل القالب")}</button>
          <button type="button" className={BTN_BLUE} onClick={() => fileRef.current?.click()} disabled={busy || reading} data-testid="je-import-pick"><Upload size={14} /> {reading ? t("Reading…", "جارٍ القراءة…") : t("Choose file", "اختيار ملف")}</button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" data-testid="je-import-file" onChange={(e) => void onFile(e.target.files?.[0])} />
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer"><input type="checkbox" checked={infer} onChange={(e) => { setInfer(e.target.checked); recheck(e.target.checked); }} className="w-4 h-4 accent-blue-500" data-testid="je-import-infer" />{t("Infer accounts from the text (name / line note / description)", "استنتاج الحساب من النص (اسم الحساب / ملاحظة السطر / بيان القيد)")}</label>
          {fileName && <span className="text-xs text-slate-300" dir="ltr">{fileName}</span>}
        </div>
        {headerBad && <div className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300" data-testid="je-import-badheader">{t("The file must have an account_name column and debit/credit columns (use the template).", "يجب أن يحوي الملف عمود اسم الحساب وعمودي المدين/الدائن (استخدم القالب).")}</div>}
        {(entries.length > 0 || issues.length > 0) && (
          <>
            <div className="flex flex-wrap items-center gap-3 mb-2 text-xs" data-testid="je-import-summary">
              <span className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 font-bold">{t("Valid entries", "قيود صالحة")}: {entries.length}</span>
              <span className="px-2 py-1 rounded bg-red-500/15 text-red-300 font-bold">{t("Issues", "مشاكل")}: {issues.length}</span>
              <span className="text-slate-300">{t("Total debit", "إجمالي المدين")}: <b dir="ltr">{fmtCents(totalC)}</b></span>
              {caps.applied && <span className="text-slate-300" data-testid="je-import-currency">{t("Currency", "العملة")}: <b dir="ltr">{cur}</b> <span className="text-slate-500">({curFrom === "recent" ? t("from recent entries", "من القيود السابقة") : t("organization setting", "إعداد المنظمة")})</span></span>}
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search…", "بحث…")} className={`${INPUT} ms-auto w-48`} data-testid="je-import-search" />
            </div>
            {shownIssues.length > 0 && (
              <div className="mb-3 max-h-56 overflow-y-auto rounded-lg border border-red-500/30" data-testid="je-import-issues">
                <table className="w-full text-xs"><tbody>
                  {shownIssues.slice(0, 200).map((i, k) => <tr key={k} className="border-b border-slate-800"><td className="px-2 py-1 text-slate-300 font-mono" dir="ltr">{i.ref || "—"}</td><td className="px-2 py-1 text-slate-400">{t("Row", "سطر")} {i.line || "—"}</td><td className="px-2 py-1 text-red-300">{IMPORT_ISSUE_TXT[i.kind][l2]}{i.text ? ` «${i.text}»` : ""}{i.detail && i.kind !== "unbalanced" && i.kind !== "ambiguous_account" ? ` (${i.detail})` : ""}</td><td className="px-2 py-1 w-56">{i.key && (i.kind === "ambiguous_account" || i.kind === "no_match") && <SearchSelect<number> value="" onChange={(v) => { if (v !== "") choose(i.key!, Number(v)); }} options={optsFor(i.optionIds)} emptyLabel={t("— Choose the account —", "— اختر الحساب —")} testId={`je-import-pick-${i.line}`} ariaLabel={t("Choose the account", "اختر الحساب")} className="!py-1 !text-xs" />}</td></tr>)}
                </tbody></table>
              </div>
            )}
            {inferredLines.length > 0 && (
              <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/5" data-testid="je-import-inferred">
                <div className="px-3 py-1.5 text-xs font-bold text-amber-300">{t(`Inferred accounts — review before saving (${inferredLines.length})`, `حسابات مستنتجة — راجعها قبل الحفظ (${inferredLines.length})`)}</div>
                <div className="max-h-40 overflow-y-auto"><table className="w-full text-xs"><tbody>
                  {inferredLines.slice(0, 100).map(({ ref, l }) => <tr key={`${ref}-${l.line}`} className="border-t border-slate-800"><td className="px-2 py-1 font-mono text-slate-300" dir="ltr">{ref}</td><td className="px-2 py-1 text-slate-400">{t("Row", "سطر")} {l.line}</td><td className="px-2 py-1 text-slate-300">{l.inferred?.text}</td><td className="px-2 py-1 text-emerald-300">← <span dir="ltr" className="font-mono">{l.accountCode}</span> {l.accountName}</td><td className="px-2 py-1 text-slate-400" dir="ltr">{l.inferred?.chosen ? t("your choice", "اختيارك") : `${Math.round((l.inferred?.score ?? 0) * 100)}%`}</td></tr>)}
                </tbody></table></div>
              </div>
            )}
            {shownEntries.length > 0 && (
              <div className="mb-3 max-h-60 overflow-y-auto rounded-lg border border-slate-800" data-testid="je-import-preview">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-950 text-slate-400"><tr><th className="px-2 py-1.5 text-start">{t("Ref", "المرجع")}</th><th className="px-2 py-1.5 text-start">{t("Date", "التاريخ")}</th><th className="px-2 py-1.5 text-start">{t("Description", "البيان")}</th><th className="px-2 py-1.5 text-center">{t("Lines", "الأسطر")}</th><th className="px-2 py-1.5 text-end">{t("Amount", "المبلغ")}</th></tr></thead>
                  <tbody>{shownEntries.slice(0, 300).map((e) => <tr key={e.ref} className="border-b border-slate-800"><td className="px-2 py-1 font-mono text-slate-200" dir="ltr">{e.ref}</td><td className="px-2 py-1 font-mono text-slate-300" dir="ltr">{e.date}</td><td className="px-2 py-1 text-slate-200">{e.description}</td><td className="px-2 py-1 text-center text-slate-300">{e.lines.length}</td><td className="px-2 py-1 text-end font-mono text-slate-100" dir="ltr">{fmtCents(e.lines.reduce((s, l) => s + l.debitC, 0))}</td></tr>)}</tbody>
                </table>
              </div>
            )}
            <div className="flex items-center gap-3">
              <button type="button" className={BTN_BLUE} disabled={!entries.length || busy} onClick={() => void doImport()} data-testid="je-import-save">{busy && progress ? `${progress.done}/${progress.total}` : t("Save as drafts", "حفظ كمسودات")}</button>
              <span className="text-[11px] text-slate-400">{t("Entries with any issue are skipped entirely; fix them in the file and upload again.", "أي قيد فيه مشكلة يُستبعد كاملًا؛ صحّحه في الملف وأعد الرفع.")}</span>
            </div>
          </>
        )}
        {result && (
          <div className="mt-3 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200" data-testid="je-import-result">
            {t("Saved", "تم حفظ")}: <b>{result.saved}</b>{result.failed.length > 0 && <> · {t("Failed", "فشل")}: <b className="text-red-300">{result.failed.length}</b>
              <ul className="mt-1 list-disc ms-5 text-red-300">{result.failed.slice(0, 20).map((f) => <li key={f.ref}><span dir="ltr" className="font-mono">{f.ref}</span>: {f.error}</li>)}</ul></>}
          </div>
        )}
      </div>
    </div>
  );
}
