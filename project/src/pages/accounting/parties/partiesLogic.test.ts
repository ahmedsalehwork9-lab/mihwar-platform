import { describe, expect, it } from "vitest";
import { DEFAULT_PARTY_FILTERS, buildPartyRows, filterParties } from "./partiesLogic";
import type { GLParty } from "../../lib/accountingDb";

const P = (id: number, name: string, over: Partial<GLParty> = {}): GLParty => ({ id, organization_id: 1, branch_id: null, type: "customer", name, account_id: null, credit_days: 0, phone: null, address: null, tax_number: null, parent_id: null, is_active: true, notes: null, ...over } as unknown as GLParty);

describe("center (category) search", () => {
  const parties = [P(1, "مركز الصيانة الأول", { account_id: 10 }), P(2, "أحمد", { parent_id: 1 }), P(3, "خالد")];
  const rows = buildPartyRows(parties, [], "2026-12-04", () => ({ d0: 0, d30: 0, d60: 0, d90: 0, d90p: 0 } as never));
  it("finds sub-customers by their center name", () => {
    const r = filterParties(rows, { ...DEFAULT_PARTY_FILTERS, q: "مركز الصيانة" }, new Map());
    expect(r.map((x) => x.party.id).sort()).toEqual([1, 2]);
  });
  it("exposes the center name on the row", () => {
    expect(rows.find((x) => x.party.id === 2)?.parentName).toBe("مركز الصيانة الأول");
    expect(rows.find((x) => x.party.id === 3)?.parentName).toBeNull();
  });
});

import { statementHasSubParties } from "./partiesLogic";
describe("statementHasSubParties", () => {
  it("true when a row is tagged with another party", () => expect(statementHasSubParties([{ party_id: 5 }, { party_id: 9 }], 5)).toBe(true));
  it("false for own/untagged rows", () => expect(statementHasSubParties([{ party_id: 5 }, { party_id: null }, {}], 5)).toBe(false));
});
