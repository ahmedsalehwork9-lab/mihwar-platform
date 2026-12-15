import { describe, expect, it } from "vitest";
import { daySummary, hasActivity, sumInvoices } from "./dailyLogic";
import { buildAccessView, countByUser, filterAccess, type AccessRow } from "./accessLogLogic";

describe("daily summary", () => {
  it("ignores drafts and cancelled, sums strings", () => {
    expect(sumInvoices([{ total: "100.5", status: "posted" }, { total: 50, status: "draft" }, { total: 20, status: "Cancelled" }, { total: 10 }])).toEqual({ count: 2, total: 110.5 });
  });
  it("combines with office attention", () => {
    const d = daySummary([{ total: 100, status: "posted" }], [{ total: 40 }], { tasks: 2, docs: 1 });
    expect(d).toEqual({ salesCount: 1, salesTotal: 100, purchCount: 1, purchTotal: 40, tasks: 2, docs: 1 });
    expect(hasActivity(d)).toBe(true); expect(hasActivity(daySummary([], [], null))).toBe(false);
  });
});

describe("access log view", () => {
  const rows: AccessRow[] = [
    { id: 1, item_id: 5, action: "reveal", user_id: "aaaaaaaa-1111", created_at: "2026-12-15T08:00:00Z" },
    { id: 2, item_id: 5, action: "copy", user_id: "bbbbbbbb-2222", created_at: "2026-12-15T09:00:00Z" },
    { id: 3, item_id: null, action: "share", user_id: null, created_at: "2026-12-14T09:00:00Z" },
  ];
  const v = buildAccessView(rows, new Map([[5, "الراجحي"]]), new Map([["aaaaaaaa-1111", "أحمد"]]));
  it("newest first, resolves names, falls back to short ids", () => {
    expect(v.map((x) => x.id)).toEqual([2, 1, 3]);
    expect(v[1].userKey).toBe("أحمد"); expect(v[0].userKey).toBe("bbbbbbbb…"); expect(v[2].userKey).toBe("—"); expect(v[0].item).toBe("الراجحي");
  });
  it("counts and filters", () => {
    expect(countByUser(v)[0].n).toBe(1);
    expect(filterAccess(v, "أحمد", "all").map((x) => x.id)).toEqual([1]);
    expect(filterAccess(v, "", "copy").map((x) => x.id)).toEqual([2]);
  });
});
