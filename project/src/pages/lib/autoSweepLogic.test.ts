import { describe, expect, it } from "vitest";
import { MIN_INTERVAL_MS, madeProgress, needsAttention, needsSweep, shouldRun, unitsToSweep } from "./autoSweepLogic";

const base = { now: 1_000_000, last: null as number | null, online: true, hidden: false, busy: false };
describe("autoSweepLogic", () => {
  it("shouldRun: first time yes; offline/hidden/busy no; respects min interval", () => {
    expect(shouldRun(base)).toBe(true);
    expect(shouldRun({ ...base, online: false })).toBe(false);
    expect(shouldRun({ ...base, hidden: true })).toBe(false);
    expect(shouldRun({ ...base, busy: true })).toBe(false);
    expect(shouldRun({ ...base, last: base.now - MIN_INTERVAL_MS + 1 })).toBe(false);
    expect(shouldRun({ ...base, last: base.now - MIN_INTERVAL_MS })).toBe(true);
  });
  it("unitsToSweep: only my branches, deduped, ordered, capped, skips backoff", () => {
    const units = [{ id: 3, branch_id: 73 }, { id: 1, branch_id: 72 }, { id: 3, branch_id: 73 }, { id: 2, branch_id: 99 }, { id: 4, branch_id: 77 }];
    const out = unitsToSweep(units, [72, 73, 77], 100, new Map([[4, 500]]));
    expect(out.map((u) => u.id)).toEqual([1, 3]);
    expect(unitsToSweep(units, [72, 73, 77], 100, new Map([[4, 50]])).map((u) => u.id)).toEqual([1, 3, 4]);
    expect(unitsToSweep(units, [72, 73, 77], 100, new Map(), 1).map((u) => u.id)).toEqual([1]);
  });
  it("needsSweep / madeProgress / needsAttention", () => {
    expect(needsSweep({ retryDue: 0, toIssue: 0 })).toBe(false);
    expect(needsSweep({ retryDue: 1, toIssue: 0 })).toBe(true);
    expect(needsSweep({ retryDue: 0, toIssue: 2 })).toBe(true);
    const none = { retried: { reported: 0, rejected: 0, error: 0 }, issued: [], failed: [] };
    expect(madeProgress(none)).toBe(false);
    expect(madeProgress({ ...none, issued: [{ status: "reported" }] })).toBe(true);
    expect(madeProgress({ ...none, retried: { reported: 1, rejected: 0, error: 0 } })).toBe(true);
    expect(needsAttention(none)).toBe(false);
    expect(needsAttention({ ...none, failed: [{}] })).toBe(true);
    expect(needsAttention({ ...none, retried: { reported: 0, rejected: 1, error: 0 } })).toBe(true);
    expect(needsAttention({ ...none, issued: [{ status: "rejected" }] })).toBe(true);
    expect(needsAttention({ ...none, issued: [{ status: "error" }] })).toBe(false);
  });
});
