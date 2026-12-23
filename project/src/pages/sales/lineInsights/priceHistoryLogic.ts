// =============================================================
// priceHistoryLogic.ts — أسعار البيع السابقة لصنف من فواتير المبيعات المرحَّلة (دوال نقية).
// البند المحفوظ: unit_price = سعر القائمة قبل الخصم، discount_pct، line_total = الصافي بعد الخصم.
// =============================================================
export type InvoiceRow = { id: number; invoice_no: number | null; invoice_year: number | null; date: string; party_id: number | null; branch_id: number | null; items: unknown };
export type PricePoint = { invoiceId: number; ref: string; date: string; partyId: number | null; branchId: number | null; qty: number; unitPrice: number; discountPct: number; netUnit: number };
export type PriceSummary = { count: number; last: PricePoint | null; min: number; max: number; avg: number };

const num = (x: unknown): number => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
export const invoiceRef = (r: Pick<InvoiceRow, "invoice_no" | "invoice_year">): string => (r.invoice_no == null ? "—" : r.invoice_year ? `${r.invoice_no}/${r.invoice_year}` : String(r.invoice_no));

/** أسعار بيع الأصناف المطلوبة (معرّفات متعددة لنفس الكود عبر الفروع) من صفوف الفواتير، الأحدث أولًا */
export function extractPrices(rows: InvoiceRow[], productIds: number[]): PricePoint[] {
  const ids = new Set(productIds); const out: PricePoint[] = [];
  for (const r of rows) {
    if (!Array.isArray(r.items)) continue;
    for (const it of r.items as Record<string, unknown>[]) {
      if (!it || typeof it !== "object" || !ids.has(num(it.product_id))) continue;
      const qty = num(it.qty); const unitPrice = num(it.unit_price);
      if (qty <= 0 || unitPrice <= 0) continue;
      const net = num(it.line_total);
      out.push({ invoiceId: r.id, ref: invoiceRef(r), date: String(r.date ?? "").slice(0, 10), partyId: r.party_id, branchId: r.branch_id, qty, unitPrice, discountPct: num(it.discount_pct), netUnit: r2(net > 0 ? net / qty : unitPrice) });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.invoiceId - a.invoiceId));
}

/** آخر سعر بيع لعميل بعينه (النقاط مرتبة الأحدث أولًا) */
export const lastForParty = (pts: PricePoint[], partyId: number | null): PricePoint | null => (partyId == null ? null : pts.find((p) => p.partyId === partyId) ?? null);

export function summarizePrices(pts: PricePoint[]): PriceSummary {
  if (!pts.length) return { count: 0, last: null, min: 0, max: 0, avg: 0 };
  const net = pts.map((p) => p.netUnit);
  return { count: pts.length, last: pts[0], min: Math.min(...net), max: Math.max(...net), avg: r2(net.reduce((s, x) => s + x, 0) / net.length) };
}
