import { describe, expect, it } from "vitest";
import { buildSendPayload, canCancel, canReceive, mergeLines, matchStockItem, matchTransfer, parseQty, totalCost, transferLabel, validateSend, type Line, type StockItem, type TransferRow } from "./transferLogic";

const it1: StockItem = { id: 1, code: "BR-100", name: "فحمات أمامية", qty: 10, cost: 25.5 };
const it2: StockItem = { id: 2, code: "OF-7", name: "Oil filter", qty: 3, cost: 10 };
const row = (o: Partial<TransferRow> = {}): TransferRow => ({ id: 1, no: 7, year: 2026, fromBranch: 1, toBranch: 2, fromName: "الرياض", toName: "جدة", status: "sent", total: 0, notes: "", sentAt: "", receivedAt: null, ...o });

describe("parseQty", () => {
  it("accepts arabic digits and comma", () => { expect(parseQty("٣٫٥")).toBe(3.5); expect(parseQty("2,5")).toBe(2.5); });
  it("rejects bad input", () => { expect(parseQty("")).toBeNull(); expect(parseQty("-1")).toBeNull(); expect(parseQty("abc")).toBeNull(); });
});
describe("validateSend", () => {
  const ok: Line[] = [{ item: it1, qty: 4 }];
  it("passes", () => expect(validateSend(1, 2, ok)).toBeNull());
  it("branches", () => { expect(validateSend(null, 2, ok)).toBe("no-branch"); expect(validateSend(1, 1, ok)).toBe("same-branch"); });
  it("lines", () => { expect(validateSend(1, 2, [])).toBe("no-lines"); expect(validateSend(1, 2, [{ item: it1, qty: 0 }])).toBe("bad-qty"); });
  it("over stock", () => expect(validateSend(1, 2, [{ item: it2, qty: 4 }])).toBe("over-stock"));
});
describe("totals and payload", () => {
  it("total cost", () => expect(totalCost([{ item: it1, qty: 2 }, { item: it2, qty: 1 }])).toBe(61));
  it("merges duplicates", () => expect(mergeLines([{ item: it1, qty: 1 }, { item: it1, qty: 2 }, { item: it2, qty: 1 }])).toEqual([{ item: it1, qty: 3 }, { item: it2, qty: 1 }]));
  it("payload", () => {
    const p = buildSendPayload(1, 2, [{ item: it1, qty: 1 }, { item: it1, qty: 2 }], "  ملاحظة ", "k1");
    expect(p).toEqual({ from_branch: 1, to_branch: 2, notes: "ملاحظة", idempotency_key: "k1", items: [{ product_id: 1, qty: 3 }] });
  });
  it("label", () => expect(transferLabel(7, 2026)).toBe("TR-2026-0007"));
});
describe("search and permissions", () => {
  it("matches stock item by code or arabic name", () => { expect(matchStockItem(it1, "br100")).toBe(false); expect(matchStockItem(it1, "BR-100")).toBe(true); expect(matchStockItem(it1, "فحمات")).toBe(true); });
  it("matches transfer", () => { expect(matchTransfer(row(), "جدة")).toBe(true); expect(matchTransfer(row(), "0007")).toBe(true); expect(matchTransfer(row(), "الدمام")).toBe(false); });
  it("receive/cancel rules", () => {
    expect(canReceive(row(), [2])).toBe(true); expect(canReceive(row(), [1])).toBe(false); expect(canReceive(row({ status: "received" }), [2])).toBe(false);
    expect(canCancel(row(), [1])).toBe(true); expect(canCancel(row(), [2])).toBe(false); expect(canCancel(row({ status: "cancelled" }), [1])).toBe(false);
  });
});

import { evalReceived, type RecvItem } from "./transferLogic";
describe("evalReceived", () => {
  const items: RecvItem[] = [{ id: 1, name: "A", code: "a", sent: 2, cost: 10 }, { id: 2, name: "B", code: "b", sent: 5, cost: 3 }];
  it("empty input = full receipt", () => { const r = evalReceived(items, {}); expect(r.hasShortage).toBe(false); expect(r.receivedValue).toBe(35); expect(r.error).toBeNull(); });
  it("short receipt returns difference", () => { const r = evalReceived(items, { 1: "1" }); expect(r.shortages).toEqual([{ id: 1, name: "A", short: 1 }]); expect(r.receivedValue).toBe(25); });
  it("zero is allowed", () => { const r = evalReceived(items, { 2: "0" }); expect(r.shortages[0].short).toBe(5); expect(r.receivedValue).toBe(20); });
  it("rejects more than sent and garbage", () => { expect(evalReceived(items, { 1: "3" }).error).toBe("over-sent"); expect(evalReceived(items, { 1: "x" }).error).toBe("bad-qty"); });
});
