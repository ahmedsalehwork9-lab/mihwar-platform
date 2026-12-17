import { describe, expect, it, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { partyAging, type GLParty } from "../../lib/accountingDb";
import { buildPartyRows, totalsOf, BUCKETS } from "./partiesLogic";

const L = (date: string, debit: number, credit: number, entry_type?: string) => ({ date, debit, credit, entry_type: entry_type ?? "sales" });
const ASOF = "2026-12-17";

describe("partyAging — الرصيد الافتتاحي كفئة مستقلة", () => {
  const lines = [L("2025-12-31", 1000, 0, "opening"), L("2026-12-01", 200, 0)];
  it("افتراضيًا: يبقى في الشرائح كما كان (لا تغيير لباقي الشاشات)", () => {
    const a = partyAging(lines, "customer", 30, ASOF); expect(a.d90p).toBe(1000); expect(a.opening).toBeUndefined(); expect(a.total).toBe(1200);
  });
  it("عند الفصل: يخرج من الشرائح ويدخل في opening والإجمالي ثابت", () => {
    const a = partyAging(lines, "customer", 30, ASOF, true); expect(a.opening).toBe(1000); expect(a.d90p).toBe(0); expect(a.total).toBe(1200); expect(a.d30 + a.current).toBe(200);
  });
  it("السداد يُخصم من الأقدم (الافتتاحي) أولًا", () => {
    const a = partyAging([...lines, L("2026-12-10", 0, 400, "receipt")], "customer", 30, ASOF, true); expect(a.opening).toBe(600); expect(a.total).toBe(800);
  });
  it("سداد يغطي الافتتاحي كله يصفّره", () => {
    const a = partyAging([...lines, L("2026-12-10", 0, 1000, "receipt")], "customer", 30, ASOF, true); expect(a.opening).toBe(0); expect(a.total).toBe(200);
  });
  it("المورّد: الدائن هو المديونية", () => {
    const a = partyAging([{ date: "2025-12-31", debit: 0, credit: 500, entry_type: "opening" }], "supplier", 0, ASOF, true); expect(a.opening).toBe(500);
  });
});

describe("buildPartyRows/totalsOf مع الفصل", () => {
  const party = { id: 1, organization_id: 1, type: "customer", name: "ع", account_id: 50, credit_days: 30, parent_id: null } as unknown as GLParty;
  const lines = [{ ...L("2025-12-31", 1000, 0, "opening"), account_id: 50, status: "posted", party_id: null, entry_id: 1 }, { ...L("2026-12-01", 200, 0), account_id: 50, status: "posted", party_id: null, entry_id: 2 }] as never[];
  it("المتأخر يشمل الافتتاحي لكن «+90» لا يشمله", () => {
    const rows = buildPartyRows([party], lines, ASOF, (l, ty, cd, a) => partyAging(l, ty, cd, a, true));
    expect(rows[0].aging?.opening).toBe(1000); expect(rows[0].aging?.d90p).toBe(0); expect(rows[0].overdue).toBe(1000);
    const t = totalsOf(rows); expect(t.opening).toBe(1000); expect(t.d90p).toBe(0); expect(t.overdue).toBe(1000); expect(t.balance).toBe(1200);
  });
  it("BUCKETS تنتهي بـ opening", () => expect(BUCKETS[BUCKETS.length - 1]).toBe("opening"));
});
