// partyAccountSync.ts — مزامنة اسم حساب الطرف مع اسمه. منطق صرف بلا React ولا supabase.
import type { GLAccount, GLParty } from "../../lib/accountingDb";

/** يعيد الاسم الجديد للحساب إذا لزم تغييره، وإلا null.
 *  الشروط: تغيّر اسم الطرف فعلًا، والحساب موجود وغير تجميعي، ولا يخدم الحساب طرفًا آخر، واسمه مختلف عن الجديد. */
export function accountRenameFor(
  oldName: string | null | undefined,
  newName: string,
  acc: GLAccount | undefined,
  parties: GLParty[],
  partyId: number | null | undefined,
): string | null {
  const nn = newName.trim();
  if (!nn || !acc || acc.is_group) return null;
  if ((oldName ?? "").trim() === nn) return null;
  if (acc.name === nn) return null;
  if (parties.some((p) => p.id !== partyId && p.account_id === acc.id)) return null;
  return nn;
}
