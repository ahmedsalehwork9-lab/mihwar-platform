import { describe, it, expect, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../lib/accountingDb", () => ({}));
import { treasuryBalance, treasuryMovementNet, lineBelongsTo, ownsUnbranched, type Treasury } from "./treasuryDb";

const T = (o: Partial<Treasury>) => ({ id: 1, account_id: 62, branch_id: null, opening_balance: 0, is_active: true, kind: "cash", name: "x", ...o }) as unknown as Treasury;
// الحالة الفعلية: فرع 92 = -31.35، بلا فرع = 51,000
const nets = new Map<string, number>([["62|92", -31.35], ["62|", 51000]]);

describe("treasury balance with branch-less lines", () => {
  it("single branch treasury owns branch-less lines", () => {
    const t = T({ id: 4, branch_id: 92 });
    expect(treasuryBalance(t, nets, [t])).toBeCloseTo(50968.65, 2);
  });
  it("without list keeps legacy behaviour", () => {
    expect(treasuryBalance(T({ id: 4, branch_id: 92 }), nets)).toBeCloseTo(-31.35, 2);
  });
  it("org-wide treasury owns them; branch treasuries beside it do not", () => {
    const org = T({ id: 1 }), br = T({ id: 2, branch_id: 92 });
    expect(treasuryMovementNet(org, nets, [org, br])).toBeCloseTo(50968.65, 2);
    expect(treasuryMovementNet(br, nets, [org, br])).toBeCloseTo(-31.35, 2);
    expect(ownsUnbranched(br, [org, br])).toBe(false);
  });
  it("two branch treasuries: only the first owns branch-less lines (no double count)", () => {
    const a = T({ id: 1, branch_id: 92 }), b = T({ id: 2, branch_id: 93 });
    const n = new Map<string, number>([["62|92", 10], ["62|93", 5], ["62|", 100]]);
    expect(treasuryMovementNet(a, n, [a, b]) + treasuryMovementNet(b, n, [a, b])).toBe(115);
  });
  it("lineBelongsTo", () => {
    const t = T({ id: 4, branch_id: 92 });
    expect(lineBelongsTo(t, null, [t])).toBe(true);
    expect(lineBelongsTo(t, 93, [t])).toBe(false);
  });
});
