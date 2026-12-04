// =============================================================
// src/pages/sales/otherBranchStock.ts
// توفر الصنف في الفروع الأخرى (مطابقة بالكود). دوال نقية + استعلام قراءة فقط.
// =============================================================
import { supabase } from "../lib/supabase";
import { summarizeOtherStock, type BranchQty } from "./otherBranchStockLogic";
export { summarizeOtherStock };
export type { BranchQty };

export async function fetchOtherBranchStock(orgId: number, currentBranch: number | null, code: string | null): Promise<{ list: BranchQty[]; total: number }> {
  const c = (code ?? "").trim();
  if (!c) return { list: [], total: 0 };
  const { data: shops } = await supabase.from("shops").select("id, shop_name").eq("organization_id", orgId);
  const names = new Map(((shops as { id: number; shop_name: string }[]) || []).map((s) => [Number(s.id), s.shop_name] as const));
  const ids = [...names.keys()].filter((id) => id !== currentBranch);
  if (!ids.length) return { list: [], total: 0 };
  const { data } = await supabase.from("products").select("shop_id, quantity, product_code").in("shop_id", ids).eq("product_code", c);
  return summarizeOtherStock(((data as { shop_id: number; quantity: number }[]) || []).map((r) => ({ shop_id: Number(r.shop_id), quantity: Number(r.quantity) })), names, currentBranch);
}
