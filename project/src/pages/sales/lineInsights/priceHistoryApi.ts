// =============================================================
// priceHistoryApi.ts — قراءة فقط: فواتير المبيعات المرحَّلة التي تحوي الصنف (بمعرّفه أو بمعرّفات نفس الكود في فروع المنشأة).
// =============================================================
import { supabase } from "../../lib/supabase";
import { orgProductsFilter } from "../../lib/orgProducts";
import { extractPrices, type InvoiceRow, type PricePoint } from "./priceHistoryLogic";

export async function fetchPriceHistory(orgId: number, productId: number, code: string | null): Promise<{ points: PricePoint[]; error?: string }> {
  const ids = new Set<number>([productId]);
  const c = (code ?? "").trim();
  if (c) {
    const { data } = await supabase.from("products").select("id").or(await orgProductsFilter(orgId)).eq("product_code", c).limit(30);
    for (const r of (data as { id: number }[]) || []) ids.add(Number(r.id));
  }
  const list = [...ids].slice(0, 8); // الحد: معرّفات الكود نفسه عبر الفروع (عادةً أقل من ذلك بكثير)
  // استعلام لكل معرّف بالاحتواء القياسي (cs) بدل or() لتفادي مشاكل ترميز JSON داخل المرشّح
  const results = await Promise.all(list.map((id) => supabase.from("gl_sales_invoices").select("id, invoice_no, invoice_year, date, party_id, branch_id, items")
    .eq("organization_id", orgId).eq("status", "posted").contains("items", JSON.stringify([{ product_id: id }])).order("date", { ascending: false }).order("id", { ascending: false }).limit(100)));
  const bad = results.find((r) => r.error); if (bad?.error) return { points: [], error: bad.error.message };
  const byId = new Map<number, InvoiceRow>();
  for (const r of results) for (const row of (r.data as InvoiceRow[]) || []) byId.set(row.id, row);
  return { points: extractPrices([...byId.values()], list) };
}
