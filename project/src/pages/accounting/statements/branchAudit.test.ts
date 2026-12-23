import { describe, expect, it } from "vitest";
import { auditBranches } from "./branchAudit";
import type { GLAccount } from "../../lib/accountingDb";
import type { StmtEntry } from "./statementsLogic";

const A = (id: number, code: string, name: string, type: GLAccount["type"], branch_id: number | null = null): GLAccount => ({ id, code, name, type, is_group: false, is_active: true, parent_id: null, organization_id: 1, branch_id } as GLAccount);
const accs = [A(1, "4101", "المبيعات دلة", "revenue", 73), A(2, "4102", "مبيعات الثقبة", "revenue", 72), A(3, "1101", "صندوق", "asset"), A(4, "5206", "صيانة", "expense")];
const by = new Map(accs.map((a) => [a.id, a] as const));
const L = (account_id: number, debit: number, credit: number, branch_id: number | null) => ({ account_id, debit, credit, branch_id });
const E = (id: number, lines: StmtEntry["lines"], x: Partial<StmtEntry> = {}): StmtEntry => ({ id, date: "2026-12-05", status: "posted", entry_type: "general", branch_id: null, lines, ...x } as StmtEntry);
const run = (es: StmtEntry[], drafts = false) => auditBranches(es, by, "2026-12-01", "2026-12-31", drafts, new Map([[72, "الثقبة"], [73, "دلة"]]));

describe("فحص توزيع القيود على الفروع", () => {
  it("بيع الثقبة على إيراد دلة: يُكتشف", () => {
    const r = run([E(1, [L(3, 100, 0, 72), L(1, 0, 100, 72)], { branch_id: 72 })]);
    expect(r.counts.account_branch).toBe(1); expect(r.findings[0].detail).toContain("4101");
  });
  it("سطر على حساب فرع بلا فرع: يُكتشف", () => {
    expect(run([E(1, [L(3, 100, 0, null), L(1, 0, 100, null)])]).counts.account_branch).toBe(1);
  });
  it("فرع السطر يخالف فرع القيد", () => {
    const r = run([E(2, [L(4, 27.83, 0, 73), L(3, 0, 27.83, 72)], { branch_id: 72 })]);
    expect(r.counts.line_entry_branch).toBe(1); expect(r.findings[0].amount).toBe(27.83);
  });
  it("قيد حي بلا فرع: يُكتشف؛ والافتتاحي والإقفال وأزواج العكس تُتجاوز", () => {
    const es = [E(3, [L(3, 6685, 0, null), L(4, 0, 6685, null)]), E(4, [L(3, 5, 0, null)], { entry_type: "opening" }), E(5, [L(3, 5, 0, null)], { entry_type: "closing" }),
      E(6, [L(3, 5, 0, null)], { reversed_by: 7 }), E(7, [L(3, 0, 5, null)], { reversed_of: 6 })];
    const r = run(es);
    expect(r.counts.unbranched).toBe(1); expect(r.findings[0].entryId).toBe(3); expect(r.findings[0].amount).toBe(6685);
    expect(r.skipped).toEqual({ opening: 2, reversed: 2 });
  });
  it("قيد سليم: لا نتائج. والمسودات تُستبعد ما لم تُطلب. والفترة تُحترم", () => {
    expect(run([E(8, [L(3, 10, 0, 73), L(1, 0, 10, 73)], { branch_id: 73 })]).findings).toHaveLength(0);
    const d = E(9, [L(3, 1, 0, null)], { status: "draft" });
    expect(run([d]).findings).toHaveLength(0); expect(run([d], true).counts.unbranched).toBe(1);
    expect(run([E(10, [L(3, 1, 0, null)], { date: "2025-01-01" })]).findings).toHaveLength(0);
  });
});
