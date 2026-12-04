import { describe, it, expect } from "vitest";
import { addMonthsISO, allocate, buildSchedule, instState, summarize, validatePayment, type Inst } from "./installmentsLogic";

const I = (id: number, due: string, amount: number, paid = 0, seq = id): Inst => ({ id, planId: 1, seq, due, amount, paid });
describe("buildSchedule", () => {
  it("شهري متساوٍ والأخير يمتص الفرق", () => {
    const r = buildSchedule({ total: 100, count: 3, first: "2026-01-31", interval: "monthly" });
    expect(r.items.map((x) => x.amount)).toEqual([33.33, 33.33, 33.34]); expect(r.items.map((x) => x.due)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(r.items.reduce((a, x) => a + x.amount, 0)).toBeCloseTo(100, 2);
  });
  it("دفعة أولى ثم أقساط", () => {
    const r = buildSchedule({ total: 1000, count: 2, first: "2026-12-01", interval: "monthly", down: 400 });
    expect(r.items.map((x) => [x.due, x.amount])).toEqual([["2026-12-01", 400], ["2027-01-01", 300], ["2027-02-01", 300]]);
  });
  it("أسبوعي وبالأيام", () => {
    expect(buildSchedule({ total: 90, count: 3, first: "2026-12-01", interval: "weekly" }).items.map((x) => x.due)).toEqual(["2026-12-01", "2026-12-08", "2026-12-15"]);
    expect(buildSchedule({ total: 90, count: 2, first: "2026-12-01", interval: "days", days: 10 }).items.map((x) => x.due)).toEqual(["2026-12-01", "2026-12-11"]);
  });
  it("أخطاء الإدخال", () => {
    expect(buildSchedule({ total: 0, count: 2, first: "2026-12-01", interval: "monthly" }).error).toBe("TOTAL");
    expect(buildSchedule({ total: 10, count: 0, first: "2026-12-01", interval: "monthly" }).error).toBe("COUNT");
    expect(buildSchedule({ total: 10, count: 2, first: "", interval: "monthly" }).error).toBe("DATE");
    expect(buildSchedule({ total: 10, count: 2, first: "2026-12-01", interval: "days" }).error).toBe("DAYS");
    expect(buildSchedule({ total: 10, count: 2, first: "2026-12-01", interval: "monthly", down: 10 }).error).toBe("DOWN");
  });
  it("addMonths يحترم نهاية الشهر", () => { expect(addMonthsISO("2026-01-31", 1)).toBe("2026-02-28"); expect(addMonthsISO("2028-01-31", 1)).toBe("2028-02-29"); });
});
describe("instState/allocate/summarize", () => {
  const today = "2026-12-05";
  it("الحالات", () => {
    expect(instState(I(1, "2026-12-01", 100, 100), today)).toBe("paid"); expect(instState(I(1, "2026-12-01", 100, 10), today)).toBe("overdue");
    expect(instState(I(1, "2026-12-20", 100, 10), today)).toBe("partial"); expect(instState(I(1, "2026-12-10", 100), today)).toBe("soon"); expect(instState(I(1, "2027-02-10", 100), today)).toBe("upcoming");
  });
  it("توزيع على الأقدم مع الباقي", () => {
    const l = [I(2, "2026-12-20", 100), I(1, "2026-12-01", 100, 40)];
    expect(allocate(l, 130)).toEqual({ allocations: [{ id: 1, amount: 60 }, { id: 2, amount: 70 }], leftover: 0 });
    expect(allocate(l, 500).leftover).toBe(340);
  });
  it("الملخص", () => {
    const s = summarize([I(1, "2026-12-01", 100, 40), I(2, "2026-12-08", 50), I(3, "2027-03-01", 70, 70)], today);
    expect(s).toMatchObject({ outstanding: 110, overdueAmount: 60, overdueCount: 1, dueSoonAmount: 50, collected: 110, total: 220 });
  });
  it("تحقق السداد", () => {
    const i = I(1, "2026-12-01", 100, 40);
    expect(validatePayment("60", "2026-12-05", i)).toBeNull(); expect(validatePayment("61", "2026-12-05", i)).toBe("OVER"); expect(validatePayment("0", "2026-12-05", i)).toBe("AMOUNT"); expect(validatePayment("5", "", i)).toBe("DATE");
  });
});
