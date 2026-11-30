// =============================================================
// src/pages/accounting/pos/offlinePosLogic.ts
// منطق نقي لنقطة البيع أثناء انقطاع الإنترنت: بناء حمولة الترحيل، الخصم المحلي، الترقيم المؤقت.
// =============================================================
export type PosItem = { product_id?: number; description: string; qty: number; unit_price: number; line_total: number };
export type PosTender = { method: "cash" | "card" | "credit"; account_id: number; party_id?: number | null; amount: number };

export type PosRpcPayload = {
  idempotency_key: string;
  branch_id: number;
  date: string;
  party_id: number | null;
  customer_name: string | null;
  revenue_account_id: number;
  tax_account_id: number | null;
  tax_rate: number;
  shift_id: number | null;
  items: PosItem[];
  tenders: PosTender[];
  expected_total: number;
  offline: boolean;
  offline_ref?: string;
};

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** إجمالي الفاتورة بنفس قاعدة الخادم (ضريبة على الصافي، غير شاملة). */
export function posTotal(items: { qty: number; unit_price: number }[], taxRate: number): number {
  const gross = r2(items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0));
  return r2(gross + r2(gross * (Number(taxRate) || 0) / 100));
}

/** يخصم الكميات المبيعة من نسخة الأصناف المحلية (للعرض فقط). لا يُنتج كمية سالبة محليًا. */
export function deductPosLocal<T extends { id: number; quantity: number }>(products: T[], items: PosItem[]): T[] {
  const sold = new Map<number, number>();
  for (const it of items) if (it.product_id != null) sold.set(it.product_id, (sold.get(it.product_id) ?? 0) + it.qty);
  if (!sold.size) return products;
  return products.map((p) => (sold.has(p.id) ? { ...p, quantity: Math.max(0, (Number(p.quantity) || 0) - (sold.get(p.id) as number)) } : p));
}

export function posOfflineNumber(branchId: number, seq: number): string {
  return `OFF-${branchId}-${String(seq).padStart(4, "0")}`;
}
