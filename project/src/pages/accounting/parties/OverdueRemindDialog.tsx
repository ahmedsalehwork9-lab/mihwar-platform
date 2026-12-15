// =============================================================
// OverdueRemindDialog.tsx — قائمة العملاء المتأخرين مع تذكير واتساب متتالٍ وتسجيل من تم تذكيرهم.
// المستخدم يضغط إرسال في واتساب بنفسه لكل عميل؛ لا إرسال تلقائي.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { Check, ListChecks, MessageCircle, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { loadReminded, markReminded, type OverdueItem, type RemindedMap } from "./reminderLogic";

type Props = { orgId: number; items: OverdueItem[]; today: string; onClose: () => void; /** إنشاء مهام تحصيل للمتأخرين في مركز المكتب */ onCreateTasks?: () => Promise<void> };
const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function OverdueRemindDialog({ orgId, items, today, onClose, onCreateTasks }: Props): JSX.Element {
  const { t, lang } = useLang(); const ar = lang !== "en";
  const [done, setDone] = useState<RemindedMap>(() => loadReminded(orgId));
  const [hideDone, setHideDone] = useState(false);
  const [taskBusy, setTaskBusy] = useState(false);
  useEffect(() => { const h = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  const shown = useMemo(() => (hideDone ? items.filter((i) => done[String(i.id)] !== today) : items), [items, done, hideDone, today]);
  const total = useMemo(() => shown.reduce((s, i) => s + i.overdue, 0), [shown]);
  const send = (i: OverdueItem): void => { window.open(i.link, "_blank", "noopener"); setDone(markReminded(orgId, i.id, today)); };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" dir={ar ? "rtl" : "ltr"}>
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl space-y-3 max-h-[90vh] flex flex-col" data-testid="od-dialog">
        <div className="flex items-center justify-between"><h3 className="font-bold flex items-center gap-2"><MessageCircle size={16} className="text-emerald-400" />{t("Overdue customers — WhatsApp reminders", "العملاء المتأخرون — تذكير واتساب")}</h3><button type="button" onClick={onClose} aria-label={t("Close", "إغلاق")} className="text-slate-400 hover:text-white"><X size={16} /></button></div>
        <p className="text-[11px] text-slate-300 bg-slate-800/60 border border-slate-700 rounded-lg p-2">{t("Each button opens WhatsApp with a ready message; you press Send yourself. Customers without a valid mobile number are not listed.", "كل زر يفتح واتساب برسالة جاهزة وتضغط «إرسال» بنفسك. العملاء بلا رقم جوال صالح لا يظهرون.")}</p>
        <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} data-testid="od-hide" />{t("Hide those reminded today", "إخفاء من تم تذكيرهم اليوم")}</label>
        <div className="overflow-y-auto flex-1 rounded-xl border border-slate-700">
          {shown.length === 0 ? <div className="p-6 text-center text-sm text-slate-400" data-testid="od-empty">{t("No overdue customers to remind.", "لا يوجد عملاء متأخرون للتذكير.")}</div> : (
            <table className="w-full text-sm"><thead className="bg-slate-950 text-xs text-slate-400"><tr><th className="p-2 text-start">{t("Customer", "العميل")}</th><th className="p-2 text-end">{t("Balance", "الرصيد")}</th><th className="p-2 text-end">{t("Overdue", "المتأخر")}</th><th className="p-2 text-center">{t("Reminded", "آخر تذكير")}</th><th className="p-2" /></tr></thead>
              <tbody>{shown.map((i) => { const d = done[String(i.id)]; return (
                <tr key={i.id} className="border-t border-slate-800" data-testid="od-row">
                  <td className="p-2"><div className="font-semibold">{i.name}</div><div className="text-[11px] text-slate-400" dir="ltr">{i.phone}</div></td>
                  <td className="p-2 text-end font-mono tabular-nums" dir="ltr">{money(i.balance)}</td>
                  <td className="p-2 text-end font-mono tabular-nums text-red-300" dir="ltr">{money(i.overdue)}</td>
                  <td className="p-2 text-center text-xs text-slate-300" dir="ltr">{d ? <span className="inline-flex items-center gap-1 text-emerald-300"><Check size={12} />{d}</span> : "—"}</td>
                  <td className="p-2 text-center"><button type="button" onClick={() => send(i)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold" data-testid="od-send"><MessageCircle size={13} />{d ? t("Again", "إعادة") : t("Remind", "تذكير")}</button></td>
                </tr>); })}</tbody></table>)}
        </div>
        <div className="flex items-center justify-between text-xs text-slate-300"><span>{shown.length} {t("customer(s)", "عميل")}</span><span>{t("Total overdue", "إجمالي المتأخر")}: <b className="font-mono tabular-nums text-red-300" dir="ltr">{money(total)}</b></span>{onCreateTasks && <button type="button" disabled={taskBusy || items.length === 0} onClick={() => { setTaskBusy(true); void onCreateTasks().finally(() => setTaskBusy(false)); }} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-600 bg-slate-800 text-slate-100 text-xs font-bold hover:bg-slate-700 disabled:opacity-50" data-testid="od-create-tasks"><ListChecks size={13} />{t("Create collection tasks", "إنشاء مهام تحصيل")}</button>}</div>
      </div>
    </div>
  );
}
