import { describe, expect, it } from "vitest";
import { buildReturn, classifyEntries, EMPTY_MANUAL, presetRange, type VEntry, type VLine } from "./vatLogic";
import type { GLAccount } from "../../lib/accountingDb";

const A = (id: number, code: string, type: string, is_group = false): GLAccount => ({ id, organization_id: 1, code, name: code, parent_id: null, type, is_group, is_active: true } as unknown as GLAccount);
const accounts = [A(1, "1101", "asset"), A(2, "110301", "asset"), A(8, "1106", "asset"), A(20, "2103", "liability"), A(30, "4101", "revenue"), A(31, "4104", "revenue"), A(40, "5201", "expense"), A(41, "110401", "asset"), A(50, "210101", "liability"), A(60, "1102", "asset")];
const vat = { out: new Set([20]), inp: new Set([8]) };
const E = (id: number, o: Partial<VEntry> = {}): VEntry => ({ id, entry_no: id, entry_year: 2026, date: "2026-11-10", entry_type: "sales", branch_id: null, ...o });
const L = (entry_id: number, account_id: number, debit: number, credit: number): VLine => ({ entry_id, account_id, debit, credit, branch_id: null });
const cls = (es: VEntry[], ls: VLine[]) => classifyEntries(es, ls, accounts, vat);

describe("classifyEntries", () => {
  it("sale with 15% VAT → base and VAT, no flags", () => {
    const [r] = cls([E(1)], [L(1, 1, 115, 0), L(1, 30, 0, 100), L(1, 20, 0, 15)]);
    expect(r.salesBase).toBe(100); expect(r.outVat).toBe(15); expect(r.flags).toEqual([]);
  });
  it("sales return recorded as general entry → adjustment (negative) and negative VAT", () => {
    const [r] = cls([E(2, { entry_type: "general" })], [L(2, 31, 40, 0), L(2, 20, 6, 0), L(2, 2, 0, 46)]);
    expect(r.salesBase).toBe(0); expect(r.salesAdj).toBe(-40); expect(r.outVat).toBe(-6); expect(r.flags).toEqual([]);
  });
  it("off-rate sale is flagged", () => {
    const [r] = cls([E(3)], [L(3, 1, 110, 0), L(3, 30, 0, 100), L(3, 20, 0, 10)]); expect(r.flags).toContain("rate");
  });
  it("revenue without VAT → no_vat_sale bucket, not in the taxable base", () => {
    const [r] = cls([E(4)], [L(4, 1, 50, 0), L(4, 30, 0, 50)]); expect(r.noVatSales).toBe(50); expect(r.salesBase).toBe(0); expect(r.flags).toContain("no_vat_sale");
  });
  it("VAT settlement payment (Dr 2103 / Cr bank) has no base → excluded from the return", () => {
    const [r] = cls([E(5, { entry_type: "settlement" })], [L(5, 20, 500, 0), L(5, 60, 0, 500)]);
    expect(r.vatOnly).toBe(true); expect(r.vatOnlyAmount).toBe(-500); expect(r.outVat).toBe(0);
  });
  it("purchase with input VAT → base is expense/asset only, not bank/supplier", () => {
    const [r] = cls([E(6, { entry_type: "purchases" })], [L(6, 40, 200, 0), L(6, 8, 30, 0), L(6, 50, 0, 230)]);
    expect(r.purchBase).toBe(200); expect(r.inVat).toBe(30); expect(r.flags).toEqual([]);
  });
  it("inventory purchase counts as base; purchase return is an adjustment", () => {
    const [p, q] = cls([E(7, { entry_type: "purchases" }), E(8, { entry_type: "purchases" })], [L(7, 41, 100, 0), L(7, 8, 15, 0), L(7, 60, 0, 115), L(8, 41, 0, 20), L(8, 8, 0, 3), L(8, 60, 23, 0)]);
    expect(p.purchBase).toBe(100); expect(q.purchAdj).toBe(-20); expect(q.inVat).toBe(-3);
  });
  it("opening entries are ignored", () => {
    expect(cls([E(9, { entry_type: "opening" })], [L(9, 30, 0, 10), L(9, 1, 10, 0)])).toEqual([]);
  });
});

describe("buildReturn", () => {
  const rows = cls([E(1), E(2, { entry_type: "general" }), E(4), E(5, { entry_type: "settlement" }), E(6, { entry_type: "purchases" })],
    [L(1, 1, 115, 0), L(1, 30, 0, 100), L(1, 20, 0, 15), L(2, 31, 40, 0), L(2, 20, 6, 0), L(2, 2, 0, 46), L(4, 1, 50, 0), L(4, 30, 0, 50), L(5, 20, 500, 0), L(5, 60, 0, 500), L(6, 40, 200, 0), L(6, 8, 30, 0), L(6, 50, 0, 230)]);
  it("box 1 shows amount, adjustment and net VAT; totals and net due", () => {
    const r = buildReturn(rows, EMPTY_MANUAL, 0);
    expect(r.b1).toEqual({ amount: 100, adj: -40, vat: 9 }); expect(r.b7).toEqual({ amount: 200, adj: 0, vat: 30 });
    expect(r.totalOutput).toBe(9); expect(r.totalInput).toBe(30); expect(r.netThisPeriod).toBe(-21); expect(r.netDue).toBe(-21);
  });
  it("settlement is excluded and reported; unclassified no-VAT sales are surfaced", () => {
    const r = buildReturn(rows, EMPTY_MANUAL, 0);
    expect(r.excludedCount).toBe(1); expect(r.excludedVat).toBe(-500); expect(r.noVatSales).toBe(50); expect(r.unallocated).toBe(50);
  });
  it("manual allocation clears the unallocated amount and feeds the totals", () => {
    const r = buildReturn(rows, { ...EMPTY_MANUAL, b3Amount: 30, b5Amount: 20 }, 0);
    expect(r.unallocated).toBe(0); expect(r.b6.amount).toBe(150); expect(r.b3.amount).toBe(30);
  });
  it("reverse charge adds to output and to input; corrections and prior balance flow into net due", () => {
    const r = buildReturn(rows, { ...EMPTY_MANUAL, b9Amount: 100, b9Vat: 15, corrections: 2 }, 40);
    expect(r.totalOutput).toBe(24); expect(r.totalInput).toBe(45); expect(r.netThisPeriod).toBe(-19); expect(r.netDue).toBe(21);
  });
  it("counts rate-flagged entries", () => {
    const r = buildReturn(cls([E(3)], [L(3, 1, 110, 0), L(3, 30, 0, 100), L(3, 20, 0, 10)]), EMPTY_MANUAL, 0); expect(r.flagged).toBe(1);
  });
});

describe("presetRange", () => {
  it("month / last month / quarter / last quarter (incl. year boundary)", () => {
    expect(presetRange("month", "2026-12-22")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("lastMonth", "2026-01-10")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(presetRange("quarter", "2026-12-22")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(presetRange("lastQuarter", "2026-02-01")).toEqual({ from: "2025-10-01", to: "2025-12-31" });
    expect(presetRange("lastQuarter", "2026-12-22")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  });
});
