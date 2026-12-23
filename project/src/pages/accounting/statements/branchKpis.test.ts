import { describe, expect, it } from "vitest";
import { buildBranchComparison } from "./branchCompare";
import { branchKpis } from "./branchKpis";
import type { GLAccount } from "../../lib/accountingDb";
import type { StmtEntry } from "./statementsLogic";

const A = (id: number, code: string, name: string, type: GLAccount["type"]): GLAccount => ({ id, code, name, type, is_group: false, is_active: true, parent_id: null, organization_id: 1 } as GLAccount);
const by = new Map([A(1, "4101", "المبيعات دلة", "revenue"), A(2, "4102", "مبيعات الثقبة", "revenue"), A(3, "4106", "مردودات مبيعات الثقبة", "revenue"), A(5, "5104", "تكلفة مبيعات الثقبة", "expense")].map((a) => [a.id, a] as const));
const E = (id: number, lines: StmtEntry["lines"]): StmtEntry => ({ id, date: "2026-12-02", status: "posted", lines } as StmtEntry);
const entries = [
  E(1, [{ account_id: 1, debit: 0, credit: 100, branch_id: 73 }]),
  E(2, [{ account_id: 2, debit: 0, credit: 300, branch_id: 72 }, { account_id: 5, debit: 120, credit: 0, branch_id: 72 }]),
  E(3, [{ account_id: 3, debit: 30, credit: 0, branch_id: 72 }]),
];
const cmp = (ids: number[], inc: number[] | null = null) => buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], inc);

describe("مؤشرات أداء الفروع", () => {
  const k = branchKpis(cmp([73, 72, 80]));
  it("الحصة من المبيعات تجمع ~100%", () => { expect(k.share["73"]).toBe(25); expect(k.share["72"]).toBe(75); });
  it("نسبة المردودات لكل فرع وللإجمالي", () => { expect(k.returnRate["72"]).toBe(10); expect(k.returnRate["73"]).toBe(0); expect(k.returnRate["total"]).toBe(7.5); });
  it("الأعلى مبيعًا وأعلى هامش صافي وأعلى مردودات", () => {
    expect(k.topSales).toEqual({ branchId: 72, value: 300 }); expect(k.bestNetMargin?.branchId).toBe(73);  // 100% (بلا تكلفة) مقابل ~55.6% expect(k.highestReturns).toEqual({ branchId: 72, value: 10 });
  });
  it("فرع واحد فقط: لا مقارنة (null) لكن الحصة 100%", () => {
    const one = branchKpis(cmp([73, 72, 80], [72]));
    expect(one.topSales).toBeNull(); expect(one.bestNetMargin).toBeNull(); expect(one.share["72"]).toBe(100);
  });
  it("بلا مبيعات: لا قسمة على صفر", () => {
    const none = branchKpis(buildBranchComparison([], by, "2026-12-01", "2026-12-31", false, [73, 72]));
    expect(none.share["73"]).toBeNull(); expect(none.returnRate["total"]).toBeNull(); expect(none.topSales).toBeNull();
  });
});
