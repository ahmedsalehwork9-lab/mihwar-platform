import { describe, expect, it } from "vitest";
import { buildLedger, DEFAULT_LEDGER_FILTER, type Move } from "./movementLogic";

const mv = (id: number, move_type: string, qty: number, unit_cost: number | null): Move => ({ id, created_at: `2026-01-0${id}T10:00:00Z`, move_type, qty, unit_cost, ref_type: null, ref_id: null, notes: null, warehouse_id: null, branch_id: null });
const moves = [mv(1, "purchase_in", 10, 5.5), mv(2, "sale_out", -3, null), mv(3, "adjust", -1, null)];
const rows = (q: string) => buildLedger(moves, 6, { ...DEFAULT_LEDGER_FILTER, q }, () => "").rows.map((r) => r.m.id);

describe("بحث حركة الصنف", () => {
  it("يجد الحركة بالتسمية العربية للنوع", () => { expect(rows("مبيعات")).toEqual([2]); expect(rows("تسوية")).toEqual([3]); });
  it("يجد الحركة بالتسمية الإنجليزية", () => { expect(rows("purchase")).toEqual([1]); });
  it("يجد الحركة بالتكلفة والكمية", () => { expect(rows("5.5")).toEqual([1]); });
  it("بدون بحث يعيد الكل", () => { expect(rows("")).toEqual([1, 2, 3]); });
});
