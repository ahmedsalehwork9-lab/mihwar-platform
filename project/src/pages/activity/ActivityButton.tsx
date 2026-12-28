// =============================================================
// ActivityButton.tsx — زر «سجل النشاط» لأي مستند: نافذة بخط زمني (من فعل ماذا ومتى). عربي/إنجليزي، RTL/LTR، وضوح في الوضعين.
// =============================================================
import { useEffect, useState } from "react";
import { Ban, Clock, FilePlus2, History, Pencil, Printer, RefreshCw, Send, X } from "lucide-react";
import { useBackClose } from "../../components/navGuards";
import { useLang } from "../../context/LanguageContext";
import { fetchActivity } from "./activityApi";
import { describeActivity, fmtAt, type ActivityRow, type Described, type DocType } from "./activityLogic";

const ICON: Record<Described["icon"], JSX.Element> = { create: <FilePlus2 size={14} />, status: <RefreshCw size={14} />, edit: <Pencil size={14} />, print: <Printer size={14} />, share: <Send size={14} />, cancel: <Ban size={14} /> };
const TONE: Record<Described["icon"], string> = { create: "bg-emerald-500/20 text-emerald-300", status: "bg-blue-500/20 text-blue-300", edit: "bg-amber-500/20 text-amber-300", print: "bg-slate-600/40 text-slate-200", share: "bg-sky-500/20 text-sky-300", cancel: "bg-red-500/20 text-red-300" };

function Dialog({ orgId, docType, docId, title, onClose }: { orgId: number; docType: DocType; docId: number; title: string; onClose: () => void }) {
  const { t, lang, isRTL } = useLang(); useBackClose(onClose);
  const [rows, setRows] = useState<ActivityRow[] | null>(null); const [err, setErr] = useState<string | null>(null); const [unsupported, setUnsupported] = useState(false);
  useEffect(() => { let alive = true; void fetchActivity(orgId, docType, docId).then((r) => { if (!alive) return; if (r.ok) setRows(r.rows); else if (r.missing) setUnsupported(true); else setErr(r.error); }); return () => { alive = false; }; }, [orgId, docType, docId]);
  const L = lang === "en" ? "en" : "ar";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" dir={isRTL ? "rtl" : "ltr"} onClick={onClose} data-testid="activity-dialog">
      <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2"><h3 className="font-bold flex items-center gap-2"><History size={16} />{t("Activity log", "سجل النشاط")} <span dir="ltr" className="text-slate-400 text-sm">{title}</span></h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:text-white" aria-label={t("Close", "إغلاق")}><X size={16} /></button></div>
        {unsupported ? <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="activity-unsupported">{t("The activity log is not enabled on the server yet.", "سجل النشاط غير مفعّل على الخادم بعد.")}</div>
          : err ? <div className="text-xs text-red-300">{err}</div>
          : rows == null ? <div className="p-6 text-center text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div>
          : rows.length === 0 ? <div className="p-6 text-center text-slate-400 text-sm" data-testid="activity-empty">{t("No recorded activity (older documents were created before logging started).", "لا نشاط مسجَّل (المستندات الأقدم أُنشئت قبل بدء التسجيل).")}</div>
          : <ol className="space-y-2" data-testid="activity-list">{rows.map((r) => { const d = describeActivity(r, L); return (
              <li key={r.id} className="flex gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3">
                <span className={`mt-0.5 h-7 w-7 shrink-0 rounded-full flex items-center justify-center ${TONE[d.icon]}`}>{ICON[d.icon]}</span>
                <div className="min-w-0 flex-1"><div className="text-sm font-bold">{d.title}</div>{d.detail && <div className="text-xs text-slate-300 break-words">{d.detail}</div>}
                  <div className="mt-1 text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap"><Clock size={11} />{fmtAt(r.at, L)}<span>·</span><span>{r.actorName || (r.actor ? r.actor.slice(0, 8) : t("System", "النظام"))}</span></div></div>
              </li>); })}</ol>}
      </div>
    </div>
  );
}

export default function ActivityButton({ orgId, docType, docId, title, className, compact }: { orgId: number | null | undefined; docType: DocType; docId: number; title: string; className?: string; compact?: boolean }) {
  const { t } = useLang(); const [open, setOpen] = useState(false);
  if (!orgId) return null;
  return (<>
    <button type="button" title={t("Activity log", "سجل النشاط")} aria-label={t("Activity log", "سجل النشاط")} data-testid="activity-btn" onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      className={className ?? "inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold"}><History size={13} />{!compact && t("Activity", "النشاط")}</button>
    {open && <span onClick={(e) => e.stopPropagation()}><Dialog orgId={orgId} docType={docType} docId={docId} title={title} onClose={() => setOpen(false)} /></span>}
  </>);
}
