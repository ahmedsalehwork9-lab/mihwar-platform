// =============================================================
// bulkApi.ts — تطبيق خطط التعديل الجماعي على جدول products (نفس صلاحيات التعديل الفردي عبر RLS). لا حذف.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { PriceField, PricePlanRow, TextPlanRow } from "./bulkLogic";
import type { LvRow } from "./levelsLogic";

type Res = { done: number; failed: number };
async function inBatches<T>(rows: T[], size: number, fn: (r: T) => Promise<boolean>): Promise<Res> {
  let done = 0, failed = 0;
  for (let i = 0; i < rows.length; i += size) {
    const rs = await Promise.all(rows.slice(i, i + size).map(fn));
    for (const ok of rs) { if (ok) done++; else failed++; }
  }
  return { done, failed };
}

export async function applyPricePlan(field: PriceField, plan: PricePlanRow[]): Promise<Res> {
  const col = field === "cost" ? "price" : "selling_price";
  return inBatches(plan.filter((r) => !r.skipped), 8, async (r) => !(await supabase.from("products").update({ [col]: r.newValue }).eq("id", r.id)).error);
}
export async function applyTextPlan(plan: TextPlanRow[]): Promise<Res> {
  return inBatches(plan.filter((r) => r.changed), 8, async (r) =>
    !(await supabase.from("products").update({ brand: r.newBrand || null, category: r.newCategory || null }).eq("id", r.id)).error);
}

/** يكتب الأعمدة المتغيرة فقط (shelf_location/reorder_level/min_quantity/max_quantity). لا يمس الكميات ولا الأسعار. */
export async function applyLevelsPlan(plan: LvRow[]): Promise<Res> {
  return inBatches(plan.filter((r) => r.changed), 8, async (r) => !(await supabase.from("products").update(r.patch).eq("id", r.id)).error);
}
