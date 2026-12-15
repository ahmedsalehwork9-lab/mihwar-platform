import { describe, expect, it } from "vitest";
import { amountDupMatches, dateWindow, supplierCharges, type AmtCand } from "./amountDup";

const C = (o: Partial<AmtCand> & { id: number }): AmtCand => ({ entry_no: o.id, entry_year: 2026, date: "2026-12-10", status: "posted", reversed_by: null, reversed_of: null, account_id: 50, party_id: null, credit: 1150, ...o });
const isSup = (id: number): boolean => id === 50 || id === 51;

describe("supplierCharges", () => {
  it("sums supplier credits per account/party, ignores others", () => {
    const r = supplierCharges([{ account_id: 50, credit: "500", party_id: 7 }, { account_id: 50, credit: 650, party_id: 7 }, { account_id: 99, credit: 100 }, { account_id: 51, credit: "", party_id: null }, { account_id: "", credit: 5 }], isSup);
    expect(r).toEqual([{ accountId: 50, partyId: 7, amount: 1150 }]);
  });
});
describe("dateWindow", () => {
  it("±15 days, handles month/year edges", () => { expect(dateWindow("2026-12-15")).toEqual({ from: "2026-11-30", to: "2026-12-30" }); expect(dateWindow("2026-01-05")?.from).toBe("2025-12-21"); expect(dateWindow("bad")).toBeNull(); });
});
describe("amountDupMatches", () => {
  const want = [{ accountId: 50, partyId: 7, amount: 1150 }];
  it("same supplier + amount matches (incl. drafts)", () => { expect(amountDupMatches([C({ id: 1 }), C({ id: 2, status: "draft" })], want, null).map((x) => x.id)).toEqual([1, 2]); });
  it("different amount or account does not", () => { expect(amountDupMatches([C({ id: 1, credit: 1149 }), C({ id: 2, account_id: 51 })], want, null)).toEqual([]); });
  it("float tolerance", () => { expect(amountDupMatches([C({ id: 1, credit: 1150.004 })], want, null).length).toBe(1); });
  it("excludes current, reversed pairs, and listed ids", () => { expect(amountDupMatches([C({ id: 1 }), C({ id: 2, reversed_by: 9 }), C({ id: 3, reversed_of: 2 }), C({ id: 4 })], want, 1, [4])).toEqual([]); });
  it("shared control account: other party excluded, unknown party kept", () => { expect(amountDupMatches([C({ id: 1, party_id: 8 }), C({ id: 2, party_id: 7 }), C({ id: 3, party_id: null })], want, null).map((x) => x.id)).toEqual([2, 3]); });
  it("dedupes an entry returned twice", () => { expect(amountDupMatches([C({ id: 1 }), C({ id: 1 })], want, null).length).toBe(1); });
});
