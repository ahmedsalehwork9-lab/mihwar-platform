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

import { standardInvoiceGaps, qrTimestamp } from "./zatca";
describe("standardInvoiceGaps / qrTimestamp", () => {
  it("لا نواقص للمشتري بلا رقم ضريبي (مبسطة)", () => { expect(standardInvoiceGaps({ name: "", address: "" })).toEqual([]); expect(standardInvoiceGaps(null)).toEqual([]); });
  it("رقم ضريبي بلا عنوان → ناقص العنوان", () => { expect(standardInvoiceGaps({ name: "أ", tax_number: "300000000000003", address: " " })).toEqual(["address"]); });
  it("رقم ضريبي بلا اسم وعنوان", () => { expect(standardInvoiceGaps({ name: "", tax_number: "300000000000003" })).toEqual(["name", "address"]); });
  it("بيانات كاملة → لا نواقص", () => { expect(standardInvoiceGaps({ name: "أ", tax_number: "3", address: "الرياض" })).toEqual([]); });
  it("qrTimestamp يستعمل وقت الإنشاء ويرجع للتاريخ عند الغياب", () => {
    expect(qrTimestamp("2026-12-09T10:15:30.123Z", "2026-12-09")).toBe("2026-12-09T10:15:30Z");
    expect(qrTimestamp(null, "2026-12-09")).toBe("2026-12-09T00:00:00Z");
  });
});
