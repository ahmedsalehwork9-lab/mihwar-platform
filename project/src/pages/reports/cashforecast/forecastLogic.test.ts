import { describe, expect, it } from "vitest";
import { addDays, buildForecast, openItemsOf } from "./forecastLogic";

describe("openItemsOf", () => {
  it("customer: payments consume oldest charge first, due = date + credit days", () => {
    const o = openItemsOf([{ date: "2026-01-01", debit: 100, credit: 0 }, { date: "2026-01-10", debit: 50, credit: 0 }, { date: "2026-01-20", debit: 0, credit: 120 }], "customer", 30);
    expect(o).toEqual([{ due: addDays("2026-01-10", 30), amt: 30 }]);
  });
  it("supplier: credit is the charge", () => {
    const o = openItemsOf([{ date: "2026-02-01", debit: 0, credit: 80 }], "supplier", 0);
    expect(o).toEqual([{ due: "2026-02-01", amt: 80 }]);
  });
});

const base = { startDate: "2026-12-15", weeks: 4, openingCash: 1000, collectPct: 100, overdueWeek: 1, weeklyFixed: 0 };
describe("buildForecast", () => {
  it("places items in weekly buckets and runs the balance", () => {
    const f = buildForecast({ ...base, receivables: [{ due: "2026-12-16", amt: 500 }, { due: "2026-12-30", amt: 300 }], payables: [{ due: "2026-12-22", amt: 200 }] });
    expect(f.weeks.map((w) => w.inflow)).toEqual([500, 0, 300, 0]);
    expect(f.weeks.map((w) => w.outflow)).toEqual([0, 200, 0, 0]);
    expect(f.weeks.map((w) => w.closing)).toEqual([1500, 1300, 1600, 1600]);
  });
  it("overdue goes to the chosen week; beyond-horizon is reported, not placed", () => {
    const f = buildForecast({ ...base, overdueWeek: 2, receivables: [{ due: "2026-12-01", amt: 400 }, { due: "2027-03-01", amt: 999 }], payables: [{ due: "2026-11-01", amt: 100 }] });
    expect(f.weeks[1].inflow).toBe(400); expect(f.weeks[1].outflow).toBe(100);
    expect(f.beyondIn).toBe(999); expect(f.overdueIn).toBe(400); expect(f.overdueOut).toBe(100);
  });
  it("collection percentage scales receivables only", () => {
    const f = buildForecast({ ...base, collectPct: 50, receivables: [{ due: "2026-12-16", amt: 400 }], payables: [{ due: "2026-12-16", amt: 400 }] });
    expect(f.weeks[0].inflow).toBe(200); expect(f.weeks[0].outflow).toBe(400);
  });
  it("detects first negative week and minimum, applies weekly fixed costs", () => {
    const f = buildForecast({ ...base, weeklyFixed: 400, receivables: [], payables: [] });
    expect(f.weeks.map((w) => w.closing)).toEqual([600, 200, -200, -600]);
    expect(f.firstNegative).toBe(3); expect(f.minClosing).toBe(-600); expect(f.minWeek).toBe(4); expect(f.totalOut).toBe(1600);
  });
  it("clamps weeks and percent", () => {
    expect(buildForecast({ ...base, weeks: 999, receivables: [], payables: [] }).weeks.length).toBe(52);
    expect(buildForecast({ ...base, collectPct: 500, receivables: [{ due: "2026-12-16", amt: 10 }], payables: [] }).weeks[0].inflow).toBe(10);
  });
});
