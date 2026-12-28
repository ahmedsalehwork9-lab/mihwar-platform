// =============================================================
// platformHomeLogic.ts — القرارات المعلّقة لأدمن المنصة في الرئيسية (منطق نقي).
// =============================================================
export type PendingKey = "subscription" | "branch" | "user" | "trial";
export type PendingCounts = Record<PendingKey, number | null>;
export type PendingItem = { key: PendingKey; page: string; ar: string; en: string; count: number };

const META: Record<PendingKey, { page: string; ar: string; en: string }> = {
  subscription: { page: "subscription-requests", ar: "طلبات اشتراك جديدة", en: "New subscription requests" },
  branch: { page: "branch-requests", ar: "طلبات إضافة فرع", en: "Add-branch requests" },
  user: { page: "branch-requests", ar: "طلبات إضافة موظف", en: "Add-employee requests" },
  trial: { page: "account-status", ar: "حسابات تجربتها تنتهي خلال 7 أيام أو انتهت", en: "Trials ending within 7 days or already ended" },
};
/** البنود ذات العدد > 0 فقط، بترتيب ثابت. العدد المجهول (null = تعذّر الجلب) لا يُعرض كصفر. */
export function pendingItems(c: PendingCounts): PendingItem[] {
  return (["subscription", "branch", "user", "trial"] as PendingKey[]).filter((k) => (c[k] ?? 0) > 0).map((k) => ({ key: k, ...META[k], count: c[k] as number }));
}
export const pendingTotal = (c: PendingCounts): number => (["subscription", "branch", "user", "trial"] as PendingKey[]).reduce((s, k) => s + (c[k] ?? 0), 0);
export const anyUnknown = (c: PendingCounts): boolean => (["subscription", "branch", "user", "trial"] as PendingKey[]).some((k) => c[k] == null);

export type TrialRow = { subscription_status: string | null; trial_ends_at: string | null; is_internal: boolean | null; timezone: string | null };
/** عدد المجموعات التجريبية (غير الداخلية) التي تنتهي خلال withinDays يومًا أو انتهت فعلًا. التجربة بلا تاريخ لا تُحسب. */
export function trialsNeedingAttention(rows: TrialRow[], daysLeftOf: (r: TrialRow) => number | null, withinDays = 7): number {
  return rows.filter((r) => r.subscription_status === "trial" && !r.is_internal && (() => { const d = daysLeftOf(r); return d != null && d <= withinDays; })()).length;
}
