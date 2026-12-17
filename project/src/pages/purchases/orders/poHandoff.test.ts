import { describe, expect, it } from "vitest";
import { buildHandoff, parseHandoff } from "./poHandoff";
import type { PurchaseOrder } from "./poLogic";

const O = { id: 5, po_year: 2026, po_no: 3, supplier_name: "مورد", party_id: 9, tax_rate: 15, items: [{ product_id: 4, code: "A", name: "فلتر", qty: 2, cost: 10 }] } as unknown as PurchaseOrder;
describe("po handoff", () => {
  it("round-trips", () => { const h = buildHandoff(O); expect(h).toMatchObject({ poId: 5, poNo: "PO-2026-0003", supplierName: "مورد", supplierPartyId: 9, taxRate: 15 }); expect(parseHandoff(JSON.stringify(h))).toEqual(h); });
  it("rejects junk", () => { expect(parseHandoff(null)).toBeNull(); expect(parseHandoff("{")).toBeNull(); expect(parseHandoff(JSON.stringify({ items: [] }))).toBeNull(); expect(parseHandoff("5")).toBeNull(); });
  it("drops invalid items", () => { expect(parseHandoff(JSON.stringify({ items: [{ name: "x", qty: 0 }, { name: "y", qty: 2, cost: 3 }] }))?.items).toEqual([{ product_id: null, code: "", name: "y", qty: 2, cost: 3 }]); });
});
