import { describe, it, expect, vi } from "vitest";
vi.mock("../../../lib/supabase", () => ({ supabase: {} }));
import { buildReceiptHTML, fullStamp, isoStamp, receiptHasQr, sellerFrom, type ReceiptInput } from "./receiptHtml";

const seller = { name: "منشأة <س>", taxNumber: "300000000000003", country: "SA", commercialRegistration: null, logoUrl: null, branchName: "فرع 1" };
const base: ReceiptInput = { kind: "tax", number: "17", issuedAt: "2026-12-17T09:05:07Z", seller, items: [{ description: "زيت <b>", qty: 2, line_total: 100 }], subtotal: 100, tax: 15, total: 115, taxRate: 15, paymentHtml: "نقدي" };

describe("receiptHtml", () => {
  it("ضريبية: QR + عنوان + وقت كامل بالثواني", () => {
    const h = buildReceiptHTML(base);
    expect(h).toContain("data-receipt-qr");
    expect(h).toContain("فاتورة ضريبية مبسّطة");
    expect(h).toMatch(/\d{2}\/\d{2}\/2026 \d{2}:\d{2}:07/);
    expect(h).not.toContain("ليست فاتورة ضريبية");
  });
  it("المؤقتة: بلا QR وبلا وصف ضريبي وبوسم صريح", () => {
    const h = buildReceiptHTML({ ...base, kind: "provisional", number: "OFF-5-0001" });
    expect(h).not.toContain("data-receipt-qr");
    expect(h).toContain("ليست فاتورة ضريبية");
    expect(h).not.toContain("فاتورة ضريبية مبسّطة");
    expect(h).not.toContain("ضريبة القيمة المضافة");
    expect(h).toContain("OFF-5-0001");
  });
  it("لا QR بلا رقم ضريبي أو خارج السعودية أو بوقت غير صالح", () => {
    expect(receiptHasQr({ ...base, seller: { ...seller, taxNumber: null } })).toBe(false);
    expect(receiptHasQr({ ...base, seller: { ...seller, country: "EG" } })).toBe(false);
    expect(receiptHasQr({ ...base, issuedAt: "x" })).toBe(false);
    expect(receiptHasQr(base)).toBe(true);
  });
  it("إعادة الطباعة بنفس الوقت تعطي نفس المستند (QR ووقت)", () => {
    expect(buildReceiptHTML(base)).toBe(buildReceiptHTML({ ...base }));
  });
  it("الـQR يتبع وقت الإصدار: وقت مختلف → رمز مختلف", () => {
    const a = buildReceiptHTML(base), b = buildReceiptHTML({ ...base, issuedAt: "2026-12-17T09:05:08Z" });
    expect(a).not.toBe(b);
  });
  it("تهريب HTML في الأسماء والأصناف", () => {
    const h = buildReceiptHTML(base);
    expect(h).toContain("&lt;b&gt;"); expect(h).not.toContain("<b>");
    expect(h).toContain("منشأة &lt;س&gt;");
  });
  it("اللقطة تغلب البيانات الحالية للبائع", () => {
    const s = sellerFrom({ seller: { name: "الاسم القديم", tax_number: "311111111111113", country: "SA" } }, seller);
    expect(s.name).toBe("الاسم القديم"); expect(s.taxNumber).toBe("311111111111113");
    expect(sellerFrom(null, seller)).toBe(seller);
  });
  it("isoStamp/fullStamp", () => {
    expect(isoStamp("2026-12-17T09:05:07.123Z")).toBe("2026-12-17T09:05:07Z");
    expect(isoStamp("bad")).toBeNull(); expect(fullStamp("bad")).toBe("");
  });
});

describe("receiptHtml — عنوان البائع", () => {
  it("يظهر عنوان البائع في الفاتورة ولا يظهر في التذكرة المؤقتة", () => {
    const withAddr = { ...base, seller: { ...seller, address: "الرياض - العليا" } };
    expect(buildReceiptHTML(withAddr)).toContain("الرياض - العليا");
    expect(buildReceiptHTML({ ...withAddr, kind: "provisional" })).not.toContain("الرياض - العليا");
  });
  it("لقطة الإصدار تحمل العنوان وتغلب الحالي", () => {
    const s = sellerFrom({ seller: { name: "ق", tax_number: "300000000000003", country: "SA", address: "عنوان وقت الإصدار" } }, { ...seller, address: "عنوان حالي" });
    expect(s.address).toBe("عنوان وقت الإصدار");
  });
});
