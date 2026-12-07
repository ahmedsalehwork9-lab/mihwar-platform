// =============================================================
// src/pages/accounting/bankRecon/BankReconPage.tsx — التسوية البنكية: استيراد كشف، مطابقة آلية/يدوية، إغلاق.
// لا يعدّل قيودًا. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, Link2, Lock, Trash2, Unlink, Upload, Wand2 } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import * as API from "./bankReconApi";
import { extractAllPages } from "../invoiceRead/freeRead";
import { parseStatementText } from "./statementText";
import { autoMatch, candidatesFor, parseStatementRows, summarize, type BankLine, type GlLine, type ParseResult } from "./bankReconLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const m2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const addDays = (d: string, n: number): string => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

export default function BankReconPage() {
  const { t, lang } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[] };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [treasuries, setTreasuries] = useState<API.TreasuryLite[]>([]);
  const [trId, setTrId] = useState<number | null>(null);
  const [stmts, setStmts] = useState<API.Statement[]>([]);
  const [selId, setSelId] = useState<number | null>(null);
  const [bank, setBank] = useState<BankLine[]>([]); const [gl, setGl] = useState<GlLine[]>([]); const [book, setBook] = useState(0);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState(""); const [only, setOnly] = useState<"all" | "open" | "matched">("all");
  const [pickFor, setPickFor] = useState<number | null>(null);
  // استيراد
  const [parsed, setParsed] = useState<ParseResult | null>(null); const [rawRows, setRawRows] = useState<unknown[][] | null>(null); const [flip, setFlip] = useState(false); const [rawText, setRawText] = useState<string | null>(null); const [ocrNote, setOcrNote] = useState<{ uncertain: number; chainBroken: number; truncated: boolean } | null>(null); const [reading, setReading] = useState("");
  const [title, setTitle] = useState(""); const [opening, setOpening] = useState("0"); const [closing, setClosing] = useState("0");

  const tr = treasuries.find((x) => x.id === trId) ?? null; const sel = stmts.find((s) => s.id === selId) ?? null;
  const errText = (e: string | null): string | null => (e === "MISSING_TABLES" ? t("Bank reconciliation tables are not enabled yet (the proposed SQL has not been applied).", "جداول التسوية البنكية غير مفعّلة بعد (لم يُطبَّق ملف SQL المقترح).") : e);

  useEffect(() => { let alive = true; (async () => {
    const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (!alive || !o) return; setOrg(o);
    const list = await API.fetchTreasuries(o.id); if (!alive) return; setTreasuries(list);
    const first = list.find((x) => x.kind === "bank") ?? list[0]; setTrId(first?.id ?? null);
  })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const loadStmts = useCallback(async () => {
    if (!org || trId == null) return; const r = await API.fetchStatements(org.id, trId); setErr(r.error); setStmts(r.rows); setSelId((c) => (c != null && r.rows.some((x) => x.id === c) ? c : r.rows[0]?.id ?? null));
  }, [org, trId]);
  useEffect(() => { void loadStmts(); }, [loadStmts]);

  const loadDetail = useCallback(async () => {
    if (!org || !sel || !tr) { setBank([]); setGl([]); return; } setBusy(true);
    const from = addDays(sel.from ?? "2000-01-01", -7); const to = addDays(sel.to ?? "2100-01-01", 7);
    const [b, g, bal] = await Promise.all([API.fetchBankLines(sel.id), API.fetchGlLines(org.id, tr.accountId, from, to), API.fetchBookBalance(org.id, tr.accountId, sel.to ?? "2100-01-01")]);
    setBank(b.rows); setGl(g.rows); setBook(bal); setErr(b.error ?? g.error); setBusy(false);
  }, [org, sel, tr]);
  useEffect(() => { void loadDetail(); }, [loadDetail]);

  const matchedGl = useMemo(() => new Set(bank.filter((b) => b.matchedLineId != null).map((b) => b.matchedLineId as number)), [bank]);
  const glWindow = useMemo(() => gl.filter((g) => (!sel?.from || g.date >= sel.from) && (!sel?.to || g.date <= sel.to)), [gl, sel]);
  const sum = useMemo(() => summarize(bank, glWindow, matchedGl, sel?.opening ?? 0, sel?.closing ?? 0, book), [bank, glWindow, matchedGl, sel, book]);
  const glById = useMemo(() => new Map(gl.map((g) => [g.id, g])), [gl]);
  const shown = useMemo(() => bank.filter((b) => (only === "all" || (only === "open" ? b.matchedLineId == null : b.matchedLineId != null)) && smartMatch(q, b.description, b.reference, b.date, b.amount)), [bank, only, q]);
  const locked = sel?.status === "reconciled";

  const applyText = (txt: string, fl: boolean, truncated: boolean): void => {
    const r = parseStatementText(txt, fl);
    setParsed({ lines: r.lines, skipped: r.skipped, error: r.error, cols: { date: -1, desc: -1, ref: -1, debit: -1, credit: -1, amount: -1 } });
    setOcrNote({ uncertain: r.uncertain, chainBroken: r.chainBroken, truncated });
  };
  const onFile = async (f: File | null) => {
    setParsed(null); setRawRows(null); setRawText(null); setOcrNote(null); if (!f) return;
    if (f.type === "application/pdf" || /^image\//.test(f.type)) {
      setReading(t("Reading…", "جارٍ القراءة…")); const r = await extractAllPages(f, (s) => setReading(`${t("Reading…", "جارٍ القراءة…")} ${s}`)); setReading("");
      if (r.error) { notify(r.error === "LOAD" ? t("Could not load the reader (check your internet connection).", "تعذّر تحميل أداة القراءة (تحقق من الاتصال بالإنترنت).") : r.error === "TOO_BIG" ? t("File is too large (max 12 MB).", "الملف كبير (الحد 12 ميجا).") : t("Could not read this file.", "تعذّرت قراءة هذا الملف.")); return; }
      setRawText(r.text); applyText(r.text, flip, r.truncated); setTitle((x) => x || f.name.replace(/\.[^.]+$/, "")); return;
    }
    try { const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true }); const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "" }); setRawRows(rows); const p = parseStatementRows(rows, flip); setParsed(p); if (p.suggest) { setOpening(String(p.suggest.opening)); setClosing(String(p.suggest.closing)); } setTitle((x) => x || f.name.replace(/\.[^.]+$/, ""));
    } catch { notify(t("Could not read the file.", "تعذّرت قراءة الملف.")); }
  };
  useEffect(() => { if (rawRows) setParsed(parseStatementRows(rawRows, flip)); }, [flip, rawRows]);
  useEffect(() => { if (rawText != null) applyText(rawText, flip, ocrNote?.truncated ?? false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [flip, rawText]);
  const pFrom = parsed?.lines.length ? parsed.lines.reduce((a, l) => (l.date < a ? l.date : a), parsed.lines[0].date) : null;
  const pTo = parsed?.lines.length ? parsed.lines.reduce((a, l) => (l.date > a ? l.date : a), parsed.lines[0].date) : null;
  const doImport = async () => {
    if (!org || trId == null || !parsed?.lines.length) return;
    const ok = await confirmAsync({ title: t("Import statement", "استيراد الكشف"), message: t(`Import ${parsed.lines.length} line(s) (${pFrom} → ${pTo}) into «${tr?.name}»?`, `استيراد ${parsed.lines.length} حركة (${pFrom} → ${pTo}) إلى «${tr?.name}»؟`) }); if (!ok) return;
    setBusy(true); const r = await API.importStatement(org.id, { treasuryId: trId, title: title.trim() || "Statement", from: pFrom, to: pTo, opening: Number(opening) || 0, closing: Number(closing) || 0, lines: parsed.lines }); setBusy(false);
    if (!r.ok) { notify(errText(r.error) || ""); return; }
    notify(t("Statement imported.", "تم استيراد الكشف.")); setParsed(null); setRawRows(null); setTitle(""); await loadStmts(); if (r.data?.id) setSelId(Number(r.data.id));
  };

  const run = async (fn: () => Promise<{ ok: boolean; error: string | null }>, okMsg: string) => { setBusy(true); const r = await fn(); setBusy(false); if (!r.ok) { notify(errText(r.error) || ""); return false; } if (okMsg) notify(okMsg); await loadDetail(); return true; };
  const doAuto = async () => {
    if (!org) return; const pairs = autoMatch(bank, gl, matchedGl, 3); if (!pairs.length) { notify(t("No automatic matches found.", "لا توجد مطابقات آلية.")); return; }
    const ok = await confirmAsync({ title: t("Auto-match", "مطابقة آلية"), message: t(`Match ${pairs.length} line(s) with the same amount within 3 days?`, `مطابقة ${pairs.length} حركة بنفس المبلغ وخلال 3 أيام؟`) }); if (!ok) return;
    setBusy(true); let done = 0; for (const p of pairs) { const r = await API.matchLine(org.id, p.bankId, p.glId); if (r.ok) done++; } setBusy(false);
    notify(t(`${done} of ${pairs.length} matched.`, `تمت مطابقة ${done} من ${pairs.length}.`)); await loadDetail();
  };
  const toggleStatus = async () => {
    if (!org || !sel) return; const next = locked ? "open" : "reconciled";
    if (next === "reconciled" && (sum.unmatchedBank > 0 || !sum.statementConsistent)) { const ok = await confirmAsync({ title: t("Close with open items", "إغلاق مع بنود معلّقة"), message: t("There are unmatched lines or the statement totals do not add up. Close anyway?", "توجد حركات غير مطابقة أو إجماليات الكشف غير متسقة. إغلاق على أي حال؟") }); if (!ok) return; }
    if (await run(() => API.setStatus(org.id, sel.id, next), "")) await loadStmts();
  };
  const del = async () => {
    if (!org || !sel) return; const ok = await confirmAsync({ title: t("Delete statement", "حذف الكشف"), message: t("Deletes this imported statement (only allowed with no matches). Ledger entries are untouched.", "يحذف هذا الكشف المستورد (مسموح فقط بلا مطابقات). القيود المحاسبية لا تتأثر.") }); if (!ok) return;
    setBusy(true); const r = await API.deleteStatement(org.id, sel.id); setBusy(false); if (!r.ok) { notify(errText(r.error) || ""); return; } await loadStmts();
  };
  const exportOpen = () => {
    const head = [t("Side", "الجهة"), t("Date", "التاريخ"), t("Description", "البيان"), t("Reference", "المرجع"), t("Amount", "المبلغ")];
    const rows = [...bank.filter((b) => b.matchedLineId == null).map((b) => [t("Bank", "البنك"), b.date, b.description, b.reference, b.amount]), ...glWindow.filter((g) => !matchedGl.has(g.id)).map((g) => [t("Ledger", "الدفتر"), g.date, g.description, g.entryLabel, g.amount])];
    const ws = XLSX.utils.aoa_to_sheet([head, ...rows]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Open items", "البنود المعلّقة")); XLSX.writeFile(wb, `bank-recon-open-items-${sel?.id ?? ""}.xlsx`);
  };

  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="bank-recon-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Bank reconciliation", "التسوية البنكية")}</h1>
        <p className="text-xs text-slate-400">{t("Import the bank statement, match it against posted treasury entries, and review the open items. Nothing here changes the ledger.", "استورد كشف البنك وطابقه مع قيود الخزينة المُرحَّلة وراجع البنود المعلّقة. لا شيء هنا يغيّر القيود.")}</p></div>
      {err && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="br-error">{errText(err)}</div>}
      <div className={`${CARD} p-4 space-y-3`}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <div><label className="text-[11px] text-slate-400 font-bold">{t("Bank / treasury account", "الحساب البنكي / الخزينة")}</label>
            <SearchSelect<number> value={trId ?? ""} onChange={(v) => setTrId(v === "" ? null : Number(v))} options={treasuries.map((x) => ({ value: x.id, label: x.name, keywords: x.bank ?? "" }))} emptyLabel={t("— choose —", "— اختر —")} className={`${INPUT} flex items-center`} /></div>
          <div><label className="text-[11px] text-slate-400 font-bold">{t("Statement", "الكشف")}</label>
            <SearchSelect<number> value={selId ?? ""} onChange={(v) => setSelId(v === "" ? null : Number(v))} options={stmts.map((s) => ({ value: s.id, label: `${s.title} (${s.from ?? "?"} → ${s.to ?? "?"})${s.status === "reconciled" ? " ✓" : ""}` }))} emptyLabel={t("— none —", "— لا يوجد —")} className={`${INPUT} flex items-center`} /></div>
        </div>
        <details className="rounded-xl border border-slate-800 p-3" data-testid="br-import">
          <summary className="cursor-pointer text-xs font-bold text-slate-200"><Upload size={13} className="inline me-1" />{t("Import a new statement (Excel / CSV / PDF / image)", "استيراد كشف جديد (Excel / CSV / PDF / صورة)")}</summary>
          <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
            <label className="text-[11px] text-slate-400 font-bold col-span-2">{t("File", "الملف")}<input type="file" accept=".xlsx,.xls,.csv,.pdf,image/*" className={INPUT} onChange={(e) => void onFile(e.target.files?.[0] ?? null)} data-testid="br-file" /></label>
            <label className="text-[11px] text-slate-400 font-bold">{t("Opening balance", "الرصيد الافتتاحي")}<input type="number" step="0.01" className={INPUT} value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
            <label className="text-[11px] text-slate-400 font-bold">{t("Closing balance", "الرصيد الختامي")}<input type="number" step="0.01" className={INPUT} value={closing} onChange={(e) => setClosing(e.target.value)} /></label>
            <label className="text-[11px] text-slate-400 font-bold col-span-2">{t("Title", "عنوان الكشف")}<input className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} />{t("Flip signs", "عكس الإشارة")}</label>
            <button className={BTN_BLUE} disabled={busy || !parsed?.lines.length || trId == null} onClick={() => void doImport()} data-testid="br-do-import"><Upload size={13} />{t("Import", "استيراد")}</button>
          </div>
          {parsed && <div className="mt-2 text-xs text-slate-300" data-testid="br-preview">{parsed.error === "NO_HEADER" ? t("Could not find a header row (date + amount/debit/credit columns).", "لم أجد صف عناوين (عمود تاريخ + مبلغ/مدين/دائن).") : parsed.error ? t("No valid lines.", "لا توجد حركات صالحة.")
            : t(`${parsed.lines.length} line(s), ${parsed.skipped} skipped · ${pFrom} → ${pTo} · deposits ${m2(parsed.lines.filter((l) => l.amount > 0).reduce((a, l) => a + l.amount, 0))} · withdrawals ${m2(parsed.lines.filter((l) => l.amount < 0).reduce((a, l) => a + l.amount, 0))}`, `${parsed.lines.length} حركة، ${parsed.skipped} متخطّاة · ${pFrom} → ${pTo} · إيداعات ${m2(parsed.lines.filter((l) => l.amount > 0).reduce((a, l) => a + l.amount, 0))} · سحوبات ${m2(parsed.lines.filter((l) => l.amount < 0).reduce((a, l) => a + l.amount, 0))}`)}</div>}
          {reading && <div className="mt-2 text-xs text-blue-300" data-testid="br-reading">{reading}</div>}
          {ocrNote && parsed?.lines.length ? (
            <div className="mt-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-2 text-xs text-amber-200" data-testid="br-ocr-note" role="alert">
              {t("Read automatically from a PDF/image — review every line before importing; delete any wrong line.", "قُرئ آليًا من PDF/صورة — راجع كل سطر قبل الاستيراد واحذف أي سطر خاطئ.")}
              {ocrNote.uncertain > 0 && <div>{t(`${ocrNote.uncertain} line(s) have an uncertain sign (no balance or keyword) — use «Flip signs» or fix by deleting.`, `${ocrNote.uncertain} سطر إشارته غير مؤكدة (لا رصيد ولا كلمة دالّة) — استخدم «عكس الإشارة» أو احذف.`)}</div>}
              {ocrNote.chainBroken > 0 && <div>{t(`${ocrNote.chainBroken} line(s) do not match the running balance — likely misread numbers.`, `${ocrNote.chainBroken} سطر لا يطابق الرصيد المتسلسل — غالبًا خطأ في قراءة الأرقام.`)}</div>}
              {ocrNote.truncated && <div>{t("Only part of the file was read (page limit).", "قُرئ جزء من الملف فقط (حد الصفحات).")}</div>}
            </div>) : null}
          {ocrNote && parsed?.lines.length ? (
            <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-700" data-testid="br-review">
              <table className="w-full text-xs"><thead className="bg-slate-950 text-slate-400 sticky top-0"><tr><th className="p-1.5 text-start">{t("Date", "التاريخ")}</th><th className="p-1.5 text-start">{t("Description", "البيان")}</th><th className="p-1.5 text-end">{t("Amount", "المبلغ")}</th><th className="p-1.5" /></tr></thead>
                <tbody>{parsed.lines.slice(0, 300).map((l, i) => (
                  <tr key={`${l.date}-${i}`} className="border-t border-slate-800"><td className="p-1.5 font-mono text-slate-200" dir="ltr">{l.date}</td><td className="p-1.5 text-slate-200">{l.description || "—"}</td>
                    <td className={`p-1.5 text-end font-mono tabular-nums ${l.amount < 0 ? "text-red-300" : "text-emerald-300"}`} dir="ltr">{m2(l.amount)}</td>
                    <td className="p-1.5"><button type="button" aria-label={t("Remove line", "حذف السطر")} className="text-slate-400 hover:text-red-300" onClick={() => setParsed((p) => (p ? { ...p, lines: p.lines.filter((_, j) => j !== i) } : p))} data-testid="br-review-del"><Trash2 size={13} /></button></td></tr>))}</tbody></table>
              {parsed.lines.length > 300 && <div className="p-1.5 text-[11px] text-slate-400">{t("Showing the first 300 lines; all lines are imported.", "تُعرض أول 300 سطر؛ تُستورد كل الأسطر.")}</div>}
            </div>) : null}
        </details>
      </div>

      {sel && (
        <div className={`${CARD} p-4 space-y-3`}>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-center" data-testid="br-kpis">
            {([[t("Bank closing", "رصيد البنك"), m2(sel.closing)], [t("Book balance", "رصيد الدفتر"), m2(book)], [t("Difference", "الفرق"), m2(sum.diff)], [t("Matched", "مطابق"), String(sum.matched)], [t("Open bank items", "بنود البنك المعلّقة"), `${sum.unmatchedBank} · ${m2(sum.unmatchedBankTotal)}`], [t("Open ledger items", "بنود الدفتر المعلّقة"), `${sum.unmatchedGl} · ${m2(sum.unmatchedGlTotal)}`]] as [string, string][]).map(([k, v], i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 py-2"><div className="text-[10px] text-slate-500 font-bold">{k}</div><div className={`font-black tabular-nums ${i === 2 && Math.abs(sum.diff) > 0.004 ? "text-amber-300" : "text-slate-100"}`}>{v}</div></div>))}
          </div>
          {!sum.statementConsistent && <div className="text-xs text-amber-300" data-testid="br-inconsistent">{t(`Statement totals do not add up: opening ${m2(sel.opening)} + lines ${m2(sum.statementSum)} ≠ closing ${m2(sel.closing)}. Check the balances or the sign.`, `إجماليات الكشف غير متسقة: الافتتاحي ${m2(sel.opening)} + الحركات ${m2(sum.statementSum)} ≠ الختامي ${m2(sel.closing)}. راجع الأرصدة أو الإشارة.`)}</div>}
          <div className="flex gap-2 flex-wrap items-center">
            <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search description, reference, amount…", "ابحث بالبيان أو المرجع أو المبلغ…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="br-search" />
            {(["all", "open", "matched"] as const).map((x) => <button key={x} className={only === x ? BTN_BLUE : BTN} onClick={() => setOnly(x)}>{x === "all" ? t("All", "الكل") : x === "open" ? t("Open", "معلّق") : t("Matched", "مطابق")}</button>)}
            <button className={BTN} disabled={busy || locked} onClick={() => void doAuto()} data-testid="br-auto"><Wand2 size={13} />{t("Auto-match", "مطابقة آلية")}</button>
            <button className={BTN} onClick={exportOpen}><Download size={13} />{t("Export open items", "تصدير المعلّق")}</button>
            <button className={BTN} disabled={busy} onClick={() => void toggleStatus()} data-testid="br-close"><Lock size={13} />{locked ? t("Reopen", "إعادة فتح") : t("Mark reconciled", "اعتماد التسوية")}</button>
            {!locked && <button className={BTN} disabled={busy} onClick={() => void del()}><Trash2 size={13} />{t("Delete statement", "حذف الكشف")}</button>}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>{[t("Date", "التاريخ"), t("Description", "البيان"), t("Reference", "المرجع"), t("Amount", "المبلغ"), t("Ledger match", "مطابقة الدفتر"), ""].map((h, i) => <th key={i} className="p-2 text-start font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>
                {busy && <tr><td colSpan={6} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
                {shown.slice(0, 500).map((b) => { const g = b.matchedLineId != null ? glById.get(b.matchedLineId) : undefined; const cands = pickFor === b.id ? candidatesFor(b, gl, matchedGl) : [];
                  return (<tr key={b.id} className="border-t border-slate-800 align-top">
                    <td className="p-2 tabular-nums" dir="ltr">{b.date}</td><td className="p-2">{b.description || "—"}</td><td className="p-2 font-mono" dir="ltr">{b.reference || "—"}</td>
                    <td className={`p-2 tabular-nums font-bold ${b.amount < 0 ? "text-red-300" : "text-emerald-300"}`} dir="ltr">{m2(b.amount)}</td>
                    <td className="p-2">{b.matchedLineId != null ? <span className="text-emerald-300">{g ? `${g.entryLabel} · ${g.date}` : `#${b.matchedLineId}`}</span>
                      : pickFor === b.id ? <div className="space-y-1">{cands.length === 0 ? <span className="text-slate-500">{t("No ledger line with this amount.", "لا يوجد سطر دفتر بهذا المبلغ.")}</span> : cands.slice(0, 8).map((c) => (
                        <button key={c.id} className={`${BTN} w-full justify-between`} disabled={busy || !org} onClick={async () => { if (org && await run(() => API.matchLine(org.id, b.id, c.id), t("Matched.", "تمت المطابقة."))) setPickFor(null); }}><span dir="ltr">{c.entryLabel} · {c.date}</span><span className="truncate max-w-[180px]">{c.description}</span></button>))}</div>
                      : <span className="text-slate-500">—</span>}</td>
                    <td className="p-2 whitespace-nowrap">{!locked && (b.matchedLineId != null
                      ? <button className={BTN} disabled={busy || !org} onClick={() => org && void run(() => API.unmatchLine(org.id, b.id), "")}><Unlink size={12} />{t("Unmatch", "فك")}</button>
                      : <button className={BTN} onClick={() => setPickFor(pickFor === b.id ? null : b.id)}><Link2 size={12} />{t("Match", "مطابقة")}</button>)}</td>
                  </tr>); })}
                {!busy && shown.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-500">{t("No lines.", "لا توجد حركات.")}</td></tr>}
              </tbody>
            </table>
          </div>
          {shown.length > 500 && <div className="text-[11px] text-slate-500">{t("Showing the first 500 — narrow with search/filters.", "تُعرض أول 500 — ضيّق بالبحث/الفلاتر.")}</div>}
          <p className="text-[11px] text-slate-500" dir={lang === "en" ? "ltr" : "rtl"}>{t("Signs: deposit = positive (debit to the treasury), withdrawal = negative. Only posted entries on this treasury's account are offered for matching, with the exact same amount.", "الإشارة: الإيداع موجب (مدين للخزينة) والسحب سالب. تُعرض للمطابقة القيود المُرحَّلة على حساب هذه الخزينة وبنفس المبلغ تمامًا.")}</p>
        </div>
      )}
    </div>
  );
}
