import { describe, it, expect } from "vitest";
import { computeCommissions, monthEnd, monthStart, validateTarget, type SaleDoc, type Target } from "./targetsLogic";

const T = (id: number, sp: string, target: number, c: number, b = 0, branch: number | null = null): Target => ({ id, branchId: branch, salesperson: sp, month: "2026-12-01", target, commissionPct: c, bonusPct: b, notes: "" });
const I = (sp: string | null, net: number, branch = 1): SaleDoc => ({ kind: "invoice", branchId: branch, salesperson: sp, netAmount: net, date: "2026-12-02" });
const R = (sp: string | null, net: number, branch = 1): SaleDoc => ({ kind: "return", branchId: branch, salesperson: sp, netAmount: net, date: "2026-12-03" });

describe("months", () => { it("حدود الشهر", () => { expect(monthStart("2026-12-15")).toBe("2026-12-01"); expect(monthEnd("2026-02-01")).toBe("2026-02-28"); expect(monthEnd("2028-02-01")).toBe("2028-02-29"); }); });
describe("computeCommissions", () => {
  it("صافي = فواتير − مرتجعات، والعمولة بالنسبة", () => {
    const { rows } = computeCommissions([T(1, "علي", 1000, 2)], [I("علي", 800), I("علي ", 400), R("علي", 200)], "2026-12-01");
    expect(rows[0]).toMatchObject({ invoices: 1200, returns: 200, net: 1000, reached: true, commission: 20, bonus: 0, totalCommission: 20, achievement: 100 });
  });
  it("المكافأة فقط عند بلوغ الهدف", () => {
    const hit = computeCommissions([T(1, "علي", 1000, 2, 1)], [I("علي", 1000)], "2026-12-01").rows[0];
    const miss = computeCommissions([T(1, "علي", 1000, 2, 1)], [I("علي", 900)], "2026-12-01").rows[0];
    expect(hit.totalCommission).toBe(30); expect(miss.totalCommission).toBe(18); expect(miss.reached).toBe(false);
  });
  it("هدف فرع محدد لا يحسب مبيعات فرع آخر", () => {
    expect(computeCommissions([T(1, "علي", 500, 1, 0, 2)], [I("علي", 300, 1), I("علي", 200, 2)], "2026-12-01").rows[0].net).toBe(200);
  });
  it("صافي سالب لا يعطي عمولة سالبة", () => {
    expect(computeCommissions([T(1, "علي", 100, 5)], [R("علي", 50)], "2026-12-01").rows[0].commission).toBe(0);
  });
  it("مندوب بلا هدف يظهر بعمولة صفر، ومبيعات بلا مندوب تُعدّ منفصلة", () => {
    const r = computeCommissions([T(1, "علي", 100, 5)], [I("علي", 100), I("سالم", 70), R("سالم", 20), I(null, 40)], "2026-12-01");
    const s = r.rows.find((x) => x.salesperson === "سالم")!; expect(s).toMatchObject({ hasTarget: false, net: 50, totalCommission: 0 }); expect(r.totals.unassigned).toBe(40); expect(r.totals.people).toBe(1);
  });
  it("أهداف شهر آخر تُتجاهل", () => {
    expect(computeCommissions([{ ...T(1, "علي", 100, 5), month: "2026-11-01" }], [I("علي", 100)], "2026-12-01").rows.every((r) => !r.hasTarget)).toBe(true);
  });
});
describe("validateTarget", () => {
  const ok = { salesperson: "علي", month: "2026-12", target: "1000", commissionPct: "2", bonusPct: "0" };
  it("صالح وأخطاء", () => { expect(validateTarget(ok)).toBeNull(); expect(validateTarget({ ...ok, salesperson: " " })).toBe("NAME"); expect(validateTarget({ ...ok, target: "-1" })).toBe("TARGET"); expect(validateTarget({ ...ok, commissionPct: "101" })).toBe("PCT"); expect(validateTarget({ ...ok, bonusPct: "x" })).toBe("BONUS"); expect(validateTarget({ ...ok, month: "" })).toBe("MONTH"); });
});
