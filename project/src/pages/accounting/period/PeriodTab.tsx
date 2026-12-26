// =============================================================
// src/pages/accounting/period/PeriodTab.tsx
// إقفال الفترات: جدول الأشهر وجاهزية كل شهر، إقفال متسلسل، إعادة فتح بسبب إلزامي، وسجل التغييرات.
// ثنائي اللغة RTL/LTR، بحث ذكي، يعمل في الوضعين الفاتح والداكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarCheck, CheckCircle2, Loader2, Lock, Unlock, RefreshCw, Search, X, XCircle } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import type { GLAccount } from "../../lib/accountingDb";
import { loadIntegrityData } from "../integrity/integrityApi";
import { buildMonths, closeBlocker, friendlyPeriodError, monthEnd, prevMonthEnd, type MonthRow } from "./periodLogic";
import { fetchLock, fetchPeriodAudit, setLock, type PeriodAudit } from "./periodApi";
import BranchLocks from "./BranchLocks";
import { buildChecklist, checklistSummary, type CheckItem } from "./closeChecklistLogic";
import { fetchChecklistInputs } from "./closeChecklistApi";

const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
type Props = { org: { id: number; name: string }; accounts: GLAccount[]; branches: { id: number; name?: string | null }[] | undefined; canEdit: boolean };
type Act = { kind: "close" | "reopen"; row: MonthRow };

