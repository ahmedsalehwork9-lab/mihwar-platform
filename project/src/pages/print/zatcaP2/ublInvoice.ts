/**
 * أساس المرحلة 2 من ZATCA (الربط والإصدار الإلكتروني): مولّد XML بصيغة UBL 2.1 + سلسلة الهاش (ICV/PIH).
 * منطق نقي بلا شبكة ولا مفاتيح — لا يوقّع ولا يرسل ولا يخزّن شيئًا.
 *
 * تنبيه صريح: هذا المولّد لم يُتحقَّق منه بعد بحزمة SDK الرسمية ولا ببيئة المحاكاة (Sandbox) للهيئة، فلا يُعتمد للإرسال الفعلي.
 * الهاش الفعلي يلزمه توحيد C14N11 للمستند بعد استبعاد UBLExtensions وQR وSignature؛ دالة الهاش هنا على النص كما هو
 * (مناسبة لاختبار السلسلة) ويجب استبدال خطوة التوحيد قبل الإنتاج. التوقيع (ECDSA secp256k1) يتم لاحقًا في Edge Function فقط.
 */
export type InvKind = "invoice" | "credit" | "debit";
export type UblParty = { name: string; vat?: string | null; crn?: string | null; street?: string | null; buildingNo?: string | null; district?: string | null; city?: string | null; postal?: string | null; country?: string };
export type UblLine = { name: string; qty: number; unitPrice: number; vatRate: number; unitCode?: string };
export type UblInput = {
  kind: InvKind; number: string; uuid: string; date: string; time: string; /** احترام: B2B قياسية، B2C مبسطة */ standard: boolean;
  seller: UblParty; buyer?: UblParty | null; lines: UblLine[]; currency?: string; icv: number; pih: string;
  /** للإشعارات: الفاتورة الأصلية وسبب الإصدار (مطلوبان) */ original?: { number: string } | null; reason?: string | null;
};

const r2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const f2 = (n: number): string => r2(n).toFixed(2);
export const esc = (s: string): string => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const TYPE_CODE: Record<InvKind, string> = { invoice: "388", credit: "381", debit: "383" };

/** مجاميع الفاتورة من الأسطر (تقريب الأسطر ثم الجمع، كما تتوقع الهيئة تطابق المجاميع مع الأسطر). */
export function ublTotals(lines: UblLine[]): { net: number; vat: number; gross: number; byRate: Map<number, { taxable: number; vat: number }>; each: Array<{ net: number; vat: number; gross: number }> } {
  const byRate = new Map<number, { taxable: number; vat: number }>(); let net = 0, vat = 0;
  const each = lines.map((l) => {
    const n = r2(l.qty * l.unitPrice), v = r2(n * (l.vatRate / 100));
    net += n; vat += v; const g = byRate.get(l.vatRate) ?? { taxable: 0, vat: 0 }; g.taxable = r2(g.taxable + n); g.vat = r2(g.vat + v); byRate.set(l.vatRate, g);
    return { net: n, vat: v, gross: r2(n + v) };
  });
  return { net: r2(net), vat: r2(vat), gross: r2(net + vat), byRate, each };
}

