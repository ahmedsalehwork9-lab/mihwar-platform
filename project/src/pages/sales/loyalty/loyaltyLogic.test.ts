import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, buildBalanceRows, cashbackPct, discountFor, pointsFor, toForm, validateSettings } from "./loyaltyLogic";

describe("loyaltyLogic", () => {
  it("النقاط = floor(المبلغ ÷ ريال لكل نقطة)", () => {
    expect(pointsFor(1000, 10)).toBe(100); expect(pointsFor(99.99, 10)).toBe(9); expect(pointsFor(5, 10)).toBe(0);
    expect(pointsFor(0, 10)).toBe(0); expect(pointsFor(-50, 10)).toBe(0); expect(pointsFor(100, 0)).toBe(0);
  });
  it("قيمة الخصم تُقرَّب لخانتين", () => { expect(discountFor(100, 0.1)).toBe(10); expect(discountFor(33, 0.1)).toBe(3.3); expect(discountFor(-5, 0.1)).toBe(0); });
  it("نسبة الاسترداد التسويقية", () => { expect(cashbackPct(DEFAULT_SETTINGS)).toBe(1); expect(cashbackPct({ ...DEFAULT_SETTINGS, point_value: 0.25 })).toBe(2.5); });
  it("التحقق من الإعدادات", () => {
    const f = toForm(DEFAULT_SETTINGS);
    expect(validateSettings(f)).toEqual({ ok: true, value: DEFAULT_SETTINGS });
    expect(validateSettings({ ...f, currencyPerPoint: "0" })).toEqual({ ok: false, error: "cpp" });
    expect(validateSettings({ ...f, currencyPerPoint: "abc" })).toEqual({ ok: false, error: "cpp" });
    expect(validateSettings({ ...f, pointValue: "-1" })).toEqual({ ok: false, error: "value" });
    expect(validateSettings({ ...f, minRedeem: "10.5" })).toEqual({ ok: false, error: "min" });
    expect(validateSettings({ ...f, minRedeem: "0", pointValue: "0" }).ok).toBe(true);
  });
  it("صفوف الأرصدة: بلا حركة = صفر، والأعلى أولًا", () => {
    const rows = buildBalanceRows([{ id: 1, name: "ب", phone: null }, { id: 2, name: "أ", phone: "05" }, { id: 3, name: "ج", phone: null }], [{ party_id: 2, balance: 50 }, { party_id: 3, balance: 120 }]);
    expect(rows.map((r) => [r.id, r.points])).toEqual([[3, 120], [2, 50], [1, 0]]);
  });
});
