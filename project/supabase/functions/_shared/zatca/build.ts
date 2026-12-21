// بناء فاتورة UBL 2.1 (ZATCA) بصيغة قانونية جاهزة للهاش (C14N): تسلسل حتمي بلا مسافات زائدة،
// سمات مرتبة، وبلا وسوم ذاتية الإغلاق. المبالغ بالهللة (أعداد صحيحة) لتفادي أخطاء الفاصلة العائمة.

export type ZatcaParty = {
  name: string;
  vat?: string | null;
  crn?: string | null;
  street?: string | null;
  building?: string | null;
  district?: string | null;
  city?: string | null;
  postal?: string | null;
};

export type ZatcaLine = {
  name: string;
  qty: number;
  /** سعر الوحدة قبل الضريبة (ريال) */
  unitPrice: number;
};

export type ZatcaInvoiceInput = {
  /** رقم الفاتورة الظاهر للعميل */
  number: string;
  uuid: string;
  /** YYYY-MM-DD */
  issueDate: string;
  /** HH:MM:SS */
  issueTime: string;
  /** مبسطة (B2C) أو ضريبية (B2B) */
  kind: "simplified" | "standard";
  /** عدّاد الوحدة ICV */
  icv: number;
  /** هاش الفاتورة السابقة PIH (base64) */
  pih: string;
  seller: ZatcaParty;
  buyer?: ZatcaParty | null;
  lines: ZatcaLine[];
  /** خصم على مستوى المستند قبل الضريبة (ريال) */
  documentAllowance?: { amount: number; reason: string } | null;
  /** نسبة ضريبة القيمة المضافة، حاليًا 15 فقط (تصنيف S) */
  vatRate?: number;
  /** رمز وسيلة الدفع UN/CEFACT: 10 نقد، 48 بطاقة، 30 تحويل */
  paymentMeansCode?: string;
  /** تاريخ التوريد YYYY-MM-DD (افتراضيًا تاريخ الإصدار) */
  deliveryDate?: string;
  /** نوع المستند: فاتورة (388) أو إشعار دائن (381) أو إشعار مدين (383). الافتراضي فاتورة. */
  docKind?: "invoice" | "credit" | "debit";
  /** رقم الفاتورة الأصلية كما ورد في cbc:ID عند إصدارها (إلزامي للإشعارات) */
  billingRef?: string;
  /** سبب الإشعار (إلزامي للإشعارات)، يُكتب في InstructionNote */
  reason?: string;
};

export type ZatcaTotals = {
  lineExtension: number;   // هللة
  allowance: number;
  taxExclusive: number;
  vat: number;
  taxInclusive: number;
  payable: number;
};

const NS_ROOT =
  'xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" ' +
  'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" ' +
  'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" ' +
  'xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"';

export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#xD;");

