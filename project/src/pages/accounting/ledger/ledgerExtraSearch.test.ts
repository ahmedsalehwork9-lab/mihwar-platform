import { describe, expect, it } from "vitest";
import { buildStatement, DEFAULT_MOVE_FILTER, filterRows } from "./ledgerLogic";
import type { LedgerLine } from "../../lib/accountingDb";

const line = (no: number, ref: string | null, notes: string | null): LedgerLine => ({ date: "2026-12-0" + no, entry_no: no, entry_year: 2026, description: "قيد", branch_id: null, account_id: 1, party_id: null, debit: 10 * no, credit: 0, note: null, status: "posted", external_ref: ref, entry_notes: notes });
const st = buildStatement([], [line(1, "INV-100", null), line(2, null, "دفعة مقدمة")], false);
const find = (q: string) => filterRows(st.rows, { ...DEFAULT_MOVE_FILTER, q }, { accountText: () => "", partyName: () => "" }).map((r) => r.entry_no);

describe("كشف الحساب: الحقول الإضافية", () => {
  it("تنتقل الحقول الإضافية إلى صفوف الكشف", () => { expect(st.rows[0].external_ref).toBe("INV-100"); expect(st.rows[1].entry_notes).toBe("دفعة مقدمة"); });
  it("البحث يجد برقم المرجع", () => { expect(find("INV-100")).toEqual([1]); });
  it("البحث يجد بملاحظات القيد", () => { expect(find("دفعة")).toEqual([2]); });
});
