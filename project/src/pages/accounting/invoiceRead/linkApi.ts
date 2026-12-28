// =============================================================
// linkApi.ts — تذكّر ربط وصف بند المورد بكود الصنف (gl_supplier_item_links). متسامح: غياب الجدول/الدالة لا يكسر الفاتورة.
// =============================================================
import { supabase } from "../../lib/supabase";

/** خريطة مفتاح الوصف ← كود الصنف لمورد معيّن؛ فارغة عند أي خطأ (مثل عدم تنفيذ SQL بعد). */
export async function fetchLinks(orgId: number, supplierAccountId: number): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  try {
    const { data, error } = await supabase.from("gl_supplier_item_links").select("desc_key, product_code").eq("organization_id", orgId).eq("supplier_account_id", supplierAccountId).limit(5000);
    if (error) return m;
    for (const r of (data as { desc_key: string; product_code: string }[]) ?? []) m.set(r.desc_key, r.product_code);
  } catch { /* الجدول غير موجود */ }
  return m;
}

/** يحفظ الروابط بعد نجاح حفظ الفاتورة؛ يرجع false عند الفشل بلا رمي. */
export async function saveLinks(orgId: number, supplierAccountId: number, links: { desc_key: string; product_code: string }[]): Promise<boolean> {
  if (!links.length) return true;
  try { const { error } = await supabase.rpc("gl_supplier_links_save", { p_org: orgId, p_supplier: supplierAccountId, p_links: links.slice(0, 200) }); return !error; } catch { return false; }
}
