import { describe, it, expect } from "vitest";
import { stockHint } from "./stockHintLogic";

describe("stockHint", () => {
  it("real case: stock 8172.21 vs ledger 8131.69 → matched, no fill button", () => {
    const h = stockHint(8172.21, 8131.69, 7);
    expect(h.kind).toBe("matched"); expect(h.canFill).toBe(false); expect(h.diff).toBeCloseTo(40.52, 2);
  });
  it("empty ledger → offers fill", () => {
    const h = stockHint(500, 0, 0); expect(h.kind).toBe("empty"); expect(h.canFill).toBe(true);
  });
  it("ledger has lines but big gap → review only", () => {
    const h = stockHint(8000, 172.21, 2); expect(h.kind).toBe("gap"); expect(h.canFill).toBe(false);
  });
  it("no stock", () => { expect(stockHint(0, 100, 3).kind).toBe("none"); });
  it("lines net to zero still counts as activity", () => {
    expect(stockHint(300, 0, 4).kind).toBe("gap");
  });
});
