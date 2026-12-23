// =============================================================
// src/pages/accounting/period/BranchLocks.tsx
// «إقفال الفترة لكل فرع» — يُغلق فرع بمفرده دون إيقاف بقية الفروع. التغيير للمدير فقط وبسبب إلزامي؛ العرض لمن له صلاحية المحاسبة.
// ثنائي اللغة RTL/LTR، بحث ذكي، منتقي التاريخ المشترك، فاتح/داكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Lock, Search, Unlock, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import DatePicker from "../../../components/ui/DatePicker";
import { smartMatch } from "../../lib/smartSearch";
import { buildBranchRows, checkMessage, friendlyBranchLockError, validateThrough } from "./branchLockLogic";
import type { BranchLockRow } from "./branchLockLogic";
import { fetchBranchLocks, setBranchLock } from "./periodApi";

type Props = { orgId: number; branches: { id: number; name?: string | null }[]; canEdit: boolean; today: string; orgLock: string | null };
type Act = { kind: "close" | "reopen"; row: BranchLockRow };

export default function BranchLocks({ orgId, branches, canEdit, today, orgLock }: Props) {
  const { t, isRTL } = useLang();
  const [locks, setLocks] = useState<Map<number, string>>(new Map());
  const [q, setQ] = useState(""); const [act, setAct] = useState<Act | null>(null);
  const [through, setThrough] = useState(""); const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const load = useCallback(async () => { setLocks(await fetchBranchLocks(orgId)); }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  const rows = useMemo(() => buildBranchRows(branches, locks), [branches, locks]);
  const shown = useMemo(() => rows.filter((r) => smartMatch(q, r.name, r.lock ? "مقفل closed" : "مفتوح open")), [rows, q]);

  const open = (kind: Act["kind"], row: BranchLockRow): void => { setAct({ kind, row }); setErr(""); setMsg(""); setThrough(""); setReason(""); };
  const confirm = async (): Promise<void> => {
    if (!act) return;
    if (act.kind === "close") { const c = validateThrough(through, today, act.row.lock); if (c) { setErr(checkMessage(c, isRTL)); return; } }
    if (!reason.trim()) { setErr(t("A reason is required.", "السبب إلزامي.")); return; }
    setBusy(true); setErr("");
    const r = await setBranchLock(orgId, act.row.id, act.kind === "close" ? through : null, reason.trim());
    setBusy(false);
    if (!r.ok) { setErr(friendlyBranchLockError(r.error || "", isRTL)); return; }
    setMsg(act.kind === "close" ? t(`${act.row.name}: closed through ${through}.`, `${act.row.name}: أُقفل حتى ${through}.`) : t(`${act.row.name}: reopened.`, `${act.row.name}: أُعيد فتحه.`));
    setAct(null); await load();
  };

  return (
    <div className="space-y-3" data-testid="branch-locks" dir={isRTL ? "rtl" : "ltr"}>
      <div>
        <h3 className="font-bold text-white text-sm">{t("Per-branch period lock", "إقفال الفترة لكل فرع")}</h3>
        <p className="text-[11px] text-slate-400">{t("Close one branch without stopping the others. The company-wide lock above still applies to every branch.", "أقفل فرعًا بمفرده دون إيقاف بقية الفروع. إقفال المنشأة أعلاه يسري على كل الفروع كما هو.")}{orgLock ? ` ${t("Company lock:", "إقفال المنشأة:")} ${orgLock}` : ""}</p>
      </div>
      {msg && <p className="text-xs text-emerald-300" data-testid="bl-msg">{msg}</p>}
      <div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search branch or status…", "ابحث بالفرع أو الحالة…")} aria-label={t("Search", "بحث")} data-testid="bl-search" className="w-full bg-slate-950 border border-slate-800 rounded-xl ps-9 pe-3 py-2 text-xs text-slate-100" /></div>
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-xs min-w-[480px]">
          <thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Branch", "الفرع")}</th><th className="px-3 py-2 text-start">{t("Status", "الحالة")}</th><th className="px-3 py-2 text-end">{t("Action", "إجراء")}</th></tr></thead>
          <tbody className="divide-y divide-slate-800">
            {shown.length === 0 && <tr><td colSpan={3} className="px-3 py-5 text-center text-slate-400" data-testid="bl-empty">{t("No branches.", "لا توجد فروع.")}</td></tr>}
            {shown.map((r) => (
              <tr key={r.id} data-testid="bl-row" data-branch={r.id} data-locked={r.lock ? "1" : "0"}>
                <td className="px-3 py-2 text-slate-100 font-bold">{r.name}</td>
                <td className="px-3 py-2">{r.lock
                  ? <span className="inline-flex items-center gap-1 text-[11px] font-bold border rounded-full px-2 py-0.5 text-amber-300 border-amber-500/40 bg-amber-500/10"><Lock size={11} />{t("Closed through", "مقفل حتى")} <span dir="ltr" className="font-mono">{r.lock}</span></span>
                  : <span className="inline-flex items-center gap-1 text-[11px] font-bold border rounded-full px-2 py-0.5 text-emerald-300 border-emerald-500/40 bg-emerald-500/10"><Unlock size={11} />{t("Open", "مفتوح")}</span>}</td>
                <td className="px-3 py-2 text-end">{canEdit && (<div className="inline-flex gap-1.5">
                  <button type="button" onClick={() => open("close", r)} data-testid="bl-close" className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold">{r.lock ? t("Extend", "تمديد الإقفال") : t("Close", "إقفال")}</button>
                  {r.lock && <button type="button" onClick={() => open("reopen", r)} data-testid="bl-reopen" className="px-3 py-1 rounded-lg border border-amber-500/40 text-amber-200 hover:bg-amber-500/10 font-bold">{t("Reopen", "إعادة فتح")}</button>}
                </div>)}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      {act && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" data-testid="bl-dialog">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-3" dir={isRTL ? "rtl" : "ltr"}>
            <div className="flex items-center justify-between"><h3 className="font-bold text-white">{act.kind === "close" ? t(`Close ${act.row.name}`, `إقفال ${act.row.name}`) : t(`Reopen ${act.row.name}`, `إعادة فتح ${act.row.name}`)}</h3><button type="button" onClick={() => setAct(null)} aria-label={t("Close", "إغلاق")} className="text-slate-400 hover:text-white"><X size={16} /></button></div>
            <p className="text-xs text-slate-300">{act.kind === "close" ? t("After closing, no one can post, edit, move or delete this branch's entries dated up to the chosen day. Other branches are unaffected.", "بعد الإقفال لا يمكن لأحد ترحيل أو تعديل أو نقل أو حذف قيود هذا الفرع المؤرخة حتى اليوم المختار. بقية الفروع لا تتأثر.") : t("This branch's lock is removed entirely.", "يُرفع إقفال هذا الفرع بالكامل.")}</p>
            {act.kind === "close" && <label className="block text-[11px] font-bold text-slate-300">{t("Closed through (inclusive)", "مقفل حتى (شامل)")}<DatePicker className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100" value={through} onChange={(e) => setThrough(e.target.value)} data-testid="bl-through" /></label>}
            <label className="block text-[11px] font-bold text-slate-300">{t("Reason", "السبب")}<input value={reason} onChange={(e) => setReason(e.target.value)} data-testid="bl-reason" className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100" /></label>
            {err && <p className="text-xs text-red-300" data-testid="bl-err">{err}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setAct(null)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold">{t("Cancel", "إلغاء")}</button>
              <button type="button" onClick={() => void confirm()} disabled={busy} data-testid="bl-confirm" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold disabled:opacity-50">{busy && <Loader2 size={13} className="animate-spin" />}{t("Confirm", "تأكيد")}</button></div>
          </div>
        </div>)}
    </div>
  );
}
