// =============================================================
// autoPoApi.ts — قراءة فقط: أسعار الشراء الفعلية للموردين من فواتير المشتريات المرحّلة + أصناف فرع (بترقيم صفحات).
// =============================================================
import { supabase } from "../../lib/supabase";
import { codeKey, type PricePoint } from "./autoPoLogic";

const PAGE = 1000; const MAX_PAGES = 60;
export type PickProduct = { id: number; code: string; name: string; cost: number };

/** أصناف فرع واحد كاملة (تتجاوز حد 1000 صف) للاختيار في نموذج الأمر. */
export async function fetchBranchProducts(shopId: number): Promise<PickProduct[]> {
  const out: PickProduct[] = [];
  for (let from = 0, pg = 0; pg < MAX_PAGES; from += PAGE, pg++) {
    const { data, error } = await supabase.from("products").select("id, product_code, product_name, price").eq("shop_id", shopId).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) { console.error("fetchBranchProducts", error); break; }
    const list = (data as Record<string, unknown>[]) || [];
    for (const r of list) out.push({ id: Number(r.id), code: String(r.product_code ?? ""), name: String(r.product_name ?? "—"), cost: Number(r.price) || 0 });
    if (list.length < PAGE) break;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** أسعار الشراء من أصناف فواتير المخزون المرحّلة منذ since. الكود يُؤخذ من خريطة المنتج (product_id → كود). */
export async function fetchPricePoints(orgId: number, since: string, codeOf: Map<number, string>): Promise<{ points: PricePoint[]; error: string | null }> {
  const points: PricePoint[] = [];
  for (let from = 0, pg = 0; pg < MAX_PAGES; from += PAGE, pg++) {
    const { data, error } = await supabase.from("gl_purchase_invoices").select("id, party_id, supplier_name, date, items")
      .eq("organization_id", orgId).eq("purchase_kind", "inventory").eq("status", "posted").gte("date", since).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { points, error: error.message };
    const list = (data as Record<string, unknown>[]) || [];
    for (const inv of list) {
      if (inv.party_id == null || !Array.isArray(inv.items)) continue;
      for (const it of inv.items as Record<string, unknown>[]) {
        const code = codeOf.get(Number(it?.product_id)); const cost = Number(it?.unit_cost);
        if (code && codeKey(code) && cost > 0) points.push({ code, partyId: Number(inv.party_id), supplier: String(inv.supplier_name ?? ""), date: String(inv.date ?? ""), unitCost: cost });
      }
    }
    if (list.length < PAGE) break;
  }
  return { points, error: null };
}
