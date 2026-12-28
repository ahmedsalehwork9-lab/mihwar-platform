// labelsApi.ts — قراءة أصناف الفرع للملصقات + توليد/مزامنة الباركود (تحديث products.barcode فقط، للأصناف التي بلا باركود).
import { supabase } from "../../lib/supabase";
import type { Assignment, ClearGroup, CodeRow, LabelItem } from "./labelsLogic";

const esc = (q: string): string => q.replace(/[,()%*\\"]/g, " ").replace(/\s+/g, " ").trim();

export async function fetchLabelItems(shopId: number, query: string, limit = 150): Promise<{ items: LabelItem[]; error: string | null }> {
  let req = supabase.from("products").select("id, shop_id, product_code, product_name, brand, barcode, selling_price, quantity, shelf_location").eq("shop_id", shopId);
  const q = esc(query);
  if (q) req = req.or(["product_code", "product_name", "barcode", "brand", "model"].map((c) => `${c}.ilike.%${q}%`).join(","));
  const { data, error } = await req.order("product_name").limit(limit);
  if (error) return { items: [], error: error.message };
  return { items: ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: Number(r.id), shop_id: Number(r.shop_id), code: String(r.product_code ?? ""), name: String(r.product_name ?? ""), brand: String(r.brand ?? ""), barcode: String(r.barcode ?? "").trim(),
    price: Number(r.selling_price) || 0, qty: Number(r.quantity) || 0, shelf: String(r.shelf_location ?? ""),
  })), error: null };
}

export async function fetchOrgShopIds(orgId: number): Promise<number[]> {
  const { data } = await supabase.from("shops").select("id").eq("organization_id", orgId);
  return ((data as { id: number }[]) ?? []).map((r) => Number(r.id));
}
/** أكبر باركود داخلي مستعمل في المنشأة (للتسلسل التالي). */
export async function fetchInternalBarcodes(shopIds: number[]): Promise<string[]> {
  const { data } = await supabase.from("products").select("barcode").in("shop_id", shopIds).like("barcode", "2_____________").limit(50000);
  return ((data as { barcode: string | null }[]) ?? []).map((r) => r.barcode ?? "");
}
/** كل صفوف المنشأة التي تحمل أيًّا من الأكواد (كل الفروع) لمعرفة الباركود الموجود. */
export async function fetchRowsForCodes(shopIds: number[], codes: string[]): Promise<CodeRow[]> {
  const out: CodeRow[] = []; const uniq = [...new Set(codes)];
  for (let i = 0; i < uniq.length; i += 100) {
    const { data } = await supabase.from("products").select("id, shop_id, product_code, barcode").in("shop_id", shopIds).in("product_code", uniq.slice(i, i + 100));
    out.push(...(((data as Record<string, unknown>[]) ?? []).map((r) => ({ id: Number(r.id), shop_id: Number(r.shop_id), product_code: r.product_code == null ? null : String(r.product_code), barcode: r.barcode == null ? null : String(r.barcode) }))));
  }
  return out;
}
/** يكتب الباركود لصفوف محددة بالمعرّف فقط وبشرط أن يكون فارغًا (لا يستبدل باركودًا موجودًا). */
export async function applyAssignments(list: Assignment[]): Promise<{ done: number; failed: number }> {
  let done = 0, failed = 0;
  for (const a of list) {
    for (let i = 0; i < a.ids.length; i += 200) {
      const { data, error } = await supabase.from("products").update({ barcode: a.barcode }).in("id", a.ids.slice(i, i + 200)).or("barcode.is.null,barcode.eq.").select("id");
      if (error) failed += Math.min(200, a.ids.length - i); else done += (data ?? []).length;
    }
  }
  return { done, failed };
}

/** يفرّغ الباركود المولَّد فقط: التحديث مشروط بأن يساوي الباركود الحالي القيمة المتوقعة، فلا يمسّ باركودًا عُدِّل بعد التوليد. */
export async function clearBarcodes(groups: ClearGroup[]): Promise<{ done: number; failed: number }> {
  let done = 0, failed = 0;
  for (const g of groups) {
    for (let i = 0; i < g.ids.length; i += 200) {
      const { data, error } = await supabase.from("products").update({ barcode: null }).in("id", g.ids.slice(i, i + 200)).eq("barcode", g.barcode).select("id");
      if (error) failed += Math.min(200, g.ids.length - i); else done += (data ?? []).length;
    }
  }
  return { done, failed };
}
