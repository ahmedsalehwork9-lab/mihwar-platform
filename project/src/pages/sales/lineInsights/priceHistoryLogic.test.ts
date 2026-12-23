import { describe, expect, it } from "vitest";
import { extractPrices, invoiceRef, lastForParty, summarizePrices, type InvoiceRow } from "./priceHistoryLogic";

const inv = (o: Partial<InvoiceRow> & { items: unknown }): InvoiceRow => ({ id: 1, invoice_no: 1, invoice_year: 2026, date: "2026-12-01", party_id: null, branch_id: 72, ...o });
const item = (o: Record<string, unknown>) => ({ product_id: 10, qty: 2, unit_price: 50, discount_pct: 0, line_total: 100, ...o });

describe("priceHistoryLogic", () => {
  it("يستخرج أسعار الصنف المطلوب فقط ويتجاهل الأصناف الأخرى وبنود الخصم", () => {
    const rows = [inv({ items: [item({}), item({ product_id: 99 }), { description: "خصم على الفاتورة", qty: 1, unit_price: -2, line_total: -2 }] })];
    const p = extractPrices(rows, [10]); expect(p).toHaveLength(1); expect(p[0]).toMatchObject({ unitPrice: 50, qty: 2, netUnit: 50, ref: "1/2026" });
  });
  it("الصافي للوحدة بعد الخصم، وبدونه يُستعمل السعر", () => {
    const p = extractPrices([inv({ items: [item({ discount_pct: 10, line_total: 90 }), item({ line_total: 0 })], id: 2 })], [10]);
    expect(p.map((x) => x.netUnit)).toEqual([45, 50]); expect(p[0].discountPct).toBe(10);
  });
  it("عدة معرّفات لنفس الكود عبر الفروع", () => {
    const rows = [inv({ id: 1, items: [item({ product_id: 10 })] }), inv({ id: 2, date: "2026-12-05", branch_id: 73, items: [item({ product_id: 11, unit_price: 60, line_total: 120 })] })];
    const p = extractPrices(rows, [10, 11]); expect(p.map((x) => x.invoiceId)).toEqual([2, 1]); expect(p[0].branchId).toBe(73);
  });
  it("كمية أو سعر غير موجب أو بند غير مصفوفة يُهمل دون خطأ", () => {
    expect(extractPrices([inv({ items: [item({ qty: 0 }), item({ unit_price: 0 }), null, "x"] }), inv({ id: 3, items: "bad" }), inv({ id: 4, items: null })], [10])).toEqual([]);
  });
  it("الترتيب بالأحدث أولًا ثم بالأعلى رقمًا في اليوم نفسه", () => {
    const rows = [inv({ id: 1, date: "2026-12-01", items: [item({})] }), inv({ id: 3, date: "2026-12-02", items: [item({})] }), inv({ id: 2, date: "2026-12-02", items: [item({})] })];
    expect(extractPrices(rows, [10]).map((x) => x.invoiceId)).toEqual([3, 2, 1]);
  });
  it("آخر سعر لعميل بعينه", () => {
    const rows = [inv({ id: 2, date: "2026-12-05", party_id: 7, items: [item({ unit_price: 70, line_total: 140 })] }), inv({ id: 1, date: "2026-12-01", party_id: 8, items: [item({})] })];
    const p = extractPrices(rows, [10]); expect(lastForParty(p, 7)?.unitPrice).toBe(70); expect(lastForParty(p, 9)).toBeNull(); expect(lastForParty(p, null)).toBeNull();
  });
  it("الملخص: الأحدث والأدنى والأعلى والمتوسط", () => {
    const rows = [inv({ id: 2, date: "2026-12-05", items: [item({ unit_price: 70, line_total: 140 })] }), inv({ id: 1, items: [item({})] })];
    expect(summarizePrices(extractPrices(rows, [10]))).toMatchObject({ count: 2, min: 50, max: 70, avg: 60 }); expect(summarizePrices([]).count).toBe(0);
  });
  it("رقم الفاتورة", () => { expect(invoiceRef({ invoice_no: 10, invoice_year: 2026 })).toBe("10/2026"); expect(invoiceRef({ invoice_no: null, invoice_year: null })).toBe("—"); });
});
