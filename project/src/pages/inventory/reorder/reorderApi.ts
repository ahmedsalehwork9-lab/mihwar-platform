// =============================================================
// src/pages/inventory/reorder/reorderApi.ts — قراءة فقط: أرصدة المنشآت + حركات المبيعات.
// =============================================================
import { supabase } from "../../lib/supabase";
import { aggregateSales, type MoveLite, type SalesAgg, type StockRow } from "./reorderLogic";

const PAGE = 1000;
const MAX_PAGES = 60;

export async function fetchStockRows(branchIds: number[]): Promise<{ rows: StockRow[]; error: string | null }> {
  const rows: StockRow[] = [];
  if (!branchIds.length) return { rows, error: null };
  for (let from = 0, pg = 0; pg < MAX_PAGES; from += PAGE, pg++) {
    const { data, error } = await supabase.from("products").select("id, shop_id, product_code, product_name, quantity, price, min_quantity, reorder_level, max_quantity")
      .in("shop_id", branchIds).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { rows, error: error.message };
    const list = (data as Record<string, unknown>[]) || [];
    for (const r of list) rows.push({ branchId: Number(r.shop_id), productId: Number(r.id), code: String(r.product_code ?? ""), name: String(r.product_name ?? "—"),
      qty: Number(r.quantity) || 0, minQty: Number(r.min_quantity) || 0, reorderLevel: Number(r.reorder_level) || 0, maxQty: Number(r.max_quantity) || 0, cost: Number(r.price) || 0 });
    if (list.length < PAGE) break;
  }
  return { rows, error: null };
}

/** مبيعات صافية منذ since (YYYY-MM-DD) لكل (فرع، كود). الكود يؤخذ من خريطة المنتج. */
export async function fetchSalesAgg(orgId: number, since: string, codeOf: Map<number, string>): Promise<{ agg: Map<string, SalesAgg>; error: string | null }> {
  const moves: MoveLite[] = [];
  for (let from = 0, pg = 0; pg < MAX_PAGES; from += PAGE, pg++) {
    const { data, error } = await supabase.from("gl_stock_moves").select("id, branch_id, product_id, move_type, qty, created_at")
      .eq("organization_id", orgId).in("move_type", ["sale_out", "sale_return_in"]).gte("created_at", `${since}T00:00:00Z`)
      .order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { agg: aggregateSales(moves), error: error.message };
    const list = (data as Record<string, unknown>[]) || [];
    for (const r of list) { const code = codeOf.get(Number(r.product_id)); if (code) moves.push({ branchId: Number(r.branch_id), code, type: String(r.move_type), qty: Number(r.qty) || 0, date: String(r.created_at ?? "").slice(0, 10) }); }
    if (list.length < PAGE) break;
  }
  return { agg: aggregateSales(moves), error: null };
}
