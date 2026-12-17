import { describe, expect, it } from "vitest";
import { canDelete, canEdit, canMove, computeTotals, itemsFromReorder, matchPO, nextPoNo, parseItems, poNumber, validatePO, type PurchaseOrder } from "./poLogic";

const O = (p: Partial<PurchaseOrder> = {}): PurchaseOrder => ({ id: 1, organization_id: 1, branch_id: 1, po_no: 7, po_year: 2026, date: "2026-12-17", expected_date: null, party_id: 3, supplier_name: "شركة الشبكة", items: [{ product_id: null, code: "A1", name: "فلتر زيت", qty: 2, cost: 50 }], subtotal: 100, discount_amount: 0, tax_rate: 15, tax_amount: 15, total: 115, notes: null, status: "draft", purchase_invoice_id: null, ...p });
describe("po logic", () => {
  it("number format", () => { expect(poNumber({ po_year: 2026, po_no: 7 })).toBe("PO-2026-0007"); });
  it("parseItems is defensive", () => {
    expect(parseItems(null)).toEqual([]);
    expect(parseItems([{ name: "x", qty: 0 }, { name: "", qty: 2 }, null, { name: " y ", qty: "2.5", cost: -3, product_id: "9" }])).toEqual([{ product_id: 9, code: "", name: "y", qty: 2.5, cost: 0 }]);
  });
  it("totals with discount and tax", () => {
    expect(computeTotals(O().items, 0, 15)).toEqual({ subtotal: 100, discount: 0, tax: 15, total: 115 });
    expect(computeTotals(O().items, 20, 15)).toEqual({ subtotal: 100, discount: 20, tax: 12, total: 92 });
    expect(computeTotals(O().items, 500, 15).discount).toBe(100); // الخصم لا يتجاوز المجموع
    expect(computeTotals(O().items, 0, 0).total).toBe(100);
  });
  it("validation", () => {
    expect(validatePO({ items: O().items, supplierId: 3, supplierName: "", date: "2026-12-17" })).toEqual({});
    expect(validatePO({ items: [], supplierId: "", supplierName: " ", date: "" })).toMatchObject({ items: expect.anything(), supplier: expect.anything(), date: expect.anything() });
    expect(validatePO({ items: O().items, supplierId: "", supplierName: "مورد نقدي", date: "2026-12-17" })).toEqual({});
  });
  it("status flow", () => {
    expect(canMove("draft", "sent")).toBe(true); expect(canMove("draft", "received")).toBe(false); expect(canMove("sent", "received")).toBe(true);
    expect(canMove("received", "draft")).toBe(false); expect(canMove("cancelled", "draft")).toBe(true);
    expect(canDelete("draft")).toBe(true); expect(canDelete("sent")).toBe(false); expect(canDelete("received")).toBe(false);
    expect(canEdit("sent")).toBe(true); expect(canEdit("received")).toBe(false);
  });
  it("search", () => {
    expect(matchPO(O(), "فلتر")).toBe(true); expect(matchPO(O(), "0007")).toBe(true); expect(matchPO(O(), "الشبكة")).toBe(true); expect(matchPO(O(), "غيره")).toBe(false);
  });
  it("next number and reorder mapping", () => {
    expect(nextPoNo([])).toBe(1); expect(nextPoNo([3, 9, 4])).toBe(10);
    expect(itemsFromReorder([{ code: "A", name: "n", qty: 3, cost: 10 }, { code: "B", name: "m", qty: 0, cost: 1 }])).toEqual([{ product_id: null, code: "A", name: "n", qty: 3, cost: 10 }]);
  });
});
