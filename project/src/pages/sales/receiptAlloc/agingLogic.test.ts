import { describe, expect, it } from "vitest";
import { bucketOf, buildAging, daysOverdue, dueOf, type AgeInv } from "./agingLogic";

const inv = (o: Partial<AgeInv>): AgeInv => ({ partyId: 1, partyName: "أ", no: "2026/1", date: "2026-10-01", dueDate: null, creditDays: 30, outstanding: 100, ...o });
const T = "2026-12-17";
describe("dueOf", () => {
  it("due_date أولًا", () => expect(dueOf(inv({ dueDate: "2026-11-05" }))).toBe("2026-11-05"));
  it("وإلا التاريخ + أيام الائتمان", () => expect(dueOf(inv({}))).toBe("2026-10-31"));
});
describe("bucketOf", () => { it("الحدود", () => { expect([-5, 0, 1, 30, 31, 60, 61, 90, 91].map(bucketOf)).toEqual(["current", "current", "d30", "d30", "d60", "d60", "d90", "d90", "d90p"]); }); });
describe("buildAging", () => {
  it("يجمع لكل عميل وفق الفئات ويستبعد المسدَّد", () => {
    const { rows, totals } = buildAging([inv({ outstanding: 100 }), inv({ no: "2", date: "2026-12-10", outstanding: 50 }), inv({ partyId: 2, partyName: "ب", no: "3", date: "2026-01-01", outstanding: 70 }), inv({ no: "4", outstanding: 0 })], T);
    expect(rows.map((r) => [r.partyId, r.total])).toEqual([[1, 150], [2, 70]]);
    expect(rows[0].d30).toBe(0); expect(rows[0].d60).toBe(100); expect(rows[0].current).toBe(50); expect(rows[1].d90p).toBe(70);
    expect(totals.total).toBe(220); expect(totals.count).toBe(3);
  });
  it("daysOverdue", () => expect(daysOverdue("2026-12-10", T)).toBe(7));
});