export default function PeriodTab({ org, accounts, branches, canEdit }: Props) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const [rows, setRows] = useState<MonthRow[]>([]);
  const [lock, setLockState] = useState<string | null>(null);
  const [audit, setAudit] = useState<PeriodAudit[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [act, setAct] = useState<Act | null>(null);
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [actErr, setActErr] = useState("");
  const today = todayLocal();
  const [checks, setChecks] = useState<{ ym: string; items: CheckItem[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    const [lk, d, au] = await Promise.all([fetchLock(org.id), loadIntegrityData(org.id, accounts, (branches || []).length, today), fetchPeriodAudit(org.id)]);
    if (d.error || !d.data) { setErr(d.error || "error"); setLoading(false); return; }
    setLockState(lk); setAudit(au); setRows(buildMonths(d.data.entries, d.data.lines, lk, today)); setLoading(false);
  }, [org.id, accounts, branches, today]);
  useEffect(() => { void load(); }, [load]);

  const firstOpen = useMemo(() => rows.find((r) => !r.closed)?.ym ?? null, [rows]);
  const firstOpenRow = useMemo(() => rows.find((r) => !r.closed) ?? null, [rows]);
  useEffect(() => {
    if (!firstOpenRow) { setChecks(null); return; }
    let alive = true;
    void fetchChecklistInputs(org.id, firstOpenRow.ym, firstOpenRow.drafts, firstOpenRow.unbalanced).then((inp) => { if (alive) setChecks({ ym: firstOpenRow.ym, items: buildChecklist(inp) }); });
    return () => { alive = false; };
  }, [org.id, firstOpenRow]);
  const sum = useMemo(() => (checks ? checklistSummary(checks.items) : null), [checks]);
  const label = (r: MonthRow) => `${r.ym}`;
  const shown = useMemo(() => [...rows].reverse().filter((r) => smartMatch(q, r.ym, r.closed ? "مغلق closed" : "مفتوح open")), [rows, q]);
  const hintOf = (r: MonthRow): string => {
    const b = closeBlocker(r, firstOpen, today);
    return b === "drafts" ? t("Post or delete the drafts first", "رحّل المسودات أو احذفها أولًا") : b === "not_ended" ? t("The month has not ended yet", "الشهر لم ينتهِ بعد") : b === "not_first" ? t("Close earlier months first", "أقفل الأشهر السابقة أولًا") : "";
  };

  const openAct = (kind: Act["kind"], row: MonthRow) => { setAct({ kind, row }); setActErr(""); setReason(kind === "close" ? t(`Close ${row.ym}`, `إقفال ${row.ym}`) : ""); };
  const confirm = async () => {
    if (!act) return; if (!reason.trim()) { setActErr(t("A reason is required.", "السبب إلزامي.")); return; }
    setBusy(true); setActErr("");
    const through = act.kind === "close" ? monthEnd(act.row.ym) : prevMonthEnd(act.row.ym);
    const r = await setLock(org.id, act.kind === "reopen" && !rows.some((x) => x.closed && x.ym < act.row.ym) ? null : through, reason.trim());
    setBusy(false);
    if (!r.ok) { setActErr(friendlyPeriodError(r.error || "", isRTL)); return; }
    setMsg(act.kind === "close" ? t(`Closed through ${through}.`, `تم الإقفال حتى ${through}.`) : t("Month reopened.", "تمت إعادة فتح الشهر.")); setAct(null); await load();
  };

  return (
    <div dir={dir} className="space-y-4" data-testid="period-tab">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-400"><CalendarCheck size={18} /></span>
        <div className="flex-1 min-w-[200px]"><h2 className="font-bold text-white">{t("Period closing", "إقفال الفترات")}</h2><p className="text-[11px] text-slate-400">{t("Closed months cannot receive, change or delete posted entries — from any screen.", "الأشهر المقفلة لا تقبل ترحيل قيود أو تعديلها أو حذفها — من أي شاشة.")}</p></div>
        <button type="button" onClick={() => void load()} disabled={loading} data-testid="period-reload" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs disabled:opacity-50">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{t("Refresh", "تحديث")}</button>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3" data-testid="period-status">
        {lock ? <Lock size={16} className="text-amber-300" /> : <Unlock size={16} className="text-emerald-300" />}
        <div className="text-sm text-slate-100">{lock ? <>{t("Closed through", "مغلقة حتى")} <b className="font-mono" dir="ltr" data-testid="period-lock">{lock}</b></> : t("No period is closed.", "لا توجد فترة مقفلة.")}</div>
        {!canEdit && <span className="text-[11px] text-amber-300">{t("Read-only: only an administrator can close or reopen.", "للعرض فقط: الإقفال وإعادة الفتح للمدير.")}</span>}
      </div>

      {msg && <p className="text-xs text-emerald-300" data-testid="period-msg">{msg}</p>}
      {err && <p className="text-sm text-red-300" data-testid="period-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}

      {checks && sum && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden" data-testid="close-checklist">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-800">
            <span className="text-sm font-bold text-white">{t(`Closing checklist — ${checks.ym}`, `قائمة فحص إقفال ${checks.ym}`)}</span>
            <span className={`text-[11px] font-bold rounded-full px-2.5 py-0.5 border ${sum.ready ? "text-emerald-300 border-emerald-500/40 bg-emerald-500/10" : sum.block ? "text-red-300 border-red-500/40 bg-red-500/10" : "text-amber-300 border-amber-500/40 bg-amber-500/10"}`} data-testid="close-checklist-status">
              {sum.ready ? t("Ready to close", "جاهز للإقفال") : sum.block ? t(`${sum.block} blocking`, `${sum.block} مانع`) : t(`${sum.warn} to review`, `${sum.warn} للمراجعة`)}
            </span>
            <span className="text-[11px] text-slate-400 ms-auto">{t("Advisory: only drafts block closing.", "استشارية: المسودات وحدها تمنع الإقفال.")}</span>
          </div>
          <ul className="divide-y divide-slate-800">
            {checks.items.map((c) => (
              <li key={c.id} data-testid={`check-${c.id}`} data-level={c.level} className="flex items-start gap-3 px-4 py-2.5">
                {c.level === "ok" ? <CheckCircle2 size={16} className="text-emerald-400 mt-0.5 shrink-0" /> : c.level === "block" ? <XCircle size={16} className="text-red-400 mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="text-amber-400 mt-0.5 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-100">{t(c.en, c.ar)}</div>
                  {c.level !== "ok" && <div className="text-[11px] text-slate-400">{t(c.hintEn, c.hintAr)}</div>}
                </div>
                <span className={`font-mono text-xs font-bold ${c.level === "ok" ? "text-slate-500" : c.level === "block" ? "text-red-300" : "text-amber-300"}`} dir="ltr">{c.count}</span>
              </li>))}
          </ul>
        </div>)}

      <div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search month or status…", "ابحث بالشهر أو الحالة…")} data-testid="period-search" aria-label={t("Search", "بحث")} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white ps-9 pe-3 py-2 text-sm outline-none focus:border-blue-500" /></div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-xs min-w-[560px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Month", "الشهر")}</th><th className="px-3 py-2 text-end">{t("Posted", "مرحّلة")}</th><th className="px-3 py-2 text-end">{t("Drafts", "مسودات")}</th><th className="px-3 py-2 text-end">{t("Unbalanced", "غير متوازنة")}</th><th className="px-3 py-2 text-start">{t("Status", "الحالة")}</th><th className="px-3 py-2 text-end">{t("Action", "إجراء")}</th></tr></thead>
          <tbody className="divide-y divide-slate-800">
            {shown.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400" data-testid="period-empty">{loading ? t("Loading…", "جارٍ التحميل…") : t("No months.", "لا توجد أشهر.")}</td></tr>}
            {shown.map((r) => (
              <tr key={r.ym} data-testid="period-row" data-ym={r.ym} data-closed={r.closed ? "1" : "0"}>
                <td className="px-3 py-2 font-mono text-slate-100" dir="ltr">{label(r)}</td>
                <td className="px-3 py-2 text-end font-mono text-slate-200" dir="ltr">{r.posted}</td>
                <td className={`px-3 py-2 text-end font-mono ${r.drafts ? "text-amber-300" : "text-slate-200"}`} dir="ltr">{r.drafts}</td>
                <td className={`px-3 py-2 text-end font-mono ${r.unbalanced ? "text-red-300" : "text-slate-200"}`} dir="ltr">{r.unbalanced}</td>
                <td className="px-3 py-2"><span className={`inline-flex items-center gap-1 text-[11px] font-bold border rounded-full px-2 py-0.5 ${r.closed ? "text-amber-300 border-amber-500/40 bg-amber-500/10" : "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"}`}>{r.closed ? <Lock size={11} /> : <Unlock size={11} />}{r.closed ? t("Closed", "مغلق") : t("Open", "مفتوح")}</span></td>
                <td className="px-3 py-2 text-end">
                  {canEdit && r.canClose && <button type="button" onClick={() => openAct("close", r)} data-testid="period-close" className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold">{t("Close", "إقفال")}</button>}
                  {canEdit && r.canReopen && <button type="button" onClick={() => openAct("reopen", r)} data-testid="period-reopen" className="px-3 py-1 rounded-lg border border-amber-500/40 text-amber-200 hover:bg-amber-500/10 font-bold">{t("Reopen", "إعادة فتح")}</button>}
                  {!r.closed && !r.canClose && r.ym === firstOpen && <span className="text-[11px] text-slate-400" data-testid="period-hint">{hintOf(r)}</span>}
                </td>
              </tr>))}
          </tbody></table>
      </div>

      {(branches || []).length > 1 && <BranchLocks orgId={org.id} branches={branches || []} canEdit={canEdit} today={today} orgLock={lock} />}

      {audit.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto" data-testid="period-audit">
          <div className="px-4 py-2 text-xs font-bold text-slate-300 border-b border-slate-800">{t("Closing history", "سجل الإقفال")}</div>
          <table className="w-full text-xs min-w-[520px]"><tbody className="divide-y divide-slate-800">{audit.map((a) => (
            <tr key={a.id}><td className="px-3 py-1.5 font-mono text-slate-300" dir="ltr">{a.at.slice(0, 16).replace("T", " ")}</td><td className="px-3 py-1.5 text-slate-100">{a.action === "period_close" ? t("Closed", "إقفال") : t("Reopened", "إعادة فتح")}</td><td className="px-3 py-1.5 font-mono text-slate-300" dir="ltr">{a.before ?? "—"} → {a.after ?? "—"}</td><td className="px-3 py-1.5 text-slate-400">{a.reason}</td></tr>))}</tbody></table>
        </div>)}

      {act && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" data-testid="period-dialog">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-3" dir={dir}>
            <div className="flex items-center justify-between"><h3 className="font-bold text-white">{act.kind === "close" ? t(`Close ${act.row.ym}`, `إقفال ${act.row.ym}`) : t(`Reopen ${act.row.ym}`, `إعادة فتح ${act.row.ym}`)}</h3><button type="button" onClick={() => setAct(null)} aria-label={t("Close dialog", "إغلاق")} className="text-slate-400 hover:text-white"><X size={16} /></button></div>
            <p className="text-xs text-slate-300">{act.kind === "close" ? t("After closing, no one can post, edit or delete entries dated up to the end of this month. Only an administrator can reopen it.", "بعد الإقفال لا يمكن لأحد ترحيل قيود أو تعديلها أو حذفها بتاريخ حتى نهاية هذا الشهر. إعادة الفتح للمدير فقط.") : t("Reopening lets entries of this month be changed again. The reason is recorded in the history.", "إعادة الفتح تسمح بتعديل قيود هذا الشهر من جديد، ويُسجَّل السبب في السجل.")}</p>
            {act.kind === "close" && act.row.unbalanced > 0 && <p className="text-xs text-amber-300" data-testid="period-warn-unbalanced">{t(`${act.row.unbalanced} posted entries in this month are unbalanced — review them in Data Integrity.`, `في هذا الشهر ${act.row.unbalanced} قيد مرحّل غير متوازن — راجعها من «سلامة البيانات».`)}</p>}
            <label className="block text-[11px] font-bold text-slate-300">{t("Reason", "السبب")}<input value={reason} onChange={(e) => setReason(e.target.value)} data-testid="period-reason" className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500" /></label>
            {actErr && <p className="text-xs text-red-300" data-testid="period-act-err">{actErr}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setAct(null)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold">{t("Cancel", "إلغاء")}</button>
              <button type="button" onClick={() => void confirm()} disabled={busy} data-testid="period-confirm" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold disabled:opacity-50">{busy && <Loader2 size={13} className="animate-spin" />}{act.kind === "close" ? t("Close month", "إقفال الشهر") : t("Reopen month", "إعادة الفتح")}</button></div>
          </div>
        </div>)}
    </div>
  );
}
