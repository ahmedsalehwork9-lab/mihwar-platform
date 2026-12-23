import { describe, expect, it } from "vitest";
import { addPoLine, filterPoProducts, type PoDraftLine, type PoPick } from "./poLogic";

const P: PoPick[] = [
  { id: 1, code: "TC-894221150-0", name: "كلبس بطانة ديمكس", cost: 10 },
  { id: 2, code: "IS-894279977", name: "كلبس اصلى وكاله", cost: 20 },
  { id: 3, code: "FL-66", name: "فلتر زيت", cost: 5 },
];
describe("po pick search", () => {
  it("empty query returns nothing", () => { expect(filterPoProducts(P, "  ")).toEqual([]); });
  it("every token must match code or name", () => {
    expect(filterPoProducts(P, "كلبس ديمكس").map((p) => p.id)).toEqual([1]);
    expect(filterPoProducts(P, "كلبس").map((p) => p.id).sort()).toEqual([1, 2]);
  });
  it("matches by code, case-insensitive; code prefix first", () => {
    expect(filterPoProducts(P, "is-8942").map((p) => p.id)).toEqual([2]);
    expect(filterPoProducts(P, "فلتر")[0].id).toBe(3);
  });
  it("normalises Arabic letter variants", () => { expect(filterPoProducts(P, "اصلي وكالة").map((p) => p.id)).toEqual([2]); });
  it("respects the limit", () => { expect(filterPoProducts(P, "كلبس", 1)).toHaveLength(1); });
});
describe("po addPoLine", () => {
  it("appends a new line below", () => {
    const r = addPoLine([], P[0], 11);
    expect(r.lines).toEqual([{ key: 11, product_id: 1, code: "TC-894221150-0", name: "كلبس بطانة ديمكس", qty: "1", cost: "10" }]);
    const r2 = addPoLine(r.lines, P[1], 12); expect(r2.lines.map((l) => l.product_id)).toEqual([1, 2]);
  });
  it("same product increments quantity and reports its key", () => {
    const base: PoDraftLine[] = [{ key: 5, product_id: 3, code: "FL-66", name: "فلتر زيت", qty: "2", cost: "5" }];
    const r = addPoLine(base, P[2], 99); expect(r.lines).toHaveLength(1); expect(r.lines[0].qty).toBe("3"); expect(r.key).toBe(5);
  });
});
