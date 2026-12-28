// =============================================================
// qtyUpdateApi.ts — يكتب الكمية فقط على products (نفس صلاحيات التعديل الفردي عبر RLS) داخل فرع محدد. لا قيود ولا حذف.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { QtyPlanRow } from "./qtyUpdateLogic";

export async function applyQtyPlan(shopId: number, plan: QtyPlanRow[]): Promise<{ done: number; failed: number }> {
  const todo = plan.filter((p) => p.status === "update" && p.id != null && p.newQty != null);
  let done = 0; let failed = 0;
  for (let i = 0; i < todo.length; i += 8) {
    const rs = await Promise.all(todo.slice(i, i + 8).map(async (p) => {
      const { data, error } = await supabase.from("products").update({ quantity: p.newQty }).eq("id", p.id as number).eq("shop_id", shopId).select("id");
      return !error && (data ?? []).length === 1;
    }));
    for (const ok of rs) { if (ok) done++; else failed++; }
  }
  return { done, failed };
}
