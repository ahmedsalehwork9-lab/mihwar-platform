import { describe, expect, it } from "vitest";
import type { ReadItem } from "../../accounting/invoiceRead/tableParse";
import { descKey } from "../../accounting/invoiceRead/itemMatch";
import { awaitingConfirm, buildLinks, linesFromItems, needsMatch, reconcile, unitCostOf, withProduct, withoutProduct } from "./readLines";

const it1: ReadItem = { description: "علب دائرية 350 ملي", qty: 12075, unitPrice: 0.68, discount: 0, taxable: 8211, vatRatePct: 15, vat: 1231.65, total: 9442.65, check: "all", box: { page: 1, x0: 0.1, x1: 0.9, y0: 0.4, y1: 0.42 } };
const it2: ReadItem = { ...it1, description: "كليشه", qty: 10, unitPrice: 20, discount: 20, taxable: 180, check: "partial" };
const P = { id: 5, product_code: "AB-1", product_name: "علب دائرية ورقية", price: 0.6, quantity: 100 };

describe("readLines", () => {
  it("تكلفة الوحدة: بدون خصم = السعر، ومع الخصم = الخاضع ÷ الكمية", () => { expect(unitCostOf(it1)).toBe(0.68); expect(unitCostOf(it2)).toBe(18); });
  it("أسطر من البنود: بلا صنف وحالة none ومعها المصدر والمربّع", () => {
    const ls = linesFromItems([it1, it2]); expect(ls).toHaveLength(2); expect(ls[0]).toMatchObject({ product_id: null, qty: "12075", unit_cost: "0.68" });
    expect(ls[0]!.src).toMatchObject({ state: "none", ok: true, desc: "علب دائرية 350 ملي" }); expect(ls[1]!.src!.ok).toBe(false); expect(ls[0]!.key).not.toBe(ls[1]!.key);
    expect(needsMatch(ls)).toBe(2);
  });
  it("تعيين صنف وإلغاؤه", () => {
    const l = withProduct(linesFromItems([it1])[0]!, P, "auto", 0.9);
    expect(l).toMatchObject({ product_id: 5, code: "AB-1", description: "علب دائرية ورقية", cur_cost: 0.6, stock: 100, qty: "12075", unit_cost: "0.68" }); expect(l.src).toMatchObject({ state: "auto", conf: 0.9 });
    expect(awaitingConfirm([l])).toBe(1); expect(needsMatch([l])).toBe(0);
    const u = withoutProduct(l); expect(u.product_id).toBeNull(); expect(u.description).toBe("علب دائرية 350 ملي"); expect(u.src!.state).toBe("none");
  });
  it("المطابقة مع إجماليات المستند بسماحية 0.1", () => {
    expect(reconcile({ subtotal: 11811, vat: 1771.65, total: 13582.65 }, { subtotal: 11811, tax: 1771.65, total: 13582.65 })).toEqual({ sub: true, vat: true, total: true });
    expect(reconcile({ subtotal: 11811, vat: 1771.65, total: 13582.65 }, { subtotal: 11810.95, tax: 1771.6, total: 13582.55 })).toEqual({ sub: true, vat: true, total: true });
    expect(reconcile({ subtotal: 11811, vat: 1771.65, total: 13582.65 }, { subtotal: 11000, tax: 1771.65, total: 12771.65 })).toEqual({ sub: false, vat: true, total: false });
  });
  it("روابط التذكّر: فقط ما أكّده المستخدم أو ربط سابق، لا الاقتراح غير المؤكَّد ولا غير المربوط", () => {
    const base = linesFromItems([it1, it2, it1]);
    const a = withProduct(base[0]!, P, "done"); const b = withProduct(base[1]!, { ...P, id: 6, product_code: "CL-1" }, "auto", 0.9); const c = base[2]!;
    expect(buildLinks([a, b, c])).toEqual([{ desc_key: descKey(it1.description), product_code: "AB-1" }]);
    expect(buildLinks([withProduct(base[1]!, { ...P, id: -3 }, "done")])).toEqual([]);
  });
});
