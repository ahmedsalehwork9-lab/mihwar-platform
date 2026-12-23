import { describe, it, expect, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { applyMarginToLines, computeInvoice, computeMargin, priceFromMargin, priceFromProfit } from "./salesInvoiceCalc";
import type { InvoiceLine } from "./salesInvoiceCalc";
import { DEFAULT_COLS, parseCols, visibleColCount } from "./costColumns";

const line = (o: Partial<InvoiceLine> = {}): InvoiceLine => ({ key: "k", productId: 1, code: "A", name: "x", barcode: null, unit: null, stock: 9, cost: 60, qty: 2, unitPrice: 0, discountPct: 0, ...o });

describe("priceFromMargin", () => {
  it("هامش 25% على تكلفة 60 → 80", () => expect(priceFromMargin(60, 25, 0, 15, false)).toBe(80));
  it("الأسعار شاملة الضريبة تضيف 15%", () => expect(priceFromMargin(60, 25, 0, 15, true)).toBe(92));
  it("الخصم يرفع سعر القائمة ليبقى الهامش", () => expect(priceFromMargin(60, 25, 20, 15, false)).toBe(100));
  it("تكلفة صفر أو هامش ≥ 100 أو خصم 100 → null", () => {
    expect(priceFromMargin(0, 25, 0, 15, false)).toBeNull();
    expect(priceFromMargin(60, 100, 0, 15, false)).toBeNull();
    expect(priceFromMargin(60, 25, 100, 15, false)).toBeNull();
    expect(priceFromMargin(60, NaN, 0, 15, false)).toBeNull();
  });
  it("هامش سالب مسموح (بيع بأقل من التكلفة)", () => expect(priceFromMargin(60, -20, 0, 15, false)).toBe(50));
  it("الرجوع: السعر المحسوب يعيد نفس الهامش في computeMargin", () => {
    for (const [m, d, inc] of [[25, 0, false], [30, 10, false], [18, 5, true]] as const) {
      const p = priceFromMargin(60, m, d, 15, inc)!;
      const t = computeInvoice([line({ unitPrice: p, discountPct: d })], 15, inc);
      const r = computeMargin(t, 15, inc).lines[0].pct!;
      expect(Math.abs(r - m)).toBeLessThan(0.1);
    }
  });
});

describe("applyMarginToLines", () => {
  it("يطبّق على ذوات التكلفة ويترك الباقي", () => {
    const out = applyMarginToLines([line({ key: "a", cost: 60 }), line({ key: "b", cost: 0, unitPrice: 7 })], 25, 15, false);
    expect(out[0].unitPrice).toBe(80); expect(out[1].unitPrice).toBe(7);
  });
});

describe("costColumns", () => {
  it("افتراضي وقيم تالفة", () => {
    expect(parseCols(null)).toEqual(DEFAULT_COLS); expect(parseCols("xx")).toEqual(DEFAULT_COLS); expect(parseCols("5")).toEqual(DEFAULT_COLS);
  });
  it("يقرأ المحفوظ ويكمل الناقص", () => {
    expect(parseCols('{"cost":false,"profit":true}')).toEqual({ cost: false, profit: true, margin: true });
    expect(visibleColCount({ cost: true, profit: false, margin: true })).toBe(2);
  });
});

describe("priceFromProfit", () => {
  it("ربح 1 ريال على تكلفة 60 وكمية 1 → 61 قبل الضريبة", () => expect(priceFromProfit(60, 1, 1, 0, 15, false)).toBe(61));
  it("الكمية: ربح السطر كله (تكلفة 60 × 2 + 10 → 65 للوحدة)", () => expect(priceFromProfit(60, 2, 10, 0, 15, false)).toBe(65));
  it("الأسعار شاملة الضريبة: 61 × 1.15", () => expect(priceFromProfit(60, 1, 1, 0, 15, true)).toBe(70.15));
  it("الخصم يرفع سعر القائمة", () => expect(priceFromProfit(60, 1, 20, 20, 15, false)).toBe(100));
  it("ربح صفر = سعر التكلفة، وسالب مسموح", () => { expect(priceFromProfit(60, 1, 0, 0, 15, false)).toBe(60); expect(priceFromProfit(60, 1, -5, 0, 15, false)).toBe(55); });
  it("غير ممكن → null", () => { expect(priceFromProfit(0, 1, 1, 0, 15, false)).toBeNull(); expect(priceFromProfit(60, 0, 1, 0, 15, false)).toBeNull(); expect(priceFromProfit(60, 1, NaN, 0, 15, false)).toBeNull(); expect(priceFromProfit(60, 1, 1, 100, 15, false)).toBeNull(); });
  it("الرجوع: السعر المحسوب يعطي نفس الربح في computeMargin", () => {
    for (const [pr, d, inc] of [[1, 0, false], [12.5, 10, false], [3, 5, true]] as const) {
      const p = priceFromProfit(60, 2, pr, d, 15, inc)!;
      const t = computeInvoice([line({ unitPrice: p, discountPct: d })], 15, inc);
      expect(Math.abs(computeMargin(t, 15, inc).lines[0].profit - pr)).toBeLessThan(0.1);
    }
  });
});
