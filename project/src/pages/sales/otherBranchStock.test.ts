import { describe, expect, it } from "vitest";
import { summarizeOtherStock } from "./otherBranchStockLogic";

const names = new Map([[1, "الرياض"], [2, "جدة"], [3, "الدمام"]]);
describe("summarizeOtherStock", () => {
  it("excludes current branch and zero, sorts desc", () => {
    const r = summarizeOtherStock([{ shop_id: 1, quantity: 9 }, { shop_id: 2, quantity: 3 }, { shop_id: 3, quantity: 5 }, { shop_id: 4, quantity: 0 }], names, 1);
    expect(r.list.map((x) => x.name)).toEqual(["الدمام", "جدة"]); expect(r.total).toBe(8);
  });
  it("empty when nowhere", () => expect(summarizeOtherStock([{ shop_id: 2, quantity: 0 }], names, 1)).toEqual({ list: [], total: 0 }));
  it("falls back to #id for unknown branch", () => expect(summarizeOtherStock([{ shop_id: 9, quantity: 2 }], names, 1).list[0].name).toBe("#9"));
});
