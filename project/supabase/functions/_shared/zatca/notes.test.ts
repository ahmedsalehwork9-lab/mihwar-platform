import { describe, expect, it } from "vitest";
import { mapDebit, mapReturn, type DebitRow, type NoteOriginal, type ReturnRow, type ShopRow } from "./map-invoice.ts";
import { buildInvoiceParts, type ZatcaInvoiceInput } from "./build.ts";

const snap = (buyerVat: string | null = null) => ({ seller: { name: "مؤسسة سما السابعة التجارية", tax_number: "302173816500003", commercial_registration: "7007095305" }, buyer: { name: null, tax_number: buyerVat } });
const shop: ShopRow = { street_name: "عمر بن الخطاب", building_number: "8372", district: "صناعية دلة", postal_code: "32444", city: "الدمام", commercial_registration: "7007095305" };
const orig: NoteOriginal = { branch_id: 73, invoice_no: 1, invoice_year: 2026, tax_rate: "15", tax_inclusive: false };
// المرتجع 8 الحقيقي: بند 3 وخصم فاتورة 2 → 1.00 + 0.15
const ret = (o: Partial<ReturnRow> = {}): ReturnRow => ({ id: 8, return_no: 1, return_year: 2026, organization_id: 1, branch_id: 73, status: "posted", total: "1.15", refund_mode: "cash", notes: "رغبة العميل بالإلغاء", issue_snapshot: snap(),
  items: [{ qty: 1, line_total: -2, unit_price: -2, description: "خصم على الفاتورة" }, { qty: 1, line_total: 3, unit_price: 3, description: "CLIP" }], ...o });
const deb = (o: Partial<DebitRow> = {}): DebitRow => ({ id: 1, debit_no: 4, debit_year: 2026, organization_id: 1, branch_id: 73, status: "posted", total: "115.00", reason: "تصحيح سعر", mode: "cash", issue_snapshot: snap(),
  items: [{ qty: 2, unit_price: 50, line_total: 100, description: "رسوم تركيب" }], ...o });
const full = (m: { input: object }): ZatcaInvoiceInput => ({ ...(m.input as ZatcaInvoiceInput), uuid: "u-1", issueDate: "2026-12-20", issueTime: "10:00:00", icv: 3, pih: "AAAA" });

describe("mapReturn (إشعار دائن)", () => {
  it("المرتجع 8: خصم الفاتورة يصير allowance ويطابق الإجمالي", () => {
    const r = mapReturn(ret(), orig, shop, "production");
    expect(r.input.docKind).toBe("credit"); expect(r.input.billingRef).toBe("73-2026-1");
    expect(r.input.number).toBe("73-R-2026-1"); expect(r.input.reason).toBe("رغبة العميل بالإلغاء");
    expect(r.input.documentAllowance?.amount).toBe(2); expect(r.sourceTotal).toBe("1.15"); expect(r.input.paymentMeansCode).toBe("10");
  });
  it("بلا ملاحظة → السبب القياسي", () => { expect(mapReturn(ret({ notes: "  " }), orig, shop, "production").input.reason).toMatch(/refund/); });
  it("الفاتورة الأصلية شاملة الضريبة → تحويل لصافٍ", () => {
    const r = mapReturn(ret({ total: "92.00", items: [{ qty: 2, line_total: 92, unit_price: 46, description: "x" }] }), { ...orig, tax_inclusive: true }, shop, "production");
    expect(r.input.lines[0].unitPrice).toBe(40); expect(r.sourceTotal).toBe("92.00");
  });
  it("يرفض: غير مرحّل، نسبة 14، مشتري برقم ضريبي، إجمالي لا يطابق", () => {
    expect(() => mapReturn(ret({ status: "draft" }), orig, shop, "production")).toThrow(/not posted/);
    expect(() => mapReturn(ret(), { ...orig, tax_rate: 14 }, shop, "production")).toThrow(/UNSUPPORTED/);
    expect(() => mapReturn(ret({ total: "9.99" }), orig, shop, "production")).toThrow(/RECONCILE/);
  });
});

describe("mapDebit (إشعار مدين)", () => {
  it("أسعار صافية + ضريبة 15%", () => {
    const r = mapDebit(deb(), orig, shop, "production");
    expect(r.input.docKind).toBe("debit"); expect(r.input.number).toBe("73-D-2026-4"); expect(r.input.reason).toBe("تصحيح سعر");
    expect(r.input.lines).toEqual([{ name: "رسوم تركيب", qty: 2, unitPrice: 50 }]); expect(r.sourceTotal).toBe("115.00");
  });
  it("لا يقسم على 1.15 حتى لو الفاتورة الأصلية شاملة", () => {
    expect(mapDebit(deb(), { ...orig, tax_inclusive: true }, shop, "production").sourceTotal).toBe("115.00");
  });
  it("البيئة التجريبية تستعمل هوية البائع التجريبية", () => { expect(mapDebit(deb(), orig, shop, "sandbox").input.seller.vat).toBe("399999999900003"); });
});