/** ريال → هللة (عدد صحيح) */
export const toHalala = (riyal: number): number => Math.round(riyal * 100 + (riyal < 0 ? -1e-9 : 1e-9));
/** هللة → نص بخانتين عشريتين */
export const fmt = (halala: number): string => {
  const neg = halala < 0;
  const a = Math.abs(halala);
  return `${neg ? "-" : ""}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{2}:\d{2}:\d{2}$/;
export const VAT_RE = /^3\d{13}3$/;

/** الحسابات وفق قواعد الهيئة: ضريبة السطر على صافي السطر، وإجمالي الضريبة على (الصافي − الخصم). */
export function computeTotals(input: ZatcaInvoiceInput): { totals: ZatcaTotals; lines: { net: number; tax: number }[] } {
  const rate = input.vatRate ?? 15;
  if (rate !== 15) throw new Error("ZATCA_UNSUPPORTED: only standard-rated (S, 15%) supplies are implemented");
  const lines = input.lines.map((l) => {
    const net = toHalala(l.qty * l.unitPrice);
    return { net, tax: Math.round((net * rate) / 100) };
  });
  const lineExtension = lines.reduce((a, l) => a + l.net, 0);
  const allowance = input.documentAllowance ? toHalala(input.documentAllowance.amount) : 0;
  const taxExclusive = lineExtension - allowance;
  const vat = Math.round((taxExclusive * rate) / 100);
  return {
    totals: { lineExtension, allowance, taxExclusive, vat, taxInclusive: taxExclusive + vat, payable: taxExclusive + vat },
    lines,
  };
}

export function validateInput(input: ZatcaInvoiceInput): string[] {
  const errs: string[] = [];
  const s = input.seller;
  if (!s.name || !/[\u0600-\u06FF]/.test(s.name)) errs.push("seller.name (Arabic) is required");
  if (!VAT_RE.test(s.vat ?? "")) errs.push("seller.vat must be 15 digits starting and ending with 3");
  if (!s.crn) errs.push("seller.crn is required");
  if (!/^\d{4}$/.test(s.building ?? "")) errs.push("seller.building must be 4 digits");
  if (!/^\d{5}$/.test(s.postal ?? "")) errs.push("seller.postal must be 5 digits");
  if (!s.street) errs.push("seller.street is required");
  if (!s.district) errs.push("seller.district is required");
  if (!s.city) errs.push("seller.city is required");
  if (!ISO_DATE.test(input.issueDate)) errs.push("issueDate must be YYYY-MM-DD");
  if (!ISO_TIME.test(input.issueTime)) errs.push("issueTime must be HH:MM:SS");
  if (!(input.icv >= 1)) errs.push("icv must be >= 1");
  if (!input.pih) errs.push("pih is required");
  if (!input.lines.length) errs.push("at least one line is required");
  if (input.docKind === "credit" || input.docKind === "debit") {
    if (!(input.billingRef ?? "").trim()) errs.push("billingRef (original invoice number) is required for credit/debit notes");
    if (!(input.reason ?? "").trim()) errs.push("reason is required for credit/debit notes");
  }
  if (input.kind === "standard") {
    const b = input.buyer;
    if (!b?.name) errs.push("standard invoice requires buyer.name");
    if (!VAT_RE.test(b?.vat ?? "")) errs.push("standard invoice requires a valid buyer.vat (15 digits starting and ending with 3)");
    // العنوان الوطني كاملًا إلزامي للمشتري في الفاتورة الضريبية (قواعد BR-KSA)
    if (!(b?.street ?? "").trim()) errs.push("standard invoice requires buyer.street");
    if (!/^\d{4}$/.test(b?.building ?? "")) errs.push("standard invoice requires buyer.building (4 digits)");
    if (!(b?.district ?? "").trim()) errs.push("standard invoice requires buyer.district");
    if (!(b?.city ?? "").trim()) errs.push("standard invoice requires buyer.city");
    if (!/^\d{5}$/.test(b?.postal ?? "")) errs.push("standard invoice requires buyer.postal (5 digits)");
  }
  return errs;
}

function address(p: ZatcaParty): string {
  const parts: string[] = [];
  if (p.street) parts.push(`<cbc:StreetName>${esc(p.street)}</cbc:StreetName>`);
  if (p.building) parts.push(`<cbc:BuildingNumber>${esc(p.building)}</cbc:BuildingNumber>`);
  if (p.district) parts.push(`<cbc:CitySubdivisionName>${esc(p.district)}</cbc:CitySubdivisionName>`);
  if (p.city) parts.push(`<cbc:CityName>${esc(p.city)}</cbc:CityName>`);
  if (p.postal) parts.push(`<cbc:PostalZone>${esc(p.postal)}</cbc:PostalZone>`);
  parts.push("<cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country>");
  return `<cac:PostalAddress>${parts.join("")}</cac:PostalAddress>`;
}

const NL = "\n";

/**
 * يبني الفاتورة بدون كتل التوقيع. تُرجع النص + مواضع إدراج الكتل الثلاث (UBLExtensions, Signature, QR)
 * ليتمكّن sign.ts من إدراجها ثم حساب الهاش بحذف تلك العناصر فقط.
 */
export function buildInvoiceParts(input: ZatcaInvoiceInput): { head: string; afterPih: string; afterQr: string; tail: string; totals: ZatcaTotals } {
  const errs = validateInput(input);
  if (errs.length) throw new Error("ZATCA_INVALID_INPUT: " + errs.join("; "));
  const { totals, lines } = computeTotals(input);
  const rate = input.vatRate ?? 15;
  const code = input.kind === "simplified" ? "0200000" : "0100000";
  const typeCode = input.docKind === "credit" ? "381" : input.docKind === "debit" ? "383" : "388";
  const isNote = typeCode !== "388";
  const billing = isNote ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc((input.billingRef ?? "").trim())}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>` + NL : "";
  const cur = 'currencyID="SAR"';
  const catS = `<cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${rate}.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>`;
  const classified = `<cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${rate}.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory>`;
  const delivery = input.deliveryDate ?? input.issueDate;
  const b = input.buyer;

  const buyerBlock =
    input.kind === "standard" && b
      ? `<cac:AccountingCustomerParty><cac:Party>` +
        (b.crn ? `<cac:PartyIdentification><cbc:ID schemeID="CRN">${esc(b.crn)}</cbc:ID></cac:PartyIdentification>` : "") +
        address(b) +
        (b.vat ? `<cac:PartyTaxScheme><cbc:CompanyID>${esc(b.vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : "") +
        `<cac:PartyLegalEntity><cbc:RegistrationName>${esc(b.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>`
      : `<cac:AccountingCustomerParty><cac:Party><cac:PostalAddress><cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyLegalEntity><cbc:RegistrationName>${esc(b?.name || "عميل نقدي")}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>`;

  const seller = input.seller;
  const supplier =
    `<cac:AccountingSupplierParty><cac:Party>` +
    `<cac:PartyIdentification><cbc:ID schemeID="CRN">${esc(seller.crn ?? "")}</cbc:ID></cac:PartyIdentification>` +
    address(seller) +
    `<cac:PartyTaxScheme><cbc:CompanyID>${esc(seller.vat ?? "")}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` +
    `<cac:PartyLegalEntity><cbc:RegistrationName>${esc(seller.name)}</cbc:RegistrationName></cac:PartyLegalEntity>` +
    `</cac:Party></cac:AccountingSupplierParty>`;

  const allowance = input.documentAllowance && totals.allowance
    ? `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>${esc(input.documentAllowance.reason)}</cbc:AllowanceChargeReason><cbc:Amount ${cur}>${fmt(totals.allowance)}</cbc:Amount>${catS}</cac:AllowanceCharge>`
    : "";

  const taxTotals =
    `<cac:TaxTotal><cbc:TaxAmount ${cur}>${fmt(totals.vat)}</cbc:TaxAmount></cac:TaxTotal>` +
    `<cac:TaxTotal><cbc:TaxAmount ${cur}>${fmt(totals.vat)}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount ${cur}>${fmt(totals.taxExclusive)}</cbc:TaxableAmount><cbc:TaxAmount ${cur}>${fmt(totals.vat)}</cbc:TaxAmount>${catS}</cac:TaxSubtotal></cac:TaxTotal>`;

  const monetary =
    `<cac:LegalMonetaryTotal><cbc:LineExtensionAmount ${cur}>${fmt(totals.lineExtension)}</cbc:LineExtensionAmount>` +
    `<cbc:TaxExclusiveAmount ${cur}>${fmt(totals.taxExclusive)}</cbc:TaxExclusiveAmount>` +
    `<cbc:TaxInclusiveAmount ${cur}>${fmt(totals.taxInclusive)}</cbc:TaxInclusiveAmount>` +
    (totals.allowance ? `<cbc:AllowanceTotalAmount ${cur}>${fmt(totals.allowance)}</cbc:AllowanceTotalAmount>` : "") +
    `<cbc:PayableAmount ${cur}>${fmt(totals.payable)}</cbc:PayableAmount></cac:LegalMonetaryTotal>`;

  const invLines = input.lines
    .map((l, i) => {
      const ln = lines[i];
      return (
        `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="PCE">${l.qty.toFixed(6)}</cbc:InvoicedQuantity>` +
        `<cbc:LineExtensionAmount ${cur}>${fmt(ln.net)}</cbc:LineExtensionAmount>` +
        `<cac:TaxTotal><cbc:TaxAmount ${cur}>${fmt(ln.tax)}</cbc:TaxAmount><cbc:RoundingAmount ${cur}>${fmt(ln.net + ln.tax)}</cbc:RoundingAmount></cac:TaxTotal>` +
        `<cac:Item><cbc:Name>${esc(l.name)}</cbc:Name>${classified}</cac:Item>` +
        `<cac:Price><cbc:PriceAmount ${cur}>${l.unitPrice.toFixed(2)}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`
      );
    })
    .join(NL);

  const head =
    `<Invoice ${NS_ROOT}>` + NL; // يتبعه UBLExtensions عند التوقيع
  const afterExt =
    `<cbc:ProfileID>reporting:1.0</cbc:ProfileID>` + NL +
    `<cbc:ID>${esc(input.number)}</cbc:ID>` + NL +
    `<cbc:UUID>${esc(input.uuid)}</cbc:UUID>` + NL +
    `<cbc:IssueDate>${input.issueDate}</cbc:IssueDate>` + NL +
    `<cbc:IssueTime>${input.issueTime}</cbc:IssueTime>` + NL +
    `<cbc:InvoiceTypeCode name="${code}">${typeCode}</cbc:InvoiceTypeCode>` + NL +
    `<cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode>` + NL +
    `<cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>` + NL + billing +
    `<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${input.icv}</cbc:UUID></cac:AdditionalDocumentReference>` + NL +
    `<cac:AdditionalDocumentReference><cbc:ID>PIH</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${esc(input.pih)}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>` + NL;
  const afterQr =
    supplier + NL + buyerBlock + NL +
    `<cac:Delivery><cbc:ActualDeliveryDate>${delivery}</cbc:ActualDeliveryDate><cbc:LatestDeliveryDate>${delivery}</cbc:LatestDeliveryDate></cac:Delivery>` + NL +
    `<cac:PaymentMeans><cbc:PaymentMeansCode>${input.paymentMeansCode ?? "10"}</cbc:PaymentMeansCode>${isNote ? `<cbc:InstructionNote>${esc((input.reason ?? "").trim())}</cbc:InstructionNote>` : ""}</cac:PaymentMeans>` + NL +
    (allowance ? allowance + NL : "") +
    taxTotals + NL + monetary + NL + invLines + NL + `</Invoice>`;
  return { head, afterPih: afterExt, afterQr, tail: "", totals };
}
