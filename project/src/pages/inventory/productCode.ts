// تكرار كود الصنف يُفحص داخل الفرع نفسه فقط: الصنف الواحد يُسجَّل بالكود ذاته في أكثر من فرع (مشروع وقائم في البيانات).
export type CodeRow = { id: number; shop_id: number | string; product_code: string };
const norm = (s: string): string => (s ?? "").trim().toLowerCase();

/** الفرع الذي يُكتب فيه الصنف: فرع الصنف عند التعديل (لا يُنقل لفرع آخر)، وإلا فرع المستخدم الحالي. */
export const targetShopOf = (editShopId: number | string | null | undefined, ownedShopId: number | string | null | undefined): number | null => {
  const v = editShopId ?? ownedShopId; return v == null || v === "" ? null : Number(v);
};

export function isDuplicateCode(products: readonly CodeRow[], code: string, editId: number | null | undefined, targetShop: number | null): boolean {
  const c = norm(code); if (c === "") return false;
  return products.some((p) => norm(p.product_code) === c && p.id !== editId && (targetShop == null || Number(p.shop_id) === targetShop));
}
