// =============================================================
// src/pages/inventory/quality/qualityApi.ts — قراءة أصناف الفروع المحددة + تطبيق أسعار البيع المقترحة (عبر RLS كالتعديل الفردي).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { CatRow } from "./categorizeLogic";
import type { DefaultRow } from "./reorderDefaultsLogic";
import type { QItem, SuggestRow } from "./qualityLogic";

const PAGE = 1000;
const MAX_PAGES = 60;
const numOrNull = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export async function fetchQualityItems(branchIds: number[]): Promise<{ items: QItem[]; error: string | null }> {
  const items: QItem[] = [];
  if (!branchIds.length) return { items, error: null };
  for (let from = 0, pg = 0; pg < MAX_PAGES; from += PAGE, pg++) {
    const { data, error } = await supabase.from("products")
      .select("id, shop_id, product_code, product_name, brand, category, barcode, product_image_url, quantity, price, selling_price, margin_percent, reorder_level, min_quantity")
      .in("shop_id", branchIds).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { items, error: error.message };
    const list = (data as Record<string, unknown>[]) || [];
    for (const r of list) items.push({
      id: Number(r.id), branchId: Number(r.shop_id), code: String(r.product_code ?? ""), name: String(r.product_name ?? "—"), brand: String(r.brand ?? ""), category: String(r.category ?? ""),
      barcode: String(r.barcode ?? ""), image: String(r.product_image_url ?? ""), qty: Number(r.quantity) || 0, cost: Number(r.price) || 0,
      selling: numOrNull(r.selling_price), marginPct: numOrNull(r.margin_percent), reorderLevel: numOrNull(r.reorder_level), minQty: numOrNull(r.min_quantity),
    });
    if (list.length < PAGE) break;
  }
  return { items, error: null };
}

/** يضبط selling_price فقط، وفقط إن كان الصنف ما زال بلا سعر ولا هامش (شرط في الاستعلام نفسه) فلا يُكتب فوق قيمة أُدخلت بعد التحميل. */
export async function applySuggestedPrices(rows: SuggestRow[]): Promise<{ done: number; skipped: number; failed: number }> {
  let done = 0, skipped = 0, failed = 0;
  for (let i = 0; i < rows.length; i += 8) {
    const rs = await Promise.all(rows.slice(i, i + 8).map(async (r) => {
      const { data, error } = await supabase.from("products").update({ selling_price: r.newPrice }).eq("id", r.id).is("selling_price", null).is("margin_percent", null).select("id");
      if (error) return "failed" as const;
      return (data?.length ?? 0) > 0 ? ("done" as const) : ("skipped" as const);
    }));
    for (const x of rs) { if (x === "done") done++; else if (x === "skipped") skipped++; else failed++; }
  }
  return { done, skipped, failed };
}

/** يضبط category فقط، وفقط إن كان ما يزال فارغًا (شرط في الاستعلام نفسه) فلا يُكتب فوق تصنيف أُدخل بعد التحميل. لا يمسّ أي حقل آخر. */
export async function applyCategories(rows: CatRow[]): Promise<{ done: number; skipped: number; failed: number }> {
  let done = 0, skipped = 0, failed = 0;
  for (let i = 0; i < rows.length; i += 8) {
    const rs = await Promise.all(rows.slice(i, i + 8).map(async (r) => {
      const { data, error } = await supabase.from("products").update({ category: r.category }).eq("id", r.id).or("category.is.null,category.eq.").select("id");
      if (error) return "failed" as const;
      return (data?.length ?? 0) > 0 ? ("done" as const) : ("skipped" as const);
    }));
    for (const x of rs) { if (x === "done") done++; else if (x === "skipped") skipped++; else failed++; }
  }
  return { done, skipped, failed };
}

/** يضبط min_quantity و reorder_level فقط، وفقط إن كان الاثنان ما زالا فارغين (شرط في الاستعلام نفسه). */
export async function applyReorderDefaults(rows: DefaultRow[]): Promise<{ done: number; skipped: number; failed: number }> {
  let done = 0, skipped = 0, failed = 0;
  for (let i = 0; i < rows.length; i += 8) {
    const rs = await Promise.all(rows.slice(i, i + 8).map(async (r) => {
      const { data, error } = await supabase.from("products").update({ min_quantity: r.min, reorder_level: r.reorder }).eq("id", r.id).is("min_quantity", null).is("reorder_level", null).select("id");
      if (error) return "failed" as const;
      return (data?.length ?? 0) > 0 ? ("done" as const) : ("skipped" as const);
    }));
    for (const x of rs) { if (x === "done") done++; else if (x === "skipped") skipped++; else failed++; }
  }
  return { done, skipped, failed };
}
