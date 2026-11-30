import { describe, it, expect } from "vitest";
import { buildZeroPlan, dayAfter, dayBefore, groupNets, latestGoLiveDate, liveOpening, GO_LIVE_MARK } from "./goLiveLogic";
import { sumByAccount, type StmtEntry } from "./statements/statementsLogic";

describe("groupNets", () => {
  it("groups by account+party+branch in cents (no float drift)", () => {
    const g = groupNets([
      { account_id: 1, debit: 0.1, credit: 0 }, { account_id: 1, debit: 0.2, credit: 0 },
      { account_id: 2, debit: 0, credit: 0.3 },
      { account_id: 3, party_id: 7, debit: 5, credit: 0 }, { account_id: 3, party_id: 7, debit: 0, credit: 5 },
    ]);
    expect(g).toEqual([{ account_id: 1, party_id: null, branch_id: null, cents: 30 }, { account_id: 2, party_id: null, branch_id: null, cents: -30 }]);
  });
  it("keeps party and branch dimensions apart", () => {
    const g = groupNets([{ account_id: 5, party_id: 1, debit: 10, credit: 0 }, { account_id: 5, party_id: 2, debit: 0, credit: 10 }, { account_id: 5, branch_id: 9, debit: 3, credit: 0 }, { account_id: 5, branch_id: 9, debit: 0, credit: 3 }]);
    expect(g).toHaveLength(2);
  });
});

describe("buildZeroPlan", () => {
  it("offsets each group and balances", () => {
    const p = buildZeroPlan([{ account_id: 1, party_id: null, branch_id: null, cents: 5000 }, { account_id: 2, party_id: 4, branch_id: null, cents: -5000 }], "x");
    expect(p.ok).toBe(true);
    if (p.ok) { expect(p.lines[0]).toMatchObject({ account_id: 1, debit: 0, credit: 50 }); expect(p.lines[1]).toMatchObject({ account_id: 2, party_id: 4, debit: 50, credit: 0 }); expect(p.totalDebit).toBe(p.totalCredit); }
  });
  it("refuses an unbalanced ledger instead of hiding the difference", () => {
    const p = buildZeroPlan([{ account_id: 1, party_id: null, branch_id: null, cents: 101 }], "x");
    expect(p).toMatchObject({ ok: false, error: "UNBALANCED", diffCents: 101 });
  });
  it("nothing to zero", () => { expect(buildZeroPlan([], "x")).toMatchObject({ ok: false, error: "NOTHING" }); });
  it("real org-10 style: second run after zeroing yields nothing", () => {
    const rows = [{ account_id: 1, debit: 100, credit: 0 }, { account_id: 2, debit: 0, credit: 100 }];
    const plan = buildZeroPlan(groupNets(rows), "x");
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(buildZeroPlan(groupNets([...rows, ...plan.lines]), "x")).toMatchObject({ ok: false, error: "NOTHING" });
  });
});

describe("go-live dates & opening filter", () => {
  it("latest unreversed marked entry wins", () => {
    expect(latestGoLiveDate([
      { date: "2026-11-29", notes: `${GO_LIVE_MARK} a` }, { date: "2026-12-31", notes: `${GO_LIVE_MARK} b`, reversed_by: 5 },
      { date: "2026-12-01", notes: "other" }, { date: "2026-12-10", notes: `${GO_LIVE_MARK}`, status: "draft" },
    ])).toBe("2026-11-29");
    expect(latestGoLiveDate([])).toBeNull();
  });
  it("liveOpening keeps only entries after the reset", () => {
    const es = [{ date: "2025-12-31" }, { date: "2026-11-30" }, { date: "2026-12-01" }];
    expect(liveOpening(es, "2026-11-30")).toEqual([{ date: "2026-12-01" }]);
    expect(liveOpening(es, null)).toHaveLength(3);
  });
  it("day helpers", () => { expect(dayAfter("2026-12-31")).toBe("2027-01-01"); expect(dayBefore("2027-01-01")).toBe("2026-12-31"); });
});

describe("income statement skips closing entries", () => {
  const acc = new Map<number, any>([[1, { id: 1, type: "revenue" }]]);
  const es = [
    { id: 1, date: "2026-06-01", status: "posted", entry_type: "sales", lines: [{ account_id: 1, debit: 0, credit: 100 }] },
    { id: 2, date: "2026-11-30", status: "posted", entry_type: "closing", lines: [{ account_id: 1, debit: 100, credit: 0 }] },
  ] as StmtEntry[];
  it("period flow ignores closing", () => { expect(sumByAccount(es, acc, "2026-01-01", "2026-12-31", false, null, ["closing"]).get(1)).toBe(100); });
  it("cumulative balance still includes it", () => { expect(sumByAccount(es, acc, null, "2026-12-31", false, null).get(1)).toBe(0); });
});
