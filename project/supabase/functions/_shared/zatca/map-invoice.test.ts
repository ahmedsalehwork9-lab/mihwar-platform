import { describe, expect, it } from "vitest";
import { mapInvoice, paymentCode, type InvoiceRow, type ShopRow } from "./map-invoice.ts";

const snap = (buyerVat: string | null = null) => ({ seller: { name: "مؤسسة سما السابعة التجارية", tax_number: "302173816500003", commercial_registration: "7007095305" }, buyer: { name: null, tax_number: buyerVat } });
const base = (o: Partial<InvoiceRow>): InvoiceRow => ({ id: 1, organization_id: 1, branch_id: 73, invoice_no: 5, invoice_year: 2026, status: "posted", tax_rate: "15", tax_inclusive: false, total: "1.15", payment_type: "cash", payment_method: null, items: [], issue_snapshot: snap(), ...o });
const shop: ShopRow = { street_name: "عمر بن الخطاب", building_number: "8372", district: "صناعية دلة", postal_code: "32444", city: "الدمام", commercial_registration: "7007095305" };

// صفوف حقيقية من قاعدة محور (مقتطفات): 33 (خصم فاتورة + POS)، 16، 30، 17 (خصم سطر مضمّن بالسعر)، 21 (شامل الضريبة)، 24
describe("mapInvoice — فواتير محور الفعلية", () => {
  it("33: بند + خصم على الفاتورة", () => {
    const r = mapInvoice(base({ items: [{ qty: 1, line_total: -2, unit_price: -2, description: "خصم على الفاتورة" }, { qty: 1, line_total: 3, unit_price: 3, description: "CLIP" }] }), shop, "production");
    expect(r.input.lines).toEqual([{ name: "CLIP", qty: 1, unitPrice: 3 }]);
    expect(r.input.documentAllowance?.amount).toBe(2); expect(r.sourceTotal).toBe("1.15");
  });
  it("16 و30: خصم فاتورة سالب", () => {
    expect(mapInvoice(base({ total: "218.50", items: [{ qty: 1, line_total: -10, unit_price: -10, description: "خصم على الفاتورة" }, { qty: 2, line_total: 200, unit_price: 100, description: "x" }] }), shop, "production").sourceTotal).toBe("218.50");
    expect(mapInvoice(base({ total: "333.50", items: [{ qty: 1, line_total: -10, unit_price: -10, description: "خصم على الفاتورة" }, { qty: 3, line_total: 300, unit_price: 100, description: "x" }] }), shop, "production").sourceTotal).toBe("333.50");
  });
  it("17 و24: خصم السطر مدمج في سعر الوحدة", () => {
    expect(mapInvoice(base({ total: "165.60", items: [{ qty: 2, line_total: 144, unit_price: 72, description: "x" }] }), shop, "production").input.lines[0].unitPrice).toBe(72);
    expect(mapInvoice(base({ total: "207.00", items: [{ qty: 2, line_total: 180, unit_price: 90, description: "x" }] }), shop, "production").sourceTotal).toBe("207.00");
  });
  it("21: أسعار شاملة الضريبة تُحوَّل لصافٍ", () => {
    const r = mapInvoice(base({ tax_inclusive: true, total: "92.00", items: [{ qty: 2, line_total: 92, unit_price: 46, description: "x" }] }), shop, "production");
    expect(r.input.lines[0].unitPrice).toBe(40);
  });
  it("نسبة 14% (فواتير اختبار فرع 92) تُرفض", () => {
    expect(() => mapInvoice(base({ tax_rate: "14", items: [{ qty: 1, line_total: 50, unit_price: 50, description: "x" }], total: "57" }), shop, "production")).toThrow(/ZATCA_UNSUPPORTED/);
  });
  const b2b = { party_id: 5, name: "شركة العميل", tax_number: "399999999800003", street: "شارع العليا", building: "1234", district: "العليا", city: "الرياض", postal_code: "12222" };
  const one = [{ qty: 1, line_total: 1, unit_price: 1, description: "x" }];
  it("المشتري برقم ضريبي وعنوان كامل → فاتورة ضريبية B2B", () => {
    const r = mapInvoice(base({ issue_snapshot: { ...snap(), buyer: b2b }, items: one }), shop, "production");
    expect(r.input.kind).toBe("standard");
    expect(r.input.buyer).toEqual({ name: "شركة العميل", vat: "399999999800003", street: "شارع العليا", building: "1234", district: "العليا", city: "الرياض", postal: "12222" });
  });
  it("المشتري بلا رقم ضريبي → مبسّطة كما كانت", () => {
    const r = mapInvoice(base({ issue_snapshot: { ...snap(), buyer: { name: "عميل", tax_number: "" } }, items: one }), shop, "production");
    expect(r.input.kind).toBe("simplified"); expect(r.input.buyer).toEqual({ name: "عميل" });
  });
  it("عنوان ناقص في اللقطة يُكمَّل من صف العميل الحي دون استبدال ما في اللقطة", () => {
    const r = mapInvoice(base({ issue_snapshot: { ...snap(), buyer: { ...b2b, street: null, building: "", postal_code: null } }, items: one }), shop, "production",
      { name: "x", tax_number: null, street_name: "شارع الحي", building_number: "9999", district: "تجاهل", city: "تجاهل", postal_code: "54321" });
    expect(r.input.buyer).toMatchObject({ street: "شارع الحي", building: "9999", postal: "54321", district: "العليا", city: "الرياض" });
  });
  it("العنوان الناقص يوقف الفاتورة الضريبية عند البناء برسالة واضحة", async () => {
    const { buildInvoiceParts } = await import("./build.ts");
    const r = mapInvoice(base({ issue_snapshot: { ...snap(), buyer: { ...b2b, street: null, postal_code: null } }, items: one }), shop, "production");
    expect(() => buildInvoiceParts({ ...(r.input as never), uuid: "u", issueDate: "2026-12-21", issueTime: "10:00:00", icv: 1, pih: "A" })).toThrow(/buyer\.street.*buyer\.postal/);
  });
  it("الرقم الضريبي بمسافات أو شرطات يُنظَّف", () => {
    const r = mapInvoice(base({ issue_snapshot: { ...snap(), buyer: { ...b2b, tax_number: " 3999 9999 98000-03 " } }, items: one }), shop, "production");
    expect(r.input.buyer?.vat).toBe("399999999800003");
  });
  it("إجمالي لا يطابق يُرفض ولا يُوقَّع", () => {
    expect(() => mapInvoice(base({ total: "9.99", items: [{ qty: 1, line_total: 1, unit_price: 1, description: "x" }] }), shop, "production")).toThrow(/ZATCA_RECONCILE/);
  });
  it("فاتورة غير مرحّلة أو بلا لقطة تُرفض", () => {
    expect(() => mapInvoice(base({ status: "draft" }), shop, "production")).toThrow();
    expect(() => mapInvoice(base({ issue_snapshot: null }), shop, "production")).toThrow();
  });
  it("العنوان من المنشأة؛ والتجربة تستعمل بائع الـSDK التجريبي", () => {
    const it = [{ qty: 1, line_total: 1, unit_price: 1, description: "x" }];
    const p = mapInvoice(base({ items: it }), shop, "production").input.seller;
    expect(p).toMatchObject({ vat: "302173816500003", building: "8372", postal: "32444", street: "عمر بن الخطاب" });
    expect(mapInvoice(base({ items: it }), null, "sandbox").input.seller.vat).toBe("399999999900003");
  });
  it("رموز الدفع", () => { expect(paymentCode("cash", null)).toBe("10"); expect(paymentCode("card", null)).toBe("48"); expect(paymentCode("credit", null)).toBe("1"); expect(paymentCode("partial", "cash")).toBe("10"); });
});
