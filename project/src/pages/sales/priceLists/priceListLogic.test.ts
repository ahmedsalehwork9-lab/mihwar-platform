import { describe, expect, it } from "vitest";
import { planApply, pickRule, priceWith, ruleLabel, validateList, type Base, type PLRule } from "./priceListLogic";

const R = (matchKind: PLRule["matchKind"], matchValue: string, minQty: number, pct: number): PLRule => ({ matchKind, matchValue, minQty, pct });
const rules = [R("all", "", 1, -5), R("all", "", 50, -10), R("brand", "Isuzu", 1, -8), R("brand", "Isuzu", 10, -12), R("category", "فلاتر", 1, -3)];

describe("قوائم الأسعار", () => {
  it("الأكثر تخصيصًا أولًا ثم أعلى حد كمية", () => {
    expect(pickRule(rules, { category: "x", brand: "y" }, 1)?.pct).toBe(-5);
    expect(pickRule(rules, { category: "x", brand: "y" }, 60)?.pct).toBe(-10);
    expect(pickRule(rules, { category: "x", brand: "isuzu" }, 5)?.pct).toBe(-8);
    expect(pickRule(rules, { category: "x", brand: "ISUZU " }, 12)?.pct).toBe(-12);
    expect(pickRule(rules, { category: "فلاتر", brand: "other" }, 1)?.pct).toBe(-3);
    expect(pickRule(rules, { category: "فلاتر", brand: "Isuzu" }, 1)?.pct).toBe(-8); // الماركة أخص من الفئة
    expect(pickRule([R("all", "", 5, -1)], { category: "", brand: "" }, 4)).toBeNull();
  });
  it("السعر الجديد مقرّب ولا ينزل تحت الصفر", () => {
    expect(priceWith(100, -12.5)).toBe(87.5); expect(priceWith(33.33, 10)).toBe(36.66); expect(priceWith(10, -100)).toBe(0); expect(priceWith(10, 25)).toBe(12.5);
  });
  it("خطة التطبيق: تخطي البند الحر وبلا سعر بيع وبلا قاعدة وبلا تغيير", () => {
    const bases = new Map<number, Base>([[1, { category: "c", brand: "Isuzu", selling: 200 }], [2, { category: "c", brand: "Z", selling: null }], [3, { category: "c", brand: "Z", selling: 100 }]]);
    const p = planApply([
      { key: "a", productId: 1, qty: 10, price: 200 }, { key: "b", productId: null, qty: 1, price: 5 }, { key: "c", productId: 2, qty: 1, price: 9 },
      { key: "d", productId: 3, qty: 1, price: 95 }, { key: "e", productId: 99, qty: 1, price: 1 },
    ], bases, rules);
    expect(p[0]).toMatchObject({ newPrice: 176, skipped: null }); expect(p[1].skipped).toBe("NO_PRODUCT"); expect(p[2].skipped).toBe("NO_BASE");
    expect(p[3]).toMatchObject({ newPrice: 95, skipped: "SAME" }); expect(p[4].skipped).toBe("NO_BASE");
    expect(planApply([{ key: "x", productId: 3, qty: 1, price: 1 }], bases, [R("brand", "Q", 1, 5)])[0].skipped).toBe("NO_RULE");
  });
  it("الكمية الصفرية تُعامل كواحد", () => {
    expect(planApply([{ key: "x", productId: 3, qty: 0, price: 1 }], new Map([[3, { category: "", brand: "", selling: 100 }]]), [R("all", "", 1, -10)])[0].newPrice).toBe(90);
  });
  it("التحقق", () => {
    expect(validateList({ name: "", rules: [R("all", "", 1, 0)] })).toBe("NAME");
    expect(validateList({ name: "a", rules: [] })).toBe("NO_RULES");
    expect(validateList({ name: "a", rules: [R("brand", " ", 1, 0)] })).toBe("VALUE");
    expect(validateList({ name: "a", rules: [R("all", "", 0, 0)] })).toBe("MIN_QTY");
    expect(validateList({ name: "a", rules: [R("all", "", 1, -101)] })).toBe("PCT");
    expect(validateList({ name: "a", rules: [R("brand", "X", 1, -1), R("brand", "x", 1, -2)] })).toBe("DUP");
    expect(validateList({ name: "a", rules: [R("brand", "X", 1, -1), R("brand", "x", 5, -2)] })).toBeNull();
  });
  it("وصف القاعدة", () => { expect(ruleLabel(R("brand", "Isuzu", 10, -12), "en")).toBe("Brand Isuzu · qty ≥ 10 · -12%"); expect(ruleLabel(R("all", "", 1, 5), "ar")).toBe("كل الأصناف · +5%"); });
});
