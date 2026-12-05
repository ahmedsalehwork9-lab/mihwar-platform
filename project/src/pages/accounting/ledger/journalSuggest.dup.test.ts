import { describe, expect, it } from "vitest";
import { dupMatches, type DupCand } from "./journalSuggest";
const E = (id: number, party: number | null, acc: number, extra: Partial<DupCand> = {}): DupCand => ({ id, entry_no: id, entry_year: 2026, date: "2026-12-01", reversed_by: null, reversed_of: null, gl_journal_lines: [{ account_id: acc, party_id: party }], ...extra });
describe("dupMatches", () => {
  it("نفس الطرف", () => { expect(dupMatches([E(1, 5, 9), E(2, 6, 9)], [5], [], null).map((e) => e.id)).toEqual([1]); });
  it("نفس حساب الذمة دون طرف", () => { expect(dupMatches([E(1, null, 33)], [], [33], null).map((e) => e.id)).toEqual([1]); });
  it("يستبعد القيد الجاري والمعكوس وعكسه", () => { expect(dupMatches([E(1, 5, 9), E(2, 5, 9, { reversed_by: 7 }), E(3, 5, 9, { reversed_of: 2 })], [5], [], 1)).toEqual([]); });
  it("بلا مورد (نقدي/بنك) → أي قيد بنفس المرجع", () => { expect(dupMatches([E(1, 5, 9), E(2, null, 4)], [], [], null).map((e) => e.id)).toEqual([1, 2]); expect(dupMatches([E(1, 5, 9)], [], [], 1)).toEqual([]); });
});
