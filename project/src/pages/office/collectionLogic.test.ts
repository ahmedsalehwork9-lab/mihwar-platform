import { describe, expect, it } from "vitest";
import { COLLECT_MARK, collectionCandidates, collectionTaskInput, isCollectionTask, officeAttentionCounts, type CollectRow } from "./collectionLogic";
import type { OfficeTask } from "./tasksLogic";
import type { OfficeItem } from "./officeLogic";

const row = (id: number, o: Partial<CollectRow> & { type?: string } = {}): CollectRow => ({ party: { id, name: `C${id}`, type: o.type ?? "customer" }, balance: o.balance ?? 1000, overdue: o.overdue ?? 500, aging: o.aging ?? { d90p: 0 } });
const task = (o: Partial<OfficeTask>): OfficeTask => ({ id: 1, organization_id: 1, title: "t", notes: null, due_on: null, priority: "normal", status: "open", recurrence: "none", party_id: null, ...o });
const T = new Date(2026, 11, 15);

describe("collectionCandidates", () => {
  it("only overdue customers, largest first", () => {
    const r = collectionCandidates([row(1, { overdue: 100 }), row(2, { overdue: 900 }), row(3, { overdue: 0 }), row(4, { type: "supplier" }), row(5, { balance: 0, overdue: 50 })], []);
    expect(r.fresh.map((c) => c.partyId)).toEqual([2, 1]); expect(r.skipped).toBe(0);
  });
  it("skips parties with an open collection task", () => {
    const r = collectionCandidates([row(1), row(2)], [task({ party_id: 1, notes: `${COLLECT_MARK} x` })]);
    expect(r.fresh.map((c) => c.partyId)).toEqual([2]); expect(r.skipped).toBe(1);
  });
  it("ignores done tasks and manual tasks for the same party", () => {
    const r = collectionCandidates([row(1), row(2)], [task({ party_id: 1, status: "done", notes: COLLECT_MARK }), task({ id: 2, party_id: 2, notes: "manual" })]);
    expect(r.fresh.map((c) => c.partyId)).toEqual([1, 2]);
  });
  it("marker detection", () => { expect(isCollectionTask({ notes: `${COLLECT_MARK} a` })).toBe(true); expect(isCollectionTask({ notes: null })).toBe(false); });
});

describe("collectionTaskInput", () => {
  it("priority and text", () => {
    const hi = collectionTaskInput({ partyId: 7, name: "شجان", balance: 5000, overdue: 3000, over90: 1000 }, "2026-12-15", "ar");
    expect(hi.priority).toBe("high"); expect(hi.party_id).toBe(7); expect(hi.due_on).toBe("2026-12-15"); expect(hi.title).toBe("تحصيل متأخرات: شجان"); expect(hi.notes).toContain(COLLECT_MARK); expect(hi.notes).toContain("3,000.00");
    expect(collectionTaskInput({ partyId: 7, name: "A", balance: 1, overdue: 1, over90: 0 }, "2026-12-15", "en").priority).toBe("normal");
  });
});

describe("officeAttentionCounts", () => {
  it("counts overdue+today tasks and expiring documents only", () => {
    const items: OfficeItem[] = [
      { id: 1, organization_id: 1, kind: "document", title: "d", data: {}, party_id: null, expires_on: "2026-12-20", pinned: false },
      { id: 2, organization_id: 1, kind: "document", title: "d2", data: {}, party_id: null, expires_on: "2028-01-01", pinned: false },
      { id: 3, organization_id: 1, kind: "note", title: "n", data: {}, party_id: null, expires_on: "2026-12-01", pinned: false },
    ];
    const r = officeAttentionCounts([task({ due_on: "2026-12-10" }), task({ id: 2, due_on: "2026-12-15" }), task({ id: 3, due_on: "2026-12-30" }), task({ id: 4, status: "done", due_on: "2026-12-01" })], items, T);
    expect(r).toEqual({ tasks: 2, docs: 1 });
  });
});
