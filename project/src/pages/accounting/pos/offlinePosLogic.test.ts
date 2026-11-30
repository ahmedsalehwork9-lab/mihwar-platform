import { describe, it, expect } from "vitest";
import { posTotal, deductPosLocal, posOfflineNumber, estimateShiftSummary, belongsToShift, isLocalShift } from "./offlinePosLogic";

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
  it("ملخص الوردية التقديري يجمع المحفوظ + الطابور", () => {
    const base = { count: 2, cashCollected: 100, cardCollected: 50, creditTotal: 0, salesTotal: 150, expenses: 20, expected: 0 };
    const r = estimateShiftSummary(base, 200, [{ expected_total: 60, tenders: [{ method: "cash", account_id: 1, amount: 40 }, { method: "credit", account_id: 2, amount: 20 }] }]);
    expect(r.count).toBe(3); expect(r.salesTotal).toBe(210); expect(r.cashCollected).toBe(140); expect(r.creditTotal).toBe(20);
    expect(r.expected).toBe(200 + 140 - 20);
  });
  it("وردية محلية بلا ملخص سابق", () => {
    const r = estimateShiftSummary(null, 50, [{ expected_total: 30, tenders: [{ method: "card", account_id: 1, amount: 30 }] }]);
    expect(r.expected).toBe(50); expect(r.cardCollected).toBe(30);
  });
  it("belongsToShift بالرقم الحقيقي والمفتاح المحلي", () => {
    expect(belongsToShift({ shift_id: 5 }, { id: 5 })).toBe(true);
    expect(belongsToShift({ shift_id: null, shift_local_key: "k" }, { id: -1, local_key: "k" })).toBe(true);
    expect(belongsToShift({ shift_id: null, shift_local_key: "x" }, { id: -1, local_key: "k" })).toBe(false);
    expect(isLocalShift({ id: -3 })).toBe(true); expect(isLocalShift({ id: 3 })).toBe(false);
  });
});
