import { describe, expect, it } from "vitest";
import { DEFAULT_REPORT_FILTER, filterReport, reportTotals, toReportRows, type RawTransfer } from "./transferReport";

const base = { fromBranch: 1, toBranch: 2, fromName: "محور", toName: "القاهرة" };
const list: RawTransfer[] = [
  { id: 1, no: 1, year: 2026, ...base, status: "received", sentAt: "2026-12-04T10:00:00Z", items: [{ code: "A1", name: "بطانة", qty: 2, received: 1, cost: 35 }, { code: "B2", name: "فلتر", qty: 3, received: null, cost: 10 }] },
  { id: 2, no: 2, year: 2026, ...base, status: "sent", sentAt: "2026-12-05T10:00:00Z", items: [{ code: "A1", name: "بطانة", qty: 4, received: null, cost: 35 }] },
  { id: 3, no: 3, year: 2026, ...base, fromBranch: 3, status: "cancelled", sentAt: "2026-12-06T10:00:00Z", items: [{ code: "C3", name: "زيت", qty: 1, received: null, cost: 20 }] },
];
describe("transfer report", () => {
  const rows = toReportRows(list);
  it("builds one row per item with shortage only for received", () => {
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ label: "TR-2026-0001", sent: 2, received: 1, shortage: 1, sentValue: 70, receivedValue: 35 });
    expect(rows[1]).toMatchObject({ received: 3, shortage: 0 });
    expect(rows[2]).toMatchObject({ received: null, shortage: 0, receivedValue: 0 });
  });
  it("totals", () => { const t = reportTotals(rows); expect(t.sent).toBe(10); expect(t.received).toBe(4); expect(t.shortage).toBe(1); expect(t.shortageValue).toBe(35); expect(t.sentValue).toBe(70 + 30 + 140 + 20); });
  it("filters by status, branch, shortage and smart search", () => {
    expect(filterReport(rows, { ...DEFAULT_REPORT_FILTER, status: "sent" })).toHaveLength(1);
    expect(filterReport(rows, { ...DEFAULT_REPORT_FILTER, branch: 3 })).toHaveLength(1);
    expect(filterReport(rows, { ...DEFAULT_REPORT_FILTER, onlyShort: true })).toHaveLength(1);
    expect(filterReport(rows, { ...DEFAULT_REPORT_FILTER, q: "فلتر" })).toHaveLength(1);
    expect(filterReport(rows, { ...DEFAULT_REPORT_FILTER, q: "0002" })).toHaveLength(1);
  });
});
