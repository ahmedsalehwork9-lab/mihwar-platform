import { describe, expect, it } from "vitest";
import { buildMonths, closeBlocker, friendlyPeriodError, monthEnd, monthsRange, prevMonthEnd } from "./periodLogic";
import type { IEntry, ILine } from "../integrity/integrityLogic";

const E = (id: number, date: string, status = "posted"): IEntry => ({ id, entry_no: id, entry_year: 2026, entry_type: "general", status, date, branch_id: null, reversed_of: null, reversed_by: null });
const L = (entry_id: number, debit: number, credit: number): ILine => ({ id: entry_id * 10 + (debit ? 1 : 2), entry_id, account_id: 1, debit, credit, party_id: null, branch_id: null });

describe("period helpers", () => {
  it("month boundaries incl. leap year and December", () => {
    expect(monthEnd("2026-02")).toBe("2026-02-28"); expect(monthEnd("2028-02")).toBe("2028-02-29"); expect(monthEnd("2026-12")).toBe("2026-12-31");
    expect(prevMonthEnd("2026-01")).toBe("2025-12-31"); expect(prevMonthEnd("2026-12")).toBe("2026-11-30");
  });
  it("monthsRange from first entry to current month", () => {
    expect(monthsRange("2025-11-20", "2026-01-05")).toEqual(["2025-11", "2025-12", "2026-01"]); expect(monthsRange(null, "2026-01-05")).toEqual([]);
  });
});

describe("buildMonths", () => {
  const entries = [E(1, "2025-12-10"), E(2, "2026-11-05"), E(3, "2026-11-20", "draft"), E(4, "2026-12-02")];
  const lines = [L(1, 5, 0), L(1, 0, 5), L(2, 9, 0), L(2, 0, 8), L(4, 3, 0), L(4, 0, 3)];
  it("counts posted, drafts and unbalanced per month", () => {
    const r = buildMonths(entries, lines, null, "2026-12-22"); const nov = r.find((x) => x.ym === "2026-11")!;
    expect(nov.posted).toBe(1); expect(nov.drafts).toBe(1); expect(nov.unbalanced).toBe(1);
    expect(r.find((x) => x.ym === "2026-12")!.posted).toBe(1);
  });
  it("only the first open month that has ended and has no drafts can be closed", () => {
    const r = buildMonths(entries, lines, null, "2026-12-22");
    expect(r.find((x) => x.canClose)?.ym).toBe("2025-12");            // أول شهر مفتوح بلا مسودات
    const r2 = buildMonths(entries, lines, "2026-10-31", "2026-12-22"); // 2026-11 هو الأول المفتوح لكن فيه مسودة
    expect(r2.some((x) => x.canClose)).toBe(false);
    expect(closeBlocker(r2.find((x) => x.ym === "2026-11")!, "2026-11", "2026-12-22")).toBe("drafts");
    expect(closeBlocker(r2.find((x) => x.ym === "2026-12")!, "2026-11", "2026-12-22")).toBe("not_first");
  });
  it("current month cannot be closed before it ends", () => {
    const r = buildMonths([E(1, "2026-12-02")], [L(1, 1, 0), L(1, 0, 1)], "2026-11-30", "2026-12-22");
    expect(r.find((x) => x.ym === "2026-12")!.canClose).toBe(false); expect(closeBlocker(r.find((x) => x.ym === "2026-12")!, "2026-12", "2026-12-22")).toBe("not_ended");
  });
  it("only the latest closed month can be reopened", () => {
    const r = buildMonths(entries, lines, "2026-11-30", "2026-12-22");
    expect(r.filter((x) => x.closed).length).toBeGreaterThan(1); expect(r.filter((x) => x.canReopen).map((x) => x.ym)).toEqual(["2026-11"]);
    expect(r.find((x) => x.ym === "2026-12")!.closed).toBe(false);
  });
});

describe("friendlyPeriodError", () => {
  it("maps known errors, keeps unknown", () => {
    expect(friendlyPeriodError("Could not find the function public.gl_period_set_lock", true)).toContain("ترقية");
    expect(friendlyPeriodError("only an administrator can change the period lock", false)).toContain("administrator");
    expect(friendlyPeriodError("boom", true)).toBe("boom");
  });
});
