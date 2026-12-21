import { describe, expect, it } from "vitest";
import { whValidate } from "./branchLogic";

describe("whValidate: group inventory account (v254)", () => {
  const w = { id: 1, branch_id: 1, name: "A", code: null, is_default: true, is_active: true, inventory_account_id: 6 };
  it("rejects a group account when supplied", () => { expect(whValidate([w], w, new Set([6]))).toBe("group_account"); });
  it("accepts a leaf or when check is skipped", () => { expect(whValidate([w], { ...w, inventory_account_id: 482 }, new Set([6]))).toBeNull(); expect(whValidate([w], w)).toBeNull(); });
});
