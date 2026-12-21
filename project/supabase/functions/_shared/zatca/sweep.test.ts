import { describe, expect, it } from "vitest";
import { clampLimit, dueForRetry, isSkippable, pickMissing } from "./sweep-core.ts";

const now = new Date("2026-12-21T10:00:00Z");

describe("dueForRetry", () => {
  const docs = [
    { id: 1, icv: 3, status: "error", next_attempt_at: "2026-12-21T09:00:00Z" },
    { id: 2, icv: 1, status: "signed", next_attempt_at: null },
    { id: 3, icv: 2, status: "error", next_attempt_at: "2026-12-21T11:00:00Z" },
    { id: 4, icv: 4, status: "rejected", next_attempt_at: null },
    { id: 5, icv: 5, status: "reported", next_attempt_at: null },
  ];
  it("picks signed/error whose time came, ordered by ICV; never rejected or reported", () => {
    expect(dueForRetry(docs, now, 10).map((d) => d.id)).toEqual([2, 1]);
  });
  it("respects the limit", () => { expect(dueForRetry(docs, now, 1).map((d) => d.id)).toEqual([2]); });
});

describe("pickMissing", () => {
  const cands = [
    { table: "gl_sales_returns" as const, id: 8 }, { table: "gl_sales_invoices" as const, id: 40 },
    { table: "gl_sales_invoices" as const, id: 35 }, { table: "gl_sales_debit_notes" as const, id: 1 },
    { table: "gl_sales_invoices" as const, id: 33 },
  ];
  it("skips already issued, invoices first, oldest first", () => {
    const out = pickMissing(cands, [{ table: "gl_sales_invoices", id: 33 }], 10);
    expect(out.map((c) => `${c.table}:${c.id}`)).toEqual(["gl_sales_invoices:35", "gl_sales_invoices:40", "gl_sales_returns:8", "gl_sales_debit_notes:1"]);
  });
  it("same id in another table is not confused", () => {
    expect(pickMissing([{ table: "gl_sales_returns", id: 33 }], [{ table: "gl_sales_invoices", id: 33 }], 5)).toHaveLength(1);
  });
  it("limit applies after ordering", () => { expect(pickMissing(cands, [], 2).map((c) => c.id)).toEqual([33, 35]); });
});

describe("helpers", () => {
  it("skippable errors", () => {
    expect(isSkippable("ZATCA_UNSUPPORTED: tax rate 5%")).toBe(true);
    expect(isSkippable("ZATCA_RECONCILE: computed 1.00 vs 2.00")).toBe(true);
    expect(isSkippable("ZATCA_INVALID_INPUT: seller.postal must be 5 digits")).toBe(true);
    expect(isSkippable("vault: empty")).toBe(false);
  });
  it("clampLimit", () => {
    expect(clampLimit(undefined)).toBe(15); expect(clampLimit(500)).toBe(30); expect(clampLimit(0)).toBe(15); expect(clampLimit("7")).toBe(7);
  });
});
