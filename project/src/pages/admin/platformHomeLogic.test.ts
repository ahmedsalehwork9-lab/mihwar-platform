import { describe, expect, it } from "vitest";
import { anyUnknown, pendingItems, pendingTotal } from "./platformHomeLogic";

describe("platformHomeLogic", () => {
  it("lists only non-zero items in a fixed order", () => {
    const it2 = pendingItems({ subscription: 2, branch: 0, user: 5 });
    expect(it2.map((x) => x.key)).toEqual(["subscription", "user"]); expect(it2[1]).toMatchObject({ page: "branch-requests", count: 5 });
  });
  it("unknown counts are not shown as zero and are flagged", () => {
    const c = { subscription: null, branch: 1, user: null };
    expect(pendingItems(c).map((x) => x.key)).toEqual(["branch"]); expect(pendingTotal(c)).toBe(1); expect(anyUnknown(c)).toBe(true);
    expect(anyUnknown({ subscription: 0, branch: 0, user: 0 })).toBe(false);
  });
});
