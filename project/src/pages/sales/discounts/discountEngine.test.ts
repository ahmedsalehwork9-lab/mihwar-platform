import { describe, expect, it } from "vitest";
import { suggestDiscount, validateRule, type CartLine, type Rule } from "./discountEngine";

const base: Rule = { id: 1, name: "r", kind: "item_qty", branchId: null, codes: ["A1"], minQty: 3, minTotal: 0, pct: 10, amount: 0, startsOn: null, endsOn: null, active: true };
const cart: CartLine[] = [{ code: "a1", qty: 3, unit: 100, disc: 0 }, { code: "B2", qty: 2, unit: 50, disc: 0 }];
const T = "2026-12-05";

describe("discountEngine", () => {
  it("خصم كمية يطبق عند بلوغ الحد (مطابقة الكود دون حساسية حالة)", () => {
    expect(suggestDiscount(cart, [base], T, 1).total).toBe(30);
  });
  it("لا يطبق تحت الحد", () => {
    expect(suggestDiscount([{ code: "A1", qty: 2, unit: 100, disc: 0 }], [base], T, 1).total).toBe(0);
  });
  it("الحزمة: مبلغ ثابت لكل مجموعة كاملة", () => {
    const b: Rule = { ...base, id: 2, kind: "bundle", codes: ["A1", "B2"], pct: 0, amount: 20 };
    expect(suggestDiscount(cart, [b], T, 1).total).toBe(40); // مجموعتان
  });
  it("الحزمة ناقصة لا تطبق", () => {
    const b: Rule = { ...base, id: 2, kind: "bundle", codes: ["A1", "ZZ"], pct: 10, amount: 0 };
    expect(suggestDiscount(cart, [b], T, 1).total).toBe(0);
  });
  it("خصم فاتورة بحد أدنى", () => {
    const r: Rule = { ...base, id: 3, kind: "invoice_pct", codes: [], minTotal: 400, pct: 5 };
    expect(suggestDiscount(cart, [r], T, 1).total).toBe(20);
    expect(suggestDiscount(cart, [{ ...r, minTotal: 500 }], T, 1).total).toBe(0);
  });
  it("النافذة الزمنية والفرع والتفعيل", () => {
    expect(suggestDiscount(cart, [{ ...base, endsOn: "2026-12-01" }], T, 1).total).toBe(0);
    expect(suggestDiscount(cart, [{ ...base, startsOn: "2026-12-10" }], T, 1).total).toBe(0);
    expect(suggestDiscount(cart, [{ ...base, branchId: 2 }], T, 1).total).toBe(0);
    expect(suggestDiscount(cart, [{ ...base, active: false }], T, 1).total).toBe(0);
  });
  it("المجموع لا يتجاوز الصافي", () => {
    const r: Rule = { ...base, pct: 100 };
    const r2: Rule = { ...base, id: 9, kind: "invoice_pct", codes: [], minTotal: 1, pct: 100 };
    expect(suggestDiscount(cart, [r, r2], T, 1).total).toBe(400);
  });
  it("خصم الصنف الحالي يُخصم من الأساس", () => {
    expect(suggestDiscount([{ code: "A1", qty: 3, unit: 100, disc: 30 }], [base], T, 1).total).toBe(27);
  });
  it("التحقق", () => {
    expect(validateRule({ name: "", kind: "item_qty", codes: ["A"], minQty: 1, minTotal: 0, pct: 5, amount: 0, startsOn: null, endsOn: null })).toBe("NAME");
    expect(validateRule({ name: "x", kind: "bundle", codes: ["A"], minQty: 1, minTotal: 0, pct: 5, amount: 0, startsOn: null, endsOn: null })).toBe("BUNDLE_MIN");
    expect(validateRule({ name: "x", kind: "bundle", codes: ["A", "B"], minQty: 1, minTotal: 0, pct: 0, amount: 0, startsOn: null, endsOn: null })).toBe("NO_DISCOUNT");
    expect(validateRule({ name: "x", kind: "invoice_pct", codes: [], minQty: 1, minTotal: 100, pct: 5, amount: 0, startsOn: "2026-02-01", endsOn: "2026-01-01" })).toBe("DATES");
    expect(validateRule({ name: "x", kind: "invoice_pct", codes: [], minQty: 1, minTotal: 100, pct: 5, amount: 0, startsOn: null, endsOn: null })).toBeNull();
  });
});