describe("بناء XML للإشعارات", () => {
  it("دائن: 381 + BillingReference + InstructionNote + الترتيب", () => {
    const { head, afterPih, afterQr } = buildInvoiceParts(full(mapReturn(ret(), orig, shop, "production")));
    expect(afterPih).toContain('<cbc:InvoiceTypeCode name="0200000">381</cbc:InvoiceTypeCode>');
    expect(afterPih).toContain("<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>73-2026-1</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>");
    expect(afterPih.indexOf("TaxCurrencyCode")).toBeLessThan(afterPih.indexOf("BillingReference"));
    expect(afterPih.indexOf("BillingReference")).toBeLessThan(afterPih.indexOf("<cbc:ID>ICV</cbc:ID>"));
    expect(afterQr).toContain("<cbc:InstructionNote>رغبة العميل بالإلغاء</cbc:InstructionNote></cac:PaymentMeans>");
    expect(head).toContain("<Invoice ");
  });
  it("مدين: 383", () => { expect(buildInvoiceParts(full(mapDebit(deb(), orig, shop, "production"))).afterPih).toContain(">383</cbc:InvoiceTypeCode>"); });
  it("الفاتورة العادية بلا تغيير: 388 وبلا مرجع ولا سبب", () => {
    const m = mapReturn(ret(), orig, shop, "production").input;
    const { afterPih, afterQr } = buildInvoiceParts({ ...full({ input: m }), docKind: "invoice" });
    expect(afterPih).toContain(">388</cbc:InvoiceTypeCode>"); expect(afterPih).not.toContain("BillingReference"); expect(afterQr).not.toContain("InstructionNote");
  });
  it("الإشعار بلا مرجع أو سبب يُرفض", () => {
    expect(() => buildInvoiceParts({ ...full(mapDebit(deb(), orig, shop, "production")), billingRef: "" })).toThrow(/billingRef/);
    expect(() => buildInvoiceParts({ ...full(mapDebit(deb(), orig, shop, "production")), reason: " " })).toThrow(/reason/);
  });
});

describe("اسم المُصدِر في التوقيع", () => {
  it("فاصلة ومسافة كما في عيّنات الهيئة", async () => {
    const { parseCert, b64ToBytes } = await import("./der.ts");
    const { SANDBOX_SAMPLE_CERT_B64 } = await import("./sandbox-material.ts");
    expect(parseCert(b64ToBytes(SANDBOX_SAMPLE_CERT_B64)).issuerRfc2253).toBe("CN=PRZEINVOICESCA4-CA, DC=extgazt, DC=gov, DC=local");
  });
});

describe("إشعارات B2B (ضريبية)", () => {
  const b = { name: "شركة العميل", tax_number: "399999999800003", street: "شارع العليا", building: "1234", district: "العليا", city: "الرياض", postal_code: "12222" };
  it("مرتجع لمشترٍ برقم ضريبي → إشعار دائن ضريبي 0100000/381 بعنوان المشتري", () => {
    const m = mapReturn(ret({ issue_snapshot: { ...snap(), buyer: b } }), orig, shop, "production");
    expect(m.input.kind).toBe("standard");
    const x = buildInvoiceParts(full(m)); const xml = x.head + x.afterPih + x.afterQr;
    expect(xml).toContain('<cbc:InvoiceTypeCode name="0100000">381');
    expect(xml).toContain("<cbc:StreetName>شارع العليا</cbc:StreetName>");
    expect(xml).toContain("<cbc:CompanyID>399999999800003</cbc:CompanyID>");
  });
  it("إشعار مدين لمشترٍ برقم ضريبي → 0100000/383", () => {
    const m = mapDebit(deb({ issue_snapshot: { ...snap(), buyer: b } }), orig, shop, "production");
    const x = buildInvoiceParts(full(m)); expect((x.head + x.afterPih + x.afterQr)).toContain('<cbc:InvoiceTypeCode name="0100000">383');
  });
});

describe("أرقام الإشعارات مع بادئة الفرع", () => {
  const pshop = { ...shop, invPrefix: "dal" };
  it("الرقم ومرجع الفاتورة الأصلية يتبعان البادئة", () => {
    expect(mapReturn(ret(), orig, pshop, "production").input.number).toBe("RDAL/2026/00001");
    expect(mapReturn(ret(), orig, pshop, "production").input.billingRef).toBe("DAL/2026/00001");
    expect(mapDebit(deb(), orig, pshop, "production").input.number).toBe("DDAL/2026/00004");
  });
  it("مرجع الفاتورة الأصلية يُقرأ من رقمها المُصدَر فعليًا إن وُجد", () => {
    expect(mapReturn(ret(), { ...orig, issuedNumber: "73-2026-1" }, pshop, "production").input.billingRef).toBe("73-2026-1");
  });
  it("بلا بادئة: الشكل القديم كما هو", () => {
    expect(mapReturn(ret(), orig, shop, "production").input.number).toBe("73-R-2026-1");
    expect(mapReturn(ret(), orig, shop, "production").input.billingRef).toBe("73-2026-1");
  });
});
