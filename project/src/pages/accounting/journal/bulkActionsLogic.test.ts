import { describe, expect, it } from "vitest";
import { canBulk, planBulk, runBulk } from "./bulkActionsLogic";
import type { JEntry } from "./reviewLogic";

const E = (id: number, o: Partial<JEntry> = {}): JEntry => ({ id, entry_no: id, entry_year: 2026, date: "2026-12-01", description: "x", branch_id: null, status: "draft", lines: [], ...o });
const draft = E(1), pending = E(2, { approval_state: "pending" }), approved = E(3, { approval_state: "approved" });
const posted = E(4, { status: "posted" }), reversed = E(5, { status: "posted", reversed_by: 9 });

describe("canBulk without approval workflow", () => {
  it("posts drafts and approved, never posted/reversed", () => {
    expect(canBulk(draft, "post", false)).toBe(true);
    expect(canBulk(approved, "post", false)).toBe(true);
    expect(canBulk(posted, "post", false)).toBe(false);
    expect(canBulk(reversed, "post", false)).toBe(false);
  });
  it("approve/request are unavailable", () => {
    expect(canBulk(pending, "approve", false)).toBe(false);
    expect(canBulk(draft, "request", false)).toBe(false);
  });
});

describe("canBulk with approval workflow", () => {
  it("post only approved; approve only pending; request only draft", () => {
    expect(canBulk(draft, "post", true)).toBe(false);
    expect(canBulk(approved, "post", true)).toBe(true);
    expect(canBulk(pending, "approve", true)).toBe(true);
    expect(canBulk(draft, "approve", true)).toBe(false);
    expect(canBulk(draft, "request", true)).toBe(true);
    expect(canBulk(pending, "request", true)).toBe(false);
  });
});

describe("canBulk return to draft", () => {
  it("only pending/approved unposted entries; never draft, posted or reversed", () => {
    for (const na of [true, false]) {
      expect(canBulk(pending, "draft", na)).toBe(true);
      expect(canBulk(approved, "draft", na)).toBe(true);
      expect(canBulk(draft, "draft", na)).toBe(false);
      expect(canBulk(posted, "draft", na)).toBe(false);
      expect(canBulk(reversed, "draft", na)).toBe(false);
    }
  });
});

describe("planBulk", () => {
  it("splits the selection into eligible and skipped, ignoring unselected rows", () => {
    const p = planBulk([draft, pending, approved, posted], new Set([1, 3, 4]), "post", false);
    expect(p.eligible).toEqual([1, 3]); expect(p.skipped).toEqual([4]);
  });
});

describe("runBulk", () => {
  it("continues after failures and thrown errors, reporting progress", async () => {
    const seen: number[] = [];
    const r = await runBulk([1, 2, 3, 4], async (id) => { if (id === 2) return { ok: false, error: "closed" }; if (id === 3) throw new Error("boom"); return { ok: true }; }, (d) => seen.push(d));
    expect(r.done).toBe(2); expect(r.failed).toEqual([{ id: 2, error: "closed" }, { id: 3, error: "boom" }]); expect(seen).toEqual([1, 2, 3, 4]);
  });
  it("runs strictly in order, one at a time", async () => {
    let active = 0, maxActive = 0; const order: number[] = [];
    await runBulk([1, 2, 3], async (id) => { active++; maxActive = Math.max(maxActive, active); await new Promise((r) => setTimeout(r, 2)); order.push(id); active--; return { ok: true }; });
    expect(maxActive).toBe(1); expect(order).toEqual([1, 2, 3]);
  });
});

describe("canBulk with a per-entry approval rule (amount limit)", () => {
  const need = (e: JEntry) => e.id === 1 || e.id === 2;     // only entries 1 and 2 are over the limit
  it("small drafts post directly, big drafts must be requested", () => {
    const small = E(10);
    expect(canBulk(small, "post", need)).toBe(true); expect(canBulk(small, "request", need)).toBe(false);
    expect(canBulk(draft, "post", need)).toBe(false); expect(canBulk(draft, "request", need)).toBe(true);
  });
  it("pending entries can always be approved; approved ones post", () => {
    expect(canBulk(pending, "approve", need)).toBe(true); expect(canBulk(E(11, { approval_state: "pending" }), "approve", need)).toBe(true);
    expect(canBulk(approved, "post", need)).toBe(true);
  });
  it("planBulk accepts the function form", () => { expect(planBulk([draft, E(10)], new Set([1, 10]), "post", need)).toEqual({ eligible: [10], skipped: [1] }); });
});
