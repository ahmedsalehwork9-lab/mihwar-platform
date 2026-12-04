// دوال نقية لتوفر الصنف في الفروع الأخرى (بلا اتصال بقاعدة البيانات).
export type BranchQty = { branchId: number; name: string; qty: number };

/** يستبعد الفرع الحالي والكميات الصفرية، ويرتّب من الأكبر. */
export function summarizeOtherStock(rows: { shop_id: number; quantity: number }[], names: Map<number, string>, currentBranch: number | null): { list: BranchQty[]; total: number } {
  const list = rows
    .filter((r) => r.shop_id !== currentBranch && (Number(r.quantity) || 0) > 0)
    .map((r) => ({ branchId: r.shop_id, name: names.get(r.shop_id) ?? `#${r.shop_id}`, qty: Number(r.quantity) || 0 }))
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  return { list, total: Math.round(list.reduce((s, x) => s + x.qty, 0) * 1000) / 1000 };
}

