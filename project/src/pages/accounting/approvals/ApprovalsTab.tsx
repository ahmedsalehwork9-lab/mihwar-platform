// =============================================================
// src/pages/accounting/approvals/ApprovalsTab.tsx
// صندوق الاعتمادات: القيود المنتظرة والمعتمدة غير المرحّلة، اعتماد أو إرجاع للمسودة بسبب، وسبب منع الاعتماد ظاهر.
// ثنائي اللغة RTL/LTR، بحث ذكي، فاتح/داكن. الخادم هو المرجع الملزم.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw, Search, ShieldCheck, Undo2, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { useAuth } from "../../../context/AuthContext";
import { smartMatch } from "../../lib/smartSearch";
import { approveEntry, fetchUserNames, getSettings, returnToDraft, type JSettings } from "../journal/journalApi";
import { fetchInbox } from "./approvalsApi";
import { ageDays, approveBlocker, blockerText, inboxKpis, sortInbox, type PendingEntry } from "./approvalsLogic";

type Props = { org: { id: number; name: string }; onOpenJournal?: () => void };
const fmt = (c: number) => (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const jv = (e: PendingEntry) => `JV-${e.entry_year}-${String(e.entry_no).padStart(4, "0")}`;

export default function ApprovalsTab({ org, onOpenJournal }: Props) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const auth = (useAuth() as unknown as { user: { id: string } | null; isAdmin: boolean; can: (p: string, a: "approve") => boolean }) ?? { user: null, isAdmin: false, can: () => false };
  const [rows, setRows] = useState<PendingEntry[]>([]); const [policy, setPolicy] = useState<JSettings | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [q, setQ] = useState(""); const [busyId, setBusyId] = useState<number | null>(null); const [rowErr, setRowErr] = useState<Record<number, string>>({});
  const [ret, setRet] = useState<PendingEntry | null>(null); const [reason, setReason] = useState(""); const [retErr, setRetErr] = useState("");
  const now = useMemo(() => new Date(), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const canApprove = auth.isAdmin || auth.can("accounting", "approve");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    const [r, s] = await Promise.all([fetchInbox(org.id), getSettings(org.id)]);
    if (r.error) { setErr(r.error); setLoading(false); return; }
    setRows(sortInbox(r.rows)); setPolicy(s);
    setNames(await fetchUserNames(r.rows.map((x) => x.created_by).filter(Boolean) as string[])); setLoading(false);
  }, [org.id]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => rows.filter((e) => smartMatch(q, jv(e), e.description || "", e.created_by ? names[e.created_by] || "" : "", e.approval_state === "pending" ? "pending منتظر" : "approved معتمد")), [rows, q, names]);
  const k = useMemo(() => inboxKpis(rows, now), [rows, now]);
  const blk = (e: PendingEntry) => approveBlocker(e, { userId: auth.user?.id ?? null, isAdmin: auth.isAdmin, canApprove, policy });

  const approve = async (e: PendingEntry) => {
    setBusyId(e.id); setRowErr((p) => ({ ...p, [e.id]: "" }));
    const r = await approveEntry(e.id, isRTL); setBusyId(null);
    if (!r.ok) { setRowErr((p) => ({ ...p, [e.id]: r.error || "error" })); return; }
    setMsg(t(`${jv(e)} approved.`, `تم اعتماد ${jv(e)}.`)); await load();
  };
  const doReturn = async () => {
    if (!ret) return; if (!reason.trim()) { setRetErr(t("A reason is required.", "السبب إلزامي.")); return; }
    setBusyId(ret.id); const r = await returnToDraft(ret.id, reason.trim(), isRTL); setBusyId(null);
    if (!r.ok) { setRetErr(r.error || "error"); return; }
    setMsg(t(`${jv(ret)} returned to draft.`, `أُعيد ${jv(ret)} إلى مسودة.`)); setRet(null); setReason(""); await load();
  };

  const kpi = "bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3";
  return (
    <div dir={dir} className="space-y-4" data-testid="approvals-tab">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-400"><ShieldCheck size={18} /></span>
        <div className="flex-1 min-w-[200px]"><h2 className="font-bold text-white">{t("Approvals", "الاعتمادات")}</h2>
          <p className="text-[11px] text-slate-400">{policy?.require_approval ? (policy.approval_over != null ? t(`Entries of ${policy.approval_over} or more need approval.`, `القيود بمبلغ ${policy.approval_over} فأكثر تحتاج اعتمادًا.`) : t("Every manual entry needs approval before posting.", "كل قيد يدوي يحتاج اعتمادًا قبل الترحيل.")) : t("Approval is not required — turn it on in the journal control settings.", "الاعتماد غير مطلوب — فعّله من إعدادات الرقابة في القيود.")}</p></div>
        {onOpenJournal && <button type="button" onClick={onOpenJournal} className="px-4 py-2 rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-bold">{t("Journal entries", "قيود اليومية")}</button>}
        <button type="button" onClick={() => void load()} disabled={loading} data-testid="appr-reload" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs disabled:opacity-50">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{t("Refresh", "تحديث")}</button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="appr-kpis">
        <div className={kpi}><div className="text-[11px] text-slate-400">{t("Awaiting approval", "بانتظار الاعتماد")}</div><div className="text-xl font-bold text-amber-300 font-mono" dir="ltr" data-testid="kpi-pending">{k.pending}</div></div>
        <div className={kpi}><div className="text-[11px] text-slate-400">{t("Approved, not posted", "معتمدة غير مرحّلة")}</div><div className="text-xl font-bold text-sky-300 font-mono" dir="ltr">{k.approved}</div></div>
        <div className={kpi}><div className="text-[11px] text-slate-400">{t("Pending amount", "مبلغ المنتظر")}</div><div className="text-xl font-bold text-slate-100 font-mono" dir="ltr">{fmt(k.pendingCents)}</div></div>
        <div className={kpi}><div className="text-[11px] text-slate-400">{t("Oldest (days)", "أقدم طلب (يوم)")}</div><div className={`text-xl font-bold font-mono ${k.oldestDays >= 3 ? "text-red-300" : "text-slate-100"}`} dir="ltr">{k.oldestDays}</div></div>
      </div>
      {!canApprove && <p className="text-[11px] text-amber-300" data-testid="appr-noperm">{t("You can view only — you do not have approval permission.", "للعرض فقط — ليست لديك صلاحية الاعتماد.")}</p>}
      {msg && <p className="text-xs text-emerald-300" data-testid="appr-msg">{msg}</p>}
      {err && <p className="text-sm text-red-300" data-testid="appr-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}

      <div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search entry no., description, creator…", "ابحث برقم القيد أو البيان أو المنشئ…")} data-testid="appr-search" aria-label={t("Search", "بحث")} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white ps-9 pe-3 py-2 text-sm outline-none focus:border-blue-500" /></div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-xs min-w-[720px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Entry", "القيد")}</th><th className="px-3 py-2 text-start">{t("Date", "التاريخ")}</th><th className="px-3 py-2 text-start">{t("Created by", "المنشئ")}</th><th className="px-3 py-2 text-end">{t("Amount", "المبلغ")}</th><th className="px-3 py-2 text-end">{t("Age (days)", "العمر (يوم)")}</th><th className="px-3 py-2 text-start">{t("Status", "الحالة")}</th><th className="px-3 py-2 text-end">{t("Action", "إجراء")}</th></tr></thead>
          <tbody className="divide-y divide-slate-800">
            {shown.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400" data-testid="appr-empty">{loading ? t("Loading…", "جارٍ التحميل…") : t("Nothing awaiting approval.", "لا توجد قيود بانتظار الاعتماد.")}</td></tr>}
            {shown.map((e) => { const b = blk(e); const pend = e.approval_state === "pending"; return (
              <tr key={e.id} data-testid="appr-row" data-state={e.approval_state}>
                <td className="px-3 py-2"><span className="font-mono text-slate-100" dir="ltr">{jv(e)}</span>{e.description && <div className="text-[11px] text-slate-400 max-w-[240px] truncate">{e.description}</div>}</td>
                <td className="px-3 py-2 font-mono text-slate-300" dir="ltr">{e.date}</td>
                <td className="px-3 py-2 text-slate-200">{e.created_by ? names[e.created_by] || e.created_by.slice(0, 8) : "—"}</td>
                <td className="px-3 py-2 text-end font-mono text-slate-100" dir="ltr">{fmt(e.totalCents)}{e.attachments > 0 && <span className="text-[10px] text-slate-400"> · 📎{e.attachments}</span>}</td>
                <td className={`px-3 py-2 text-end font-mono ${ageDays(e.created_at, now) >= 3 ? "text-red-300" : "text-slate-200"}`} dir="ltr">{ageDays(e.created_at, now)}</td>
                <td className="px-3 py-2"><span className={`inline-flex text-[11px] font-bold border rounded-full px-2 py-0.5 ${pend ? "text-amber-300 border-amber-500/40 bg-amber-500/10" : "text-sky-300 border-sky-500/40 bg-sky-500/10"}`}>{pend ? t("Pending", "منتظر") : t("Approved", "معتمد")}</span></td>
                <td className="px-3 py-2 text-end">
                  <div className="inline-flex items-center gap-2 justify-end">
                    {pend && <button type="button" onClick={() => void approve(e)} disabled={!!b || busyId === e.id} title={blockerText(b, isRTL)} data-testid="appr-approve" className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-40">{busyId === e.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}{t("Approve", "اعتماد")}</button>}
                    {canApprove && <button type="button" onClick={() => { setRet(e); setReason(""); setRetErr(""); }} data-testid="appr-return" className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border border-amber-500/40 text-amber-200 hover:bg-amber-500/10 font-bold"><Undo2 size={12} />{t("Return", "إرجاع")}</button>}
                  </div>
                  {pend && b && <div className="text-[11px] text-amber-300 mt-1" data-testid="appr-why">{blockerText(b, isRTL)}</div>}
                  {rowErr[e.id] && <div className="text-[11px] text-red-300 mt-1" data-testid="appr-row-err">{rowErr[e.id]}</div>}
                </td>
              </tr>); })}
          </tbody></table>
      </div>

      {ret && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" data-testid="appr-dialog">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-3" dir={dir}>
            <div className="flex items-center justify-between"><h3 className="font-bold text-white">{t(`Return ${jv(ret)} to draft`, `إرجاع ${jv(ret)} إلى مسودة`)}</h3><button type="button" onClick={() => setRet(null)} aria-label={t("Close dialog", "إغلاق")} className="text-slate-400 hover:text-white"><X size={16} /></button></div>
            <p className="text-xs text-slate-300">{t("The entry goes back to draft so its creator can edit it. The reason is recorded in the audit log.", "يعود القيد إلى مسودة ليعدّله منشئه، ويُسجَّل السبب في سجل التدقيق.")}</p>
            <label className="block text-[11px] font-bold text-slate-300">{t("Reason", "السبب")}<input value={reason} onChange={(e) => setReason(e.target.value)} data-testid="appr-reason" className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500" /></label>
            {retErr && <p className="text-xs text-red-300" data-testid="appr-ret-err">{retErr}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setRet(null)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold">{t("Cancel", "إلغاء")}</button>
              <button type="button" onClick={() => void doReturn()} disabled={busyId === ret.id} data-testid="appr-ret-confirm" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-50">{busyId === ret.id && <Loader2 size={13} className="animate-spin" />}{t("Return to draft", "إرجاع للمسودة")}</button></div>
          </div>
        </div>)}
    </div>
  );
}
