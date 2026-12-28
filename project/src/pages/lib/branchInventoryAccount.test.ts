import { describe, expect, it } from "vitest";
import { branchInventoryAccount, pickBranchInventoryAccount, soleInventoryAccount } from "./branchInventoryAccountLogic";

const mk = (id: number, name: string, extra: object = {}) => ({ id, name, type: "asset", is_group: false, ...extra });
const three = [mk(482, "مخزون دلة"), mk(818, "مخزون الخضرية"), mk(976, "مخزون الثقبة"), mk(5, "المخزون", { is_group: true })];
describe("branchInventoryAccount", () => {
  it("picks the configured branch account", () => {
    expect(pickBranchInventoryAccount(three, [976])?.id).toBe(976);
    expect(branchInventoryAccount(three, [818, 482])?.id).toBe(818);
  });
  it("never guesses when several inventory accounts exist and none is configured", () => {
    expect(branchInventoryAccount(three, [])).toBeUndefined();
    expect(soleInventoryAccount(three)).toBeUndefined();
  });
  it("falls back to the only inventory account in a single-branch chart", () => {
    expect(branchInventoryAccount([mk(1, "المخزون"), mk(2, "الصندوق")], [])?.id).toBe(1);
  });
  it("ignores group accounts and ids not in the chart", () => {
    expect(branchInventoryAccount(three, [5, 999])).toBeUndefined();
  });
});
