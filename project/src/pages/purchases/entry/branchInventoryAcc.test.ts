import { describe, expect, it } from "vitest";
import { pickBranchInventoryAccount } from "./entryLogic";

const accs = [{ id: 482, is_group: false }, { id: 818, is_group: false }, { id: 976, is_group: false }, { id: 5, is_group: true }];
describe("pickBranchInventoryAccount", () => {
  it("returns the branch's own account, not the first inventory account", () => {
    expect(pickBranchInventoryAccount(accs, [976])?.id).toBe(976);
    expect(pickBranchInventoryAccount(accs, [818, 482])?.id).toBe(818);
  });
  it("skips ids missing from the chart or group accounts", () => {
    expect(pickBranchInventoryAccount(accs, [999, 5, 976])?.id).toBe(976);
  });
  it("undefined when nothing configured (caller falls back)", () => {
    expect(pickBranchInventoryAccount(accs, [])).toBeUndefined();
    expect(pickBranchInventoryAccount([], [976])).toBeUndefined();
  });
});
