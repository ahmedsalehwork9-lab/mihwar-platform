import { describe, it, expect } from "vitest";
import { localSearch, localExact, deductLocal, offlineNumber, inWarehouse } from "./offlineSalesLogic";
import type { SaleProduct } from "./salesInvoiceApi";

const P = (o: Partial<SaleProduct> & { id: number }): SaleProduct => ({ product_code: null, product_name: "x", brand: null, model: null, barcode: null, cost: 1, selling_price: 2, quantity: 5, unit: null, warehouse_id: null, image: null, ...o });
const list = [
  P({ id: 1, product_code: "A100", product_name: "فلتر زيت", brand: "Isuzu", barcode: "6221" }),
  P({ id: 2, product_code: "A1005", product_name: "فلتر هواء", warehouse_id: 7 }),
  P({ id: 3, product_code: "B200", product_name: "طقم فرامل", model: "NPR", warehouse_id: 9 }),
];

describe("offline sales logic", () => {
  it("البحث الجزئي بالاسم والكود والماركة والموديل", () => {
    expect(localSearch(list, "فلتر", null, false).map((p) => p.id).sort()).toEqual([1, 2]);
    expect(localSearch(list, "isuzu", null, false).map((p) => p.id)).toEqual([1]);
    expect(localSearch(list, "npr", null, false).map((p) => p.id)).toEqual([3]);
    expect(localSearch(list, "", null, false)).toEqual([]);
  });
  it("الأقرب أولًا: تطابق الكود ثم البدء بالنص", () => {
    expect(localSearch(list, "a100", null, false).map((p) => p.id)).toEqual([1, 2]);
  });
  it("المستودع: الافتراضي يضم بلا مستودع، وغير الافتراضي يطابق فقط", () => {
    expect(inWarehouse(list[0], 7, true)).toBe(true);
    expect(inWarehouse(list[0], 7, false)).toBe(false);
    expect(localSearch(list, "فلتر", 7, false).map((p) => p.id)).toEqual([2]);
    expect(localSearch(list, "فلتر", 7, true).map((p) => p.id).sort()).toEqual([1, 2]);
  });
  it("المطابقة التامة بالباركود أو الكود وتفشل عند الغموض", () => {
    expect(localExact(list, "6221", null, false)?.id).toBe(1);
    expect(localExact(list, "b200", null, false)?.id).toBe(3);
    expect(localExact(list, "A10", null, false)).toBeNull();
    expect(localExact([...list, P({ id: 9, product_code: "A100" })], "A100", null, false)).toBeNull();
  });
  it("الخصم المحلي يجمع الأسطر المتكررة ويسمح بالسالب ولا يعدّل الأصل", () => {
    const out = deductLocal(list, [{ product_id: 1, qty: 3 }, { product_id: 1, qty: 4 }]);
    expect(out[0].quantity).toBe(-2);
    expect(out[1].quantity).toBe(5);
    expect(list[0].quantity).toBe(5);
  });
  it("الترقيم المؤقت", () => { expect(offlineNumber(12, 3)).toBe("OFF-12-0003"); });
});

describe("robustness", () => {
  it("لا ينهار مع أكواد/باركودات رقمية أو قيم ناقصة", () => {
    const odd = [P({ id: 1, product_name: "x", product_code: 123 as unknown as string, barcode: 6221 as unknown as string }), P({ id: 2, product_name: undefined as unknown as string })];
    expect(localSearch(odd, "123", null, false).map((p) => p.id)).toEqual([1]);
    expect(localExact(odd, "6221", null, false)?.id).toBe(1);
    expect(() => localSearch(odd, "x", null, false)).not.toThrow();
  });
});
