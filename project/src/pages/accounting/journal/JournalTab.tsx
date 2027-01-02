// =============================================================
// src/pages/accounting/journal/JournalTab.tsx
// دفتر القيود + نموذج إدخال القيد المطوّر. ثنائي اللغة (RTL/LTR فوري)، حساب بالهللات،
// تحقق قبل الإرسال (والتحقق النهائي في الخادم عند تطبيق الـ Migration).
// يعيد استخدام accountingDb ولا يكرّر منطق المحاسبة. الحقول الجديدة تظهر فقط إن كانت أعمدتها موجودة.
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { Upload, Plus, Pencil, Trash2, Save, X, Check, Search, FileCheck2, Send, Paperclip, ExternalLink, RotateCcw, Eye, ArrowUpDown, Printer, Copy, ArrowUp, ArrowDown, Percent, Scale, CheckCircle2, AlertTriangle, ShieldCheck, GripVertical, FileText, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { useAuth } from "../../../context/AuthContext";
import * as DB from "../../lib/accountingDb";
import { entryTypeLabel } from "../../lib/entryTypes";
import { supabase } from "../../lib/supabase";
import { pickCurrency } from "./journalImportLogic";
import { smartMatch } from "../../lib/smartSearch";
import { ShiftEntryDialog, type ShiftEntryRow } from "../pos/ShiftEntryDialog";
import type { GLAccount, GLLine } from "../../lib/accountingDb";
import InvoiceReadDialog from "../invoiceRead/InvoiceReadDialog";
import JournalImportDialog from "./JournalImportDialog";
import { planBulk, runBulk, type BulkAction } from "./bulkActionsLogic";
import { shouldRemindReceipt, type RcAccount } from "../ledger/receiptReminder";
import { vatAccountProblems } from "../ledger/vatAccountCheck";
import { amountDupMatches, dateWindow, supplierCharges, type AmtCand } from "../ledger/amountDup";
import { dupMatches, lineNoteFor, roleOf, suggestBranch, suggestEntryType, type DupCand } from "../ledger/journalSuggest";
import { fillMissingBranch, linesMissingBranch } from "../ledger/branchGate";
import { type JLine, totals as jTotals, validate as jValidate, balancePatch, autoFillPatch, moveLineTo, duplicateLine, moveLine, shiftDate } from "../ledger/journalFormLogic";
import { approvalNeeded, attachmentNeeded } from "../approvals/approvalsLogic";
import { type JEntry, type EntryFilters, type StatusFilter, entryBranchView, filterEntries, stateOf, sumCents, paginate, isReversal } from "./reviewLogic";
import { evalAmount, fmtCents, isAmountExpr, normalizeDigits, toCents } from "./money";
import * as API from "./journalApi";
import { similarTag } from "./tagLogic";
import { JournalDrawer, ReasonDialog, printEntryDoc, stateBadge } from "./JournalDrawer";
import { PBTN, PBTN_BLUE, PIN, PLBL, PCARD, type PrintInfo } from "./JournalPanels";
import TaxesManager from "./TaxesManager";
import { applyTaxToLine, builtinTaxes, type TaxDef, type TaxFail } from "../ledger/journalTaxLogic";
import { applyAmountEdit, type FollowCtx } from "../ledger/journalEditLogic";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import { fetchTaxes } from "../ledger/taxApi";
import NewAccountDialog from "./NewAccountDialog";
import { filterOptions } from "../../../components/ui/searchSelectLogic";

import { curAr, curEn } from "../../lib/orgConfig";
import DatePicker from '../../../components/ui/DatePicker';
import ActionMenu from "../../../components/ui/ActionMenu";
import { confirmAsync } from '../../../components/ConfirmDialog';
import { notify } from '../../../components/Toaster';
import DocScanQueue from '../../../components/docScan/DocScanQueue';
export type JUi = { AccountPicker: ComponentType<{ value: number | ""; onChange: (v: number | "") => void; options: GLAccount[]; placeholder?: string; size?: "sm" | "md"; navId?: string; onCreate?: () => void }>; PartyPicker: ComponentType<{ parties: DB.GLParty[]; onPick: (p: DB.GLParty) => void; compact?: boolean }>; resolvePartyAccount: (p: DB.GLParty, all: DB.GLParty[]) => number | null };
export type Period = { from: string; to: string; branch: string; setFrom: (v: string) => void; setTo: (v: string) => void; setBranch: (v: string) => void };
export type JCmd = { nonce: number; kind: "new" | "copy" | "reverse" | "status" | "template" | "open"; id?: number; status?: StatusFilter; template?: API.Template } | null;
type Draft = { account_id: number | ""; debit: string; credit: string; branch_id: number | ""; note: string; party_id: number | null; auto?: boolean; autoNote?: string; uid?: string; taxOf?: string; taxRate?: number; files?: File[]; atts?: DB.GLAttachment[] };
const emptyLine = (): Draft => ({ account_id: "", debit: "", credit: "", branch_id: "", note: "", party_id: null });
const today = (): string => new Date().toISOString().slice(0, 10);
const yearOf = (d: string): number => Number((d || "").slice(0, 4)) || new Date().getFullYear();
export const jvLabel = (y: number, n: number): string => `JV-${y}-${String(n).padStart(4, "0")}`;
const jvOf = (e: { entry_year: number; entry_no: number }): string => jvLabel(e.entry_year, e.entry_no);
const CARD = PCARD, INPUT = PIN, LABEL = PLBL;
const DATE = INPUT + " [color-scheme:dark]";
const AMT = "w-28 bg-slate-950 border rounded-lg text-white px-2 py-1.5 text-center font-mono text-xs [direction:ltr] outline-none focus:border-blue-500";
const SUCCESS = "inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-emerald-950 font-extrabold text-sm transition-colors disabled:opacity-50";
const GHOST_EM = "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold text-xs transition-colors disabled:opacity-50 hover:bg-emerald-500/20";

type Props = { onAccountsChanged?: () => void | Promise<void>; org: { id: number; name: string }; postable: GLAccount[]; accById: Map<number, GLAccount>; branches: { id: number; name: string }[]; branchName: (id: number) => string; parties: DB.GLParty[]; ui: JUi; period: Period; cmd: JCmd; caps: API.Caps; settings: API.JSettings | null; userName: (id?: string | null) => string; printInfo: PrintInfo; onData: (rows: JEntry[], attMap: Record<number, number>, truncated: boolean, loading: boolean) => void; onTemplatesChanged: () => void; reloadKey: number };

export default function JournalTab(P: Props) {
  const { org, postable, accById, branches, branchName, parties, ui, period, caps, settings, userName } = P;
  const { lang } = useLang(); const ar = lang === "ar"; const T = useCallback((en: string, arb: string) => (ar ? arb : en), [ar]); const dir: "rtl" | "ltr" = ar ? "rtl" : "ltr";
  const multiBranch = !!branches && branches.length > 1;
  const typeLabel = useCallback((t: string): string => entryTypeLabel(t, ar ? "ar" : "en"), [ar]);
  const filterTypeOpts = useMemo(() => DB.ENTRY_TYPE_FILTER_OPTS.map((t) => ({ value: t, label: typeLabel(t) })), [typeLabel]);
  const typeOpts = useMemo(() => DB.ENTRY_TYPE_OPTS.map((t) => ({ value: t as string, label: typeLabel(t) })), [typeLabel]);
  const { from, to, branch: fBranch } = period;

  // ── بيانات الدفتر ──
  const [entries, setEntries] = useState<JEntry[]>([]); const [attMap, setAttMap] = useState<Record<number, number>>({}); const [loading, setLoading] = useState(true); const [truncated, setTruncated] = useState(false); const [loadErr, setLoadErr] = useState("");
  const [endByEntry, setEndByEntry] = useState<Record<number, { name: string; center: string | null }>>({});
  const [shiftByEntry, setShiftByEntry] = useState<Record<number, ShiftEntryRow>>({}); const [shiftOpen, setShiftOpen] = useState<{ row: ShiftEntryRow; jv: string } | null>(null);
  const reload = useCallback(async () => {
    setLoading(true); const r = await API.fetchEntriesPaged(org.id, from, to, fBranch ? Number(fBranch) : null);
    setEntries(r.rows as unknown as JEntry[]); setTruncated(r.truncated); setLoadErr(r.error || ""); const am = await DB.countAttachments(r.rows.map((e) => e.id)); setAttMap(am);
    // عميل مركز الصيانة المرتبط بفاتورة المبيعات (يُتجاهل الخطأ قبل تركيب جدول العملاء)
    try {
      const sIds = r.rows.filter((x) => (x as unknown as JEntry).entry_type === "sales").map((x) => x.id);
      if (sIds.length) {
        const { data: ei, error: eie } = await supabase.from("gl_sales_invoices").select("entry_id, customer_name, end:gl_end_customers(name)").in("entry_id", sIds).not("end_customer_id", "is", null);
        if (!eie && ei) { const m: Record<number, { name: string; center: string | null }> = {}; for (const row of ei as unknown as { entry_id: number; customer_name: string | null; end: { name: string } | null }[]) if (row.end?.name) m[row.entry_id] = { name: row.end.name, center: row.customer_name }; setEndByEntry(m); } else setEndByEntry({});
      } else setEndByEntry({});
    } catch { setEndByEntry({}); }
    // قيود ورديات نقطة البيع (العمود sales_entry_id يوجد بعد تطبيق ترحيل الورديات؛ قبله يُتجاهل الخطأ)
    try { const ids = r.rows.filter((x) => (x as unknown as JEntry).entry_type === "sales").map((x) => x.id); if (ids.length) { const { data: sh, error: she } = await supabase.from("gl_pos_shifts").select("id,sales_entry_id,cashier,opened_at,closed_at,status,opening_cash,closing_cash,expected_cash,branch_id").eq("organization_id", org.id).in("sales_entry_id", ids); const m: Record<number, ShiftEntryRow> = {}; if (!she) for (const x of (sh as unknown as ShiftEntryRow[]) || []) if (x.sales_entry_id != null) m[x.sales_entry_id] = x; setShiftByEntry(m); } else setShiftByEntry({}); } catch { setShiftByEntry({}); }
    setLoading(false);
  }, [org.id, from, to, fBranch]);
  useEffect(() => { void reload(); }, [reload, P.reloadKey]);
  useEffect(() => { P.onData(entries as unknown as JEntry[], attMap, truncated, loading); }, [entries, attMap, truncated, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── الفلاتر ──
  const [flt, setFlt] = useState<EntryFilters>({ text: "", type: "", status: "", account: "", user: "", amountFromC: null, amountToC: null, accountText: "" });
  const [amtFrom, setAmtFrom] = useState(""); const [amtTo, setAmtTo] = useState(""); const [sortKey, setSortKey] = useState<"no" | "date" | "debit">("date"); const [sortDir, setSortDir] = useState<"asc" | "desc">("desc"); const [page, setPage] = useState(0); const [size, setSize] = useState(20);
  const accName = useCallback((id: number): string => { const a = accById.get(id); return a ? `${a.code} ${a.name} ${a.name_en || ""}` : String(id); }, [accById]);
  const filteredBase = useMemo(() => filterEntries(entries as unknown as JEntry[], { ...flt, amountFromC: amtFrom.trim() ? toCents(amtFrom) : null, amountToC: amtTo.trim() ? toCents(amtTo) : null }, accName, jvOf), [entries, flt, amtFrom, amtTo, accName]);
  // بحث ذكي يشمل اسم عميل المركز أيضًا
  const filtered = useMemo(() => {
    if (!flt.text.trim() || !Object.keys(endByEntry).length) return filteredBase;
    const have = new Set(filteredBase.map((e) => e.id));
    const extra = filterEntries(entries as unknown as JEntry[], { ...flt, text: "", amountFromC: amtFrom.trim() ? toCents(amtFrom) : null, amountToC: amtTo.trim() ? toCents(amtTo) : null }, accName, jvOf).filter((e) => !have.has(e.id) && endByEntry[e.id] && smartMatch(flt.text, endByEntry[e.id].name, endByEntry[e.id].center));
    return extra.length ? [...filteredBase, ...extra] : filteredBase;
  }, [filteredBase, entries, flt, endByEntry, amtFrom, amtTo, accName]);
  const sorted = useMemo(() => { const dd = sortDir === "asc" ? 1 : -1; return [...filtered].sort((a, b) => sortKey === "no" ? ((a.entry_year * 1e6 + a.entry_no) - (b.entry_year * 1e6 + b.entry_no)) * dd : sortKey === "debit" ? (sumCents(a).d - sumCents(b).d) * dd : ((a.date || "").localeCompare(b.date || "") || (a.entry_no - b.entry_no)) * dd); }, [filtered, sortKey, sortDir]);
  const pg = paginate(sorted, page, size); useEffect(() => setPage(0), [flt, amtFrom, amtTo, size, from, to, fBranch]);
  const toggleSort = (k: "no" | "date" | "debit") => { if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc")); else { setSortKey(k); setSortDir("desc"); } };
  const creators = useMemo(() => [...new Set(entries.map((e) => e.created_by).filter(Boolean) as string[])], [entries]);

  // العملة الافتراضية للقيد اليدوي: الأكثر تكرارًا في آخر القيود، وإلا عملة الشركة
  useEffect(() => { let a = true; if (!caps.applied) return; void (async () => { const { data } = await supabase.from("gl_journal_entries").select("currency_code").eq("organization_id", org.id).order("id", { ascending: false }).limit(30); const c = pickCurrency(((data as { currency_code: string | null }[]) ?? []).map((x) => x.currency_code), ""); if (a && c) { setDefCur(c); setCurrency(c); } })(); return () => { a = false; }; }, [caps.applied, org.id]);

  // ── نموذج الإدخال ──
  const { readOnly } = useAuth() as { readOnly?: boolean };
  const [showForm, setShowForm] = useState(false); const [editingId, setEditingId] = useState<number | null>(null); const [editingNo, setEditingNo] = useState(""); const [nextNo, setNextNo] = useState(0); const [saving, setSaving] = useState(false); const [saveTick, setSaveTick] = useState(0);
  const [date, setDate] = useState(today()); const [eType, setEType] = useState("general"); const [desc, setDesc] = useState(""); const [notes, setNotes] = useState(""); const [eBranch, setEBranch] = useState(""); const [lines, setLines] = useState<Draft[]>([emptyLine(), emptyLine()]);
  const [defCur, setDefCur] = useState(curEn());
  const [currency, setCurrency] = useState(curEn()); const [fx, setFx] = useState("1"); const [extRef, setExtRef] = useState(""); const [project, setProject] = useState(""); const [costCenter, setCostCenter] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]); const [existingAtts, setExistingAtts] = useState<DB.GLAttachment[]>([]); const attRef = useRef<HTMLInputElement>(null);
  const [formErr, setFormErr] = useState(""); const [tplName, setTplName] = useState<string | null>(null); const [tplKeep, setTplKeep] = useState(false); const [tplMsg, setTplMsg] = useState(""); const [tpls, setTpls] = useState<API.Template[]>([]);
  const [drawer, setDrawer] = useState<JEntry | null>(null); const [busy, setBusy] = useState(false); const [revTarget, setRevTarget] = useState<JEntry | null>(null); const [toast, setToast] = useState("");
  const formRef = useRef<HTMLDivElement>(null);
  const note = (m: string) => { setToast(m); window.setTimeout(() => setToast(""), 4000); };

  useEffect(() => { if (!showForm || editingId != null) return; let a = true; (async () => { const n = await DB.nextEntryNo(org.id, yearOf(date)); if (a) setNextNo(n); })(); return () => { a = false; }; }, [showForm, editingId, date, org.id, saveTick]);
  const [tagVals, setTagVals] = useState<{ projects: string[]; costCenters: string[] }>({ projects: [], costCenters: [] });
  useEffect(() => { if (!showForm) return; let a = true; void API.fetchTagValues(org.id).then((r) => { if (a) setTagVals(r); }); return () => { a = false; }; }, [showForm, org.id]);
  useEffect(() => { if (caps.templates) void API.listTemplates(org.id).then(setTpls); }, [caps.templates, org.id, P.reloadKey]);

  const isPostable = useCallback((id: number) => postable.some((a) => a.id === id), [postable]);
  const tot = useMemo(() => jTotals(lines as JLine[]), [lines]); const sumD = tot.debit, sumC = tot.credit, balanced = tot.balanced;
  const issues = useMemo(() => jValidate(lines as JLine[], isPostable), [lines, isPostable]);
  // تنبيه حساب الضريبة الخاطئ: مشتريات تُدين «مخرجات» أو مبيعات تُدائن «مدخلات»
  const allAccs = useMemo(() => [...accById.values()], [accById]);
  const vatProbs = useMemo(() => (showForm ? vatAccountProblems(eType, lines as JLine[], allAccs) : []), [showForm, eType, lines, allAccs]);
  const vatProbMsg = (pr: (typeof vatProbs)[number]): string => {
    const nm = (id: number | null): string => { const a = id == null ? undefined : accById.get(id); return a ? `${a.code} ${ar ? a.name : (a.name_en || a.name)}` : ""; };
    const sug = nm(pr.suggestId);
    return pr.code === "output_debit_in_purchase"
      ? T(`Line ${pr.line}: "${nm(pr.accountId)}" is the OUTPUT VAT account, but this is a purchase entry — purchase VAT belongs on the INPUT VAT account${sug ? ` ("${sug}")` : ""}.`, `السطر ${pr.line}: «${nm(pr.accountId)}» حساب ضريبة مخرجات، بينما هذا قيد مشتريات — ضريبة المشتريات تُسجَّل على حساب ضريبة المدخلات${sug ? ` («${sug}»)` : ""}.`)
      : T(`Line ${pr.line}: "${nm(pr.accountId)}" is the INPUT VAT account, but this is a sales entry — sales VAT belongs on the OUTPUT VAT account${sug ? ` ("${sug}")` : ""}.`, `السطر ${pr.line}: «${nm(pr.accountId)}» حساب ضريبة مدخلات، بينما هذا قيد مبيعات — ضريبة المبيعات تُسجَّل على حساب ضريبة المخرجات${sug ? ` («${sug}»)` : ""}.`);
  };
  const lineIssue = (i: number) => issues.find((x) => x.line === i + 1 && x.code !== "unbalanced" && x.code !== "need_lines");
  const ISSUE: Record<string, string> = { need_lines: T("Add at least two lines with an account and an amount", "أضف سطرين على الأقل بحساب ومبلغ"), no_account: T("Choose the account", "اختر الحساب"), both_sides: T("A line cannot have both debit and credit", "السطر فيه مدين ودائن معًا"), no_amount: T("Enter an amount", "أدخل مبلغًا"), unbalanced: T("The entry is not balanced", "القيد غير متوازن"), bad_amount: T("Amount allows up to 2 decimals", "المبلغ بحد أقصى منزلتين عشريتين"), parent_account: T("Parent accounts cannot be posted to", "لا يمكن الترحيل على حساب أب") };
  const blocking = issues.filter((x) => x.code !== "no_amount"); const firstBlock = blocking.find((x) => x.line != null) || blocking[0];
  const blockMsg = firstBlock ? (firstBlock.line != null ? `${T("Line", "السطر")} ${firstBlock.line}: ` : "") + ISSUE[firstBlock.code] : (!desc.trim() ? T("Enter the main description", "أدخل البيان الرئيسي") : "");
  const formState = blocking.some((x) => x.code === "need_lines" || x.code === "no_account" || x.code === "bad_amount" || x.code === "parent_account" || x.code === "both_sides") ? "incomplete" : !balanced ? "unbalanced" : (!desc.trim() ? "balanced" : "ready");
  const FS: Record<string, { l: string; c: string }> = { incomplete: { l: T("Incomplete", "قيد غير مكتمل"), c: "bg-slate-700/60 text-slate-200" }, unbalanced: { l: T("Unbalanced", "قيد غير متوازن"), c: "bg-amber-500/15 text-amber-400" }, balanced: { l: T("Balanced", "قيد متوازن"), c: "bg-emerald-500/15 text-emerald-400" }, ready: { l: T("Ready for review", "قيد جاهز للمراجعة"), c: "bg-blue-500/15 text-blue-400" } };
  const canPost = !saving && balanced && blocking.length === 0 && !!desc.trim();
  // الاعتماد حسب الحد: النموذج يتبع مجموع القيد الجاري، وقوائم القيود تتبع مجموع كل قيد (الخادم هو المرجع).
  const needApproval = caps.applied && approvalNeeded(settings, Math.round(sumD * 100), false);
  const needsFor = useCallback((e: JEntry): boolean => caps.applied && approvalNeeded(settings, sumCents(e).d, isReversal(e)), [caps.applied, settings]);
  // ── ضريبة السطر (مولِّد عند الإدخال فقط؛ الأسطر الناتجة عادية ولا يُعاد حسابها لاحقًا) ──
  const { cfg: orgCfg } = (useOrgConfig() as { cfg?: { default_tax_rate?: number } } | undefined) ?? {};
  const defaultRate = Number(orgCfg?.default_tax_rate) > 0 ? Number(orgCfg?.default_tax_rate) : 15;
  const [customTaxes, setCustomTaxes] = useState<TaxDef[]>([]); const [showTaxes, setShowTaxes] = useState(false);
  const loadTaxes = useCallback(async () => { const r = await fetchTaxes(org.id); setCustomTaxes(r.taxes); }, [org.id]);
  const taxes = useMemo<TaxDef[]>(() => [...builtinTaxes(defaultRate, postable).map((x) => ({ ...x, name: T(x.kind === "sales" ? (x.price_included ? "Sales tax — included" : "Sales tax — excluded") : (x.price_included ? "Purchase tax — included" : "Purchase tax — excluded"), x.name) })), ...customTaxes], [defaultRate, postable, customTaxes, T]);
  useEffect(() => { void loadTaxes(); }, [loadTaxes]);
  // متابعة الضريبة: حسابات الضريبة المعروفة ونسبها (للتعرّف على سطر ضريبة الصافي المعدَّل)
  const followCtx = useMemo<FollowCtx>(() => ({
    vatAccountIds: [...new Set(taxes.map((x) => x.vat_account_id).filter((x): x is number => x != null))],
    rates: [...new Set([...taxes.map((x) => Number(x.rate)).filter((r) => r > 0), 15])],
  }), [taxes]);
  const uidSeq = useRef(0);
  const taxOpts = useMemo(() => taxes.map((x) => ({ value: x.id, label: `${x.name} ${x.rate}%`, hint: x.price_included ? T("amount entered = total", "المبلغ المُدخل = الإجمالي") : T("amount entered = before tax", "المبلغ المُدخل قبل الضريبة"), keywords: `${x.rate} ${x.kind === "sales" ? "sales مبيعات output مخرجات" : "purchases مشتريات input مدخلات"}` })), [taxes, T]);
  // قائمة الضريبة العائمة: تنبثق تحت زر السطر ولا تغيّر أبعاد الجدول
  const [taxPop, setTaxPop] = useState<{ i: number; top: number; left: number; q: string; hi: number } | null>(null);
  const taxPopRef = useRef<HTMLDivElement>(null); const taxBtnRef = useRef<HTMLElement | null>(null);
  const taxShown = useMemo(() => (taxPop ? filterOptions(taxOpts, taxPop.q) : []), [taxOpts, taxPop]);
  const taxBlockedWhy = (i: number): string => {
    const l = lines[i]; if (!l) return "";
    if (!l.account_id || (!toCents(l.debit) && !toCents(l.credit))) return T("Pick the account and enter the amount first", "اختر الحساب وأدخل المبلغ أولًا");
    if (toCents(l.debit) > 0 && toCents(l.credit) > 0) return T("The line has both debit and credit", "السطر فيه مدين ودائن معًا");
    if (customTaxes.concat(taxes).some((x) => x.vat_account_id != null && Number(x.vat_account_id) === Number(l.account_id))) return T("This line is already on a VAT account", "هذا السطر على حساب ضريبة");
    return "";
  };
  const openTaxPop = (i: number, el: HTMLElement) => {
    if (taxPop?.i === i) { setTaxPop(null); return; }
    const r = el.getBoundingClientRect(); const W = 300; const vw = window.innerWidth;
    const left = Math.min(Math.max(8, ar ? r.right - W : r.left), vw - W - 8); const below = r.bottom + 6; const top = below + 330 > window.innerHeight ? Math.max(8, r.top - 6 - 330) : below;
    taxBtnRef.current = el; setTaxPop({ i, top, left, q: "", hi: 0 });
  };
  const closeTaxPop = (refocus = true) => { setTaxPop(null); if (refocus) taxBtnRef.current?.focus(); };
  useEffect(() => {
    if (!taxPop) return;
    const down = (e: MouseEvent) => { const t = e.target as Node; if (taxPopRef.current?.contains(t) || taxBtnRef.current?.contains(t)) return; setTaxPop(null); };
    const close = () => setTaxPop(null);
    document.addEventListener("mousedown", down); window.addEventListener("resize", close); window.addEventListener("scroll", close, true);
    return () => { document.removeEventListener("mousedown", down); window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [taxPop?.i]); // eslint-disable-line react-hooks/exhaustive-deps
  const taxKey = (e: React.KeyboardEvent) => {
    if (!taxPop) return; const n = taxShown.length;
    if (e.key === "ArrowDown") { e.preventDefault(); setTaxPop({ ...taxPop, hi: n ? (taxPop.hi + 1) % n : 0 }); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setTaxPop({ ...taxPop, hi: n ? (taxPop.hi - 1 + n) % n : 0 }); }
    else if (e.key === "Enter") { e.preventDefault(); const o = taxShown[taxPop.hi]; if (o) { const i = taxPop.i; setTaxPop(null); applyTax(i, o.value); } }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeTaxPop(); }
  };
  const applyTax = (i: number, taxId: number | string) => {
    if (taxId === "") return;
    const tax = taxes.find((x) => x.id === taxId); if (!tax) return;
    const r = applyTaxToLine(lines as JLine[], i, tax);
    if (!r.ok) { const m: Record<TaxFail, [string, string]> = { no_account: ["Pick the account first", "اختر الحساب أولًا"], no_amount: ["Enter the amount first", "أدخل المبلغ أولًا"], both_sides: ["The line has both debit and credit", "السطر فيه مدين ودائن معًا"], no_tax_account: [tax.kind === "sales" ? "No output VAT account found in the chart. Create it or add a custom tax from «Taxes setup»." : "No input VAT account found in the chart. Create it or add a custom tax from «Taxes setup».", tax.kind === "sales" ? "لا يوجد حساب ضريبة مخرجات في الدليل. أنشئه أو أضف ضريبة مخصصة من «إعداد الضرائب»." : "لا يوجد حساب ضريبة مدخلات في الدليل. أنشئه أو أضف ضريبة مخصصة من «إعداد الضرائب»."], zero_tax: ["The tax amount is zero", "قيمة الضريبة صفر"], same_account: ["This line is already on the VAT account", "هذا السطر على حساب الضريبة نفسه"] }; notify.warn(T(m[r.reason][0], m[r.reason][1])); return; }
    // نربط سطر الأساس بسطر الضريبة: تعديل صافي الأساس لاحقًا يحدّث الضريبة وسطر الموازنة تلقائيًا
    const lid = `tx${Date.now().toString(36)}${++uidSeq.current}`;
    setLines((p) => { const out = r.lines as Draft[]; return out.map((x, k) => (k === i ? { ...p[i], ...x, debit: x.debit, credit: x.credit, uid: lid } : k === i + 1 ? { ...emptyLine(), ...x, taxOf: lid, taxRate: Number(tax.rate) } : (x as Draft))); });
    notify.success(T(`Tax line added: base ${(r.split.baseCents / 100).toFixed(2)} + tax ${(r.split.taxCents / 100).toFixed(2)}`, `أُضيف سطر الضريبة: الأساس ${(r.split.baseCents / 100).toFixed(2)} + الضريبة ${(r.split.taxCents / 100).toFixed(2)}`));
  };
  const [newAcc, setNewAcc] = useState<number | null>(null);
  const [pendingCode, setPendingCode] = useState<{ i: number; code: string } | null>(null);
  useEffect(() => { if (!pendingCode) return; const a = postable.find((x) => x.code === pendingCode.code); if (a) { setLine(pendingCode.i, { account_id: a.id }); setPendingCode(null); } }, [postable, pendingCode]); // eslint-disable-line react-hooks/exhaustive-deps
  const [autoFill, setAutoFill] = useState<boolean>(() => { try { return localStorage.getItem("je_autofill") !== "0"; } catch { return true; } });
  const toggleAutoFill = (v: boolean): void => { setAutoFill(v); try { localStorage.setItem("je_autofill", v ? "1" : "0"); } catch { /* التخزين غير متاح */ } };
  /** اختيار حساب/طرف لسطر: يملأ الفرق تلقائيًا في سطر فارغ المبلغ (قيد جديد فقط)، والمبلغ يبقى قابلًا للتعديل. */
  /** البيان التلقائي: يُملأ فقط إن كان البيان فارغًا أو هو نفسه الذي ولّدناه سابقًا؛ ولا يمس ما كتبه المستخدم. */
  const withNote = (l: Draft, type: string): Draft => {
    if (l.note.trim() !== "" && l.note !== l.autoNote) return l;
    const n = l.account_id === "" ? "" : lineNoteFor(type, accById.get(Number(l.account_id)), ar ? "ar" : "en", accById);
    return n ? { ...l, note: n, autoNote: n } : l.note === l.autoNote ? { ...l, note: "", autoNote: undefined } : l;
  };
  useEffect(() => { if (editingId == null && showForm) setLines((p) => p.map((l) => withNote(l, eType))); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [eType, ar]);
  const pickAccount = (i: number, patch: Partial<Draft>): void => setLines((p) => {
    let next = p.map((l, k) => (k === i ? { ...l, ...patch } : l));
    if (editingId == null && !("note" in patch)) next = next.map((l, k) => (k === i ? withNote(l, eType) : l));
    if (!autoFill || editingId != null || !next[i].account_id) return next;
    const fp = autoFillPatch(next as JLine[], i); return fp ? next.map((l, k) => (k === i ? { ...l, ...fp, auto: true } : { ...l, auto: false })) : next;
  });
  /** تعديل مبلغ سطر: يفكّ التبعية عن السطر المعدَّل يدويًا، ويُعيد حساب سطر الموازنة التلقائية (إن وُجد) ليبقى القيد متوازنًا. */
  // معادلة داخل خلية المبلغ (=10+60 · 1500/3 · (200+50)*2): تُحسب عند مغادرة الخلية أو Enter/Tab
  const commitAmt = (i: number, field: "debit" | "credit", raw: string): void => {
    if (!isAmountExpr(raw)) return; const r = evalAmount(raw); if (r == null) { notify(T("Could not calculate this formula — check it", "تعذّر حساب المعادلة — راجعها")); return; }
    setAmount(i, field === "debit" ? { debit: r, credit: "" } : { credit: r, debit: "" });
  };
  // تعديل صافي سطر له سطر ضريبة يحدّث الضريبة (الصافي × النسبة) ثم سطر الموازنة (بنك/ذمم)؛ تعديل سطر الضريبة يدويًا يفكّ الربط
  // المسودة المحفوظة تتبع الضريبة والموازنة كالقيد الجديد؛ القيد المرحَّل يُعدَّل كما هو
  const editingIsDraft = editingId != null && entries.find((x) => x.id === editingId)?.status === "draft";
  const setAmount = (i: number, patch: Partial<Draft>): void => setLines((p) => applyAmountEdit(p, i, patch, followCtx, autoFill && (editingId == null || editingIsDraft), () => `tx${Date.now().toString(36)}${++uidSeq.current}`));
  const [dragFrom, setDragFrom] = useState<number | null>(null); const [dragOver, setDragOver] = useState<number | null>(null);
  const endDrag = (): void => { setDragFrom(null); setDragOver(null); };
  const [dups, setDups] = useState<DupCand[]>([]);
  useEffect(() => {
    const ref = extRef.trim(); if (!showForm || !ref) { setDups([]); return; }
    const pids = [...new Set(lines.map((l) => l.party_id).filter((x): x is number => x != null))];
    const sacc = [...new Set(lines.filter((l) => l.account_id !== "").map((l) => Number(l.account_id)).filter((id) => { const a = accById.get(id); return !!a && roleOf(a, accById) === "supplier"; }))];
    let alive = true; const h = window.setTimeout(() => { void API.fetchRefCandidates(org.id, ref).then((c) => { if (alive) setDups(dupMatches(c, pids, sacc, editingId)); }); }, 500);
    return () => { alive = false; window.clearTimeout(h); };
  }, [showForm, extRef, lines, accById, org.id, editingId]);
  // تنبيه تكرار بالمبلغ: نفس المورد ونفس المبلغ خلال 15 يومًا (حتى لو اختلف الرقم أو غاب)
  const [amtDups, setAmtDups] = useState<AmtCand[]>([]);
  useEffect(() => {
    if (!showForm) { setAmtDups([]); return; }
    const want = supplierCharges(lines, (id) => { const a = accById.get(id); return !!a && roleOf(a, accById) === "supplier"; });
    const w = dateWindow(date); if (!want.length || !w) { setAmtDups([]); return; }
    let alive = true;
    const h = window.setTimeout(() => {
      void Promise.all(want.map((x) => API.fetchAmountCandidates(org.id, [x.accountId], x.amount, w.from, w.to))).then((all) => { if (alive) setAmtDups(amountDupMatches(all.flat(), want, editingId, dups.map((d) => d.id))); });
    }, 600);
    return () => { alive = false; window.clearTimeout(h); };
  }, [showForm, lines, date, accById, org.id, editingId, dups]);
  const [showRead, setShowRead] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [bsel, setBsel] = useState<Set<number>>(new Set()); const [bulkProg, setBulkProg] = useState<{ done: number; total: number } | null>(null);
  const [draftAsk, setDraftAsk] = useState(false); const [canDraftRpc, setCanDraftRpc] = useState(false);
  useEffect(() => { let a = true; if (caps.applied) void API.probeReturnToDraft().then((v) => { if (a) setCanDraftRpc(v); }); return () => { a = false; }; }, [caps.applied]);
  const [bulkRes, setBulkRes] = useState<{ label: string; done: number; failed: { id: number; error: string }[] } | null>(null);
  useEffect(() => { setBsel(new Set()); }, [from, to, fBranch]);
  const toggleSel = (id: number) => setBsel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pageAllSel = pg.slice.length > 0 && pg.slice.every((e) => bsel.has(e.id));
  const togglePage = () => setBsel((p) => { const n = new Set(p); if (pageAllSel) pg.slice.forEach((e) => n.delete(e.id)); else pg.slice.forEach((e) => n.add(e.id)); return n; });
  const plans = useMemo(() => ({ post: planBulk(sorted, bsel, "post", needsFor), approve: planBulk(sorted, bsel, "approve", needsFor), request: planBulk(sorted, bsel, "request", needsFor), draft: planBulk(sorted, bsel, "draft", needsFor) }), [sorted, bsel, needsFor]);
  const bulkRun = async (action: BulkAction, reason = ""): Promise<void> => {
    const ids = plans[action].eligible; if (!ids.length || bulkProg) return;
    const label = action === "post" ? T("Post", "ترحيل") : action === "approve" ? T("Approve", "اعتماد") : action === "draft" ? T("Return to draft", "إعادة لمسودة") : T("Send for approval", "إرسال للاعتماد");
    const ok = action === "draft" ? true : await confirmAsync({ title: `${label} — ${ids.length}`, message: action === "post" ? T(`Post ${ids.length} entries? Posted entries cannot be edited; they can only be corrected with a reversal entry.`, `ترحيل ${ids.length} قيد؟ القيد المُرحّل لا يُعدَّل، ويُصحَّح بقيد عكسي فقط.`) : action === "approve" ? T(`Approve ${ids.length} entries?`, `اعتماد ${ids.length} قيد؟`) : T(`Send ${ids.length} entries for approval?`, `إرسال ${ids.length} قيد للاعتماد؟`), confirmLabel: label, icon: action === "post" ? "check" : "save" });
    if (!ok) return;
    setBulkRes(null); setBulkProg({ done: 0, total: ids.length });
    const fn = (id: number) => (action === "post" ? API.postEntry(caps, id, ar) : action === "approve" ? API.approveEntry(id, ar) : action === "draft" ? API.returnToDraft(id, reason, ar) : API.requestApproval(id, ar));
    const r = await runBulk(ids, fn, (d, t2) => setBulkProg({ done: d, total: t2 }));
    setBulkProg(null); setBulkRes({ label, done: r.done, failed: r.failed }); setBsel(new Set());
    if (r.done) notify.success(T(`${label}: ${r.done} done`, `${label}: تم ${r.done}`));
    if (r.failed.length) notify.error(T(`${r.failed.length} entries could not be processed`, `تعذّر تنفيذ ${r.failed.length} قيد`));
    await reload();
  };
  const [sugOff, setSugOff] = useState<string[]>([]);
  // نوع القيد يُطبَّق تلقائيًا من الحسابات (قيد جديد فقط) ما لم يختره المستخدم بنفسه؛ التراجع بنقرة ويُثبّت اختياره
  const [typeAuto, setTypeAuto] = useState(false); const typeTouched = useRef(false);
  useEffect(() => { setSugOff([]); if (!showForm) { typeTouched.current = false; setTypeAuto(false); } }, [showForm]);
  const sugBranch = useMemo(() => (showForm && editingId == null && multiBranch && eBranch === "" && !sugOff.includes("branch") ? suggestBranch(lines, accById, branches) : null), [showForm, editingId, multiBranch, eBranch, sugOff, lines, accById, branches]);
  const noBranchIdx = useMemo(() => (showForm ? linesMissingBranch(lines, eBranch, multiBranch) : []), [showForm, lines, eBranch, multiBranch]);
  const sugType = useMemo(() => { if (!showForm || editingId != null || eType !== "general" || sugOff.includes("type")) return null; const t = suggestEntryType(lines, accById); return t && typeOpts.some((o) => o.value === t) ? t : null; }, [showForm, editingId, eType, sugOff, lines, accById, typeOpts]);
  useEffect(() => { if (sugType && !typeTouched.current) { setEType(sugType); setTypeAuto(true); } }, [sugType]);
  const setLine = (i: number, patch: Partial<Draft>) => setLines((p) => p.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  // تغيير الفرع/مركز التكلفة الافتراضي يُسقط القيمة على أسطر القيد التي لم يُغيَّر مركزها يدويًا (فارغ أو يساوي الافتراضي السابق)، وتبقى قابلة للتعديل لكل سطر
  const changeBranch = (v: string): void => {
    const prev = eBranch; setEBranch(v);
    setLines((p) => p.map((l) => (l.branch_id === "" || String(l.branch_id) === prev ? { ...l, branch_id: v === "" ? "" : Number(v) } : l)));
  };
  const newLine = (): Draft => ({ ...emptyLine(), branch_id: eBranch ? Number(eBranch) : "" });
  const resetForm = () => { typeTouched.current = false; setTypeAuto(false); setDate(today()); setEType("general"); setDesc(""); setNotes(""); setEBranch(""); setLines([emptyLine(), emptyLine()]); setPendingFiles([]); setExistingAtts([]); setCurrency(defCur); setFx("1"); setExtRef(""); setProject(""); setCostCenter(""); setFormErr(""); setTplName(null); setTplMsg(""); };
  const scrollForm = () => window.setTimeout(() => { try { formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* noop */ } }, 50);
  // مسودة القيد غير المحفوظ: تُحفظ تلقائيًا في المتصفح وتعود عند الرجوع للشاشة (حتى بعد الانتقال لتبويب/صفحة أخرى أو إعادة التحميل).
  // المرفقات (ملفات) لا تُحفظ؛ تُحذف المسودة عند الترحيل أو الإلغاء أو فتح قيد جديد صراحةً.
  const draftKey = `mihwar.je.draft.${org.id}`;
  const clearDraft = () => { try { localStorage.removeItem(draftKey); } catch { /* ignore */ } };
  const openNew = () => { if (readOnly) return; clearDraft(); setEditingId(null); setEditingNo(""); resetForm(); setShowForm(true); scrollForm(); };
  const closeForm = () => { clearDraft(); setShowForm(false); setEditingId(null); setEditingNo(""); resetForm(); };
  const fillFrom = (e: JEntry, copy: boolean) => {
    typeTouched.current = true; setDate(copy ? today() : e.date); setEType(e.entry_type || "general"); setDesc(e.description || ""); setNotes(copy ? "" : (e.notes || "")); setEBranch(e.branch_id != null ? String(e.branch_id) : "");
    setCurrency(e.currency_code || curEn()); setExtRef(copy ? "" : e.external_ref || ""); setProject(e.project || ""); setCostCenter(e.cost_center || "");
    const ls: Draft[] = (e.lines || []).map((l) => ({ account_id: l.account_id, debit: Number(l.debit) ? String(l.debit) : "", credit: Number(l.credit) ? String(l.credit) : "", branch_id: l.branch_id != null ? Number(l.branch_id) : "", note: l.note || "", party_id: l.party_id ?? null }));
    setLines(ls.length >= 2 ? ls : [...ls, emptyLine(), emptyLine()].slice(0, Math.max(2, ls.length))); setPendingFiles([]); setExistingAtts([]);
  };
  const startEdit = (e: JEntry) => { if (readOnly) return; setEditingId(e.id); setEditingNo(jvOf(e)); fillFrom(e, false); DB.fetchAttachments(e.id).then((all) => { setExistingAtts(all.filter((a) => a.line_no == null)); setLines((p) => p.map((l, k) => ({ ...l, atts: all.filter((a) => a.line_no === k + 1) }))); }); setShowForm(true); setDrawer(null); scrollForm(); };
  const startCopy = (e: JEntry) => { if (readOnly) return; setEditingId(null); setEditingNo(""); fillFrom(e, true); setShowForm(true); setDrawer(null); scrollForm(); note(T("Entry copied — review and save", "تم نسخ القيد — راجع ثم احفظ")); };
  const applyTemplate = (t: API.Template) => {
    setEditingId(null); setEditingNo(""); resetForm(); typeTouched.current = true; setEType(t.entry_type || "general"); setDesc(t.description || "");
    const ls: Draft[] = t.lines.map((l) => ({ ...emptyLine(), account_id: l.account_id, note: l.note || "", debit: t.keep_amounts && l.side === "debit" && l.amount ? String(l.amount) : "", credit: t.keep_amounts && l.side === "credit" && l.amount ? String(l.amount) : "" }));
    setLines(ls.length >= 2 ? ls : [...ls, emptyLine(), emptyLine()].slice(0, Math.max(2, ls.length))); setShowForm(true); scrollForm();
  };

  // استرجاع المسودة عند فتح الشاشة (مرة واحدة لكل منشأة)
  const restoredFor = useRef<number | null>(null);
  useEffect(() => {
    if (restoredFor.current === org.id) return; restoredFor.current = org.id;
    try {
      const raw = localStorage.getItem(draftKey); if (!raw) return;
      const d = JSON.parse(raw) as { at?: number; date?: string; eType?: string; desc?: string; notes?: string; eBranch?: string; lines?: Draft[]; currency?: string; fx?: string; extRef?: string; project?: string; costCenter?: string };
      if (!d || !Array.isArray(d.lines) || (d.at && Date.now() - d.at > 3 * 24 * 3600 * 1000)) { localStorage.removeItem(draftKey); return; }
      setEditingId(null); setEditingNo(""); typeTouched.current = true; setDate(d.date || today()); setEType(d.eType || "general"); setDesc(d.desc || ""); setNotes(d.notes || ""); setEBranch(d.eBranch || "");
      setLines(d.lines.length >= 2 ? d.lines : [...d.lines, emptyLine(), emptyLine()].slice(0, 2)); setCurrency(d.currency || curEn()); setFx(d.fx || "1"); setExtRef(d.extRef || ""); setProject(d.project || ""); setCostCenter(d.costCenter || "");
      setShowForm(true); note(T("Restored your unfinished entry — attachments need to be added again.", "تم استرجاع القيد غير المكتمل — أعد إضافة المرفقات إن وُجدت."));
    } catch { /* ignore */ }
  }, [org.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // حفظ المسودة أثناء الكتابة (قيد جديد فقط، وبشرط وجود محتوى)
  useEffect(() => {
    if (!showForm || editingId != null) return;
    const filled = desc.trim() || notes.trim() || extRef.trim() || lines.some((l) => l.account_id !== "" || String(l.debit).trim() || String(l.credit).trim() || String(l.note).trim());
    if (!filled) return;
    const h = window.setTimeout(() => { try { localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), date, eType, desc, notes, eBranch, lines: lines.map(({ files: _f, atts: _a, ...rest }) => rest), currency, fx, extRef, project, costCenter })); } catch { /* ignore */ } }, 400);
    return () => window.clearTimeout(h);
  }, [showForm, editingId, date, eType, desc, notes, eBranch, lines, currency, fx, extRef, project, costCenter]); // eslint-disable-line react-hooks/exhaustive-deps

  // أوامر من المركز (KPI / الإجراءات السريعة / القوالب)
  const lastCmd = useRef(0);
  useEffect(() => {
    const c = P.cmd; if (!c || c.nonce === lastCmd.current) return; lastCmd.current = c.nonce;
    if (c.kind === "new") openNew();
    else if (c.kind === "status") setFlt((f) => ({ ...f, status: c.status || "" }));
    else if (c.kind === "template" && c.template) applyTemplate(c.template);
    else { const e = (entries as unknown as JEntry[]).find((x) => x.id === c.id); if (!e) return; if (c.kind === "copy") startCopy(e); else if (c.kind === "reverse") setRevTarget(e); else if (c.kind === "open") setDrawer(e); }
  }, [P.cmd, entries]); // eslint-disable-line react-hooks/exhaustive-deps

  // قصّ الإيصالات تلقائيًا قبل الإرفاق (الصور فقط؛ PDF يمرّ كما هو)
  const [scan, setScan] = useState<{ files: File[]; apply: (out: File[]) => void } | null>(null);
  // مرفقات
  const addFiles = (files: FileList | null) => { if (!files?.length) return; const arr = Array.from(files); const big = arr.find((f) => f.size > 10 * 1024 * 1024); if (big) { notify(T("File is larger than 10 MB: ", "حجم الملف أكبر من 10 ميجابايت: ") + big.name); return; } const bad = arr.find((f) => !(f.type.startsWith("image/") || f.type === "application/pdf")); if (bad) { notify(T("Only PDF or images are allowed: ", "المسموح PDF أو صور فقط: ") + bad.name); return; } const apply = (out: File[]): void => setPendingFiles((p) => [...p, ...out]); if (arr.some((f) => f.type.startsWith("image/"))) setScan({ files: arr, apply }); else apply(arr); };
  // مرفقات مستقلة لكل سطر (مثلًا مستند لكل عميل)
  const lineAttRef = useRef<HTMLInputElement>(null); const lineAttFor = useRef(0);
  const addLineFiles = (files: FileList | null) => { if (!files?.length) return; const arr = Array.from(files); const big = arr.find((f) => f.size > 10 * 1024 * 1024); if (big) { notify(T("File is larger than 10 MB: ", "حجم الملف أكبر من 10 ميجابايت: ") + big.name); return; } const bad = arr.find((f) => !(f.type.startsWith("image/") || f.type === "application/pdf")); if (bad) { notify(T("Only PDF or images are allowed: ", "المسموح PDF أو صور فقط: ") + bad.name); return; } const i = lineAttFor.current; const apply = (out: File[]): void => setLines((p) => p.map((l, k) => (k === i ? { ...l, files: [...(l.files || []), ...out] } : l))); if (arr.some((f) => f.type.startsWith("image/"))) setScan({ files: arr, apply }); else apply(arr); };
  const openAtt = async (att: DB.GLAttachment) => { const url = await DB.signedUrl(att.file_path); if (url) window.open(url, "_blank"); else notify(T("Could not open the attachment", "تعذّر فتح المرفق")); };
  const delExisting = async (att: DB.GLAttachment) => { if (!await confirmAsync(T(`Delete attachment "${att.file_name}"?`, `حذف المرفق «${att.file_name}»؟`))) return; const r = await DB.deleteAttachment(att); if (!r.ok) { notify(T("Delete failed: ", "تعذّر الحذف: ") + (r.error || "")); return; } setExistingAtts((p) => p.filter((a) => a.id !== att.id)); setLines((p) => p.map((l) => (l.atts?.some((a) => a.id === att.id) ? { ...l, atts: l.atts.filter((a) => a.id !== att.id) } : l))); await reload(); };
  const kb = (n?: number) => (n ? (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB") : "");

  // ── الحفظ ──
  const buildHeader = (status: "draft" | "posted"): API.HeaderX => ({ date, description: desc.trim() || null, branch_id: eBranch ? Number(eBranch) : null, entry_type: eType, notes: notes || null, status, ...(caps.applied ? { currency_code: currency || curEn(), fx_rate: Number(fx) > 0 ? Number(fx) : 1, external_ref: extRef.trim() || null, project: project.trim() || null, cost_center: costCenter.trim() || null } : {}) });
  const glLines = (src: Draft[] = lines): GLLine[] => src.filter((l) => l.account_id && (toCents(l.debit) || toCents(l.credit))).map((l) => ({ account_id: Number(l.account_id), debit: toCents(l.debit) / 100, credit: toCents(l.credit) / 100, branch_id: l.branch_id === "" ? null : Number(l.branch_id), note: l.note || null, party_id: l.party_id ?? null }));
  const persist = async (status: "posted" | "draft", opt?: { andNew?: boolean; sendApproval?: boolean }) => {
    if (readOnly) { note(T("Read-only account: saving is not allowed.", "الحساب قراءة فقط: لا يُسمح بالحفظ.")); return; }
    setFormErr("");
    if (dups.length > 0 && !await confirmAsync(T(`This reference ("${extRef.trim()}") is already used in ${dups.map((d) => jvLabel(d.entry_year, d.entry_no)).join(", ")}. Save anyway?`, `المرجع «${extRef.trim()}» مسجَّل سابقًا في ${dups.map((d) => jvLabel(d.entry_year, d.entry_no)).join("، ")}. هل تحفظ رغم ذلك؟`))) return;
    if (amtDups.length > 0 && !await confirmAsync(T(`The same supplier already has an entry with the same amount within 15 days: ${amtDups.map((d) => jvLabel(d.entry_year, d.entry_no)).join(", ")}. Could this be a duplicate? Save anyway?`, `لنفس المورد قيد بنفس المبلغ خلال 15 يومًا: ${amtDups.map((d) => jvLabel(d.entry_year, d.entry_no)).join("، ")}. قد تكون فاتورة مكررة. هل تحفظ على أي حال؟`))) return;
    if (status === "posted" && (!balanced || blocking.length || !desc.trim())) { setFormErr(blockMsg || ISSUE.unbalanced); return; }
    if (status === "posted" && vatProbs.length > 0 && !await confirmAsync({ tone: "warn", title: T("Wrong VAT account?", "حساب الضريبة غير مناسب؟"), message: vatProbs.map(vatProbMsg).join("\n") + "\n\n" + T("Post anyway?", "هل تريد الترحيل رغم ذلك؟") })) return;
    // بوابة الفرع: ترحيل قيد بأسطر بلا فرع يُدخلها في «غير موزّع» ويُفسد تقرير الفروع
    let saveLines = lines;
    if (status === "posted" && eType !== "opening") {
      const miss = linesMissingBranch(lines, eBranch, multiBranch);
      if (miss.length) {
        const sug = suggestBranch(lines, accById, branches);
        if (sug) { saveLines = fillMissingBranch(lines, eBranch, multiBranch, sug.id); setLines(saveLines); note(T(`Branch "${sug.name}" was applied to ${miss.length} line(s) without a branch.`, `طُبّق فرع «${sug.name}» على ${miss.length} سطر بلا فرع.`)); }
        else if (!await confirmAsync({ tone: "warn", title: T("Lines without a branch", "أسطر بلا فرع"), message: T(`${miss.length} line(s) have no branch, so they will appear as "Unassigned" in the branch reports. Choose a branch for the entry or its lines — or save anyway at organization level.`, `${miss.length} سطر بلا فرع، وستظهر في «غير موزّع» بتقارير الفروع. اختر فرعًا للقيد أو لأسطره — أو احفظ على مستوى المنشأة رغم ذلك.`), confirmLabel: T("Save without branch", "حفظ بدون فرع") })) return;
      }
    }
    if (status === "draft" && (issues.some((x) => x.code === "bad_amount" || x.code === "both_sides" || x.code === "parent_account") || glLines().length < 1)) { setFormErr(blockMsg || T("Add at least one line to save a draft", "أضف سطرًا واحدًا على الأقل لحفظ المسودة")); return; }
    // تنبيه إرفاق الإيصال: سداد دفعة لمورد أو تحصيل دفعة من عميل بلا أي مرفق
    const rk = shouldRemindReceipt(lines, accById as unknown as Map<number, RcAccount>, pendingFiles.length + existingAtts.length + lines.reduce((n, l) => n + (l.files?.length || 0) + (l.atts?.length || 0), 0));
    if (rk && !await confirmAsync({ tone: "warn", title: T("Attach the receipt?", "إرفاق الإيصال؟"), message: rk === "supplier_payment" ? T("This entry pays a supplier but has no attachment. Attach the transfer/payment receipt before saving.", "هذا القيد سداد دفعة لمورد وليس فيه أي مرفق. أرفق إيصال التحويل/السداد قبل الحفظ.") : T("This entry collects a payment from a customer but has no attachment. Attach the receipt before saving.", "هذا القيد تحصيل دفعة من عميل وليس فيه أي مرفق. أرفق إيصال التحصيل قبل الحفظ."), confirmLabel: T("Save without receipt", "حفظ بدون إيصال"), cancelLabel: T("Go back and attach", "رجوع وإرفاق") })) return;
    if (status === "posted" && attachmentNeeded(settings, Math.round(sumD * 100), false) && pendingFiles.length + existingAtts.length + lines.reduce((n, l) => n + (l.files?.length || 0) + (l.atts?.length || 0), 0) === 0) { setFormErr(T(`Entries of ${settings?.attachment_required_over} or more need an attachment before posting.`, `القيود بمبلغ ${settings?.attachment_required_over} فأكثر تحتاج مرفقًا قبل الترحيل.`)); return; }
    setSaving(true); const r = await API.saveEntry(caps, org.id, editingId, buildHeader(status), glLines(saveLines), status, ar);
    if (!r.ok) { setSaving(false); setFormErr(T("Could not save the entry: ", "تعذّر حفظ القيد: ") + (r.error || "")); return; }
    const id = r.data!; if (opt?.sendApproval) { const a = await API.requestApproval(id, ar); if (!a.ok) setFormErr(a.error || ""); }
    if (id) {
      // مرفقات الأسطر: الترتيب = موضع السطر بين الأسطر المحفوظة فعلًا (الفارغة لا تُحفظ)
      let pos = 0;
      for (const l of lines) {
        if (!(l.account_id && (toCents(l.debit) || toCents(l.credit)))) continue; pos++;
        for (const f of l.files || []) { const up = await DB.uploadAttachment(org.id, id, f, pos); if (!up.ok) notify.error(T(`Could not upload "${f.name}": `, `تعذّر رفع «${f.name}»: `) + (up.error || "")); }
        for (const a of l.atts || []) if (a.line_no !== pos) await DB.setAttachmentLine(a.id, pos);
      }
    }
    if (id && pendingFiles.length) for (const f of pendingFiles) { const up = await DB.uploadAttachment(org.id, id, f); if (!up.ok) notify(T(`Could not upload "${f.name}": `, `تعذّر رفع «${f.name}»: `) + (up.error || "")); }
    setSaving(false);
    if (opt?.andNew) { const k = { d: date, t: eType, b: eBranch }; closeForm(); setShowForm(true); typeTouched.current = true; setDate(k.d); setEType(k.t); setEBranch(k.b); setSaveTick((x) => x + 1); } else closeForm();
    note(status === "posted" ? T("Entry posted", "تم ترحيل القيد") : opt?.sendApproval ? T("Draft saved and sent for approval", "حُفظت المسودة وأُرسلت للاعتماد") : T("Draft saved", "تم حفظ المسودة")); await reload();
  };
  const saveAsTemplate = async () => {
    if (!tplName?.trim()) { setTplMsg(T("Template name is required", "اسم القالب مطلوب")); return; }
    const used = lines.filter((l) => l.account_id); if (used.length < 2) { setTplMsg(T("Pick at least two accounts", "اختر حسابين على الأقل")); return; }
    const tl: API.TplLine[] = used.map((l) => { const side: "debit" | "credit" = toCents(l.credit) > 0 && toCents(l.debit) === 0 ? "credit" : "debit"; return { account_id: Number(l.account_id), side, amount: tplKeep ? (side === "debit" ? toCents(l.debit) : toCents(l.credit)) / 100 : null, note: l.note || null }; });
    const r = await API.saveTemplate({ organization_id: org.id, name: tplName.trim(), entry_type: eType, description: desc || null, lines: tl, keep_amounts: tplKeep, is_active: true });
    if (!r.ok) { setTplMsg(r.error || "error"); return; } setTplName(null); setTplMsg(""); note(T("Template saved", "تم حفظ القالب")); P.onTemplatesChanged();
  };
  const previewForm = () => { printEntryDoc({ jv: editingId != null ? editingNo : jvLabel(yearOf(date), nextNo), date, description: desc, typeLabel: typeLabel(eType), stateLabel: T("Preview", "معاينة"), branch: eBranch ? branchName(Number(eBranch)) : "", branchId: eBranch ? Number(eBranch) : null, draft: true, lines: lines.filter((l) => l.account_id).map((l) => { const a = accById.get(Number(l.account_id)); return { code: a?.code || "", name: (ar ? a?.name : a?.name_en || a?.name) || "", note: l.note, debit: toCents(l.debit) / 100, credit: toCents(l.credit) / 100 }; }) }, T, P.printInfo); };

  // ── إجراءات على القيود ──
  const run = async (fn: () => Promise<API.Res>, okMsg: string) => { setBusy(true); const r = await fn(); setBusy(false); if (!r.ok) { notify.error(r.error || "error"); return false; } note(okMsg); setDrawer(null); await reload(); return true; };
  const post = (id: number) => run(() => API.postEntry(caps, id, ar), T("Entry posted", "تم ترحيل القيد"));
  const del = async (id: number) => { if (readOnly) return; if (!await confirmAsync(T("Delete this draft?", "حذف هذه المسودة؟"))) return; await run(() => API.deleteDraft(caps, id, ar), T("Draft deleted", "تم حذف المسودة")); };
  const askReverse = (e: JEntry) => { if (shiftByEntry[e.id]) { setToast(T("This entry belongs to a POS shift and contains all its invoices — it cannot be reversed as one. Use a sales return for a specific invoice.", "هذا قيد وردية نقطة بيع ويضم كل فواتيرها — لا يُعكس دفعة واحدة. استخدم مرتجع مبيعات لفاتورة محددة.")); return; } setRevTarget(e); };
  const reverse = async (e: JEntry, reason: string, d: string) => { setRevTarget(null); if (readOnly) return; await run(() => API.reverseEntryX(caps, e.id, d, reason, ar), T("Reversal entry created", "تم إنشاء القيد العكسي")); };
  const accInfo = useCallback((id: number) => { const a = accById.get(id); let lv = 1, cur = a; const seen = new Set<number>(); while (cur?.parent_id && !seen.has(cur.id)) { seen.add(cur.id); cur = accById.get(cur.parent_id); lv++; } return { code: a?.code || "", name: (ar ? a?.name : a?.name_en || a?.name) || String(id), level: lv }; }, [accById, ar]);
  const printSaved = (e: JEntry) => { printEntryDoc({ jv: jvOf(e), date: e.date, description: e.description, typeLabel: typeLabel(e.entry_type || "general"), stateLabel: stateBadge(T)[stateOf(e)].label, branch: e.branch_id != null ? branchName(e.branch_id) : "", branchId: e.branch_id, notes: e.notes, draft: stateOf(e) !== "posted" && stateOf(e) !== "reversed", lines: (e.lines || []).map((l) => { const a = accInfo(l.account_id); return { code: a.code, name: a.name, note: l.note || "", debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 }; }) }, T, P.printInfo); };

  // رصيد الحساب (مخزّن مؤقتًا)
  const balCache = useRef(new Map<number, number>()); const [, bump] = useState(0);
  const ensureBal = useCallback((id: number) => { if (balCache.current.has(id)) return; balCache.current.set(id, NaN); DB.fetchAccountNet(org.id, id).then((v) => { balCache.current.set(id, v); bump((x) => x + 1); }).catch(() => undefined); }, [org.id]);
  const hint = (id: number | "") => { if (!id) return null; const a = accById.get(Number(id)); if (!a) return null; ensureBal(Number(id)); const b = balCache.current.get(Number(id)); const info = accInfo(Number(id));
    return (<div className="text-[10px] text-slate-400 mt-0.5 flex gap-2 flex-wrap" data-testid="acc-hint"><span>{T("Level", "المستوى")} {info.level}</span><span>{ar ? ({ asset: "أصول", liability: "خصوم", equity: "حقوق ملكية", revenue: "إيرادات", expense: "مصروفات" } as Record<string, string>)[a.type] : a.type}</span>{b != null && !Number.isNaN(b) && <span>{T("Balance", "الرصيد")}: <b className="font-mono [direction:ltr] inline-block">{fmtCents(Math.round(Math.abs(b) * 100))}</b> {b > 0 ? T("Dr", "مدين") : b < 0 ? T("Cr", "دائن") : ""}</span>}</div>); };

  // تنقل لوحة المفاتيح
  const focusId = (id: string) => window.setTimeout(() => (document.querySelector(`[data-nav="${id}"]`) as HTMLElement | null)?.focus(), 30);
  // الأسهم: ↑/↓ بين الأسطر في نفس العمود، ←/→ بين الأعمدة (حسب اتجاه الواجهة). Enter كما كان.
  const NAV_COLS = ["account", "note", "debit", "credit"] as const;
  const focusNow = (id: string) => (document.querySelector(`[data-nav="${id}"]`) as HTMLElement | null)?.focus();
  const onAmtKey = (i: number, field: "account" | "debit" | "credit" | "note") => (ev: React.KeyboardEvent) => {
    const tgt = ev.target as HTMLElement;
    if (tgt.dataset?.nav === undefined) return;            // أحداث قائمة اختيار الحساب نفسها لا تُعالَج هنا
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
      ev.preventDefault(); const ni = i + (ev.key === "ArrowDown" ? 1 : -1);
      if (ni >= 0 && ni < lines.length) focusNow(`${ni}-${field}`);
      return;
    }
    if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
      if (field === "note" && (tgt as HTMLInputElement).value) return;   // لا نسرق الأسهم من مؤشر النص
      const fwd = ar ? "ArrowLeft" : "ArrowRight"; const idx = NAV_COLS.indexOf(field); const ni = ev.key === fwd ? idx + 1 : idx - 1;
      if (ni < 0 || ni >= NAV_COLS.length) return;
      ev.preventDefault(); focusNow(`${i}-${NAV_COLS[ni]}`);
      return;
    }
    if (field === "account" || ev.key !== "Enter") return; ev.preventDefault();
    if (field === "debit") focusId(`${i}-credit`); else if (field === "credit") focusId(`${i}-note`);
    else if (i === lines.length - 1) { setLines((p) => [...p, newLine()]); focusId(`${i + 1}-debit`); } else focusId(`${i + 1}-debit`);
  };
  const Th = ({ k, label, center }: { k: "no" | "date" | "debit"; label: string; center?: boolean }) => (<th className={`px-3 py-2.5 font-bold cursor-pointer select-none hover:text-slate-300 ${center ? "text-center" : "text-start"}`} onClick={() => toggleSort(k)} aria-sort={sortKey === k ? (sortDir === "asc" ? "ascending" : "descending") : "none"}><span className="inline-flex items-center gap-1">{label}<ArrowUpDown size={11} className={sortKey === k ? "text-blue-400" : "text-slate-600"} /></span></th>);
  const sel = (v: string, on: (v: string) => void, opts: [string, string][], testId?: string) => <select value={v} onChange={(e) => on(e.target.value)} className={INPUT} data-testid={testId}>{opts.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>;

  return (
    <div dir={dir} data-testid="journal-tab">
      {taxPop && (
        <div ref={taxPopRef} role="dialog" aria-label={T("Choose tax", "اختيار الضريبة")} data-testid="je-tax-pop" dir={dir} onKeyDown={taxKey}
          style={{ position: "fixed", top: taxPop.top, left: taxPop.left, width: 300, zIndex: 80 }} className="bg-slate-900 border border-blue-500/40 rounded-xl shadow-2xl p-2.5 flex flex-col gap-2">
          <div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-2.5 text-slate-500" aria-hidden="true" />
            <input autoFocus value={taxPop.q} onChange={(e) => setTaxPop({ ...taxPop, q: e.target.value, hi: 0 })} placeholder={T("Search tax…", "ابحث عن ضريبة…")} aria-label={T("Search tax", "بحث عن ضريبة")} data-testid="je-tax-q"
              className="w-full ps-8 pe-2 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm placeholder:text-slate-500 outline-none focus:border-blue-500" /></div>
          <div role="listbox" className="flex flex-col gap-0.5 max-h-[230px] overflow-y-auto">
            {taxShown.length === 0 ? <div className="px-2 py-3 text-xs text-slate-400 text-center">{T("No taxes match", "لا توجد ضرائب مطابقة")}</div> :
              taxShown.map((o, k) => (
                <button key={String(o.value)} type="button" role="option" aria-selected={k === taxPop.hi} data-testid={`je-tax-opt-${String(o.value)}`} onMouseEnter={() => setTaxPop({ ...taxPop, hi: k })}
                  onClick={() => { const i = taxPop.i; setTaxPop(null); applyTax(i, o.value); }}
                  className={`text-start px-2.5 py-2 rounded-lg border ${k === taxPop.hi ? "bg-blue-500/15 border-blue-500/40" : "border-transparent hover:bg-slate-800"}`}>
                  <div className="text-sm font-bold text-white">{o.label}</div><div className="text-[11px] text-slate-400">{o.hint}</div></button>))}
          </div>
          <div className="border-t border-slate-800 pt-1.5 text-[11px] text-slate-400 flex justify-between"><span>↑↓ {T("navigate", "تنقل")}</span><span>Enter {T("apply", "تطبيق")}</span><span>Esc {T("close", "إغلاق")}</span></div>
        </div>)}
      {newAcc != null && <NewAccountDialog orgId={org.id} accounts={Array.from(accById.values())} ar={ar} onClose={() => setNewAcc(null)} onSaved={async (code) => { setPendingCode({ i: newAcc, code }); await P.onAccountsChanged?.(); }} />}
      {showTaxes && <TaxesManager orgId={org.id} postable={postable} defaultRate={defaultRate} onClose={() => setShowTaxes(false)} onChanged={() => void loadTaxes()} />}
      {toast && <div className="fixed bottom-4 start-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-xl bg-emerald-600 text-[#fff] text-xs font-bold shadow-xl" role="status" data-testid="toast">{toast}</div>}
      {/* الفلاتر */}
      <div className={`${CARD} p-3 mb-3`} data-testid="filters">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 items-end">
          <div><label className={LABEL}>{T("From", "من")}</label><DatePicker value={from} onChange={(e) => period.setFrom(e.target.value)} className={DATE} data-testid="f-from" /></div>
          <div><label className={LABEL}>{T("To", "إلى")}</label><DatePicker value={to} onChange={(e) => period.setTo(e.target.value)} className={DATE} data-testid="f-to" /></div>
          {multiBranch && <div><label className={LABEL}>{T("Branch", "الفرع")}</label>{sel(fBranch, period.setBranch, [["", T("All branches", "كل الفروع")], ...branches.map((b): [string, string] => [String(b.id), b.name])], "f-branch")}</div>}
          <div><label className={LABEL}>{T("Type", "النوع")}</label>{sel(flt.type, (v) => setFlt({ ...flt, type: v }), [["", T("All types", "كل الأنواع")], ...filterTypeOpts.map((o): [string, string] => [o.value, o.label])], "f-type")}</div>
          <div><label className={LABEL}>{T("Status", "الحالة")}</label>{sel(flt.status, (v) => setFlt({ ...flt, status: v as StatusFilter }), [["", T("All", "الكل")], ["draft", T("Draft", "مسودة")], ["pending", T("Awaiting approval", "بانتظار الاعتماد")], ["approved", T("Approved", "معتمد")], ["unposted", T("All unposted", "كل غير المرحّل")], ["posted", T("Posted", "مرحّل")], ["postedall", T("Posted incl. reversed", "مرحّل شامل المعكوس")], ["reversed", T("Reversed", "معكوس")]], "f-status")}</div>
          <div><label className={LABEL}>{T("Account", "الحساب")}</label>{sel(flt.account, (v) => setFlt({ ...flt, account: v }), [["", T("All accounts", "كل الحسابات")], ...postable.map((a): [string, string] => [String(a.id), `${a.code} — ${ar ? a.name : a.name_en || a.name}`])], "f-account")}</div>
          <div><label className={LABEL}>{T("Account name / no.", "اسم/رقم الحساب")}</label><input value={flt.accountText} onChange={(e) => setFlt({ ...flt, accountText: e.target.value })} className={INPUT} placeholder={T("part of name or code", "جزء من الاسم أو الرقم")} data-testid="f-acctext" /></div>
          {creators.length > 0 && <div><label className={LABEL}>{T("User", "المستخدم")}</label>{sel(flt.user, (v) => setFlt({ ...flt, user: v }), [["", T("All users", "كل المستخدمين")], ...creators.map((u): [string, string] => [u, userName(u)])], "f-user")}</div>}
          <div><label className={LABEL}>{T("Amount from", "المبلغ من")}</label><input inputMode="decimal" value={amtFrom} onChange={(e) => setAmtFrom(normalizeDigits(e.target.value))} className={INPUT + " [direction:ltr] text-center"} data-testid="f-amt-from" /></div>
          <div><label className={LABEL}>{T("Amount to", "المبلغ إلى")}</label><input inputMode="decimal" value={amtTo} onChange={(e) => setAmtTo(normalizeDigits(e.target.value))} className={INPUT + " [direction:ltr] text-center"} data-testid="f-amt-to" /></div>
          <div className="col-span-2"><label className={LABEL}>{T("Search (number / description / line description / account / note / reference)", "بحث (رقم / بيان / بيان السطر / اسم الحساب / ملاحظة / مرجع)")}</label><div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-400" /><input value={flt.text} onChange={(e) => setFlt({ ...flt, text: e.target.value })} className={INPUT + " ps-9"} data-testid="f-text" /></div></div>
          <button onClick={() => { setFlt({ text: "", type: "", status: "", account: "", user: "", amountFromC: null, amountToC: null, accountText: "" }); setAmtFrom(""); setAmtTo(""); }} className={PBTN} data-testid="f-clear"><X size={13} /> {T("Clear filters", "مسح الفلاتر")}</button>
          {!readOnly && <button type="button" onClick={() => setShowImport(true)} className={PBTN} data-testid="je-import-open"><Upload size={14} /> {T("Import from Excel", "استيراد من Excel")}</button>}
          {!readOnly && <button onClick={openNew} className={PBTN_BLUE} data-testid="btn-new"><Plus size={14} /> {T("New entry", "قيد جديد")}</button>}
        </div>
      </div>

      {/* نموذج الإدخال */}
      {showForm && (
        <div ref={formRef} className={`${CARD} p-4 mb-3`} data-testid="je-form" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canPost && !needApproval) { e.preventDefault(); void persist("posted"); } }}>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20"><FileCheck2 size={18} className="text-blue-400" /><div><div className="text-[10px] text-blue-400/70 font-bold leading-none mb-1">{T("Entry no.", "رقم القيد")}</div><div className="font-mono font-black text-blue-400 text-sm [direction:ltr] leading-none" data-testid="je-no">{editingId != null ? editingNo : jvLabel(yearOf(date), nextNo)}</div></div></div>
            <span className="text-sm font-bold text-white">{editingId != null ? T("Edit journal entry", "تعديل قيد يومية") : T("New journal entry", "إدخال قيد يومية جديد")}</span>
            <span className={`text-[11px] px-2.5 py-1 rounded-full font-bold ${FS[formState].c}`} data-testid="je-formstate">{FS[formState].l}</span>
            {caps.templates && tpls.length > 0 && <select aria-label={T("Use a template", "استخدام قالب")} data-testid="je-tpl-select" className={INPUT + " !w-auto !py-1.5 !text-xs"} value="" onChange={(e) => { const t = tpls.find((x) => String(x.id) === e.target.value); if (t) applyTemplate(t); }}><option value="">{T("Use a template…", "اختر قالبًا…")}</option>{tpls.filter((t) => t.is_active).map((t) => <option key={t.id} value={t.id}>{ar || !t.name_en ? t.name : t.name_en}</option>)}</select>}
            <button onClick={closeForm} aria-label={T("Close", "إغلاق")} className="ms-auto w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-white flex items-center justify-center"><X size={15} /></button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <div><label className={LABEL}>{T("Entry date", "تاريخ القيد")} *</label><DatePicker value={date} onChange={(e) => setDate(e.target.value)} className={DATE} data-testid="je-date" />
              <div className="flex gap-1 mt-1"><button type="button" data-testid="d-today" onClick={() => setDate(today())} className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white">{T("Today", "اليوم")}</button><button type="button" data-testid="d-yest" onClick={() => setDate(shiftDate(today(), -1))} className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white">{T("Yesterday", "أمس")}</button></div>
              {settings?.lock_through && date <= settings.lock_through && <div className="text-[10px] text-red-400 mt-1" data-testid="je-locked">{T("This period is closed", "هذه الفترة مغلقة")}</div>}</div>
            <div><label className={LABEL}>{T("Entry type", "نوع القيد")} *</label><select value={eType} onChange={(e) => { typeTouched.current = true; setTypeAuto(false); setEType(e.target.value); }} className={INPUT} data-testid="je-type">{typeOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>{typeAuto && eType !== "general" && <div className="mt-1 flex items-center gap-2 text-[11px] text-blue-300" data-testid="je-type-auto"><span>{T("Chosen automatically from the accounts", "اختير تلقائيًا من الحسابات")}</span>
                <button type="button" onClick={() => { typeTouched.current = true; setTypeAuto(false); setEType("general"); }} className="underline hover:text-white" data-testid="je-type-undo">{T("Undo", "تراجع")}</button></div>}</div>
            {multiBranch && <div><label className={LABEL}>{T("Branch / default cost center", "الفرع / مركز التكلفة الافتراضي")}</label><SearchSelect<string> value={eBranch} onChange={(v) => changeBranch(String(v))} className={`${INPUT} flex items-center justify-between gap-2 text-start`} testId="je-branch" emptyLabel={T("— None", "— بدون")} options={branches.map((b) => ({ value: String(b.id), label: b.name }))} /></div>}
            <div className={multiBranch ? "" : "lg:col-span-2"}><label className={LABEL}>{T("Main description", "البيان الرئيسي")} *</label><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={T("Describe the entry", "وصف القيد")} className={INPUT} data-testid="je-desc" /></div>
            {caps.applied && <>
              <div><label className={LABEL}>{T("Currency", "العملة")}</label><select value={currency} onChange={(e) => { setCurrency(e.target.value); if (e.target.value === curEn()) setFx("1"); }} className={INPUT} data-testid="je-cur"><option value={curEn()}>{curEn()} — {T("company currency", "عملة الشركة")}</option>{Array.from(new Set(["USD", "EUR", "SAR", "AED", "EGP", defCur])).filter((c) => c !== curEn()).map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              {currency !== curEn() && <div><label className={LABEL}>{T(`Exchange rate to ${curEn()}`, `سعر الصرف إلى ${curAr()}`)}</label><input inputMode="decimal" value={fx} onChange={(e) => setFx(normalizeDigits(e.target.value))} className={INPUT + " [direction:ltr] text-center"} data-testid="je-fx" /></div>}
              <div><label className={LABEL}>{T("External reference", "المرجع الخارجي")}</label><input value={extRef} onChange={(e) => setExtRef(e.target.value)} placeholder={T("Invoice / document no.", "رقم فاتورة أو مستند")} className={INPUT} data-testid="je-ref" />{dups.length > 0 && <div className="mt-1 text-[11px] text-amber-300" role="alert" data-testid="je-dup">{lines.some((l) => l.party_id != null) || lines.some((l) => { const a = l.account_id === "" ? undefined : accById.get(Number(l.account_id)); return !!a && roleOf(a) === "supplier"; }) ? T("Warning: this reference is already used for the same supplier in", "تنبيه: هذا المرجع مسجَّل سابقًا لنفس المورد في") : T("Warning: this reference is already used in", "تنبيه: هذا المرجع مسجَّل سابقًا في")} {dups.map((d) => `${jvLabel(d.entry_year, d.entry_no)} (${d.date})`).join("، ")}</div>}{amtDups.length > 0 && <div className="mt-1 text-[11px] text-amber-300" role="alert" data-testid="je-amt-dup">{T("Same supplier and same amount within 15 days already in", "نفس المورد ونفس المبلغ خلال 15 يومًا مسجَّلان في")} {amtDups.map((d) => `${jvLabel(d.entry_year, d.entry_no)} (${d.date})`).join(" · ")}</div>}</div>
              <div><label className={LABEL}>{T("Project", "المشروع")}</label><input value={project} onChange={(e) => setProject(e.target.value)} list="je-projects" className={INPUT} data-testid="je-project" /><datalist id="je-projects">{tagVals.projects.map((v) => <option key={v} value={v} />)}</datalist>
                {similarTag(project, tagVals.projects) && <button type="button" onClick={() => setProject(similarTag(project, tagVals.projects) ?? project)} className="mt-1 text-[11px] text-amber-300 underline" data-testid="je-project-sim">{T("Use the existing spelling: ", "استخدم الكتابة الموجودة: ")}{similarTag(project, tagVals.projects)}</button>}</div>
              <div><label className={LABEL}>{T("Cost center", "مركز التكلفة")}</label><input value={costCenter} onChange={(e) => setCostCenter(e.target.value)} list="je-costcenters" className={INPUT} data-testid="je-cc" /><datalist id="je-costcenters">{tagVals.costCenters.map((v) => <option key={v} value={v} />)}</datalist>
                {similarTag(costCenter, tagVals.costCenters) && <button type="button" onClick={() => setCostCenter(similarTag(costCenter, tagVals.costCenters) ?? costCenter)} className="mt-1 text-[11px] text-amber-300 underline" data-testid="je-cc-sim">{T("Use the existing spelling: ", "استخدم الكتابة الموجودة: ")}{similarTag(costCenter, tagVals.costCenters)}</button>}</div></>}
          </div>

          {scan && <DocScanQueue files={scan.files} onDone={(out) => { const a = scan.apply; setScan(null); if (out.length) a(out); }} />}
          {showRead && <InvoiceReadDialog orgId={org.id} postable={postable} parties={parties} resolvePartyAccount={ui.resolvePartyAccount} onClose={() => setShowRead(false)} onApply={(r) => { if (r.date) setDate(r.date); setDesc(r.description); setExtRef(r.extRef); setEType(r.etype ?? "purchases"); setLines(r.lines.map((l) => ({ ...emptyLine(), ...l })) as Draft[]); setPendingFiles((f) => [...f, r.file]); }} />}
          {noBranchIdx.length > 0 && eType !== "opening" && <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-100" role="alert" data-testid="je-nobranch">{T(`${noBranchIdx.length} line(s) have no branch (${noBranchIdx.map((i) => i + 1).join(", ")}). Pick the entry branch above or a branch per line; otherwise they appear as "Unassigned" in branch reports.`, `${noBranchIdx.length} سطر بلا فرع (${noBranchIdx.map((i) => i + 1).join("، ")}). اختر فرع القيد من الأعلى أو فرعًا لكل سطر، وإلا ظهرت في «غير موزّع» بتقارير الفروع.`)}</div>}
          {(sugBranch || sugType) && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-100" data-testid="je-suggest">
              <span className="font-bold">{T("Suggestions from the chosen accounts:", "اقتراحات من الحسابات المختارة:")}</span>
              {sugBranch && <span className="inline-flex items-center gap-1.5">{T("Branch", "الفرع")}: <b>{sugBranch.name}</b>
                <button type="button" data-testid="je-sug-branch" onClick={() => changeBranch(String(sugBranch.id))} className="px-2 py-0.5 rounded-md bg-blue-600 text-white font-bold hover:bg-blue-500">{T("Apply", "تطبيق")}</button>
                <button type="button" onClick={() => setSugOff((x) => [...x, "branch"])} aria-label={T("Dismiss", "تجاهل")} className="px-1.5 text-blue-200 hover:text-white">×</button></span>}
              {sugType && <span className="inline-flex items-center gap-1.5">{T("Entry type", "نوع القيد")}: <b>{typeLabel(sugType)}</b>
                <button type="button" data-testid="je-sug-type" onClick={() => setEType(sugType)} className="px-2 py-0.5 rounded-md bg-blue-600 text-white font-bold hover:bg-blue-500">{T("Apply", "تطبيق")}</button>
                <button type="button" onClick={() => setSugOff((x) => [...x, "type"])} aria-label={T("Dismiss", "تجاهل")} className="px-1.5 text-blue-200 hover:text-white">×</button></span>}
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full border-collapse" style={{ minWidth: multiBranch ? 1030 : 870 }}>
              <thead><tr className="bg-slate-950">{["#", T("Account", "الحساب"), T("Tax", "ضريبة"), T("Line description / party", "البيان التفصيلي / الطرف"), ...(multiBranch ? [T("Cost center", "مركز التكلفة")] : []), T("Debit", "مدين"), T("Credit", "دائن"), T("Actions", "إجراءات")].map((h, i) => <th key={i} className={`text-start text-[10px] font-bold px-2 py-2.5 ${i === 2 ? "text-center text-blue-300 bg-blue-500/10 w-[52px]" : "text-slate-400"}`}>{h}</th>)}</tr></thead>
              <tbody>
                {lines.map((l, i) => { const iss = lineIssue(i); const sideBad = iss?.code === "both_sides" || iss?.code === "bad_amount"; const others = jTotals((lines as JLine[]).filter((_, k) => k !== i)); const canBal = Math.abs(others.debit - others.credit) >= 0.005;
                  return (
                    <tr key={i} data-testid={`je-row-${i}`} onDragOver={(e) => { if (dragFrom != null) { e.preventDefault(); if (dragOver !== i) setDragOver(i); } }} onDrop={(e) => { e.preventDefault(); if (dragFrom != null) setLines((p) => moveLineTo(p, dragFrom, i)); endDrag(); }} className={`border-t align-top ${dragFrom != null && dragOver === i && dragFrom !== i ? "border-t-2 border-blue-400" : "border-slate-800"} ${dragFrom === i ? "opacity-40" : ""} ${iss ? "bg-red-500/5" : ""}`}>
                      <td className="px-2 py-2 text-center text-[11px] text-slate-400 font-mono"><span draggable data-testid={`je-drag-${i}`} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); const tr = (e.currentTarget as HTMLElement).closest("tr"); if (tr) e.dataTransfer.setDragImage(tr, 20, 20); setDragFrom(i); }} onDragEnd={endDrag} title={T("Drag to reorder", "اسحب لإعادة الترتيب")} aria-label={T("Drag to reorder", "اسحب لإعادة الترتيب")} className="inline-flex cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-200"><GripVertical size={14} /></span><div>{i + 1}</div></td>
                      <td className="px-2 py-1.5" style={{ minWidth: 250 }}><div onKeyDown={onAmtKey(i, "account")} className={iss && (iss.code === "no_account" || iss.code === "parent_account") ? "rounded-xl ring-1 ring-red-500/60" : ""}><ui.AccountPicker navId={`${i}-account`} value={l.account_id} onChange={(v) => pickAccount(i, { account_id: v })} options={postable} size="sm" onCreate={P.onAccountsChanged ? () => setNewAcc(i) : undefined} placeholder={T("— Select account", "— اختر حساب")} /></div>{hint(l.account_id)}{iss && <div className="text-[10px] text-red-400 mt-0.5" data-testid="je-row-issue">{ISSUE[iss.code]}</div>}</td>
                      <td className="px-1 py-1.5 text-center align-top" data-testid={`je-tax-cell-${i}`}>{(() => { const why = taxBlockedWhy(i); return (
                        <button type="button" data-testid={`je-tax-${i}`} disabled={!!why} aria-disabled={!!why} aria-haspopup="listbox" aria-expanded={taxPop?.i === i} onClick={(e) => openTaxPop(i, e.currentTarget)}
                          title={why || T("Add tax line", "إضافة ضريبة للسطر")} aria-label={why || T("Add tax line", "إضافة ضريبة للسطر")}
                          className={`w-[34px] h-[34px] rounded-[9px] inline-flex items-center justify-center border transition-colors ${why ? "border-dashed border-slate-600 text-slate-500 cursor-not-allowed" : taxPop?.i === i ? "border-blue-400 bg-blue-500/20 text-blue-300" : "border-transparent bg-blue-500/10 text-blue-400 hover:bg-blue-500/20"}`}><Percent size={15} aria-hidden="true" /></button>); })()}</td>
                      <td className="px-2 py-1.5"><div className="flex items-center gap-1"><ui.PartyPicker parties={parties} compact onPick={(p) => { const acc = ui.resolvePartyAccount(p, parties); if (!acc) { notify(T("This party has no receivable/payable account. Set it in Customers & Suppliers first.", "هذا الطرف غير مرتبط بحساب ذمة (ولا مركزه). حدّد حساب الذمة في «العملاء والموردين» أولًا.")); return; } pickAccount(i, { account_id: acc, note: p.name, party_id: p.id }); }} /><input data-nav={`${i}-note`} value={l.note} onChange={(e) => setLine(i, { note: e.target.value })} onKeyDown={onAmtKey(i, "note")} placeholder={T("Line description", "بيان السطر")} aria-label={T("Line description", "بيان السطر")} className="w-full min-w-[140px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs outline-none focus:border-blue-500" />
                        <button type="button" data-testid={`je-line-attach-${i}`} onClick={() => { lineAttFor.current = i; lineAttRef.current?.click(); }} title={T("Attach a document to this line", "إرفاق مستند بهذا السطر")} aria-label={T("Attach a document to this line", "إرفاق مستند بهذا السطر")} className={`relative shrink-0 w-8 h-8 rounded-lg border flex items-center justify-center ${(l.files?.length || l.atts?.length) ? "bg-blue-500/15 border-blue-500/40 text-blue-300" : "bg-slate-800 border-slate-700 text-slate-300 hover:text-white"}`}><Paperclip size={13} />{((l.files?.length || 0) + (l.atts?.length || 0)) > 0 && <span className="absolute -top-1.5 -end-1.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center">{(l.files?.length || 0) + (l.atts?.length || 0)}</span>}</button></div>
                      {((l.files?.length || 0) + (l.atts?.length || 0)) > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1" data-testid={`je-line-files-${i}`}>
                          {(l.atts || []).map((a) => (<span key={a.id} className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] text-slate-200"><button type="button" onClick={() => openAtt(a)} className="max-w-[160px] truncate hover:text-blue-400" title={a.file_name}>{a.file_name}</button><button type="button" onClick={() => delExisting(a)} aria-label={T("Delete attachment", "حذف المرفق")} className="text-red-400"><X size={11} /></button></span>))}
                          {(l.files || []).map((f, fi) => (<span key={fi} className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-500/10 border border-blue-500/20 text-[11px] text-blue-200" data-testid="je-line-pending"><span className="max-w-[160px] truncate" title={f.name}>{f.name}</span><button type="button" onClick={() => setLines((p) => p.map((x, k) => (k === i ? { ...x, files: (x.files || []).filter((_, z) => z !== fi) } : x)))} aria-label={T("Remove", "إزالة")} className="text-slate-400 hover:text-white"><X size={11} /></button></span>))}
                        </div>)}</td>
                      {multiBranch && <td className="px-2 py-1.5"><SearchSelect<number> value={l.branch_id} onChange={(v) => setLine(i, { branch_id: v === "" ? "" : Number(v) })} className={"w-full min-w-[120px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs flex items-center justify-between gap-2 text-start"} ariaLabel={T("Cost center", "مركز التكلفة")} emptyLabel={T("Default", "افتراضي")} options={branches.map((b) => ({ value: b.id, label: b.name }))} /></td>}
                      <td className="px-2 py-1.5"><input data-nav={`${i}-debit`} data-testid="je-debit" inputMode="decimal" value={l.debit} onChange={(e) => { const v = normalizeDigits(e.target.value); setAmount(i, { debit: v, credit: v ? "" : l.credit }); }} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === "Tab") commitAmt(i, "debit", (ev.target as HTMLInputElement).value); onAmtKey(i, "debit")(ev); }} onBlur={(ev) => commitAmt(i, "debit", ev.currentTarget.value)} title={T("You can type a formula, e.g. =10+60", "يمكنك كتابة معادلة مثل =10+60")} placeholder="0.00" aria-label={`${T("Debit", "مدين")} ${i + 1}`} className={`${AMT} ${sideBad ? "border-red-500" : "border-slate-700"}`} /></td>
                      <td className="px-2 py-1.5"><input data-nav={`${i}-credit`} data-testid="je-credit" inputMode="decimal" value={l.credit} onChange={(e) => { const v = normalizeDigits(e.target.value); setAmount(i, { credit: v, debit: v ? "" : l.debit }); }} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === "Tab") commitAmt(i, "credit", (ev.target as HTMLInputElement).value); onAmtKey(i, "credit")(ev); }} onBlur={(ev) => commitAmt(i, "credit", ev.currentTarget.value)} title={T("You can type a formula, e.g. =10+60", "يمكنك كتابة معادلة مثل =10+60")} placeholder="0.00" aria-label={`${T("Credit", "دائن")} ${i + 1}`} className={`${AMT} ${sideBad ? "border-red-500" : "border-slate-700"}`} /></td>
                      <td className="px-2 py-1.5"><div className="flex items-center justify-center gap-1">
                        <button type="button" data-testid={`je-up-${i}`} disabled={i === 0} onClick={() => setLines((p) => moveLine(p as JLine[], i, -1) as Draft[])} aria-label={T("Move up", "تحريك لأعلى")} className="w-7 h-7 rounded-lg bg-slate-700/40 text-slate-300 flex items-center justify-center hover:bg-slate-700 disabled:opacity-30"><ArrowUp size={13} /></button>
                        <button type="button" data-testid={`je-down-${i}`} disabled={i === lines.length - 1} onClick={() => setLines((p) => moveLine(p as JLine[], i, 1) as Draft[])} aria-label={T("Move down", "تحريك لأسفل")} className="w-7 h-7 rounded-lg bg-slate-700/40 text-slate-300 flex items-center justify-center hover:bg-slate-700 disabled:opacity-30"><ArrowDown size={13} /></button>
                        <button type="button" data-testid={`je-bal-${i}`} disabled={!canBal} onClick={() => { const pt = balancePatch(lines as JLine[], i); if (pt) setLines((p) => p.map((x, k) => (k === i ? { ...x, ...pt, auto: true } : { ...x, auto: false }))); }} title={T("Balance: put the difference on this line", "موازنة: ضع الفرق في هذا السطر")} aria-label={T("Balance", "موازنة")} className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center hover:bg-emerald-500/20 disabled:opacity-30"><Scale size={13} /></button>
                        <button type="button" data-testid={`je-dup-${i}`} onClick={() => setLines((p) => duplicateLine(p as JLine[], i) as Draft[])} title={T("Copy line (same account, no amount)", "نسخ السطر (نفس الحساب بدون مبلغ)")} aria-label={T("Copy line", "نسخ السطر")} className="w-7 h-7 rounded-lg bg-slate-700/40 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Copy size={13} /></button>
                        <button type="button" data-testid={`je-del-${i}`} onClick={() => setLines((p) => (p.length > 2 ? p.filter((_, k) => k !== i) : p))} title={T("Delete line", "حذف السطر")} aria-label={T("Delete line", "حذف السطر")} className="w-7 h-7 rounded-lg bg-red-500/10 text-red-400 flex items-center justify-center hover:bg-red-500/20"><X size={13} /></button></div>
</td>
                    </tr>); })}
              </tbody>
            </table>
          </div>

          <div className="mt-3"><label className={LABEL}>{T("General notes (optional)", "ملاحظات عامة (اختياري)")}</label><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder={T("Additional notes on the entry…", "ملاحظات إضافية على القيد…")} className={INPUT + " resize-y"} /></div>

          <div className="mt-3">
            <label className={LABEL}>{T("Attachments (PDF or image, up to 10 MB)", "المرفقات (PDF أو صورة، حتى 10 ميجابايت)")}</label>
            <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => attRef.current?.click()} className={PBTN} data-testid="je-attach"><Paperclip size={14} /> {T("Add attachment", "إضافة مرفق")}</button><ActionMenu className="px-3 py-2" testId="je-tools" groups={[{ id: "t", title: T("Entry tools", "أدوات القيد"), items: [
                { id: "taxes", label: T("Taxes setup", "إعداد الضرائب"), icon: <Percent size={15} />, onSelect: () => setShowTaxes(true) },
                { id: "read", label: T("Read supplier invoice", "قراءة فاتورة مورد"), icon: <FileText size={15} />, onSelect: () => setShowRead(true) },
              ] }]} />
              <input ref={lineAttRef} type="file" accept="image/*,application/pdf" multiple className="hidden" data-testid="je-line-file" onChange={(e) => { addLineFiles(e.target.files); e.target.value = ""; }} />
              <input ref={attRef} type="file" accept="image/*,application/pdf" multiple className="hidden" data-testid="je-file" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} /></div>
            {(existingAtts.length > 0 || pendingFiles.length > 0) && (
              <div className="mt-2 flex flex-wrap gap-2">
                {existingAtts.map((a) => (<div key={a.id} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs"><FileText size={13} className="text-blue-400 shrink-0" /><button type="button" onClick={() => openAtt(a)} className="text-slate-200 hover:text-blue-400 max-w-[170px] truncate inline-flex items-center gap-1">{a.file_name}<ExternalLink size={11} className="opacity-60" /></button><span className="text-[10px] text-slate-400">{kb((a as unknown as { size_bytes?: number }).size_bytes)} {a.mime_type ? "· " + a.mime_type.split("/")[1] : ""}</span><button type="button" onClick={() => delExisting(a)} aria-label={T("Delete attachment", "حذف المرفق")} className="text-red-400 hover:text-red-400 shrink-0"><X size={13} /></button></div>))}
                {pendingFiles.map((f, i) => (<div key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-xs" data-testid="je-pending-file"><Paperclip size={13} className="text-blue-400 shrink-0" /><span className="text-blue-200 max-w-[170px] truncate">{f.name}</span><span className="text-[10px] text-slate-400">{kb(f.size)} · {f.type.split("/")[1]}</span><span className="text-[9px] px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400 shrink-0">{T("will upload", "سيُرفع")}</span><button type="button" onClick={() => setPendingFiles((p) => p.filter((_, k) => k !== i))} aria-label={T("Remove", "إزالة")} className="text-red-400 hover:text-red-400 shrink-0"><X size={13} /></button></div>))}
              </div>)}
          </div>

          {caps.templates && tplName !== null && (
            <div className="mt-3 rounded-xl border border-purple-500/30 bg-purple-500/5 p-3 space-y-2" data-testid="je-tpl-box">
              <div className="flex flex-wrap gap-2 items-end"><div className="flex-1 min-w-[180px]"><label className={LABEL}>{T("Template name", "اسم القالب")}</label><input value={tplName} onChange={(e) => setTplName(e.target.value)} className={INPUT} data-testid="je-tpl-name" /></div>
                <label className="flex items-center gap-2 text-xs text-slate-300 pb-2"><input type="checkbox" checked={tplKeep} onChange={(e) => setTplKeep(e.target.checked)} className="accent-purple-500" /> {T("Keep amounts", "تثبيت المبالغ")}</label>
                <button type="button" className={PBTN_BLUE} onClick={saveAsTemplate} data-testid="je-tpl-save"><Save size={13} /> {T("Save", "حفظ")}</button><button type="button" className={PBTN} onClick={() => setTplName(null)}>{T("Cancel", "إلغاء")}</button></div>
              {tplMsg && <div className="text-xs text-red-400">{tplMsg}</div>}</div>)}

          {vatProbs.length > 0 && (
            <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-1.5" role="alert" data-testid="je-vat-acct-warn">
              <div className="text-xs font-black text-amber-300">⚠ {T("Check the VAT account", "تنبيه: حساب الضريبة")}</div>
              {vatProbs.map((pr) => (
                <div key={`${pr.code}-${pr.line}`} className="flex flex-wrap items-center gap-2 text-xs text-amber-100">
                  <span className="flex-1 min-w-[16rem]">{vatProbMsg(pr)}</span>
                  {pr.suggestId != null && <button type="button" onClick={() => setLines((p) => p.map((l, i) => (i === pr.line - 1 ? { ...l, account_id: pr.suggestId as number } : l)))} className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400" data-testid={`je-vat-fix-${pr.line}`}>{T("Use the correct account", "استبدل بالحساب الصحيح")}</button>}
                </div>))}
            </div>)}

          {/* شريط الإجماليات والحفظ */}
          <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 px-4 py-3 rounded-b-2xl border-t border-slate-800 bg-slate-900/95 backdrop-blur z-10" data-testid="je-bar">
            <div className="flex items-center gap-3 flex-wrap">
              <button type="button" onClick={() => setLines((p) => [...p, newLine()])} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600/10 border border-dashed border-blue-500 text-blue-400 font-bold text-xs hover:bg-blue-600/20" data-testid="je-addline"><Plus size={13} /> {T("Line", "سطر")}</button>
              <div className="flex items-center gap-4 text-xs" data-testid="je-totals">
                <span className="text-slate-400">{T("Debit", "مدين")} <b className="font-mono text-emerald-400 [direction:ltr] inline-block" data-testid="je-sum-d">{fmtCents(Math.round(sumD * 100))}</b></span>
                <span className="text-slate-400">{T("Credit", "دائن")} <b className="font-mono text-amber-400 [direction:ltr] inline-block" data-testid="je-sum-c">{fmtCents(Math.round(sumC * 100))}</b></span>
                <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer" title={T("When you pick an account on an empty line, fill the remaining difference on the opposite side. Editing a net amount that has a tax line updates the tax and the balancing line.", "عند اختيار حساب في سطر فارغ، يُوضع الفرق المتبقي في الجهة المقابلة. وتعديل صافي سطر له سطر ضريبة يحدّث الضريبة وسطر الموازنة تلقائيًا.")}><input type="checkbox" data-testid="je-autofill" checked={autoFill} onChange={(e) => toggleAutoFill(e.target.checked)} />{T("Auto-fill difference & tax", "ملء الفرق والضريبة تلقائيًا")}</label>
                <span className="text-slate-400">{T("Difference", "الفرق")} <b className={`font-mono [direction:ltr] inline-block ${balanced ? "text-emerald-400" : "text-amber-400"}`} data-testid="je-diff">{fmtCents(Math.abs(Math.round((sumD - sumC) * 100)))}</b></span>
                <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full font-bold ${balanced ? "bg-emerald-500/15 text-emerald-400" : "bg-amber-500/15 text-amber-400"}`} data-testid="je-state">{balanced ? <><CheckCircle2 size={12} /> {T("Balanced", "متوازن")}</> : <><AlertTriangle size={12} /> {T("Not balanced", "غير متوازن")}</>}</span>
              </div>
              <div className="ms-auto flex items-center gap-2 flex-wrap">
                <button onClick={closeForm} className={PBTN} data-testid="je-cancel"><X size={14} /> {T("Cancel", "إلغاء")}</button>
                <ActionMenu className="px-3 py-2" testId="je-more" groups={[{ id: "m", title: T("More", "المزيد"), items: [
                  { id: "preview", label: T("Preview", "معاينة"), icon: <Eye size={15} />, disabled: !lines.some((l) => l.account_id), onSelect: previewForm },
                  { id: "tpl", label: T("Save as template", "حفظ كقالب"), icon: <Copy size={15} />, hidden: !caps.templates, onSelect: () => setTplName(tplName === null ? "" : null) },
                ] }]} />
                <button onClick={() => persist("draft")} disabled={saving} className={PBTN} data-testid="je-draft"><Save size={14} /> {T("Save as draft", "حفظ كمسودة")}</button>
                {needApproval ? <button onClick={() => persist("draft", { sendApproval: true })} disabled={!canPost} className={GHOST_EM} data-testid="je-send"><ShieldCheck size={14} /> {T("Save & send for approval", "حفظ وإرسال للاعتماد")}</button> : <>
                  {editingId == null && <button onClick={() => persist("posted", { andNew: true })} disabled={!canPost} className={GHOST_EM} data-testid="je-post-new" title={T("Post, then open a new entry with the same date and type", "ترحيل ثم فتح قيد جديد بنفس التاريخ والنوع")}><Check size={14} /> {T("Post & new", "ترحيل وقيد جديد")}</button>}
                  <button onClick={() => persist("posted")} disabled={!canPost} className={SUCCESS} data-testid="je-post" title="Ctrl + Enter"><Check size={16} /> {saving ? T("Saving…", "جارٍ…") : editingId != null ? T("Save & post", "حفظ وترحيل") : T("Post entry", "ترحيل القيد")}</button></>}
              </div>
            </div>
            {(formErr || (!saving && blockMsg && (sumD > 0 || sumC > 0 || desc.trim()))) && <div className={`text-[11px] mt-1.5 ${formErr ? "text-red-400" : "text-amber-400"}`} data-testid="je-block-msg">{formErr || blockMsg}</div>}
          </div>
        </div>
      )}

      {/* دفتر القيود */}
      <div className={`${CARD} overflow-hidden`} data-testid="journal-ledger">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2.5"><span className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center text-blue-400"><BookOpen size={16} /></span><h2 className="text-sm font-bold text-white">{T("Daily journal", "دفتر القيود اليومية")}</h2><span className="ms-auto text-[11px] text-slate-400" data-testid="ledger-count">{sorted.length} {T("entries", "قيد")}</span></div>
        {truncated && <div className="px-4 py-2 text-xs text-amber-400 bg-amber-500/5 border-b border-slate-800" data-testid="trunc-warn">{T("Showing the first 5,000 entries of the period — narrow the date range for the full picture.", "يعرض أول 5000 قيد من الفترة — ضيّق نطاق التاريخ لرؤية الباقي.")}</div>}
        {loadErr && <div className="px-4 py-2 text-xs text-red-400 border-b border-slate-800" data-testid="load-err">{loadErr}</div>}
        {bsel.size > 0 && (
          <div className="px-4 py-2 border-b border-slate-800 bg-blue-500/5 flex flex-wrap items-center gap-2 text-xs" data-testid="je-bulk-bar">
            <b className="text-blue-300">{T(`${bsel.size} selected`, `${bsel.size} محدد`)}</b>
            {plans.post.eligible.length > 0 && <button type="button" onClick={() => void bulkRun("post")} disabled={!!bulkProg} className={GHOST_EM} data-testid="je-bulk-post"><Send size={13} /> {T("Post", "ترحيل")} ({plans.post.eligible.length})</button>}
            {plans.approve.eligible.length > 0 && <button type="button" onClick={() => void bulkRun("approve")} disabled={!!bulkProg} className={GHOST_EM} data-testid="je-bulk-approve"><CheckCircle2 size={13} /> {T("Approve", "اعتماد")} ({plans.approve.eligible.length})</button>}
            {plans.request.eligible.length > 0 && <button type="button" onClick={() => void bulkRun("request")} disabled={!!bulkProg} className={GHOST_EM} data-testid="je-bulk-request"><ShieldCheck size={13} /> {T("Send for approval", "إرسال للاعتماد")} ({plans.request.eligible.length})</button>}
            {canDraftRpc && plans.draft.eligible.length > 0 && <button type="button" onClick={() => setDraftAsk(true)} disabled={!!bulkProg} className={GHOST_EM} data-testid="je-bulk-draft"><RotateCcw size={13} /> {T("Return to draft", "إعادة لمسودة")} ({plans.draft.eligible.length})</button>}
            {!plans.post.eligible.length && !plans.approve.eligible.length && !plans.request.eligible.length && !(canDraftRpc && plans.draft.eligible.length) && <span className="text-slate-400" data-testid="je-bulk-none">{T("None of the selected entries can be processed in bulk.", "لا يوجد بين المحدد ما يصلح للتنفيذ بالجملة.")}</span>}
            {bulkProg && <span className="font-mono text-slate-300" dir="ltr">{bulkProg.done}/{bulkProg.total}</span>}
            <button type="button" onClick={() => setBsel(new Set())} disabled={!!bulkProg} className="ms-auto text-slate-400 underline" data-testid="je-bulk-clear">{T("Clear selection", "إلغاء التحديد")}</button>
          </div>
        )}
        {bulkRes && (
          <div className="px-4 py-2 border-b border-slate-800 text-xs text-slate-200" data-testid="je-bulk-result">
            {bulkRes.label}: <b className="text-emerald-400">{bulkRes.done}</b>{bulkRes.failed.length > 0 && <> · {T("Failed", "فشل")}: <b className="text-red-400">{bulkRes.failed.length}</b>
              <ul className="mt-1 list-disc ms-5 text-red-300">{bulkRes.failed.slice(0, 20).map((f) => { const en = entries.find((x) => x.id === f.id); return <li key={f.id}><span dir="ltr" className="font-mono">{en ? jvOf(en) : f.id}</span>: {f.error}</li>; })}</ul></>}
            <button type="button" onClick={() => setBulkRes(null)} className="ms-3 text-slate-400 underline">{T("Dismiss", "إخفاء")}</button>
          </div>
        )}
        {loading ? <div className="p-10 text-center text-slate-400 text-sm">…</div> : sorted.length === 0 ? <div className="p-10 text-center text-slate-400 text-sm" data-testid="ledger-empty">{T("No entries match this period / filters.", "لا توجد قيود مطابقة ضمن هذه الفترة/الفلاتر.")}</div> : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" style={{ minWidth: 1220 }} data-testid="ledger-table">
                <thead><tr className="bg-slate-950/40 border-b border-slate-800 text-[10px] text-slate-400">
                  <th className="px-3 py-2.5 w-9"><input type="checkbox" checked={pageAllSel} onChange={togglePage} className="w-4 h-4 accent-blue-500 cursor-pointer align-middle" title={T("Select page", "تحديد الصفحة")} aria-label={T("Select page", "تحديد الصفحة")} data-testid="je-sel-all" /></th><Th k="no" label={T("Entry no.", "رقم القيد")} /><Th k="date" label={T("Date", "التاريخ")} />
                  <th className="px-3 py-2.5 font-bold text-start">{T("Description", "البيان")}</th><th className="px-3 py-2.5 font-bold text-start">{T("Type", "نوع القيد")}</th>
                  {multiBranch && <th className="px-3 py-2.5 font-bold text-start">{T("Branch", "الفرع")}</th>}
                  {caps.applied && <th className="px-3 py-2.5 font-bold text-start">{T("Currency", "العملة")}</th>}
                  <Th k="debit" label={T("Total debit", "إجمالي المدين")} center /><th className="px-3 py-2.5 font-bold text-center">{T("Total credit", "إجمالي الدائن")}</th>
                  <th className="px-3 py-2.5 font-bold text-start">{T("Created by", "المنشئ")}</th>{caps.applied && <th className="px-3 py-2.5 font-bold text-start">{T("Approved by", "المعتمد")}</th>}
                  <th className="px-3 py-2.5 font-bold text-center">{T("Status", "الحالة")}</th>{caps.applied && <th className="px-3 py-2.5 font-bold text-start">{T("Posted at", "تاريخ الترحيل")}</th>}
                  <th className="px-3 py-2.5 font-bold text-center">{T("Actions", "إجراءات")}</th></tr></thead>
                <tbody className="divide-y divide-slate-800/60">
                  {pg.slice.map((e) => { const { d, c } = sumCents(e); const st = stateOf(e); const b = stateBadge(T)[st];
                    return (
                      <tr key={e.id} data-testid="ledger-row" data-state={st} onClick={() => setDrawer(e)} className="text-xs hover:bg-slate-800/30 cursor-pointer transition-colors">
                        <td className="px-3 py-2.5 w-9" onClick={(ev) => ev.stopPropagation()}><input type="checkbox" checked={bsel.has(e.id)} onChange={() => toggleSel(e.id)} className="w-4 h-4 accent-blue-500 cursor-pointer align-middle" aria-label={T("Select entry", "تحديد القيد")} data-testid="je-sel" /></td>
                        <td className="px-3 py-2.5 font-mono font-bold text-blue-400 [direction:ltr] whitespace-nowrap">{shiftByEntry[e.id] ? <button onClick={() => setShiftOpen({ row: shiftByEntry[e.id], jv: jvOf(e) })} data-testid="je-open-shift" title={T("Open the POS shift", "فتح وردية نقطة البيع")} className="underline decoration-dotted hover:text-blue-300">{jvOf(e)}<span className="ms-1.5 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] no-underline">{T("Shift", "وردية")} #{shiftByEntry[e.id].id}</span></button> : jvOf(e)}{attMap[e.id] ? <Paperclip size={10} className="inline ms-1 text-slate-400" /> : null}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-400 [direction:ltr] whitespace-nowrap">{e.date}</td>
                        <td className="px-3 py-2.5 text-slate-200 max-w-[260px] truncate">{e.description || "—"}{endByEntry[e.id] && <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/30 ms-1" title={endByEntry[e.id].center ?? undefined}>{T("Center customer", "عميل المركز")}: {endByEntry[e.id].name}</span>}{isReversal(e) && <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 ms-1">{T("Reversal", "قيد عكسي")}</span>}</td>
                        <td className="px-3 py-2.5"><span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700/40 text-slate-300 whitespace-nowrap">{typeLabel(e.entry_type || "general")}</span></td>
                        {multiBranch && <td className="px-3 py-2.5 text-slate-400 whitespace-nowrap">{(() => { const v = entryBranchView(e); return v.id != null ? branchName(v.id) : v.kind === "multi" ? T("Multiple", "متعدد") : "—"; })()}</td>}
                        {caps.applied && <td className="px-3 py-2.5 text-slate-400 font-mono">{e.currency_code || curEn()}</td>}
                        <td className="px-3 py-2.5 text-center font-mono text-emerald-400 [direction:ltr] whitespace-nowrap">{fmtCents(d)}</td><td className="px-3 py-2.5 text-center font-mono text-amber-400 [direction:ltr] whitespace-nowrap">{fmtCents(c)}</td>
                        <td className="px-3 py-2.5 text-slate-400 whitespace-nowrap">{userName(e.created_by)}</td>{caps.applied && <td className="px-3 py-2.5 text-slate-400 whitespace-nowrap">{e.approved_by ? userName(e.approved_by) : "—"}</td>}
                        <td className="px-3 py-2.5 text-center"><span className={`text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${b.cls}`}>{b.label}</span></td>
                        {caps.applied && <td className="px-3 py-2.5 font-mono text-slate-400 [direction:ltr] whitespace-nowrap text-[11px]">{e.posted_at ? String(e.posted_at).slice(0, 16).replace("T", " ") : "—"}</td>}
                        <td className="px-3 py-2.5" onClick={(ev) => ev.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1">
                            <button onClick={() => setDrawer(e)} title={T("View details", "عرض التفاصيل")} aria-label={T("View details", "عرض التفاصيل")} className="w-7 h-7 rounded-lg bg-slate-700/40 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Eye size={13} /></button>
                            <button onClick={() => printSaved(e)} title={T("Print", "طباعة")} aria-label={T("Print", "طباعة")} data-testid="row-print" className="w-7 h-7 rounded-lg bg-slate-700/40 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Printer size={13} /></button>
                            <button onClick={() => startCopy(e)} title={T("Copy entry", "نسخ القيد")} aria-label={T("Copy entry", "نسخ القيد")} data-testid="row-copy" className="w-7 h-7 rounded-lg bg-slate-700/40 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Copy size={13} /></button>
                            {(st === "draft" || st === "approved") && <button onClick={() => post(e.id)} disabled={busy || (needsFor(e) && st !== "approved")} title={T("Post", "ترحيل")} aria-label={T("Post", "ترحيل")} data-testid="row-post" className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center hover:bg-emerald-500/20 disabled:opacity-30"><Send size={13} /></button>}
                            {st !== "posted" && st !== "reversed" && <><button onClick={() => startEdit(e)} title={T("Edit", "تعديل")} aria-label={T("Edit", "تعديل")} data-testid="row-edit" className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center hover:bg-blue-500/20"><Pencil size={13} /></button><button onClick={() => del(e.id)} title={T("Delete", "حذف")} aria-label={T("Delete", "حذف")} data-testid="row-delete" className="w-7 h-7 rounded-lg bg-red-500/10 text-red-400 flex items-center justify-center hover:bg-red-500/20"><Trash2 size={13} /></button></>}
                            {st === "posted" && !isReversal(e) && <button onClick={() => askReverse(e)} disabled={busy} title={T("Reversal entry (correction)", "قيد عكسي (تصحيح)")} aria-label={T("Reverse", "عكس")} data-testid="row-reverse" className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-400 flex items-center justify-center hover:bg-purple-500/20 disabled:opacity-50"><RotateCcw size={13} /></button>}
                          </div></td>
                      </tr>); })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-3 flex-wrap px-4 py-3 border-t border-slate-800 text-xs text-slate-400" data-testid="pager">
              <span>{T("Show", "عرض")}</span><select value={size} onChange={(e) => setSize(Number(e.target.value))} className={INPUT + " !w-auto !py-1 !text-xs"} data-testid="pg-size">{[20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}</select>
              <span data-testid="pg-info">{T(`${pg.page * size + 1}–${Math.min(sorted.length, pg.page * size + size)} of ${sorted.length}`, `${pg.page * size + 1}–${Math.min(sorted.length, pg.page * size + size)} من ${sorted.length}`)}</span>
              <span className="flex-1" /><button className={PBTN} disabled={pg.page === 0} onClick={() => setPage(pg.page - 1)} aria-label={T("Previous page", "الصفحة السابقة")} data-testid="pg-prev">{ar ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}</button>
              <span className="font-mono">{pg.page + 1} / {pg.pages}</span><button className={PBTN} disabled={pg.page >= pg.pages - 1} onClick={() => setPage(pg.page + 1)} aria-label={T("Next page", "الصفحة التالية")} data-testid="pg-next">{ar ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}</button>
            </div></>)}
      </div>

      {drawer && (() => { const e = (entries as unknown as JEntry[]).find((x) => x.id === drawer.id) || drawer; const st = stateOf(e); return (
        <JournalDrawer entry={e} tr={T} dir={dir} caps={caps} orgId={org.id} lang={lang} jv={jvOf(e)} typeLabel={typeLabel(e.entry_type || "general")} branchName={branchName} userName={userName} accInfo={accInfo} requireApproval={needsFor(e)} busy={busy}
          jvOf={(id) => { const x = (entries as unknown as JEntry[]).find((y) => y.id === id); return x ? jvOf(x) : `#${id}`; }}
          onClose={() => setDrawer(null)} onPrint={() => printSaved(e)} onCopy={() => startCopy(e)}
          onPost={(st === "draft" && !needsFor(e)) || st === "approved" ? () => post(e.id) : undefined}
          onEdit={st === "draft" || st === "pending" || st === "approved" ? () => startEdit(e) : undefined} onDelete={st === "draft" || st === "pending" || st === "approved" ? () => del(e.id) : undefined}
          onRequestApproval={caps.applied && needsFor(e) && st === "draft" ? () => { void run(() => API.requestApproval(e.id, ar), T("Sent for approval", "أُرسل للاعتماد")); } : undefined}
          onApprove={caps.applied && st === "pending" ? () => { void run(() => API.approveEntry(e.id, ar), T("Entry approved", "تم اعتماد القيد")); } : undefined}
          onReverse={st === "posted" && !isReversal(e) ? () => askReverse(e) : undefined} />); })()}
      {shiftOpen && <ShiftEntryDialog orgId={org.id} shift={shiftOpen.row} jv={shiftOpen.jv} shopName={org.name} branchName={shiftOpen.row.branch_id != null ? branchName(shiftOpen.row.branch_id) : ""} t={T} dir={dir} onClose={() => setShiftOpen(null)} />}
      {draftAsk && <ReasonDialog tr={T} title={`${T("Return to draft", "إعادة لمسودة")} — ${plans.draft.eligible.length}`} hint={T("Pending or approved entries go back to draft so they can be edited. Posted entries are never affected. The reason is recorded in the audit log.", "القيود بانتظار الاعتماد أو المعتمدة تعود مسودات قابلة للتعديل. القيود المُرحّلة لا تتأثر أبدًا. يُسجَّل السبب في سجل التدقيق.")} confirmLabel={T("Return to draft", "إعادة لمسودة")} onCancel={() => setDraftAsk(false)} onConfirm={(r) => { setDraftAsk(false); void bulkRun("draft", r); }} />}
      {showImport && <JournalImportDialog orgId={org.id} accounts={[...accById.values()]} caps={caps} lockThrough={settings?.lock_through ?? null} onClose={() => setShowImport(false)} onDone={async (r) => { if (r) { if (r.from < from) period.setFrom(r.from); if (r.to > to) period.setTo(r.to); } await reload(); }} />}
      {revTarget && <ReasonDialog tr={T} withDate title={`${T("Reverse entry", "قيد عكسي للقيد")} ${jvOf(revTarget)}`} hint={T("A new posted reversal entry is created and linked; the original stays unchanged. This cannot be done twice.", "سيُنشأ قيد عكسي مُرحّل ومرتبط، ويبقى القيد الأصلي كما هو. لا يمكن العكس مرتين.")} confirmLabel={T("Create reversal", "إنشاء القيد العكسي")} onCancel={() => setRevTarget(null)} onConfirm={(r, d) => reverse(revTarget, r, d)} />}
    </div>
  );
}
