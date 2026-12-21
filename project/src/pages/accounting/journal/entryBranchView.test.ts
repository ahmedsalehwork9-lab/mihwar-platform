import { describe, expect, it } from "vitest";
import { entryBranchView } from "./reviewLogic";
const L = (b: number | null) => ({ account_id: 1, debit: 1, credit: 0, branch_id: b });
describe("entryBranchView", () => {
  it("رأس القيد يتقدّم", () => { expect(entryBranchView({ branch_id: 73, lines: [L(72)] })).toEqual({ kind: "header", id: 73 }); });
  it("رأس فارغ وأسطر على فرع واحد", () => { expect(entryBranchView({ branch_id: null, lines: [L(72), L(72), L(null)] })).toEqual({ kind: "lines", id: 72 }); });
  it("أسطر على فروع مختلفة → متعدد", () => { expect(entryBranchView({ branch_id: null, lines: [L(72), L(80)] }).kind).toBe("multi"); });
  it("لا فرع في أي مكان", () => { expect(entryBranchView({ branch_id: null, lines: [L(null)] }).kind).toBe("none"); expect(entryBranchView({ branch_id: null, lines: [] }).kind).toBe("none"); });
});
