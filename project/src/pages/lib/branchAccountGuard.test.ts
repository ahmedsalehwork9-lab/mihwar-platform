import { describe, expect, it } from "vitest";
import { friendlyBranchAccountError } from "./branchAccountGuard";
describe("رفض الحساب المملوك لفرع آخر", () => {
  const raw = "cross-branch account used (4101 مبيعات دلة, owned by branch 73, invoice branch 72) — الفاتورة تستخدم حسابًا";
  it("يُحوَّل إلى رسالة بالحساب (عربي/إنجليزي)", () => {
    expect(friendlyBranchAccountError(raw, true)).toContain("4101 مبيعات دلة"); expect(friendlyBranchAccountError(raw, true)).toContain("جاهزية الفرع");
    expect(friendlyBranchAccountError(raw, false)).toContain("belongs to another branch");
  });
  it("غير ذلك null", () => { expect(friendlyBranchAccountError("Insufficient stock", true)).toBeNull(); expect(friendlyBranchAccountError("", false)).toBeNull(); });
});
