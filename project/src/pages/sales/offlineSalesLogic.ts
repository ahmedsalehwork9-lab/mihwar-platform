// =============================================================
// src/pages/sales/offlineSalesLogic.ts
// منطق نقي لفاتورة المبيعات أثناء انقطاع الإنترنت: بحث محلي في نسخة الأصناف،
// خصم الكميات من النسخة المحلية (للعرض فقط)، والترقيم المؤقت OFF-.
// الخصم المحلي لا يمسّ قاعدة البيانات؛ المخزون الحقيقي يُخصم عند الرفع.
// =============================================================
import type { SaleProduct } from "./salesInvoiceApi";

const strip = (s: unknown): string => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/** مستودع المنتج: بلا مستودع = المستودع الافتراضي للفرع (نفس قاعدة الخادم). */
export function inWarehouse(p: SaleProduct, warehouseId: number | null, isDefaultWh: boolean): boolean {
  if (warehouseId == null) return true;
  return isDefaultWh ? (p.warehouse_id == null || p.warehouse_id === warehouseId) : p.warehouse_id === warehouseId;
}

function rank(p: SaleProduct, needle: string): number {
  const code = strip(p.product_code), bar = strip(p.barcode);
  if (code === needle || bar === needle) return 0;
  if (code.startsWith(needle) || bar.startsWith(needle)) return 1;
  return 2;
}

export function localSearch(all: SaleProduct[], query: string, warehouseId: number | null, isDefaultWh: boolean, limit = 60): SaleProduct[] {
  const q = strip(query);
  if (!q) return [];
  return all
    .filter((p) => inWarehouse(p, warehouseId, isDefaultWh))
    .filter((p) => [p.product_code, p.product_name, p.barcode, p.brand, p.model].some((v) => v != null && strip(v).includes(q)))
    .sort((a, b) => rank(a, q) - rank(b, q) || String(a.product_name ?? "").localeCompare(String(b.product_name ?? "")))
    .slice(0, limit);
}

export function localExact(all: SaleProduct[], code: string, warehouseId: number | null, isDefaultWh: boolean): SaleProduct | null {
  const q = strip(code);
  if (!q) return null;
  const rows = all.filter((p) => inWarehouse(p, warehouseId, isDefaultWh) && (strip(p.barcode) === q || strip(p.product_code) === q));
  return rows.length === 1 ? rows[0] : null;
}

/** خصم كميات الفاتورة من نسخة الأصناف (يسمح بالسالب؛ الخادم يسجّله للمراجعة). */
export function deductLocal(all: SaleProduct[], items: { product_id: number; qty: number }[]): SaleProduct[] {
  const m = new Map<number, number>();
  for (const i of items) m.set(i.product_id, (m.get(i.product_id) ?? 0) + i.qty);
  return all.map((p) => (m.has(p.id) ? { ...p, quantity: p.quantity - (m.get(p.id) ?? 0) } : p));
}

/** رقم مؤقت للإيصال: OFF-<فرع>-0001 */
export function offlineNumber(branchId: number, seq: number): string {
  return `OFF-${branchId}-${String(seq).padStart(4, "0")}`;
}

/** تحذيرات المراجعة بعد الرفع: أصناف صارت كميتها سالبة. */
export function negativeStockWarnings(names: string[]): string[] {
  return names.map((n) => `رصيد سالب: ${n}`);
}
