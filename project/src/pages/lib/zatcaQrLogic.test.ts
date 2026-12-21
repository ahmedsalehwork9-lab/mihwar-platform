import { describe, expect, it } from "vitest";
import { clearedQrOf, isStandardDoc, pickQr } from "./zatcaQrLogic";

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const CLEARED = `<Invoice><cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">ZATCA-QR</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>شركة</Invoice>`;
const STD = '<cbc:InvoiceTypeCode name="0100000">388</cbc:InvoiceTypeCode>';
const SIMP = '<cbc:InvoiceTypeCode name="0200000">388</cbc:InvoiceTypeCode>';

describe("zatcaQrLogic", () => {
  it("المبسّطة: رمز البائع كما هو بأي حالة", () => {
    expect(pickQr({ qr: "SELLER", status: "reported", xml: SIMP })).toEqual({ kind: "ok", qr: "SELLER", status: "reported" });
    expect(pickQr({ qr: "SELLER", status: "rejected", xml: SIMP }).kind).toBe("ok");
  });
  it("الضريبية المعتمدة: رمز الهيئة (مع نص عربي في الـXML)", () => {
    expect(pickQr({ qr: "SELLER", status: "cleared", xml: STD, response: { clearedInvoice: b64(CLEARED) } })).toEqual({ kind: "ok", qr: "ZATCA-QR", status: "cleared" });
  });
  it("الضريبية غير المعتمدة لا يُطبع لها رمز", () => {
    expect(pickQr({ qr: "SELLER", status: "signed", xml: STD })).toEqual({ kind: "pending", reason: "not_cleared" });
    expect(pickQr({ qr: "SELLER", status: "error", xml: STD })).toEqual({ kind: "pending", reason: "not_cleared" });
    expect(pickQr({ qr: "SELLER", status: "rejected", xml: STD })).toEqual({ kind: "pending", reason: "rejected" });
  });
  it("معتمدة لكن بلا رمز في الرد: لا نطبع رمز البائع بديلًا", () => {
    expect(pickQr({ qr: "SELLER", status: "cleared", xml: STD, response: {} }).kind).toBe("pending");
  });
  it("مساعدات", () => {
    expect(isStandardDoc(STD)).toBe(true); expect(isStandardDoc(SIMP)).toBe(false); expect(isStandardDoc(null)).toBe(false);
    expect(clearedQrOf(null)).toBeNull(); expect(clearedQrOf({ clearedInvoice: "###" })).toBeNull();
  });
});
