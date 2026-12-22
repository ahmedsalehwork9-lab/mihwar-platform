import { describe, expect, it } from "vitest";
import { ageDays, approvalNeeded, approveBlocker, attachmentNeeded, blockerText, inboxKpis, sortInbox, type PendingEntry } from "./approvalsLogic";

const E = (o: Partial<PendingEntry> = {}): PendingEntry => ({ id: 1, entry_no: 1, entry_year: 2026, date: "2026-12-01", description: null, created_by: "u1", created_at: "2026-12-10T00:00:00Z", approval_state: "pending", totalCents: 500000, attachments: 0, ...o });
describe("approvalNeeded", () => {
  it("off when policy missing or disabled", () => { expect(approvalNeeded(null, 1e9, false)).toBe(false); expect(approvalNeeded({ require_approval: false, approval_over: 100 }, 1e9, false)).toBe(false); });
  it("no limit → every entry needs approval", () => { expect(approvalNeeded({ require_approval: true }, 1, false)).toBe(true); expect(approvalNeeded({ require_approval: true, approval_over: null }, 1, false)).toBe(true); });
  it("limit is inclusive and compared in cents", () => {
    const p = { require_approval: true, approval_over: "1000.50" };
    expect(approvalNeeded(p, 100049, false)).toBe(false); expect(approvalNeeded(p, 100050, false)).toBe(true);
  });
  it("reversals are exempt", () => { expect(approvalNeeded({ require_approval: true }, 1e9, true)).toBe(false); });
});
describe("attachmentNeeded", () => {
  it("inclusive limit, reversals exempt, null = never", () => {
    expect(attachmentNeeded({ attachment_required_over: 3000 }, 300000, false)).toBe(true); expect(attachmentNeeded({ attachment_required_over: 3000 }, 299999, false)).toBe(false);
    expect(attachmentNeeded({ attachment_required_over: 3000 }, 1e9, true)).toBe(false); expect(attachmentNeeded({}, 1e9, false)).toBe(false);
  });
});
describe("approveBlocker", () => {
  const base = { userId: "u2", isAdmin: false, canApprove: true, policy: null };
  it("allowed for another user with permission", () => { expect(approveBlocker(E(), base)).toBe(""); });
  it("no permission blocks non-admin, not admin", () => { expect(approveBlocker(E(), { ...base, canApprove: false })).toBe("no_perm"); expect(approveBlocker(E(), { ...base, canApprove: false, isAdmin: true })).toBe(""); });
  it("creator cannot approve own unless admin", () => { expect(approveBlocker(E(), { ...base, userId: "u1" })).toBe("own"); expect(approveBlocker(E(), { ...base, userId: "u1", isAdmin: true })).toBe(""); });
  it("attachment required over limit, even for admin", () => {
    const p = { attachment_required_over: 3000 }; expect(approveBlocker(E(), { ...base, policy: p })).toBe("attachment"); expect(approveBlocker(E({ attachments: 1 }), { ...base, policy: p })).toBe("");
    expect(approveBlocker(E(), { ...base, isAdmin: true, policy: p })).toBe("attachment"); expect(approveBlocker(E({ totalCents: 100 }), { ...base, policy: p })).toBe("");
  });
  it("texts exist for every blocker", () => { for (const b of ["own", "no_perm", "attachment"] as const) { expect(blockerText(b, true)).not.toBe(""); expect(blockerText(b, false)).not.toBe(""); } expect(blockerText("", true)).toBe(""); });
});
describe("inbox", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  it("age in whole days, tolerant of bad input", () => { expect(ageDays("2026-12-10T00:00:00Z", now)).toBe(10); expect(ageDays(null, now)).toBe(0); expect(ageDays("x", now)).toBe(0); expect(ageDays("2027-01-01T00:00:00Z", now)).toBe(0); });
  it("pending first then oldest first", () => {
    const r = sortInbox([E({ id: 3, approval_state: "approved", created_at: "2026-12-01T00:00:00Z" }), E({ id: 2, created_at: "2026-12-12T00:00:00Z" }), E({ id: 1, created_at: "2026-12-05T00:00:00Z" })]);
    expect(r.map((x) => x.id)).toEqual([1, 2, 3]);
  });
  it("kpis", () => { expect(inboxKpis([E({ totalCents: 100 }), E({ id: 2, totalCents: 250, created_at: "2026-12-01T00:00:00Z" }), E({ id: 3, approval_state: "approved" })], now)).toEqual({ pending: 2, approved: 1, pendingCents: 350, oldestDays: 19 }); });
});
