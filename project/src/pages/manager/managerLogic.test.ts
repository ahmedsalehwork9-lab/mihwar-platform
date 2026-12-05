import { describe, expect, it } from "vitest";
import { cashSummary, dailySeries, deltaPct, receivablesOf, salesStats, stockCounts, windowsOf } from "./managerLogic";

describe("managerLogic", () => {
  it("نوافذ التاريخ: الشهر السابق بنفس رقم اليوم مقصوصًا على نهايته", () => {
    expect(windowsOf("2026-12-05")).toMatchObject({ monthFrom: "2026-12-01", prevFrom: "2026-11-01", prevTo: "2026-11-05" });
    expect(windowsOf("2026-03-31")).toMatchObject({ prevFrom: "2026-02-01", prevTo: "2026-02-28" });
    expect(windowsOf("2026-01-15")).toMatchObject({ prevFrom: "2025-12-01", prevTo: "2025-12-15" });
  });
  it("نسبة التغيّر: null عند غياب الأساس", () => { expect(deltaPct(150, 100)).toBe(50); expect(deltaPct(50, 100)).toBe(-50); expect(deltaPct(10, 0)).toBeNull(); });
  it("إحصاءات المبيعات تستثني الملغى والمسودة وتقارن بنفس الفترة", () => {
    const w = windowsOf("2026-12-05");
    const s = salesStats([
      { date: "2026-12-05", total: 100, status: "posted" }, { date: "2026-12-02", total: 300 }, { date: "2026-12-04", total: 999, status: "draft" }, { date: "2026-12-03", total: 50, status: "voided" },
      { date: "2026-11-03", total: 200 }, { date: "2026-11-20", total: 5000 },
    ], w);
    expect(s).toMatchObject({ today: 100, todayCount: 1, month: 400, monthCount: 2, prev: 200, delta: 100, returnsMonth: 0, netMonth: 400 });
  });
  it("المرتجعات تُخصم والدلتا على الصافي، والمرتجع الملغى لا يُحتسب", () => {
    const w = windowsOf("2026-12-05");
    const s = salesStats(
      [{ date: "2026-12-05", total: 100 }, { date: "2026-12-02", total: 300 }, { date: "2026-11-03", total: 200 }],
      w, [{ date: "2026-12-05", total: 40 }, { date: "2026-12-02", total: 60 }, { date: "2026-12-03", total: 999, status: "voided" }, { date: "2026-11-04", total: 50 }]);
    expect(s).toMatchObject({ month: 400, returnsMonth: 100, netMonth: 300, returnsToday: 40, netToday: 60, prev: 200, returnsPrev: 50, netPrev: 150, delta: 100 });
  });
  it("السلسلة اليومية تملأ الأيام الفارغة", () => {
    const w = windowsOf("2026-12-03");
    expect(dailySeries([{ date: "2026-12-02", total: 10 }, { date: "2026-12-02", total: 5 }], w).map((p) => p.value)).toEqual([0, 15, 0]);
  });
  it("الذمم: العملاء فقط، والأعلى تأخرًا أولًا", () => {
    const r = receivablesOf([
      { party: { name: "أ", type: "customer" }, balance: 1000, overdue: 300 }, { party: { name: "ب", type: "customer" }, balance: 500, overdue: 0 },
      { party: { name: "ج", type: "customer" }, balance: -20, overdue: 0 }, { party: { name: "مورد", type: "supplier" }, balance: 9999, overdue: 9999 }, { party: { name: "د", type: "customer" }, balance: 700, overdue: 650 },
    ]);
    expect(r).toMatchObject({ total: 2200, overdue: 950, overdueCount: 2 }); expect(r.top.map((x) => x.name)).toEqual(["د", "أ"]);
  });
  it("النقد: الإجمالي والسالب", () => {
    const c = cashSummary([{ name: "خزنة", kind: "cash", balance: 100 }, { name: "بنك", kind: "bank", balance: -30 }]);
    expect(c.total).toBe(70); expect(c.negative.map((x) => x.name)).toEqual(["بنك"]);
  });
  it("عدّاد المخزون", () => { expect(stockCounts([{ urgency: "out" }, { urgency: "low" }, { urgency: "low" }])).toEqual({ out: 1, critical: 0, low: 2, total: 3 }); });
});
