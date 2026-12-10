import { describe, expect, it } from "vitest";
import { dailySalesAvg } from "./reportsLogic";

const S = (date: string, subtotal: number, status = "posted") => ({ date, subtotal, status, branch_id: 1 });
describe("dailySalesAvg", () => {
  it("يقسم على الأيام المنقضية لا أيام الشهر", () => {
    const r = dailySalesAvg([S("2026-12-01", 900), S("2026-12-03", 900)], "2026-12-01", "2026-12-31", "2026-12-09");
    expect(r).toMatchObject({ days: 9, activeDays: 2, net: 1800, avg: 200, avgActive: 900 });
  });
  it("المسودة والملغاة والخارج عن الفترة لا تُحسب", () => {
    const r = dailySalesAvg([S("2026-12-02", 100, "draft"), S("2026-12-02", 100, "cancelled"), S("2026-11-30", 100), S("2026-12-10", 100), S("2026-12-02", 50)], "2026-12-01", "2026-12-31", "2026-12-09");
    expect(r.net).toBe(50);
  });
  it("فترة ماضية كاملة تقسم على طولها، ومستقبلية = صفر", () => {
    expect(dailySalesAvg([S("2026-11-10", 300)], "2026-11-01", "2026-11-30", "2026-12-09").days).toBe(30);
    expect(dailySalesAvg([], "2027-01-01", "2027-01-31", "2026-12-09")).toMatchObject({ days: 0, avg: 0 });
  });
});

import { dayExtremes } from "./reportsLogic";
describe("dayExtremes", () => {
  const rows = [S("2026-12-01", 900), S("2026-12-02", 300), S("2026-12-02", 100), S("2026-12-03", 100, "draft")];
  it("أفضل وأضعف يوم والمتوقع للشهر الجاري", () => {
    const r = dayExtremes(rows, "2026-12-01", "2026-12-09", "2026-12-09");
    expect(r.best).toEqual({ date: "2026-12-01", net: 900 }); expect(r.worst).toEqual({ date: "2026-12-02", net: 400 });
    expect(r.monthDays).toBe(31); expect(r.forecast).toBe(Math.round((1300 / 9) * 31 * 100) / 100);
  });
  it("لا توقع لفترة ماضية أو مخصّصة", () => {
    expect(dayExtremes(rows, "2026-11-01", "2026-11-30", "2026-12-09").forecast).toBeNull();
    expect(dayExtremes(rows, "2026-12-03", "2026-12-09", "2026-12-09").forecast).toBeNull();
  });
  it("يوم بيع واحد: لا أضعف يوم", () => { expect(dayExtremes([S("2026-12-01", 50)], "2026-12-01", "2026-12-09", "2026-12-09").worst).toBeNull(); });
});
