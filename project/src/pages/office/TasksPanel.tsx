// =============================================================
// TasksPanel.tsx — مهام المكتب: تاريخ استحقاق، أولوية، تكرار، ربط بعميل/مورد. عربي/إنجليزي، بحث ذكي، فاتح/داكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Pencil, Plus, Repeat, RotateCcw, Search, Trash2 } from "lucide-react";
import { notify } from "../../components/Toaster";
import { confirmAsync } from "../../components/ConfirmDialog";
import DatePicker from "../../components/ui/DatePicker";
import SearchSelect from "../../components/ui/SearchSelect";
import { useLang } from "../../context/LanguageContext";
import { smartMatch } from "../lib/smartSearch";
import * as API from "./officeApi";
import { daysUntil } from "./officeLogic";
import { completeTask, filterTasks, isOverdue, taskCounts, taskSearchText, type OfficeTask, type Priority, type Recurrence, type TaskView } from "./tasksLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const LBL = "block text-[11px] font-bold text-slate-400 mb-1";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700";
type Form = { id: number | null; title: string; notes: string; due_on: string; priority: Priority; recurrence: Recurrence; party_id: number | null };
const blank: Form = { id: null, title: "", notes: "", due_on: "", priority: "normal", recurrence: "none", party_id: null };

export default function TasksPanel({ orgId, parties }: { orgId: number; parties: { id: number; name: string }[] }): JSX.Element {
  const { t } = useLang();
  const [tasks, setTasks] = useState<OfficeTask[]>([]);
  const [available, setAvailable] = useState(true);
  const [view, setView] = useState<TaskView>("open");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState(false);
  const load = useCallback(async () => { const r = await API.fetchTasks(orgId); setTasks(r.tasks); setAvailable(r.available); }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  const pn = useMemo(() => new Map(parties.map((p) => [p.id, p.name])), [parties]);
  const counts = useMemo(() => taskCounts(tasks), [tasks]);
  const shown = useMemo(() => filterTasks(tasks, view).filter((x) => !q.trim() || smartMatch(taskSearchText(x, x.party_id != null ? pn.get(x.party_id) : undefined), q)), [tasks, view, q, pn]);
  const VIEWS: [TaskView, string][] = [["open", t("Open", "المفتوحة")], ["today", t("Today", "اليوم")], ["overdue", t("Overdue", "المتأخرة")], ["done", t("Done", "المنجزة")]];
  const PR: Record<Priority, string> = { high: t("High", "عالية"), normal: t("Normal", "عادية"), low: t("Low", "منخفضة") };
  const RC: Record<Recurrence, string> = { none: t("Does not repeat", "لا تتكرر"), daily: t("Daily", "يوميًا"), weekly: t("Weekly", "أسبوعيًا"), monthly: t("Monthly", "شهريًا"), yearly: t("Yearly", "سنويًا") };

  const toggle = async (x: OfficeTask): Promise<void> => {
    const patch = x.status === "done" ? { status: "open" as const, due_on: x.due_on } : completeTask(x);
    if (await API.setTaskState(orgId, x.id, patch)) { if (x.status === "open" && patch.status === "open") notify(t("Done — next occurrence scheduled.", "تم — جُدولت المرة القادمة.")); void load(); } else notify(t("Could not update.", "تعذّر التحديث."));
  };
  const save = async (): Promise<void> => {
    if (!form) return; if (!form.title.trim()) { setErr(true); return; } setErr(false);
    const r = await API.saveTask(orgId, form.id, { title: form.title, notes: form.notes.trim() || null, due_on: form.due_on || null, priority: form.priority, recurrence: form.due_on ? form.recurrence : "none", party_id: form.party_id });
    if (!r.ok) { notify(t("Could not save: ", "تعذّر الحفظ: ") + (r.error ?? "")); return; }
    setForm(null); void load();
  };
  const del = async (x: OfficeTask): Promise<void> => { if (await confirmAsync(t(`Delete "${x.title}"?`, `حذف «${x.title}»؟`)) && (await API.deleteTask(orgId, x.id))) void load(); };

  if (!available) return <div className={`${CARD} p-4 text-sm text-amber-300`} role="alert" data-testid="tasks-unavailable">{t("Tasks are not set up yet. Ask the administrator to apply the setup script.", "المهام غير مفعّلة بعد. اطلب من المسؤول تطبيق سكربت الإعداد.")}</div>;

  return (
    <div className="space-y-3" data-testid="tasks-panel">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]"><Search size={14} className="absolute top-2.5 start-2.5 text-slate-400" /><input className={`${INPUT} ps-8`} placeholder={t("Search tasks…", "ابحث في المهام…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="tasks-search" /></div>
        {VIEWS.map(([k, l]) => <button key={k} onClick={() => setView(k)} className={`${BTN} ${view === k ? "!bg-blue-600 !text-white !border-blue-500" : ""}`} data-testid={`tasks-view-${k}`}>{l} ({counts[k]})</button>)}
        <button className={BTN} onClick={() => { setErr(false); setForm(blank); }} data-testid="tasks-new"><Plus size={13} />{t("New task", "مهمة جديدة")}</button>
      </div>
      {shown.length === 0 && <div className={`${CARD} p-6 text-center text-sm text-slate-300`} data-testid="tasks-empty">{t("No tasks here.", "لا توجد مهام هنا.")}</div>}
      <div className="space-y-2">
        {shown.map((x) => { const n = daysUntil(x.due_on); const late = isOverdue(x); return (
          <div key={x.id} className={`${CARD} p-3 flex items-start gap-3`} data-testid={`task-${x.id}`}>
            <button className={`${BTN} shrink-0`} onClick={() => void toggle(x)} aria-label={x.status === "done" ? t("Reopen", "إعادة فتح") : t("Complete", "إنجاز")} data-testid={`task-toggle-${x.id}`}>{x.status === "done" ? <RotateCcw size={13} /> : <Check size={13} />}</button>
            <div className="flex-1 min-w-0 space-y-0.5">
              <div className={`text-sm font-bold ${x.status === "done" ? "text-slate-400 line-through" : "text-slate-100"}`} dir="auto">{x.title}</div>
              {x.notes && <div className="text-xs text-slate-300" dir="auto">{x.notes}</div>}
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                {x.due_on && <span className={late ? "text-red-300 font-bold" : n === 0 ? "text-amber-300 font-bold" : ""}>{x.due_on}{late ? ` · ${t(`${-(n ?? 0)} days late`, `متأخرة ${-(n ?? 0)} يوم`)}` : n === 0 ? ` · ${t("today", "اليوم")}` : ""}</span>}
                <span className={x.priority === "high" ? "text-red-300" : ""}>{PR[x.priority]}</span>
                {x.recurrence !== "none" && <span className="inline-flex items-center gap-0.5"><Repeat size={11} />{RC[x.recurrence]}</span>}
                {x.party_id != null && pn.get(x.party_id) && <span>{pn.get(x.party_id)}</span>}
              </div>
            </div>
            <button className={BTN} onClick={() => { setErr(false); setForm({ id: x.id, title: x.title, notes: x.notes ?? "", due_on: x.due_on ?? "", priority: x.priority, recurrence: x.recurrence, party_id: x.party_id }); }} aria-label={t("Edit", "تعديل")}><Pencil size={13} /></button>
            <button className={`${BTN} !text-red-300`} onClick={() => void del(x)} aria-label={t("Delete", "حذف")}><Trash2 size={13} /></button>
          </div>); })}
      </div>
      {form && (
        <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-3" role="dialog" aria-modal="true" data-testid="task-form">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-3">
            <h3 className="font-bold text-white">{form.id == null ? t("New task", "مهمة جديدة") : t("Edit task", "تعديل مهمة")}</h3>
            <div><label className={LBL}>{t("Title", "العنوان")}</label><input className={INPUT} dir="auto" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="task-f-title" /></div>
            <div><label className={LBL}>{t("Details", "تفاصيل")}</label><textarea className={INPUT} rows={2} dir="auto" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className={LBL}>{t("Due date", "تاريخ الاستحقاق")}</label><DatePicker value={form.due_on} onChange={(e) => setForm({ ...form, due_on: e.target.value })} className={INPUT} /></div>
              <div><label className={LBL}>{t("Priority", "الأولوية")}</label><SearchSelect<string> value={form.priority} onChange={(v) => setForm({ ...form, priority: (v || "normal") as Priority })} options={(["high", "normal", "low"] as Priority[]).map((p) => ({ value: p, label: PR[p] }))} className={INPUT} /></div>
            </div>
            {form.due_on && <div><label className={LBL}>{t("Repeat", "التكرار")}</label><SearchSelect<string> value={form.recurrence} onChange={(v) => setForm({ ...form, recurrence: (v || "none") as Recurrence })} options={(Object.keys(RC) as Recurrence[]).map((r) => ({ value: r, label: RC[r] }))} className={INPUT} testId="task-f-rec" /></div>}
            {parties.length > 0 && <div><label className={LBL}>{t("Linked customer / supplier (optional)", "عميل / مورد مرتبط (اختياري)")}</label><SearchSelect<number> value={form.party_id ?? ""} onChange={(v) => setForm({ ...form, party_id: v === "" ? null : Number(v) })} options={parties.map((p) => ({ value: p.id, label: p.name }))} emptyLabel={t("— None —", "— بدون —")} className={INPUT} /></div>}
            {err && <div className="text-xs text-red-300" role="alert">{t("Title is required.", "العنوان مطلوب.")}</div>}
            <div className="flex justify-end gap-2"><button className={BTN} onClick={() => setForm(null)}>{t("Cancel", "إلغاء")}</button><button className={`${BTN} !bg-blue-600 !text-white !border-blue-500`} onClick={() => void save()} data-testid="task-save">{t("Save", "حفظ")}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
