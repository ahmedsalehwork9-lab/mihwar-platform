// =============================================================
// platformHomeLogic.ts — القرارات المعلّقة لأدمن المنصة في الرئيسية (منطق نقي).
// =============================================================
export type PendingKey = "subscription" | "branch" | "user";
export type PendingCounts = Record<PendingKey, number | null>;
export type PendingItem = { key: PendingKey; page: string; ar: string; en: string; count: number };

const META: Record<PendingKey, { page: string; ar: string; en: string }> = {
  subscription: { page: "subscription-requests", ar: "طلبات اشتراك جديدة", en: "New subscription requests" },
  branch: { page: "branch-requests", ar: "طلبات إضافة فرع", en: "Add-branch requests" },
  user: { page: "branch-requests", ar: "طلبات إضافة موظف", en: "Add-employee requests" },
};
/** البنود ذات العدد > 0 فقط، بترتيب ثابت. العدد المجهول (null = تعذّر الجلب) لا يُعرض كصفر. */
export function pendingItems(c: PendingCounts): PendingItem[] {
  return (["subscription", "branch", "user"] as PendingKey[]).filter((k) => (c[k] ?? 0) > 0).map((k) => ({ key: k, ...META[k], count: c[k] as number }));
}
export const pendingTotal = (c: PendingCounts): number => (["subscription", "branch", "user"] as PendingKey[]).reduce((s, k) => s + (c[k] ?? 0), 0);
export const anyUnknown = (c: PendingCounts): boolean => (["subscription", "branch", "user"] as PendingKey[]).some((k) => c[k] == null);
