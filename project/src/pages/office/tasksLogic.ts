// =============================================================
// tasksLogic.ts — منطق نقي لمهام المكتب: الحالة، التكرار، الترتيب، التصفية.
// =============================================================
import { daysUntil } from "./officeLogic";

export type Priority = "low" | "normal" | "high";
export type Recurrence = "none" | "daily" | "weekly" | "monthly" | "yearly";
export type OfficeTask = {
  id: number; organization_id: number; title: string; notes: string | null; due_on: string | null;
  priority: Priority; status: "open" | "done"; recurrence: Recurrence; party_id: number | null; updated_at?: string;
};
export type TaskView = "open" | "today" | "overdue" | "done";

const pad = (n: number): string => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number): string => `${y}-${pad(m + 1)}-${pad(d)}`;
const dim = (y: number, m: number): number => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** التاريخ التالي للمهمة المتكررة (نهاية الشهر تُقصّ: 31 يناير → 28/29 فبراير). null إن لم تتكرر أو التاريخ غير صالح */
export function nextDue(due: string | null, rec: Recurrence): string | null {
  if (!due || rec === "none" || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const [y, m, d] = due.split("-").map(Number);
  if (rec === "daily" || rec === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d + (rec === "daily" ? 1 : 7)));
    return iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  }
  if (rec === "monthly") { const mm = m - 1 + 1; const yy = y + Math.floor(mm / 12); const m2 = mm % 12; return iso(yy, m2, Math.min(d, dim(yy, m2))); }
  return iso(y + 1, m - 1, Math.min(d, dim(y + 1, m - 1)));
}

/** إكمال مهمة: المتكررة تبقى مفتوحة بتاريخ تالٍ (بعد اليوم إن كانت متأخرة)، وغيرها تُغلق */
export function completeTask(t: OfficeTask, today: Date = new Date()): { status: "open" | "done"; due_on: string | null } {
  let n = nextDue(t.due_on, t.recurrence);
  if (n == null) return { status: "done", due_on: t.due_on };
  for (let i = 0; i < 400 && (daysUntil(n, today) ?? 1) <= 0; i++) { const x = nextDue(n, t.recurrence); if (!x) break; n = x; }
  return { status: "open", due_on: n };
}

export function isOverdue(t: OfficeTask, today: Date = new Date()): boolean { return t.status === "open" && (daysUntil(t.due_on, today) ?? 0) < 0; }
export function isToday(t: OfficeTask, today: Date = new Date()): boolean { return t.status === "open" && daysUntil(t.due_on, today) === 0; }

const PR: Record<Priority, number> = { high: 0, normal: 1, low: 2 };
export function sortTasks(list: OfficeTask[], today: Date = new Date()): OfficeTask[] {
  const d = (x: OfficeTask): number => (x.status === "done" ? 1e9 + 1 : daysUntil(x.due_on, today) ?? 1e9);
  return [...list].sort((a, b) => d(a) - d(b) || PR[a.priority] - PR[b.priority] || b.id - a.id);
}

export function filterTasks(list: OfficeTask[], view: TaskView, today: Date = new Date()): OfficeTask[] {
  const f = list.filter((x) => view === "done" ? x.status === "done" : view === "open" ? x.status === "open" : view === "today" ? isToday(x, today) : isOverdue(x, today));
  return sortTasks(f, today);
}

export function taskCounts(list: OfficeTask[], today: Date = new Date()): Record<TaskView, number> {
  return { open: list.filter((x) => x.status === "open").length, today: list.filter((x) => isToday(x, today)).length, overdue: list.filter((x) => isOverdue(x, today)).length, done: list.filter((x) => x.status === "done").length };
}

export function taskSearchText(t: OfficeTask, partyName?: string): string { return [t.title, t.notes, partyName].filter(Boolean).join(" "); }