const partyXml = (tag: "AccountingSupplierParty" | "AccountingCustomerParty", p: UblParty | null | undefined): string => {
  if (!p) return `<cac:${tag}><cac:Party/></cac:${tag}>`;
  const addr = `<cac:PostalAddress>${p.street ? `<cbc:StreetName>${esc(p.street)}</cbc:StreetName>` : ""}${p.buildingNo ? `<cbc:BuildingNumber>${esc(p.buildingNo)}</cbc:BuildingNumber>` : ""}${p.district ? `<cbc:CitySubdivisionName>${esc(p.district)}</cbc:CitySubdivisionName>` : ""}${p.city ? `<cbc:CityName>${esc(p.city)}</cbc:CityName>` : ""}${p.postal ? `<cbc:PostalZone>${esc(p.postal)}</cbc:PostalZone>` : ""}<cac:Country><cbc:IdentificationCode>${esc(p.country || "SA")}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>`;
  return `<cac:${tag}><cac:Party>${p.crn ? `<cac:PartyIdentification><cbc:ID schemeID="CRN">${esc(p.crn)}</cbc:ID></cac:PartyIdentification>` : ""}${addr}${p.vat ? `<cac:PartyTaxScheme><cbc:CompanyID>${esc(p.vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ""}<cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:${tag}>`;
};

export function buildUblXml(i: UblInput): string {
  const cur = i.currency || "SAR"; const T = ublTotals(i.lines);
  const typeName = `${i.standard ? "01" : "02"}00000`; // 01 قياسية، 02 مبسطة
  const note = i.kind !== "invoice" && i.reason ? `<cbc:InstructionNote>${esc(i.reason)}</cbc:InstructionNote>` : "";
  const billing = i.kind !== "invoice" && i.original ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(i.original.number)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>` : "";
  const sub = Array.from(T.byRate.entries()).map(([rate, g]) => `<cac:TaxSubtotal><cbc:TaxableAmount currencyID="${cur}">${f2(g.taxable)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="${cur}">${f2(g.vat)}</cbc:TaxAmount><cac:TaxCategory><cbc:ID schemeID="UN/ECE 5305" schemeAgencyID="6">${rate > 0 ? "S" : "Z"}</cbc:ID><cbc:Percent>${f2(rate)}</cbc:Percent><cac:TaxScheme><cbc:ID schemeID="UN/ECE 5153" schemeAgencyID="6">VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`).join("");
  const lines = i.lines.map((l, k) => `<cac:InvoiceLine><cbc:ID>${k + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="${esc(l.unitCode || "PCE")}">${l.qty.toFixed(6)}</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="${cur}">${f2(T.each[k].net)}</cbc:LineExtensionAmount><cac:TaxTotal><cbc:TaxAmount currencyID="${cur}">${f2(T.each[k].vat)}</cbc:TaxAmount><cbc:RoundingAmount currencyID="${cur}">${f2(T.each[k].gross)}</cbc:RoundingAmount></cac:TaxTotal><cac:Item><cbc:Name>${esc(l.name)}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>${l.vatRate > 0 ? "S" : "Z"}</cbc:ID><cbc:Percent>${f2(l.vatRate)}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="${cur}">${l.unitPrice.toFixed(4)}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">`
    + `<cbc:ProfileID>reporting:1.0</cbc:ProfileID><cbc:ID>${esc(i.number)}</cbc:ID><cbc:UUID>${esc(i.uuid)}</cbc:UUID><cbc:IssueDate>${esc(i.date)}</cbc:IssueDate><cbc:IssueTime>${esc(i.time)}</cbc:IssueTime>`
    + `<cbc:InvoiceTypeCode name="${typeName}">${TYPE_CODE[i.kind]}</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>${cur}</cbc:TaxCurrencyCode>${billing}`
    + `<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${Math.max(1, Math.trunc(i.icv))}</cbc:UUID></cac:AdditionalDocumentReference>`
    + `<cac:AdditionalDocumentReference><cbc:ID>PIH</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${esc(i.pih)}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`
    + partyXml("AccountingSupplierParty", i.seller) + partyXml("AccountingCustomerParty", i.buyer)
    + `<cac:PaymentMeans><cbc:PaymentMeansCode>10</cbc:PaymentMeansCode>${note}</cac:PaymentMeans>`
    + `<cac:TaxTotal><cbc:TaxAmount currencyID="${cur}">${f2(T.vat)}</cbc:TaxAmount></cac:TaxTotal><cac:TaxTotal><cbc:TaxAmount currencyID="${cur}">${f2(T.vat)}</cbc:TaxAmount>${sub}</cac:TaxTotal>`
    + `<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="${cur}">${f2(T.net)}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="${cur}">${f2(T.net)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="${cur}">${f2(T.gross)}</cbc:TaxInclusiveAmount><cbc:AllowanceTotalAmount currencyID="${cur}">0.00</cbc:AllowanceTotalAmount><cbc:PrepaidAmount currencyID="${cur}">0.00</cbc:PrepaidAmount><cbc:PayableAmount currencyID="${cur}">${f2(T.gross)}</cbc:PayableAmount></cac:LegalMonetaryTotal>`
    + lines + `</Invoice>`;
}

/** SHA-256 ثم Base64 (للنص كما هو؛ التوحيد C14N11 مطلوب قبل الإنتاج). */
export async function sha256Base64(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); let s = ""; for (const b of new Uint8Array(d)) s += String.fromCharCode(b); return btoa(s);
}
/** PIH للفاتورة الأولى = Base64 لنص هاش SHA-256 الست‌عشري للقيمة "0" (بحسب مواصفة الهيئة). */
export async function initialPih(): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("0")); const hex = Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join(""); return btoa(hex);
}

export type SellerGap = "name" | "vat" | "crn" | "street" | "buildingNo" | "district" | "city" | "postal";
/** نواقص بيانات البائع المطلوبة للفاتورة الإلكترونية (الرقم الضريبي 15 رقمًا، السجل، العنوان الوطني: مبنى 4 أرقام ورمز بريدي 5 أرقام). */
export function sellerGaps(s: UblParty): SellerGap[] {
  const g: SellerGap[] = [];
  if (!s.name?.trim()) g.push("name");
  if (!/^3\d{13}3$/.test((s.vat ?? "").trim())) g.push("vat");
  if (!(s.crn ?? "").trim()) g.push("crn");
  if (!(s.street ?? "").trim()) g.push("street");
  if (!/^\d{4}$/.test((s.buildingNo ?? "").trim())) g.push("buildingNo");
  if (!(s.district ?? "").trim()) g.push("district");
  if (!(s.city ?? "").trim()) g.push("city");
  if (!/^\d{5}$/.test((s.postal ?? "").trim())) g.push("postal");
  return g;
}
