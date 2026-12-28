import { describe, expect, it } from "vitest";
import type { Prod, SalesStat } from "../analytics/analyticsLogic";
import { DEFAULT_ABC, buildAbc, summarize, validateTh } from "./abcLogic";

const P = (id: number, code: string | null, qty = 0, cost = 10, branchId = 1): Prod => ({ id, code, name: `n${id}`, brand: null, category: null, qty, cost, sell: null, minQty: null, reorder: null, branchId, whId: null, createdAt: null });
const S = (net: number, qty = 1, retNet = 0, retQty = 0): SalesStat => ({ qty, net, invoices: 1, retQty, retNet, cogs: 0 });

describe("تحليل ABC", () => {
  it("الترتيب والنسب والفئات (80/95)", () => {
    const prods = [P(1, "a"), P(2, "b"), P(3, "c"), P(4, "d"), P(5, "e")];
    const st = new Map([[1, S(700)], [2, S(150)], [3, S(100)], [4, S(50)]]); // 1000
    const r = buildAbc(prods, st, "net");
    expect(r.map((x) => x.code)).toEqual(["a", "b", "c", "d", "e"]);
    expect(r.map((x) => x.cls)).toEqual(["A", "A", "B", "C", "N"]); // قبل b = 70% → A، قبل c = 85% → B، قبل d = 95% → C
    expect(r[0].share).toBe(70); expect(r[1].cum).toBe(85); expect(r[3].cum).toBe(100); expect(r[4].rank).toBe(0);
  });
  it("الصنف الأول دائمًا A حتى لو تجاوز الحد وحده", () => {
    const r = buildAbc([P(1, "a"), P(2, "b")], new Map([[1, S(990)], [2, S(10)]]), "net");
    expect(r[0].cls).toBe("A"); expect(r[1].cls).toBe("C");
  });
  it("التجميع عبر الفروع بالكود والمرتجع يُخصم", () => {
    const prods = [P(1, "X", 5, 10, 1), P(2, "x", 3, 10, 2)];
    const r = buildAbc(prods, new Map([[1, S(100, 4, 20, 1)], [2, S(50, 2)]]), "net");
    expect(r).toHaveLength(1); expect(r[0].branches).toBe(2); expect(r[0].net).toBe(130); expect(r[0].soldQty).toBe(5); expect(r[0].stockQty).toBe(8); expect(r[0].stockValue).toBe(80);
  });
  it("الأساس: الكمية وقيمة المخزون", () => {
    const prods = [P(1, "a", 1, 100), P(2, "b", 10, 5)];
    const st = new Map([[1, S(10, 1)], [2, S(10, 9)]]);
    expect(buildAbc(prods, st, "qty")[0].code).toBe("b");
    expect(buildAbc(prods, st, "stock")[0].code).toBe("a");
  });
  it("صافي سالب أو صفر = N، والصنف بلا كود يُفصل بمعرّفه", () => {
    const r = buildAbc([P(1, "a"), P(2, null), P(3, null)], new Map([[1, S(50, 1, 80, 1)], [2, S(10)]]), "net");
    expect(r.find((x) => x.code === "a")?.cls).toBe("N"); expect(r).toHaveLength(3); expect(r[0].key).toBe("id:2");
  });
  it("الملخص يجمع 100% ويتحقق من الحدود", () => {
    const prods = [P(1, "a", 2, 10), P(2, "b", 1, 10), P(3, "c", 0)];
    const rows = buildAbc(prods, new Map([[1, S(80)], [2, S(20)]]), "net");
    const s = summarize(rows); expect(s.reduce((a, x) => a + x.items, 0)).toBe(3); expect(s.reduce((a, x) => a + x.share, 0)).toBeCloseTo(100, 1);
    expect(s.find((x) => x.cls === "N")?.items).toBe(1);
    expect(validateTh(DEFAULT_ABC)).toBe(true); expect(validateTh({ a: 90, b: 80 })).toBe(false); expect(validateTh({ a: 0, b: 50 })).toBe(false); expect(validateTh({ a: 80, b: 101 })).toBe(false);
  });
});
