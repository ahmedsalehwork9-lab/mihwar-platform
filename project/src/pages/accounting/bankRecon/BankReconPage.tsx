// =============================================================
// src/pages/accounting/bankRecon/BankReconPage.tsx — التسوية البنكية: استيراد كشف، مطابقة آلية/يدوية، إغلاق.
// لا يعدّل قيودًا. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, FilePlus2, Layers, Link2, Lock, Trash2, Unlink, Upload, Wand2 } from "lucide-react";
import ActionMenu from "../../../components/ui/ActionMenu";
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
import FeeEntryDialog from "./FeeEntryDialog";
import { autoMatch, feeCandidates, splitFeeDuplicates, groupBalanced, groupByRecon, nearAmount, parseStatementRows, rankedCandidates, suggestGroupMatches, summarize, type BankLine, type GlLine, type ParseResult } from "./bankReconLogic";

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
  // تطوير المطابقة: مهلة الأيام، المطابقة المجمّعة (تحتاج دوال الخادم)، قيد الرسوم
  const [drafts, setDrafts] = useState<GlLine[]>([]); const [elsewhere, setElsewhere] = useState<Map<number, number>>(new Map()); const [tol, setTol] = useState(3); const [grpOk, setGrpOk] = useState(false); const [groupGl, setGroupGl] = useState<{ groupId: string; glLineId: number }[]>([]);
  const [grpMode, setGrpMode] = useState(false); const [selB, setSelB] = useState<Set<number>>(new Set()); const [selG, setSelG] = useState<Set<number>>(new Set()); const [showFee, setShowFee] = useState(false);
  // استيراد
  const [parsed, setParsed] = useState<ParseResult | null>(null); const [rawRows, setRawRows] = useState<unknown[][] | null>(null); const [flip, setFlip] = useState(false); const [rawText, setRawText] = useState<string | null>(null); const [ocrNote, setOcrNote] = useState<{ uncertain: number; chainBroken: number; truncated: boolean } | null>(null); const [reading, setReading] = useState("");
  const [title, setTitle] = useState(""); const [opening, setOpening] = useState("0"); const [closing, setClosing] = useState("0");

  const tr = treasuries.find((x) => x.id === trId) ?? null; const sel = stmts.find((s) => s.id === selId) ?? null;
  const errHuman = (e: string): string => /already matched/i.test(e) ? t("The ledger line is already matched in another statement of this treasury (an earlier import of the same period?). Open that statement or delete the duplicate after unmatching.", "سطر الدفتر مطابَق سابقًا في كشف آخر لهذه الخزينة (استيراد سابق لنفس الفترة؟). افتح ذلك الكشف، أو فك مطابقته واحذف المكرر.") : /Amounts differ/i.test(e) ? t("Amounts differ.", "المبلغ مختلف.") : /not posted/i.test(e) ? t("The ledger entry is not posted.", "قيد الدفتر غير مُرحَّل.") : /closed/i.test(e) ? t("The statement is closed.", "الكشف مغلق.") : e;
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
    const [b, g, bal, gg, dr] = await Promise.all([API.fetchBankLines(sel.id), API.fetchGlLines(org.id, tr.accountId, from, to), API.fetchBookBalance(org.id, tr.accountId, sel.to ?? "2100-01-01"), API.fetchGroupGl(sel.id), API.fetchDraftGlLines(org.id, tr.accountId, from, to)]);
    setDrafts(dr);
    // أسطر المطابقة المجمّعة تُعدّ مطابَقة (matchedLineId = أول سطر دفتر في مجموعتها) كي تحسبها الملخصات والمطابقة الآلية
    const firstOf = new Map<string, number>(); for (const x of gg) if (!firstOf.has(x.groupId)) firstOf.set(x.groupId, x.glLineId);
    setBank(b.rows.map((r) => (r.groupId ? { ...r, matchedLineId: firstOf.get(r.groupId) ?? -1 } : r))); setGroupGl(gg); setGl(g.rows); setBook(bal); setErr(b.error ?? g.error); setSelB(new Set()); setSelG(new Set());
    setElsewhere(await API.fetchMatchedElsewhere(org.id, g.rows.map((x) => x.id), sel.id)); setBusy(false);
  }, [org, sel, tr]);
  useEffect(() => { void loadDetail(); }, [loadDetail]);
  useEffect(() => { let a = true; void API.probeGroupMatch().then((ok) => { if (a) setGrpOk(ok); }); return () => { a = false; }; }, []);

  const matchedGl = useMemo(() => new Set([...bank.filter((b) => b.matchedLineId != null).map((b) => b.matchedLineId as number), ...groupGl.map((x) => x.glLineId), ...elsewhere.keys()]), [bank, groupGl, elsewhere]);
  const glByGroup = useMemo(() => { const m = new Map<string, number[]>(); for (const x of groupGl) m.set(x.groupId, [...(m.get(x.groupId) ?? []), x.glLineId]); return m; }, [groupGl]);
  const reconGroups = useMemo(() => groupByRecon(bank), [bank]);
  const sugg = useMemo(() => suggestGroupMatches(reconGroups, gl, matchedGl, tol), [reconGroups, gl, matchedGl, tol]);
  const feeSplit = useMemo(() => splitFeeDuplicates(feeCandidates(bank), [
    ...gl.filter((g) => g.amount < 0 && !matchedGl.has(g.id)).map((g) => ({ id: g.id, date: g.date, amount: g.amount, label: g.entryLabel, draft: false })),
    ...drafts.filter((g) => g.amount < 0).map((g) => ({ id: g.id, date: g.date, amount: g.amount, label: g.entryLabel, draft: true }))]), [bank, gl, drafts, matchedGl]);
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
    const overlap = stmts.filter((x) => x.from && x.to && pFrom && pTo && x.from <= pTo && x.to >= pFrom);
    const warn = overlap.length ? t(`\n\nWarning: ${overlap.length} existing statement(s) already cover part of this period (${overlap.map((x) => x.title).join("، ")}). The same ledger line can be matched in only one statement.`, `\n\nتنبيه: يوجد ${overlap.length} كشف سابق يغطي جزءًا من هذه الفترة (${overlap.map((x) => x.title).join("، ")}). سطر الدفتر الواحد يُطابَق في كشف واحد فقط.`) : "";
    const ok = await confirmAsync({ title: t("Import statement", "استيراد الكشف"), message: t(`Import ${parsed.lines.length} line(s) (${pFrom} → ${pTo}) into «${tr?.name}»?`, `استيراد ${parsed.lines.length} حركة (${pFrom} → ${pTo}) إلى «${tr?.name}»؟`) + warn }); if (!ok) return;
    setBusy(true); const r = await API.importStatement(org.id, { treasuryId: trId, title: title.trim() || "Statement", from: pFrom, to: pTo, opening: Number(opening) || 0, closing: Number(closing) || 0, lines: parsed.lines }); setBusy(false);
    if (!r.ok) { notify(errText(r.error) || ""); return; }
    notify(t("Statement imported.", "تم استيراد الكشف.")); setParsed(null); setRawRows(null); setTitle(""); await loadStmts(); if (r.data?.id) setSelId(Number(r.data.id));
  };

  const run = async (fn: () => Promise<{ ok: boolean; error: string | null }>, okMsg: string) => { setBusy(true); const r = await fn(); setBusy(false); if (!r.ok) { notify(errText(r.error) || ""); return false; } if (okMsg) notify(okMsg); await loadDetail(); return true; };
  const doAuto = async () => {
    if (!org) return; const pairs = autoMatch(bank, gl, matchedGl, tol); if (!pairs.length) { notify(t("No automatic matches found.", "لا توجد مطابقات آلية.")); return; }
    const ok = await confirmAsync({ title: t("Auto-match", "مطابقة آلية"), message: t(`Match ${pairs.length} line(s) with the same amount within ${tol} day(s)?`, `مطابقة ${pairs.length} حركة بنفس المبلغ وخلال ${tol} يوم؟`) }); if (!ok) return;
    setBusy(true); let done = 0; const errs = new Map<string, number>(); for (const p of pairs) { const r = await API.matchLine(org.id, p.bankId, p.glId); if (r.ok) done++; else errs.set(r.error || "error", (errs.get(r.error || "error") ?? 0) + 1); } setBusy(false);
    notify(t(`${done} of ${pairs.length} matched.`, `تمت مطابقة ${done} من ${pairs.length}.`));
    if (errs.size) { const [msg, n] = [...errs.entries()].sort((a, b) => b[1] - a[1])[0]; notify(`${n} × ${errHuman(msg)}`); }
    await loadDetail();
  };
  const toggleSet = (set: Set<number>, id: number): Set<number> => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };
  const selBLines = bank.filter((b) => selB.has(b.id)); const selGLines = gl.filter((g) => selG.has(g.id));
  const balanced = groupBalanced(selBLines.map((b) => b.amount), selGLines.map((g) => g.amount));
  const doGroup = async (bankIds: number[], glIds: number[]) => {
    if (!org) return; await run(() => API.matchGroup(org.id, bankIds, glIds), t("Matched as a group.", "تمت المطابقة المجمّعة."));
  };
  const applySugg = async (sg: { group: { key: string; lines: BankLine[]; total: number }; glIds: number[] }) => {
    const ok = await confirmAsync({ title: t("Group match", "مطابقة مجمّعة"), message: t(`Match ${sg.group.lines.length} bank lines (total ${m2(sg.group.total)}) with ${sg.glIds.length} ledger line(s)?`, `مطابقة ${sg.group.lines.length} أسطر بنكية (المجموع ${m2(sg.group.total)}) مع ${sg.glIds.length} سطر دفتر؟`) }); if (!ok) return;
    await doGroup(sg.group.lines.map((l) => l.id), sg.glIds);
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
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-bold">{t("Days", "المهلة (أيام)")}<input type="number" min={0} max={30} value={tol} onChange={(e) => setTol(Math.max(0, Math.min(30, Number(e.target.value) || 0)))} className={`${INPUT} !w-14 !py-1`} data-testid="br-tol" aria-label={t("Date tolerance in days", "مهلة التاريخ بالأيام")} /></label>
            <button className={BTN} disabled={busy || locked} onClick={() => void doAuto()} data-testid="br-auto"><Wand2 size={13} />{t("Auto-match", "مطابقة آلية")}</button>
            <button className={BTN} disabled={busy} onClick={() => void toggleStatus()} data-testid="br-close"><Lock size={13} />{locked ? t("Reopen", "إعادة فتح") : t("Mark reconciled", "اعتماد التسوية")}</button>
            <ActionMenu className="px-3 py-2" testId="br-actions" groups={[
              { id: "ops", title: t("Reconciliation tools", "أدوات المطابقة"), items: [
                { id: "fees", label: t("Fees entry", "قيد الرسوم") + (feeSplit.fresh.length ? ` (${feeSplit.fresh.length})` : feeSplit.dups.length ? " ✓" : ""), icon: <FilePlus2 size={15} />, disabled: busy || locked || (feeSplit.fresh.length === 0 && feeSplit.dups.length === 0) || !tr, onSelect: () => setShowFee(true) },
                { id: "group", label: (grpMode ? "✓ " : "") + t("Group match", "مطابقة مجمّعة"), icon: <Layers size={15} />, disabled: busy || locked || !grpOk, onSelect: () => setGrpMode((x) => !x) },
              ] },
              { id: "out", title: t("Export", "تصدير"), items: [
                { id: "export", label: t("Export open items", "تصدير المعلّق"), icon: <Download size={15} />, onSelect: exportOpen },
              ] },
              { id: "danger", title: t("Danger zone", "منطقة الحذف"), items: [
                { id: "delete", label: t("Delete statement", "حذف الكشف"), icon: <Trash2 size={15} />, tone: "danger", hidden: locked, disabled: busy, onSelect: () => void del() },
              ] },
            ]} />
          </div>
          {reconGroups.length > 0 && !locked && (
            <details className="rounded-xl border border-slate-800 p-3" open data-testid="br-groups">
              <summary className="cursor-pointer text-xs font-bold text-slate-200">{t(`POS settlement groups (${reconGroups.length}) — lines sharing a RECON NO`, `مجموعات تسوية نقاط البيع (${reconGroups.length}) — أسطر تشترك في رقم التسوية`)}{sugg.length ? ` · ${t(`${sugg.length} suggested`, `${sugg.length} مقترحة`)}` : ""}</summary>
              <div className="mt-2 space-y-1.5">
                {reconGroups.map((gp) => { const sg = sugg.find((x) => x.group.key === gp.key); const gls = sg ? sg.glIds.map((id) => glById.get(id)).filter(Boolean) as GlLine[] : [];
                  return (<div key={gp.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-xs" data-testid="br-group-row">
                    <span className="font-mono text-slate-300" dir="ltr">RECON {gp.key}</span><span className="text-slate-400" dir="ltr">{gp.from === gp.to ? gp.from : `${gp.from} → ${gp.to}`}</span>
                    <span className="text-slate-400">{t(`${gp.lines.length} lines`, `${gp.lines.length} أسطر`)}</span><span className="tabular-nums font-bold text-slate-100" dir="ltr">{m2(gp.total)}</span>
                    {sg ? <><span className="text-emerald-300" dir="ltr">→ {gls.map((g) => `${g.entryLabel} (${m2(g.amount)})`).join(" + ")}</span>
                      <button className={`${BTN_BLUE} ms-auto`} disabled={busy || !grpOk || !org} onClick={() => void applySugg(sg)} data-testid="br-group-apply" title={grpOk ? "" : t("Needs the proposed SQL (not applied yet).", "يحتاج ملف SQL المقترح (لم يُطبَّق بعد).")}>{t("Match group", "طابق المجموعة")}</button></>
                      : <span className="text-slate-500">{t(`no ledger line totals ${m2(gp.total)} within ${tol} day(s)`, `لا يوجد سطر دفتر مجموعه ${m2(gp.total)} ضمن ${tol} يوم`)}</span>}
                  </div>); })}
              </div>
            </details>)}
          {grpMode && !locked && (
            <div className="rounded-xl border border-blue-500/40 bg-blue-500/5 p-3 space-y-2" data-testid="br-group-panel">
              <div className="text-xs text-slate-200 font-bold">{t("Group match: tick the bank lines above and the ledger lines below; they match when both totals are equal.", "المطابقة المجمّعة: حدّد الأسطر البنكية أعلاه وأسطر الدفتر أدناه؛ تُطابَق عند تساوي المجموعين.")}</div>
              <div className="max-h-56 overflow-auto rounded-lg border border-slate-700"><table className="w-full text-xs text-slate-200"><tbody>
                {glWindow.filter((g) => !matchedGl.has(g.id)).map((g) => (<tr key={g.id} className="border-t border-slate-800 first:border-0"><td className="p-1.5 w-8"><input type="checkbox" checked={selG.has(g.id)} onChange={() => setSelG((p) => toggleSet(p, g.id))} aria-label={g.entryLabel} data-testid="br-group-gl" /></td><td className="p-1.5 font-mono" dir="ltr">{g.entryLabel}</td><td className="p-1.5 tabular-nums" dir="ltr">{g.date}</td><td className="p-1.5 truncate max-w-[260px]">{g.description}</td><td className={`p-1.5 text-end tabular-nums font-bold ${g.amount < 0 ? "text-red-300" : "text-emerald-300"}`} dir="ltr">{m2(g.amount)}</td></tr>))}
                {glWindow.filter((g) => !matchedGl.has(g.id)).length === 0 && <tr><td className="p-3 text-center text-slate-500">{t("No open ledger lines.", "لا توجد أسطر دفتر معلّقة.")}</td></tr>}
              </tbody></table></div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span>{t("Bank", "البنك")}: <b dir="ltr" data-testid="br-group-sum-b">{m2(selBLines.reduce((a, b) => a + b.amount, 0))}</b> ({selBLines.length})</span>
                <span>{t("Ledger", "الدفتر")}: <b dir="ltr" data-testid="br-group-sum-g">{m2(selGLines.reduce((a, g) => a + g.amount, 0))}</b> ({selGLines.length})</span>
                <span className={balanced ? "text-emerald-300 font-bold" : "text-amber-300"}>{balanced ? t("Totals are equal", "المجموعان متساويان") : t("Totals differ", "المجموعان مختلفان")}</span>
                <button className={`${BTN_BLUE} ms-auto`} disabled={busy || !balanced || !org} onClick={() => void doGroup([...selB], [...selG])} data-testid="br-group-do"><Layers size={13} />{t("Match selected", "طابق المحدد")}</button>
              </div>
            </div>)}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>{grpMode && <th className="p-2 w-8" />}{[t("Date", "التاريخ"), t("Description", "البيان"), t("Reference", "المرجع"), t("Amount", "المبلغ"), t("Ledger match", "مطابقة الدفتر"), ""].map((h, i) => <th key={i} className="p-2 text-start font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>
                {busy && <tr><td colSpan={7} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
                {shown.slice(0, 500).map((b) => { const grp = b.groupId ? (glByGroup.get(b.groupId) ?? []).map((id) => glById.get(id)?.entryLabel ?? `#${id}`) : null; const g = !b.groupId && b.matchedLineId != null ? glById.get(b.matchedLineId) : undefined;
                  const cands = pickFor === b.id ? rankedCandidates(b, gl, matchedGl) : []; const near = pickFor === b.id && cands.length === 0 ? nearAmount(b, gl, matchedGl, Math.max(5, Math.abs(b.amount) * 0.05)) : [];
                  return (<tr key={b.id} className="border-t border-slate-800 align-top">
                    {grpMode && <td className="p-2">{b.matchedLineId == null ? <input type="checkbox" checked={selB.has(b.id)} onChange={() => setSelB((p) => toggleSet(p, b.id))} aria-label={b.description} data-testid="br-group-bank" /> : null}</td>}
                    <td className="p-2 tabular-nums whitespace-nowrap" dir="ltr">{b.date}</td><td className="p-2 min-w-[16rem]">{b.description || "—"}</td><td className="p-2 font-mono whitespace-nowrap" dir="ltr">{b.reference || "—"}</td>
                    <td className={`p-2 tabular-nums font-bold whitespace-nowrap ${b.amount < 0 ? "text-red-300" : "text-emerald-300"}`} dir="ltr">{m2(b.amount)}</td>
                    <td className="p-2 whitespace-nowrap">{b.groupId ? <span className="text-emerald-300" data-testid="br-grouped">{t("Group", "مجموعة")}: {grp && grp.length ? grp.join(" + ") : "—"}</span> : b.matchedLineId != null ? <span className="text-emerald-300">{g ? `${g.entryLabel} · ${g.date}` : `#${b.matchedLineId}`}</span>
                      : pickFor === b.id ? <div className="space-y-1">{cands.length === 0 ? <span className="text-slate-500">{t("No ledger line with this amount.", "لا يوجد سطر دفتر بهذا المبلغ.")}</span> : cands.slice(0, 8).map((c) => (
                        <button key={c.id} className={`${BTN} w-full justify-between`} disabled={busy || !org} onClick={async () => { if (org && await run(() => API.matchLine(org.id, b.id, c.id), t("Matched.", "تمت المطابقة."))) setPickFor(null); }}><span dir="ltr">{c.entryLabel} · {c.date}</span><span className="truncate max-w-[180px]">{c.description}</span><span className={`font-black ${c.score >= 80 ? "text-emerald-300" : c.score >= 50 ? "text-amber-300" : "text-slate-400"}`} dir="ltr" title={t(`${c.days} day(s) apart`, `فارق ${c.days} يوم`)}>{c.score}%</span></button>))}
                        {near.map((n) => (<div key={n.id} className="text-[11px] text-slate-400" dir={lang === "en" ? "ltr" : "rtl"}>{t(`Near amount: ${n.entryLabel} ${m2(n.amount)} (diff ${m2(n.diff)}) — cannot match with a difference; use Group match.`, `مبلغ قريب: ${n.entryLabel} ${m2(n.amount)} (فرق ${m2(n.diff)}) — لا يُطابَق مع وجود فرق؛ استخدم المطابقة المجمّعة.`)}</div>))}</div>
                      : <span className="text-slate-500">—</span>}</td>
                    <td className="p-2 whitespace-nowrap">{!locked && (b.groupId
                      ? <button className={BTN} disabled={busy || !org} onClick={() => org && b.groupId && void run(() => API.unmatchGroup(org.id, b.groupId as string), "")} title={t("Unmatches the whole group", "يفك المجموعة كاملة")}><Unlink size={12} />{t("Unmatch group", "فك المجموعة")}</button>
                      : b.matchedLineId != null
                      ? <button className={BTN} disabled={busy || !org} onClick={() => org && void run(() => API.unmatchLine(org.id, b.id), "")}><Unlink size={12} />{t("Unmatch", "فك")}</button>
                      : <button className={BTN} onClick={() => setPickFor(pickFor === b.id ? null : b.id)}><Link2 size={12} />{t("Match", "مطابقة")}</button>)}</td>
                  </tr>); })}
                {!busy && shown.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">{t("No lines.", "لا توجد حركات.")}</td></tr>}
              </tbody>
            </table>
          </div>
          {shown.length > 500 && <div className="text-[11px] text-slate-500">{t("Showing the first 500 — narrow with search/filters.", "تُعرض أول 500 — ضيّق بالبحث/الفلاتر.")}</div>}
          <p className="text-[11px] text-slate-500" dir={lang === "en" ? "ltr" : "rtl"}>{t("Signs: deposit = positive (debit to the treasury), withdrawal = negative. Only posted entries on this treasury's account are offered for matching, with the exact same amount.", "الإشارة: الإيداع موجب (مدين للخزينة) والسحب سالب. تُعرض للمطابقة القيود المُرحَّلة على حساب هذه الخزينة وبنفس المبلغ تمامًا.")}</p>
        </div>
      )}
      {showFee && org && tr && sel && <FeeEntryDialog org={org} tr={tr} statementId={sel.id} lines={feeSplit.fresh} dups={feeSplit.dups} onClose={() => setShowFee(false)} onDone={async () => { await loadDetail(); }} />}
    </div>
  );
}
