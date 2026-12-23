// =============================================================
// src/context/branchScope.ts
// تقييد موظف الفرع بفروعه (منطق نقي). يطابق الدالة my_branch_scope() في قاعدة البيانات:
// المقيَّد = دور employee، ليس مدير منصة، ولا مالك منشأة، ولا عضو مجموعة.
// الخادم هو الحارس الفعلي؛ هذا المنطق يمنع الواجهة من عرض «كل الفروع» ويثبّت فرعه.
// =============================================================
export type BranchLockInput = { isAdmin: boolean; role: string | null; isOrgMember: boolean; ownsShop: boolean; lookupFailed: boolean };

export function isBranchLocked(i: BranchLockInput): boolean {
  if (i.isAdmin || i.role !== "employee") return false;
  if (i.lookupFailed) return true; // الفشل المُغلق: التقييد لا يوسّع صلاحية أحد
  return !i.isOrgMember && !i.ownsShop;
}

/** الفلتر الفعلي: المقيَّد لا يكون فلتره فارغًا (= كل الفروع) أبدًا. */
export const effectiveBranchFilter = (locked: boolean, filter: number | null, activeBranch: number | null): number | null =>
  locked ? (filter ?? activeBranch) : filter;

/** القيمة التي يُسمح بتعيينها كفلتر. */
export const nextBranchFilter = (locked: boolean, requested: number | null, activeBranch: number | null): number | null =>
  locked && requested == null ? activeBranch : requested;
