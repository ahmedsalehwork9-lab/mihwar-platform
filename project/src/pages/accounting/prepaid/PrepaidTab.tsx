// =============================================================
// src/pages/accounting/prepaid/PrepaidTab.tsx
// المصروفات المقدمة: توزيع شهري (قسط في آخر يوم من كل شهر) + «ترحيل المستحق» (أ) + تأكيد عند فتح الشاشة (ج).
// ثنائي اللغة RTL/LTR، بحث ذكي، فاتح/داكن. لا حذف: إيقاف فقط.
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, ChevronDown, ChevronUp, Plus, RefreshCw, Save, Search, StopCircle, X, Check } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import SearchSelect from "../../../components/ui/SearchSelect";
import DatePicker from "../../../components/ui/DatePicker";
import { confirmAsync, promptAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { smartMatch } from "../../lib/smartSearch";
import type { GLAccount } from "../../lib/accountingDb";
import { normalizeDigits } from "../journal/money";
import { buildSchedule, dueItems, EXCL_RE, summarize, totalOf, validatePrepaid, type PrepaidIssue } from "./prepaidLogic";
import { createPrepaid, fetchPrepaid, postDue, skipPeriod, stopPrepaid, type PrepaidRecord } from "./prepaidApi";

type Branch = { id: number; name: string };
type Props = { org: { id: number; name: string }; accounts: GLAccount[]; postable: GLAccount[]; branches: Branch[] | undefined };

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-400 font-bold mb-1 block";
const BTN = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-bold text-xs transition-colors disabled:opacity-50";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0a58ca] hover:bg-[#084298] text-[#fff] font-bold text-xs transition-colors disabled:opacity-50";
const BTN_AMBER = "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 font-bold text-xs transition-colors disabled:opacity-50";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayStr = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

type Form = { name: string; total: string; start: string; months: string; prepaid: number | ""; expense: number | ""; branch: number | ""; notes: string; makeInitial: boolean; counter: number | ""; excluded: string[]; showExcl: boolean; };
const blank = (prepaid: number | ""): Form => ({ name: "", total: "", start: todayStr(), months: "12", prepaid, expense: "", branch: "", notes: "", makeInitial: false, counter: "", excluded: [], showExcl: false });

export default function PrepaidTab({ org, accounts, postable, branches }: Props) {
  const { t, lang, isRTL } = useLang();
  const multiBranch = !!branches && branches.length > 1;
  const accName = useCallback((id: number | null | undefined): string => { const a = accounts.find((x) => x.id === id); return a ? `${a.code} · ${lang === "en" && a.name_en ? a.name_en : a.name}` : "—"; }, [accounts, lang]);
  const brName = (id: number | null): string => (id == null ? "—" : branches?.find((b) => b.id === id)?.name || `#${id}`);
  const accOpts = useMemo(() => postable.map((a) => ({ value: a.id, label: lang === "en" && a.name_en ? a.name_en : a.name, hint: a.code, keywords: a.name_en || "" })), [postable, lang]);
  const defaultPrepaid = useMemo(() => postable.find((a) => a.code === "1105")?.id ?? "", [postable]);

  const [recs, setRecs] = useState<PrepaidRecord[]>([]); const [missing, setMissing] = useState(false); const [loading, setLoading] = useState(true);
  const [q, setQ] = useState(""); const [filter, setFilter] = useState<"all" | "running" | "done" | "stopped" | "due">("all");
  const [open, setOpen] = useState<number | null>(null);
  const [f, setF] = useState<Form | null>(null); const [err, setErr] = useState(""); const [saving, setSaving] = useState(false); const [posting, setPosting] = useState(false);
  const asked = useRef(false);
  const asOf = todayStr();

  const load = useCallback(async () => { setLoading(true); const r = await fetchPrepaid(org.id); setRecs(r.records); setMissing(r.missing); setLoading(false); if (r.error) notify.error(r.error); return r; }, [org.id]);
  useEffect(() => { void load(); }, [load]);

  const due = useMemo(() => dueItems(recs, asOf), [recs, asOf]);
  const dueTotal = useMemo(() => totalOf(due), [due]);
  const rows = useMemo(() => recs.map((r) => ({ r, s: summarize(r.periods, asOf) })), [recs, asOf]);
  const kpi = useMemo(() => rows.reduce((a, { r, s }) => ({ total: a.total + r.prepaid.total_amount, posted: a.posted + s.posted, remaining: a.remaining + (r.prepaid.is_active ? s.remaining : 0) }), { total: 0, posted: 0, remaining: 0 }), [rows]);
  const shown = useMemo(() => rows.filter(({ r, s }) => {
    const p = r.prepaid;
    if (filter === "running" && !(p.is_active && !s.done)) return false;
    if (filter === "done" && !s.done) return false;
    if (filter === "stopped" && p.is_active) return false;
    if (filter === "due" && !(p.is_active && s.dueCount > 0)) return false;
    return !q.trim() || smartMatch(q, p.name, p.notes || "", accName(p.prepaid_account_id), accName(p.expense_account_id), brName(p.branch_id), p.start_date);
  }), [rows, filter, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const doPost = useCallback(async () => {
    if (!due.length) return;
    setPosting(true); const r = await postDue(org.id, due); setPosting(false);
    if (!r.ok) notify.error(t("Posting stopped: ", "توقف الترحيل: ") + (r.error || "")); 
    if (r.posted > 0) notify.success(t(`Posted ${r.posted} installment(s) in ${r.entries} entr${r.entries === 1 ? "y" : "ies"} — ${fmt(r.total)}`, `تم ترحيل ${r.posted} قسط في ${r.entries} قيد بإجمالي ${fmt(r.total)}`));
    await load();
  }, [due, org.id, t, load]);

  // (ج) تأكيد تلقائي عند فتح الشاشة إن وُجد مستحق — مرة واحدة لكل فتح
  useEffect(() => {
    if (loading || missing || asked.current || !due.length) return; asked.current = true;
    void (async () => {
      const ok = await confirmAsync({ title: t("Prepaid installments due", "أقساط مصروفات مقدمة مستحقة"), message: t(`${due.length} installment(s) totalling ${fmt(dueTotal)} are due up to today. Post them now?`, `يوجد ${due.length} قسط مستحق حتى اليوم بإجمالي ${fmt(dueTotal)}. هل ترحّلها الآن؟`), confirmLabel: t("Post now", "ترحيل الآن"), cancelLabel: t("Later", "لاحقًا") });
      if (ok) await doPost();
    })();
  }, [loading, missing, due, dueTotal, t, doPost]);

  const issueText = (i: PrepaidIssue): string => ({ name: t("Enter a name", "أدخل الاسم"), total: t("Enter a valid amount", "أدخل مبلغًا صحيحًا"), date: t("Pick the start date", "حدّد تاريخ البداية"), months: t("Months must be 1–120", "عدد الأشهر بين 1 و120"), prepaid_acc: t("Pick the prepaid account", "اختر حساب المصروف المقدم"), expense_acc: t("Pick the expense account", "اختر حساب المصروف"), same_acc: t("Prepaid and expense accounts must differ", "حساب المصروف المقدم وحساب المصروف يجب أن يختلفا"), too_small: t("Amount is too small for this number of months", "المبلغ صغير جدًا لهذا العدد من الأشهر"), excluded_bad: t("Invalid excluded month", "صيغة شهر مستثنى غير صحيحة"), excluded_range: t("Too many excluded months", "عدد الأشهر المستثناة كبير جدًا") }[i]);

  const preview = useMemo(() => (f ? buildSchedule(Number(normalizeDigits(f.total)) || 0, f.start, Number(normalizeDigits(f.months)) || 0, f.excluded.filter((k) => EXCL_RE.test(k))) : []), [f]);
  const monthStrip = useMemo(() => {
    if (!f || !/^\d{4}-\d{2}/.test(f.start)) return [] as string[];
    let y = Number(f.start.slice(0, 4)); let m = Number(f.start.slice(5, 7)); const n = Math.min(48, (Math.trunc(Number(normalizeDigits(f.months)) || 0)) + f.excluded.length + 3); const out: string[] = [];
    for (let i = 0; i < n; i++) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
    return out;
  }, [f]);
  const toggleExcl = (k: string) => setF((cur) => (cur ? { ...cur, excluded: cur.excluded.includes(k) ? cur.excluded.filter((x) => x !== k) : [...cur.excluded, k] } : cur));
  const MONTH_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]; const MONTH_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mLabel = (k: string): string => { const [y, m] = k.split("-"); const nm = (lang === "en" ? MONTH_EN : MONTH_AR)[Number(m) - 1]; return y === "*" ? `${nm} ${t("every year", "كل سنة")}` : `${nm} ${y}`; };
  const submit = async () => {
    if (!f) return;
    const total = Number(normalizeDigits(f.total)) || 0; const months = Math.trunc(Number(normalizeDigits(f.months)) || 0);
    const input = { name: f.name, total, start_date: f.start, months, prepaid_account_id: f.prepaid === "" ? null : Number(f.prepaid), expense_account_id: f.expense === "" ? null : Number(f.expense), excluded_months: f.excluded };
    const bad = validatePrepaid(input); if (bad) { setErr(issueText(bad)); return; }
    if (f.makeInitial && f.counter === "") { setErr(t("Pick the account the payment came from", "اختر الحساب الذي خرج منه المبلغ (صندوق/بنك/مورد)")); return; }
    setSaving(true); setErr("");
    const r = await createPrepaid(org.id, { ...input, branch_id: f.branch === "" ? null : Number(f.branch), notes: f.notes.trim() || null, initial: f.makeInitial ? { counter_account_id: Number(f.counter), date: f.start } : null });
    setSaving(false);
    if (!r.ok) { setErr(r.error === "no_permission" ? t("You do not have permission", "ليس لديك صلاحية") : r.error || ""); return; }
    if (r.error?.startsWith("initial_entry_failed")) notify.warn(t("Schedule saved, but the initial payment entry failed. Record the payment manually.", "حُفظ جدول التوزيع لكن تعذّر قيد الدفع الأولي. سجّله يدويًا."));
    else notify.success(t("Prepaid expense saved", "تم حفظ المصروف المقدم"));
    setF(null); asked.current = false; await load();
  };
  const skip = async (r: PrepaidRecord, no: number, date: string) => {
    const ok = await confirmAsync({ title: t("Skip this month", "تخطي هذا الشهر"), message: t(`Installment ${no} (${date}) and the unposted ones after it move forward one month. Amounts stay the same.`, `سيُزاح القسط ${no} (${date}) وما بعده غير المُرحَّل شهرًا للأمام بنفس المبالغ.`), confirmLabel: t("Skip", "تخطّي"), cancelLabel: t("Cancel", "إلغاء") });
    if (!ok) return; const x = await skipPeriod(r, no);
    if (!x.ok) { notify.error(x.error === "partial" ? t("Some installments could not be moved. Refresh and check.", "تعذّر نقل بعض الأقساط. حدّث الصفحة وراجع.") : /row-level|permission|42501/i.test(x.error || "") ? t("You do not have permission (or the exclusion migration is not applied yet)", "ليس لديك صلاحية (أو لم يُطبَّق تحديث الاستثناء بعد)") : x.error || ""); await load(); return; }
    notify.success(t(`Moved ${x.moved} installment(s)`, `تم نقل ${x.moved} قسط`)); await load();
  };
  const stop = async (r: PrepaidRecord) => {
    const reason = await promptAsync({ title: t("Stop distribution", "إيقاف التوزيع"), message: t("Unposted installments will not be posted. Posted entries stay unchanged.", "لن تُرحَّل الأقساط المتبقية. القيود المُرحَّلة تبقى كما هي."), placeholder: t("Reason", "السبب"), confirmLabel: t("Stop", "إيقاف") });
    if (reason == null) return; const x = await stopPrepaid(r.prepaid.id, reason);
    if (!x.ok) { notify.error(x.error === "no_permission" ? t("You do not have permission", "ليس لديك صلاحية") : x.error || ""); return; }
    notify.success(t("Distribution stopped", "تم إيقاف التوزيع")); await load();
  };

  const kcard = (id: string, label: string, v: string, tone = "text-white") => <div className={`${CARD} p-4`}><div className="text-[11px] text-slate-400 font-bold">{label}</div><div className={`text-2xl font-black font-mono mt-1 ${tone}`} dir="ltr" data-testid={id}>{v}</div></div>;
  const chip = (k: typeof filter, label: string) => <button key={k} type="button" onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${filter === k ? "bg-blue-600 text-white border-blue-500" : "bg-slate-800/40 text-slate-300 border-slate-700"}`}>{label}</button>;

  return (
    <div dir={isRTL ? "rtl" : "ltr"} data-testid="prepaid-tab">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div><h2 className="text-white font-black text-lg flex items-center gap-2"><CalendarClock size={18} className="text-blue-400" aria-hidden="true" />{t("Prepaid expenses", "المصروفات المقدمة")}</h2>
          <p className="text-[11px] text-slate-400 mt-0.5">{t("Spread a prepaid amount over months: one installment at each month end.", "توزيع المبلغ المدفوع مقدمًا على الأشهر: قسط في آخر يوم من كل شهر.")}</p></div>
        <div className="flex gap-2"><button type="button" className={BTN} onClick={() => void load()} aria-label={t("Refresh", "تحديث")}><RefreshCw size={14} /></button>
          <button type="button" className={BTN_BLUE} onClick={() => { setErr(""); setF(blank(defaultPrepaid)); }} disabled={missing} data-testid="pp-add"><Plus size={14} /> {t("New prepaid expense", "مصروف مقدم جديد")}</button></div>
      </div>

      {missing && <div role="alert" className="mb-3 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs">{t("Prepaid tables are not set up in the database yet. Apply the proposed migration first.", "جداول المصروفات المقدمة غير مُفعّلة بعد في قاعدة البيانات. يلزم تطبيق الـ migration المقترح أولًا.")}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        {kcard("pp-k-total", t("Total prepaid", "إجمالي المقدم"), fmt(kpi.total))}
        {kcard("pp-k-posted", t("Expensed so far", "المُطفأ حتى الآن"), fmt(kpi.posted), "text-emerald-300")}
        {kcard("pp-k-remaining", t("Remaining", "المتبقي"), fmt(kpi.remaining), "text-amber-300")}
        {kcard("pp-k-due", t("Due now", "مستحق الترحيل"), fmt(dueTotal), dueTotal > 0 ? "text-red-300" : "text-slate-300")}
      </div>

      {due.length > 0 && (
        <div className="mb-3 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3" data-testid="pp-due-banner">
          <div className="text-amber-200 text-sm font-bold">{t(`${due.length} installment(s) due up to today — ${fmt(dueTotal)}`, `${due.length} قسط مستحق حتى اليوم — ${fmt(dueTotal)}`)}</div>
          <button type="button" className={BTN_AMBER} onClick={() => void doPost()} disabled={posting} data-testid="pp-post-due"><Check size={14} /> {posting ? "…" : t("Post due installments", "ترحيل المستحق")}</button>
        </div>)}

      <div className={`${CARD} p-3 mb-3`}>
        <div className="relative mb-2"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search name, account, branch…", "ابحث بالاسم أو الحساب أو الفرع…")} className={`${INPUT} ps-9`} data-testid="pp-search" aria-label={t("Search", "بحث")} /></div>
        <div className="flex flex-wrap gap-2">{chip("all", t("All", "الكل"))}{chip("running", t("In progress", "قيد التوزيع"))}{chip("due", t("Due", "مستحق"))}{chip("done", t("Completed", "مكتمل"))}{chip("stopped", t("Stopped", "موقوف"))}</div>
      </div>

      <div className="space-y-2" data-testid="pp-list">
        {loading ? <div className="text-slate-400 text-sm py-8 text-center">…</div> : shown.length === 0 ? <div className={`${CARD} p-8 text-center text-slate-400 text-sm`}>{recs.length === 0 ? t("No prepaid expenses yet.", "لا توجد مصروفات مقدمة بعد.") : t("No results match your search.", "لا توجد نتائج مطابقة.")}</div> :
          shown.map(({ r, s }) => { const p = r.prepaid; const isOpen = open === p.id; return (
            <div key={p.id} className={`${CARD} overflow-hidden ${!p.is_active ? "opacity-70" : ""}`} data-testid={`pp-row-${p.id}`}>
              <div className="p-3 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen} aria-label={t("Show installments", "عرض الأقساط")} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center">{isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>
                <div className="min-w-[180px] flex-1">
                  <div className="text-white font-bold text-sm">{p.name}
                    {!p.is_active && <span className="ms-2 text-[10px] px-2 py-0.5 rounded-full border border-slate-600 text-slate-300">{t("Stopped", "موقوف")}</span>}
                    {s.done && <span className="ms-2 text-[10px] px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">{t("Completed", "مكتمل")}</span>}
                    {p.is_active && s.dueCount > 0 && <span className="ms-2 text-[10px] px-2 py-0.5 rounded-full border border-red-500/30 bg-red-500/10 text-red-300">{s.dueCount} {t("due", "مستحق")}</span>}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{accName(p.expense_account_id)} ← {accName(p.prepaid_account_id)}{multiBranch ? ` · ${brName(p.branch_id)}` : ""} · {p.start_date} · {p.months} {t("months", "شهر")}</div>
                  <div className="h-1.5 rounded-full bg-slate-800 mt-2 overflow-hidden" aria-hidden="true"><div className="h-full bg-emerald-500" style={{ width: `${s.progressPct}%` }} /></div>
                </div>
                <div className="text-end font-mono text-xs space-y-0.5" dir="ltr"><div className="text-white font-bold">{fmt(p.total_amount)}</div><div className="text-emerald-300">{fmt(s.posted)}</div><div className="text-amber-300">{fmt(s.remaining)}</div></div>
                {p.is_active && !s.done && <button type="button" className={BTN} onClick={() => void stop(r)} title={t("Stop distribution", "إيقاف التوزيع")}><StopCircle size={14} /> {t("Stop", "إيقاف")}</button>}
              </div>
              {isOpen && (
                <div className="border-t border-slate-800 overflow-x-auto" data-testid={`pp-periods-${p.id}`}>
                  <table className="w-full text-xs"><thead><tr className="bg-slate-950 text-slate-400"><th className="text-start px-3 py-2">#</th><th className="text-start px-3 py-2">{t("Due date", "تاريخ الاستحقاق")}</th><th className="text-end px-3 py-2">{t("Amount", "المبلغ")}</th><th className="text-start px-3 py-2">{t("Status", "الحالة")}</th><th className="px-3 py-2" /></tr></thead>
                    <tbody>{r.periods.map((x) => <tr key={x.period_no} className="border-t border-slate-800 text-slate-200"><td className="px-3 py-1.5 font-mono">{x.period_no}</td><td className="px-3 py-1.5 font-mono" dir="ltr">{x.due_date}</td><td className="px-3 py-1.5 text-end font-mono" dir="ltr">{fmt(x.amount)}</td>
                      <td className="px-3 py-1.5">{x.entry_id != null ? <span className="text-emerald-300">{t("Posted", "مُرحَّل")} · #{x.entry_id}</span> : !p.is_active ? <span className="text-slate-400">{t("Stopped", "موقوف")}</span> : x.due_date <= asOf ? <span className="text-red-300">{t("Due", "مستحق")}</span> : <span className="text-slate-400">{t("Upcoming", "قادم")}</span>}</td>
                      <td className="px-3 py-1.5 text-end">{p.is_active && x.entry_id == null && !x.posted_at && x.due_date > asOf && <button type="button" onClick={() => void skip(r, x.period_no, x.due_date)} className="text-[11px] text-amber-300 hover:text-amber-200 font-bold" data-testid={`pp-skip-${p.id}-${x.period_no}`}>{t("Skip month", "تخطي هذا الشهر")}</button>}</td></tr>)}</tbody></table>
                  {(p.excluded_months?.length ?? 0) > 0 && <div className="px-3 py-2 border-t border-slate-800 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400" data-testid={`pp-excl-${p.id}`}>{t("Excluded months", "الأشهر المستثناة")}: {p.excluded_months!.map((k) => <span key={k} className="px-2 py-0.5 rounded-full border border-slate-600 text-slate-300">{mLabel(k)}</span>)}</div>}
                  {p.stop_reason && <div className="px-3 py-2 text-[11px] text-slate-400 border-t border-slate-800">{t("Stop reason", "سبب الإيقاف")}: {p.stop_reason}</div>}
                </div>)}
            </div>); })}
      </div>

      {f && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t("New prepaid expense", "مصروف مقدم جديد")} data-testid="pp-form">
          <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" onClick={() => !saving && setF(null)} aria-hidden="true" />
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-5" dir={isRTL ? "rtl" : "ltr"}>
            <div className="flex items-center justify-between mb-4"><h3 className="text-white font-black text-lg">{t("New prepaid expense", "مصروف مقدم جديد")}</h3><button type="button" onClick={() => setF(null)} aria-label={t("Close", "إغلاق")} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"><X size={18} /></button></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2"><label className={LABEL}>{t("Description", "الوصف")}</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={INPUT} maxLength={120} placeholder={t("e.g. Annual rent, insurance…", "مثال: إيجار سنوي، تأمين…")} data-testid="pp-name" /></div>
              <div><label className={LABEL}>{t("Total amount", "المبلغ الكلي")}</label><input value={f.total} onChange={(e) => setF({ ...f, total: normalizeDigits(e.target.value) })} inputMode="decimal" dir="ltr" className={INPUT} placeholder="0.00" data-testid="pp-total" /></div>
              <div><label className={LABEL}>{t("Number of months", "عدد الأشهر")}</label><input value={f.months} onChange={(e) => setF({ ...f, months: normalizeDigits(e.target.value) })} inputMode="numeric" dir="ltr" className={INPUT} data-testid="pp-months" /></div>
              <div><label className={LABEL}>{t("Start date (first installment = that month end)", "تاريخ البداية (أول قسط في آخر هذا الشهر)")}</label><DatePicker value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className={`${INPUT} [color-scheme:dark]`} /></div>
              {multiBranch && <div><label className={LABEL}>{t("Branch", "الفرع")}</label><SearchSelect value={f.branch} onChange={(v) => setF({ ...f, branch: v === "" ? "" : Number(v) })} options={(branches || []).map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("— default —", "— الافتراضي —")} className={INPUT} /></div>}
              <div><label className={LABEL}>{t("Prepaid expense account (asset)", "حساب المصروف المقدم (أصل)")}</label><SearchSelect value={f.prepaid} onChange={(v) => setF({ ...f, prepaid: v === "" ? "" : Number(v) })} options={accOpts} emptyLabel={t("— select —", "— اختر —")} className={INPUT} testId="pp-prepaid-acc" /></div>
              <div><label className={LABEL}>{t("Expense account", "حساب المصروف")}</label><SearchSelect value={f.expense} onChange={(v) => setF({ ...f, expense: v === "" ? "" : Number(v) })} options={accOpts} emptyLabel={t("— select —", "— اختر —")} className={INPUT} testId="pp-expense-acc" /></div>
              <div className="sm:col-span-2"><label className={LABEL}>{t("Notes (optional)", "ملاحظات (اختياري)")}</label><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={INPUT} maxLength={500} /></div>
              <label className="sm:col-span-2 flex items-start gap-2 text-sm text-slate-200 cursor-pointer"><input type="checkbox" className="mt-1" checked={f.makeInitial} onChange={(e) => setF({ ...f, makeInitial: e.target.checked })} data-testid="pp-initial" />
                <span><b>{t("Create the initial payment entry", "إنشاء قيد الدفع الأولي")}</b><span className="block text-[11px] text-slate-400">{t("Debit the prepaid account, credit the account below. Leave it off if you already recorded the payment.", "مدين حساب المصروف المقدم ودائن الحساب أدناه. اتركه مغلقًا إن كنت سجلت الدفع بقيد سابق.")}</span></span></label>
              {f.makeInitial && <div className="sm:col-span-2"><label className={LABEL}>{t("Paid from (cash / bank / supplier)", "دُفع من (صندوق / بنك / مورد)")}</label><SearchSelect value={f.counter} onChange={(v) => setF({ ...f, counter: v === "" ? "" : Number(v) })} options={accOpts} emptyLabel={t("— select —", "— اختر —")} className={INPUT} testId="pp-counter-acc" /></div>}
            </div>
            <div className="mt-3">
              <label className="flex items-start gap-2 text-sm text-slate-200 cursor-pointer"><input type="checkbox" className="mt-1" checked={f.showExcl} onChange={(e) => setF({ ...f, showExcl: e.target.checked, excluded: e.target.checked ? f.excluded : [] })} data-testid="pp-excl-toggle" />
                <span><b>{t("Exclude some months", "استثناء بعض الأشهر")}</b><span className="block text-[11px] text-slate-400">{t("No installment is posted in the selected months; the schedule extends to later months.", "لا يُرحَّل قسط في الأشهر المحددة ويمتد الجدول لأشهر لاحقة.")}</span></span></label>
              {f.showExcl && <div className="mt-2 rounded-xl bg-slate-950 border border-slate-800 p-3 space-y-2" data-testid="pp-excl-panel">
                <div className="flex flex-wrap gap-1.5">{monthStrip.map((k) => { const on = f.excluded.includes(k); return <button key={k} type="button" aria-pressed={on} onClick={() => toggleExcl(k)} data-testid={`pp-ex-${k}`} className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${on ? "bg-red-500/20 text-red-200 border-red-500/40" : "bg-slate-800/40 text-slate-300 border-slate-700"}`}>{mLabel(k)}</button>; })}</div>
                <div className="text-[10px] text-slate-400 font-bold">{t("Every year", "كل سنة")}</div>
                <div className="flex flex-wrap gap-1.5">{Array.from({ length: 12 }, (_, i) => `*-${String(i + 1).padStart(2, "0")}`).map((k, i) => { const on = f.excluded.includes(k); return <button key={k} type="button" aria-pressed={on} onClick={() => toggleExcl(k)} data-testid={`pp-ex-${k}`} className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${on ? "bg-red-500/20 text-red-200 border-red-500/40" : "bg-slate-800/40 text-slate-300 border-slate-700"}`}>{(lang === "en" ? MONTH_EN : MONTH_AR)[i]}</button>; })}</div>
              </div>}
            </div>
            {preview.length > 0 && <div className="mt-3 text-[11px] text-slate-300 rounded-xl bg-slate-950 border border-slate-800 p-3" data-testid="pp-preview">
              {t("Schedule", "الجدول")}: {preview.length} × <b className="font-mono" dir="ltr">{fmt(preview[0].amount)}</b>{preview[preview.length - 1].amount !== preview[0].amount && <> ({t("last", "الأخير")} <b className="font-mono" dir="ltr">{fmt(preview[preview.length - 1].amount)}</b>)</>} · {preview[0].due_date} → {preview[preview.length - 1].due_date}</div>}
            {err && <div role="alert" className="mt-3 text-red-400 text-xs">{err}</div>}
            <div className="flex gap-2 mt-4"><button type="button" onClick={() => void submit()} disabled={saving} className={BTN_BLUE} data-testid="pp-save"><Save size={14} /> {saving ? "…" : t("Save", "حفظ")}</button><button type="button" onClick={() => setF(null)} disabled={saving} className={BTN}>{t("Cancel", "إلغاء")}</button></div>
          </div>
        </div>)}
    </div>
  );
}
