import { describe, it, expect } from "vitest";
import { posTotal, deductPosLocal, posOfflineNumber } from "./offlinePosLogic";

describe("offlinePosLogic", () => {
  it("posTotal يطابق خصم الفاتورة والضريبة على الصافي", () => {
    expect(posTotal([{ qty: 2, unit_price: 50 }, { qty: 1, unit_price: -10 }], 14)).toBe(102.6);
  });
  it("posTotal بلا ضريبة", () => { expect(posTotal([{ qty: 3, unit_price: 10 }], 0)).toBe(30); });
  it("deductPosLocal يخصم ولا ينزل تحت الصفر ويتجاهل سطر الخصم", () => {
    const out = deductPosLocal([{ id: 1, quantity: 5 }, { id: 2, quantity: 1 }, { id: 3, quantity: 9 }],
      [{ product_id: 1, description: "a", qty: 2, unit_price: 1, line_total: 2 }, { product_id: 2, description: "b", qty: 3, unit_price: 1, line_total: 3 }, { description: "خصم", qty: 1, unit_price: -1, line_total: -1 }]);
    expect(out.map((p) => p.quantity)).toEqual([3, 0, 9]);
  });
  it("deductPosLocal لا يعدّل الأصل", () => {
    const src = [{ id: 1, quantity: 5 }];
    deductPosLocal(src, [{ product_id: 1, description: "a", qty: 2, unit_price: 1, line_total: 2 }]);
    expect(src[0].quantity).toBe(5);
  });
  it("الترقيم المؤقت", () => { expect(posOfflineNumber(92, 7)).toBe("OFF-92-0007"); });
});
