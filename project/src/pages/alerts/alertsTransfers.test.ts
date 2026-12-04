import { describe, expect, it } from "vitest";
import { transferAlerts, type TransferEvent } from "./alertsLogic";

const ev = (o: Partial<TransferEvent>): TransferEvent => ({ id: 1, no: 1, year: 2026, fromBranch: 1, toBranch: 2, fromName: "محور", toName: "القاهرة", status: "sent", sentAt: "2026-12-04T10:00:00Z", receivedAt: null, sentQty: 2, receivedQty: null, ...o });
const today = "2026-12-04";
describe("transferAlerts", () => {
  it("incoming for the receiving branch", () => { const a = transferAlerts([ev({})], [2], today); expect(a).toHaveLength(1); expect(a[0].kind).toBe("tr_incoming"); expect(a[0].go.page).toBe("branch-transfer"); });
  it("pending for the sender", () => expect(transferAlerts([ev({})], [1], today)[0].kind).toBe("tr_pending"));
  it("short receipt shows received vs sent to both sides", () => {
    const e = ev({ status: "received", receivedAt: "2026-12-04T20:00:00Z", receivedQty: 1 });
    for (const b of [1, 2]) { const a = transferAlerts([e], [b], today); expect(a[0].kind).toBe("tr_short"); expect(a[0].qty).toBe(1); expect(a[0].threshold).toBe(2); }
  });
  it("full receipt is only for the sender", () => {
    const e = ev({ status: "received", receivedAt: "2026-12-04T20:00:00Z", receivedQty: 2 });
    expect(transferAlerts([e], [1], today)[0].kind).toBe("tr_ok"); expect(transferAlerts([e], [2], today)).toHaveLength(0);
  });
  it("ignores unrelated branches, cancelled and old receipts", () => {
    expect(transferAlerts([ev({})], [9], today)).toHaveLength(0);
    expect(transferAlerts([ev({ status: "cancelled" })], [1, 2], today)).toHaveLength(0);
    expect(transferAlerts([ev({ status: "received", receivedAt: "2026-11-01T00:00:00Z", receivedQty: 1 })], [1], today)).toHaveLength(0);
  });
});
