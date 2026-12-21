import { describe, expect, it } from "vitest";
import { accountMovements, type StmtEntry } from "./statementsLogic";
import type { GLAccount } from "../../lib/accountingDb";

const acc = { id: 1, code: "1101", name: "صندوق", type: "asset", is_group: false } as unknown as GLAccount;
const accById = new Map<number, GLAccount>([[1, acc]]);
const E = (id: number, date: string, d: number, c: number, x: Partial<StmtEntry> = {}): StmtEntry => ({ id, date, status: "posted", entry_no: id, lines: [{ account_id: 1, debit: d, credit: c }], ...x } as StmtEntry);
const o = { from: "2026-12-01", to: "2026-12-31", includeDrafts: false, branchId: null };
describe("accountMovements — القيود المعكوسة", () => {
  const es = [E(1, "2026-12-02", 100, 0, { reversed_by: 2 }), E(2, "2026-12-03", 0, 100, { reversed_of: 1 }), E(3, "2026-12-04", 50, 0)];
  it("الزوج داخل الفترة يُعلَّم والصافي لا يتغير", () => {
    const r = accountMovements(es, new Set([1]), accById, o);
    expect(r.rows.map((x) => !!x.reversal)).toEqual([true, true, false]); expect(r.net).toBe(50);
    expect(r.rows.filter((x) => !x.reversal).reduce((a, x) => a + x.debit - x.credit, 0)).toBe(50);
  });
  it("نظير خارج الفترة: لا يُخفى (حتى لا يختل الصافي)", () => {
    const r = accountMovements([E(1, "2026-11-20", 100, 0, { reversed_by: 2 }), E(2, "2026-12-03", 0, 100, { reversed_of: 1 })], new Set([1]), accById, o);
    expect(r.rows).toHaveLength(1); expect(r.rows[0].reversal).toBe(false); expect(r.net).toBe(-100);
  });
  it("قيد عادي بلا ربط → غير معلَّم", () => { expect(accountMovements([E(3, "2026-12-04", 50, 0)], new Set([1]), accById, o).rows[0].reversal).toBe(false); });
});
