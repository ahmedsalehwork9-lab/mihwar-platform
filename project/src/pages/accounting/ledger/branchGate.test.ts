import { describe, expect, it } from "vitest";
import { fillMissingBranch, linesMissingBranch, type GateLine } from "./branchGate";
const L = (a: number | "", d: string, c: string, b: number | ""): GateLine => ({ account_id: a, debit: d, credit: c, branch_id: b });
describe("branchGate", () => {
  const ls = [L(1, "10", "", ""), L(2, "", "10", 73), L(3, "", "", ""), L("", "5", "", "")];
  it("الأسطر المستخدمة بلا فرع فقط", () => { expect(linesMissingBranch(ls, "", true)).toEqual([0]); });
  it("فرع افتراضي للقيد أو منشأة بفرع واحد → لا نقص", () => { expect(linesMissingBranch(ls, "73", true)).toEqual([]); expect(linesMissingBranch(ls, "", false)).toEqual([]); });
  it("الملء لا يمسّ سطرًا له فرع ولا يملأ بلا اقتراح", () => {
    const f = fillMissingBranch(ls, "", true, 72); expect(f[0].branch_id).toBe(72); expect(f[1].branch_id).toBe(73); expect(f[2].branch_id).toBe(""); expect(f[3].branch_id).toBe("");
    expect(fillMissingBranch(ls, "", true, null)).toBe(ls);
  });
});
