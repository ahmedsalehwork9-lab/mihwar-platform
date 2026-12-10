import { describe, expect, it } from "vitest";
import { buildUblXml, esc, initialPih, sellerGaps, sha256Base64, ublTotals, type UblInput } from "./ublInvoice";

const seller = { name: "مؤسسة & شركاه", vat: "300000000000003", crn: "1010000000", street: "شارع الملك", buildingNo: "1234", district: "العليا", city: "الرياض", postal: "12345" };
const base: UblInput = { kind: "invoice", number: "INV-2026-0001", uuid: "8e6000cf-1a98-4174-b3e7-b5d5954bc10d", date: "2026-12-10", time: "10:15:30", standard: false, seller, buyer: null,
  lines: [{ name: "فلتر زيت <A>", qty: 2, unitPrice: 50, vatRate: 15 }, { name: "خدمة", qty: 1, unitPrice: 10.005, vatRate: 15 }], icv: 7, pih: "AAA=" };

describe("UBL invoice (مرحلة 2 — أساس غير معتمد بعد)", () => {
  it("المجاميع تطابق الأسطر والتقريب", () => {
    const t = ublTotals(base.lines);
    expect(t.net).toBe(110.01); expect(t.vat).toBe(16.5); expect(t.gross).toBe(126.51);
    expect(t.byRate.get(15)).toEqual({ taxable: 110.01, vat: 16.5 });
  });
  it("الهيكل: النوع والعناصر الإلزامية والهروب من الرموز", () => {
    const x = buildUblXml(base);
    expect(x).toContain('<cbc:InvoiceTypeCode name="0200000">388</cbc:InvoiceTypeCode>'); expect(x).toContain("<cbc:ProfileID>reporting:1.0</cbc:ProfileID>");
    expect(x).toContain("<cbc:ID>ICV</cbc:ID><cbc:UUID>7</cbc:UUID>"); expect(x).toContain('mimeCode="text/plain">AAA=</cbc:EmbeddedDocumentBinaryObject>');
    expect(x).toContain("مؤسسة &amp; شركاه"); expect(x).toContain("فلتر زيت &lt;A&gt;"); expect(x).not.toContain("<A>");
    expect(x).toContain('<cbc:PayableAmount currencyID="SAR">126.51</cbc:PayableAmount>'); expect((x.match(/<cac:InvoiceLine>/g) || []).length).toBe(2);
    expect((x.match(/<cac:TaxTotal>/g) || []).length).toBe(4); // اثنان للفاتورة + واحد لكل سطر
  });
  it("القياسية 01 والإشعار الدائن 381 مع المرجع والسبب", () => {
    const c = buildUblXml({ ...base, kind: "credit", standard: true, original: { number: "INV-2026-0001" }, reason: "بضاعة تالفة", buyer: { name: "عميل", vat: "300000000000003" } });
    expect(c).toContain('name="0100000">381<'); expect(c).toContain("<cac:BillingReference>"); expect(c).toContain("<cbc:InstructionNote>بضاعة تالفة</cbc:InstructionNote>");
    expect(buildUblXml(base)).not.toContain("BillingReference");
  });
  it("PIH الأولي وسلسلة الهاش حتمية", async () => {
    expect(await initialPih()).toBe("NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==");
    const a = await sha256Base64(buildUblXml(base)); expect(a).toBe(await sha256Base64(buildUblXml(base)));
    expect(a).not.toBe(await sha256Base64(buildUblXml({ ...base, icv: 8 })));
  });
  it("esc يهرب الرموز الخمسة", () => { expect(esc(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&apos;"); });
  it("sellerGaps: عنوان وطني ناقص ورقم ضريبي غير صالح", () => {
    expect(sellerGaps(seller)).toEqual([]);
    expect(sellerGaps({ name: "", vat: "123", buildingNo: "12", postal: "1" })).toEqual(["name", "vat", "crn", "street", "buildingNo", "district", "city", "postal"]);
  });
});
