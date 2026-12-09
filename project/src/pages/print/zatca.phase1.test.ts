import { describe, expect, it } from "vitest";
import { invoiceTitle, issueTime } from "./zatca";

describe("invoiceTitle — قياسية أم مبسطة", () => {
  it("بلا رقم ضريبي للمشتري: مبسطة", () => {
    expect(invoiceTitle("", { en: "Sales", ar: "مبيعات" })).toEqual({ en: "Simplified Tax Invoice — Sales", ar: "فاتورة ضريبية مبسطة — مبيعات" });
    expect(invoiceTitle(null).ar).toBe("فاتورة ضريبية مبسطة"); expect(invoiceTitle("  ").en).toBe("Simplified Tax Invoice");
  });
  it("برقم ضريبي للمشتري: ضريبية قياسية", () => {
    expect(invoiceTitle("300000000000003", { en: "Sales", ar: "مبيعات" })).toEqual({ en: "Tax Invoice — Sales", ar: "فاتورة ضريبية — مبيعات" });
  });
});
describe("issueTime", () => {
  it("HH:MM من وقت صالح", () => { expect(issueTime("2026-12-09T08:05:30Z")).toMatch(/^\d{2}:\d{2}$/); });
  it("null عند غياب الوقت أو فساده", () => { expect(issueTime(null)).toBeNull(); expect(issueTime("x")).toBeNull(); });
});
