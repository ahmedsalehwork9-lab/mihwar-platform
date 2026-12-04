import { describe, expect, it } from "vitest";
import { needsAutoAccount } from "./partyAutoAccountLogic";
import type { GLParty } from "./accountingDb";

const P = (id: number, over: Partial<GLParty> = {}): GLParty => ({ id, type: "customer", name: "x", account_id: null, parent_id: null, ...over } as unknown as GLParty);

describe("needsAutoAccount", () => {
  it("true for a party with neither own account nor center account", () => { expect(needsAutoAccount(P(1), [P(1)])).toBe(true); });
  it("false when the party has its own account", () => { expect(needsAutoAccount(P(1, { account_id: 5 }), [])).toBe(false); });
  it("false when the center has an account", () => { const c = P(1, { account_id: 9 }); expect(needsAutoAccount(P(2, { parent_id: 1 }), [c])).toBe(false); });
  it("true when the center itself has no account", () => { const c = P(1); expect(needsAutoAccount(P(2, { parent_id: 1 }), [c])).toBe(true); });
  it("false for no party", () => { expect(needsAutoAccount(null, [])).toBe(false); });
});
