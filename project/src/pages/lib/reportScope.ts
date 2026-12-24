// src/pages/lib/reportScope.ts
// اسم/عنوان ترويسة التقرير بحسب نطاقه: «كل الفروع» ⇒ اسم المنشأة (المجموعة) بلا عنوان فرع؛ فرع محدد ⇒ اسم ذلك الفرع.
// منشأة بفرع واحد (أو بلا قائمة فروع) تبقى كما كانت: بيانات الفرع الحالي.
export type ScopeShop = { shop_name?: string; address?: string } | null | undefined;

export function reportScope(o: { orgName: string; shop: ScopeShop; branchId: number | null; branches: { id: number; name: string }[] | undefined }): { name: string; address: string | null } {
  const { orgName, shop, branchId, branches } = o;
  const own = { name: shop?.shop_name || orgName, address: shop?.address ?? null };
  if (!branches || branches.length < 2) return own;
  if (branchId == null) return { name: orgName, address: null };
  const b = branches.find((x) => x.id === branchId);
  if (!b) return own;
  return { name: b.name, address: shop?.shop_name === b.name ? (shop?.address ?? null) : null };
}
