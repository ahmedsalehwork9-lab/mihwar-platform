import { describe, expect, it } from "vitest";
import { anyUnknown, pendingItems, pendingTotal, trialsNeedingAttention } from "./platformHomeLogic";

describe("platformHomeLogic", () => {
  it("lists only non-zero items in a fixed order", () => {
    const it2 = pendingItems({ subscription: 2, branch: 0, user: 5, trial: 0 });
    expect(it2.map((x) => x.key)).toEqual(["subscription", "user"]); expect(it2[1]).toMatchObject({ page: "branch-requests", count: 5 });
  });
  it("unknown counts are not shown as zero and are flagged", () => {
    const c = { subscription: null, branch: 1, user: null, trial: 0 };
    expect(pendingItems(c).map((x) => x.key)).toEqual(["branch"]); expect(pendingTotal(c)).toBe(1); expect(anyUnknown(c)).toBe(true);
    expect(anyUnknown({ subscription: 0, branch: 0, user: 0, trial: 0 })).toBe(false);
  });
  it("trial item links to the accounts page", () => {
    expect(pendingItems({ subscription: 0, branch: 0, user: 0, trial: 2 })[0]).toMatchObject({ key: "trial", page: "account-status", count: 2 });
  });
  it("counts trials ending within 7 days or ended; ignores no-date, internal and non-trial", () => {
    const mk = (st: string, internal = false) => ({ subscription_status: st, trial_ends_at: "x", is_internal: internal, timezone: null });
    const days: Record<string, number | null> = { a: -5, b: 3, c: 7, d: 8, e: null };
    const rows = [mk("trial"), mk("trial"), mk("trial"), mk("trial"), mk("trial"), mk("active"), mk("trial", true)];
    const keys = ["a", "b", "c", "d", "e", "a", "a"]; let i = 0;
    expect(trialsNeedingAttention(rows, () => days[keys[i++]])).toBe(3);
  });
});
