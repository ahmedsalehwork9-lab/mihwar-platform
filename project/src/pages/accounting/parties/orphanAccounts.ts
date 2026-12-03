// orphanAccounts.ts — حسابات تحت «العملاء/الموردين» في الدليل ليس لها طرف في «العملاء والموردين».
// تظهر في الدليل لكنها لا تظهر في قائمة الأطراف (التي تقرأ gl_parties). منطق صرف بلا React.
import type { GLAccount } from "../../lib/accountingDb";

/** الحسابات النشطة غير التجميعية تحت الحساب الأب `root` (في أي مستوى) التي ليس لها طرف. */
export function findOrphanAccounts(root: GLAccount | null, accounts: GLAccount[], linkedAccountIds: Set<number>): GLAccount[] {
  if (!root) return [];
  const under = new Set<number>([root.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of accounts) if (a.parent_id != null && under.has(a.parent_id) && !under.has(a.id)) { under.add(a.id); grew = true; }
  }
  return accounts
    .filter((a) => a.id !== root.id && under.has(a.id) && !a.is_group && a.is_active !== false && !linkedAccountIds.has(a.id))
    .sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true }));
}
