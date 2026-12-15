// =============================================================
// collectionLogic.ts — مهام التحصيل من أعمار الديون + أعداد تنبيهات الرئيسية. دوال نقية.
// لا تُنشأ مهمة لعميل لديه مهمة تحصيل مفتوحة (التمييز بعلامة في الملاحظات).
// =============================================================
import { expiryAlerts, type OfficeItem } from "./officeLogic";
import { taskCounts, type OfficeTask } from "./tasksLogic";
import type { TaskInput } from "./officeApi";

export const COLLECT_MARK = "[AUTO:collect]";

export type CollectRow = { party: { id: number; name: string; type: string }; balance: number; overdue: number; aging: { d90p: number } | null };
export type Candidate = { partyId: number; name: string; balance: number; overdue: number; over90: number };

const money = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const isCollectionTask = (t: Pick<OfficeTask, "notes">): boolean => !!t.notes && t.notes.includes(COLLECT_MARK);

/** عملاء متأخرون بلا مهمة تحصيل مفتوحة، الأكبر تأخرًا أولًا */
export function collectionCandidates(rows: CollectRow[], tasks: OfficeTask[], minOverdue = 0.005): { fresh: Candidate[]; skipped: number } {
  const open = new Set(tasks.filter((t) => t.status === "open" && isCollectionTask(t) && t.party_id != null).map((t) => t.party_id as number));
  const fresh: Candidate[] = []; let skipped = 0;
  for (const r of rows) {
    if (r.party.type !== "customer" || !(r.overdue > minOverdue) || !(r.balance > 0)) continue;
    if (open.has(r.party.id)) { skipped++; continue; }
    fresh.push({ partyId: r.party.id, name: r.party.name, balance: r.balance, overdue: r.overdue, over90: r.aging?.d90p ?? 0 });
  }
  fresh.sort((a, b) => b.overdue - a.overdue);
  return { fresh, skipped };
}

/** مدخلات المهمة: تستحق اليوم، وأولويتها عالية إن وُجد متأخر فوق 90 يومًا */
export function collectionTaskInput(c: Candidate, today: string, lang: "ar" | "en"): TaskInput {
  const ar = lang === "ar";
  return {
    title: ar ? `تحصيل متأخرات: ${c.name}` : `Collect overdue: ${c.name}`,
    notes: `${COLLECT_MARK} ${ar ? `الرصيد ${money(c.balance)} — المتأخر ${money(c.overdue)}${c.over90 > 0.004 ? ` — منه فوق 90 يومًا ${money(c.over90)}` : ""}` : `Balance ${money(c.balance)} — overdue ${money(c.overdue)}${c.over90 > 0.004 ? ` — over 90 days ${money(c.over90)}` : ""}`}`,
    due_on: today, priority: c.over90 > 0.004 ? "high" : "normal", recurrence: "none", party_id: c.partyId,
  };
}

export type OfficeAttention = { tasks: number; docs: number };
/** المهام المتأخرة أو المستحقة اليوم + المستندات المنتهية أو القريبة من الانتهاء */
export function officeAttentionCounts(tasks: OfficeTask[], items: OfficeItem[], today: Date = new Date()): OfficeAttention {
  const c = taskCounts(tasks, today);
  return { tasks: c.overdue + c.today, docs: expiryAlerts(items.filter((i) => i.kind === "document"), today).length };
}
