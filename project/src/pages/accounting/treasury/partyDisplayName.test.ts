import { describe, it, expect } from "vitest";
import { partyDisplayName } from "./options";
import type { GLParty } from "../../lib/accountingDb";

const P = (id: number, name: string, parent_id: number | null = null) => ({ id, name, parent_id, type: "customer", is_active: true } as unknown as GLParty);
describe("partyDisplayName", () => {
  const ps = [P(1, "مركز النور"), P(2, "أحمد", 1)];
  it("طرف عادي باسمه", () => expect(partyDisplayName(ps, 1)).toBe("مركز النور"));
  it("طرف فرعي مع مركزه", () => expect(partyDisplayName(ps, 2)).toBe("أحمد (مركز النور)"));
  it("بلا طرف أو مجهول → فارغ", () => { expect(partyDisplayName(ps, null)).toBe(""); expect(partyDisplayName(ps, 99)).toBe(""); });
});
