// =============================================================
// branchInventoryAccount.ts — حساب مخزون الفرع التلقائي (لا «أول حساب مخزون» في الدليل).
// الأولوية: ربط الحسابات (role=inventory) للفرع، ثم حساب مستودعه الافتراضي.
// =============================================================
import { supabase } from "./supabase";
export { branchInventoryAccount, pickBranchInventoryAccount, soleInventoryAccount, foreignInventoryOwner } from "./branchInventoryAccountLogic";
import type { InvOwner } from "./branchInventoryAccountLogic";

export async function fetchBranchInventoryAccountIds(orgId: number, branchId: number): Promise<number[]> {
  const ids: number[] = [];
  try {
    const m = await supabase.from("gl_account_map").select("account_id").eq("organization_id", orgId).eq("branch_id", branchId).eq("role", "inventory");
    for (const r of ((m.data as { account_id: number | null }[] | null) ?? [])) if (r.account_id != null) ids.push(Number(r.account_id));
    const w = await supabase.from("warehouses").select("inventory_account_id, is_default").eq("organization_id", orgId).eq("branch_id", branchId).eq("is_active", true).order("is_default", { ascending: false }).order("id");
    for (const r of ((w.data as { inventory_account_id: number | null }[] | null) ?? [])) if (r.inventory_account_id != null) ids.push(Number(r.inventory_account_id));
  } catch { /* بلا اتصال */ }
  return ids;
}


/** مالكو حسابات المخزون في المجموعة: (حساب ← فرع) من ربط الحسابات ومن المستودعات. */
export async function fetchInventoryOwners(orgId: number): Promise<InvOwner[]> {
  const out: InvOwner[] = [];
  try {
    const m = await supabase.from("gl_account_map").select("account_id, branch_id").eq("organization_id", orgId).eq("role", "inventory").not("branch_id", "is", null);
    for (const r of ((m.data as { account_id: number | null; branch_id: number | null }[] | null) ?? [])) if (r.account_id != null && r.branch_id != null) out.push({ accountId: Number(r.account_id), branchId: Number(r.branch_id) });
    const w = await supabase.from("warehouses").select("inventory_account_id, branch_id").eq("organization_id", orgId).eq("is_active", true).not("inventory_account_id", "is", null);
    for (const r of ((w.data as { inventory_account_id: number | null; branch_id: number | null }[] | null) ?? [])) if (r.inventory_account_id != null && r.branch_id != null) out.push({ accountId: Number(r.inventory_account_id), branchId: Number(r.branch_id) });
  } catch { /* بلا اتصال */ }
  return out;
}
