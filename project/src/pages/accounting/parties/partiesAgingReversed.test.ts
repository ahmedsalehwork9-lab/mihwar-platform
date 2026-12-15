import { describe, expect, it, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { agingLines, buildPartyRows } from "./partiesLogic";
import { partyAging } from "../../lib/accountingDb";
import type { GLParty, LedgerLine } from "../../lib/accountingDb";

const party = { id: 1, organization_id: 1, branch_id: null, type: "customer", name: "C", account_id: 10, credit_days: 30, phone: null, address: null, tax_number: null, parent_id: null, is_active: true, notes: null } as unknown as GLParty;
const L = (o: Partial<LedgerLine> & { entry_id: number; date: string; debit: number; credit: number }): LedgerLine => ({ description: null, branch_id: null, account_id: 10, party_id: null, entry_no: o.entry_id, entry_year: 2026, entry_type: "general", status: "posted", note: null, ...o } as unknown as LedgerLine);
const ASOF = "2026-12-15";

// فاتورة قديمة 1000 (1 يوليو) + فاتورة حديثة 1000 (1 ديسمبر) + فاتورة 500 في 1 أكتوبر عُكست بالكامل
const base: LedgerLine[] = [
  L({ entry_id: 1, date: "2026-07-01", debit: 1000, credit: 0 }),
  L({ entry_id: 2, date: "2026-10-01", debit: 500, credit: 0, reversed_by: 3 } as Partial<LedgerLine> & { entry_id: number; date: string; debit: number; credit: number }),
  L({ entry_id: 3, date: "2026-10-05", debit: 0, credit: 500, reversed_of: 2 } as Partial<LedgerLine> & { entry_id: number; date: string; debit: number; credit: number }),
  L({ entry_id: 4, date: "2026-12-01", debit: 1000, credit: 0 }),
];

describe("aging ignores complete reversal pairs", () => {
  it("agingLines drops both sides of the pair", () => { expect(agingLines(base).map((l) => l.entry_id)).toEqual([1, 4]); });
  it("without the fix the reversal would eat the oldest invoice (documenting the old behaviour)", () => {
    const old = partyAging(base.filter((l) => l.status === "posted"), "customer", 30, ASOF);
    expect(old.d90p).toBeCloseTo(500, 2); // خصم العكس من الأقدم: بقي 500 فقط من فاتورة يوليو
  });
  it("buildPartyRows: original invoice stays in its true bucket; balance unchanged", () => {
    const [r] = buildPartyRows([party], base, ASOF, partyAging);
    expect(r.balance).toBe(2000);
    expect(r.aging?.d90p).toBeCloseTo(1000, 2);
    expect(r.aging?.total).toBeCloseTo(2000, 2);
    expect(r.overdue).toBeCloseTo(1000 + 0, 2); // يوليو فقط متأخر؛ فاتورة ديسمبر لم تستحق (30 يومًا)
  });
  it("drafts never enter", () => { expect(agingLines([L({ entry_id: 9, date: "2026-11-01", debit: 100, credit: 0, status: "draft" })])).toEqual([]); });
  it("reversal after asOf (not loaded) leaves the original visible", () => {
    const only = base.filter((l) => l.entry_id !== 3);
    expect(agingLines(only).map((l) => l.entry_id)).toEqual([1, 2, 4]);
  });
});
