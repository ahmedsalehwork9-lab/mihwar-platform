import { describe, expect, it } from "vitest";
import { buildReceiptHTML, type ReceiptInput } from "./receiptHtml";

const base: ReceiptInput = {
  kind: "tax", number: "5", issuedAt: "2026-12-20T13:18:17Z",
  seller: { name: "مؤسسة", taxNumber: "302173816500003", country: "SA", commercialRegistration: null, logoUrl: null, branchName: "دلة" } as ReceiptInput["seller"],
  items: [{ description: "x", qty: 1, line_total: 1 }], subtotal: 1, tax: 0.15, total: 1.15, taxRate: 15, paymentHtml: "نقدي",
};
describe("إيصال POS — QR المرحلة الثانية", () => {
  it("بدون QR موقّع: يبقى QR المرحلة الأولى", () => { expect(buildReceiptHTML(base)).toContain("data-zatca-qr"); });
  it("مع QR موقّع: يُرسم ذلك الـQR بدل القديم", () => {
    const a = buildReceiptHTML(base), b = buildReceiptHTML({ ...base, zatcaQr: "QUJD".repeat(60) });
    expect(b).toContain("data-receipt-qr"); expect(b).not.toBe(a);
  });
  it("فشل الإصدار (qr:false): لا يُطبع أي QR", () => { expect(buildReceiptHTML({ ...base, qr: false })).not.toContain("data-zatca-qr"); });
  it("التذكرة المؤقتة لا QR فيها حتى مع QR موقّع", () => { expect(buildReceiptHTML({ ...base, kind: "provisional", zatcaQr: "QUJD" })).not.toContain("data-zatca-qr"); });
});
