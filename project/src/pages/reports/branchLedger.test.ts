import { describe, expect, it } from "vitest";
import type { GLAccount } from "../lib/accountingDb";
import type { StmtEntry } from "../accounting/statements/statementsLogic";
import { branchLedgerRows, branchOwnIncome, periodIncome } from "./reportsLogic";

const acc = (id: number, type: string, code: string, name: string) => ({ id, type, code, name, is_group: false }) as unknown as GLAccount;
const accounts = [acc(1, "revenue", "4100", "مبيعات"), acc(2, "expense", "6100", "إيجار")];
const E = (id: number, lines: { account_id: number; debit: number; credit: number; branch_id: number | null }[]): StmtEntry => ({ id, date: "2026-12-10", status: "posted", lines }) as unknown as StmtEntry;
const rev = (amount: number, branch: number | null) => E(Math.random() * 1e9 | 0, [{ account_id: 1, debit: 0, credit: amount, branch_id: branch }]);
const exp = (amount: number, branch: number | null) => E(Math.random() * 1e9 | 0, [{ account_id: 2, debit: amount, credit: 0, branch_id: branch }]);
// دلة 100، الثقبة 50، بلا فرع 20 (إيراد) و5 (مصروف)
const entries = [rev(100, 73), rev(50, 72), rev(20, null), exp(10, 73), exp(5, null)];
const total = periodIncome(entries, accounts, "2026-12-01", "2026-12-31", null, false);

describe("مقارنة الفروع (الدفتر)", () => {
  it("branchOwnIncome لا يضمّ السطور بلا فرع", () => {
    expect(branchOwnIncome(entries, accounts, "2026-12-01", "2026-12-31", 73).revenue.total).toBe(100);
    expect(branchOwnIncome(entries, accounts, "2026-12-01", "2026-12-31", 72).revenue.total).toBe(50);
  });
  it("القديم كان يكرّر غير الموزّع في كل فرع (يثبت الخلل الذي أصلحناه)", () => {
    expect(periodIncome(entries, accounts, "2026-12-01", "2026-12-31", 72, false).revenue.total).toBe(70);
  });
  it("الصفوف: فرع لكل ما سُجِّل باسمه، وغير موزّع موجب، والمجموع يطابق الإجمالي، وتُحذف الصفوف الصفرية", () => {
    const rows = branchLedgerRows(entries, accounts, "2026-12-01", "2026-12-31", [73, 72, 77, 71], total);
    expect(rows.map((r) => [r.id, r.revenue, r.opex])).toEqual([[73, 100, 10], [72, 50, 0], [null, 20, 5]]);
    expect(rows.reduce((a, r) => a + r.revenue, 0)).toBe(total.revenue.total);
    expect(rows.reduce((a, r) => a + r.net, 0)).toBe(total.net);
  });
  it("لا قيود بلا فرع: لا يظهر صف غير موزّع", () => {
    const only = [rev(100, 73)]; const t2 = periodIncome(only, accounts, "2026-12-01", "2026-12-31", null, false);
    expect(branchLedgerRows(only, accounts, "2026-12-01", "2026-12-31", [73, 72], t2).map((r) => r.id)).toEqual([73]);
  });
});
