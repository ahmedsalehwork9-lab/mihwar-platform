// توقيع فاتورة ZATCA: هاش الفاتورة، XAdES، رمز QR (9 حقول)، وجسم طلب الـAPI.
// لا يعتمد على مكتبات: SHA-256 من Web Crypto (Node وDeno)، والتوقيع عبر دالة تُحقن من الخارج
// (في Edge Function تُبنى فوق noble-curves؛ وفي الاختبارات فوق node:crypto).
import { buildInvoiceParts, fmt, type ZatcaInvoiceInput } from "./build.ts";
import { b64ToBytes, bytesToB64, parseCert, type CertInfo } from "./der.ts";

const enc = new TextEncoder();
const NL = "\n";

/** يوقّع الرسالة بـ ECDSA-SHA256 على منحنى secp256k1 ويعيد التوقيع بصيغة DER. الدالة نفسها تقوم بالتجزئة. */
export type EcdsaSigner = (message: Uint8Array) => Promise<Uint8Array>;

export type SigningCredentials = {
  /** نص الشهادة كما يعيده الـAPI بعد فك Base64 الخارجي (أي Base64 للـDER) */
  certBase64: string;
  sign: EcdsaSigner;
};

export type SignedInvoice = {
  xml: string;
  /** هاش الفاتورة Base64، وهو PIH للفاتورة التالية */
  invoiceHash: string;
  uuid: string;
  /** نص QR (TLV مُرمَّز Base64) للطباعة */
  qr: string;
  signatureValue: string;
};

async function sha256(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer));
}

const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** حقول TLV: الوسم، الطول، القيمة. */
export function tlv(tag: number, value: Uint8Array): Uint8Array {
  const len = value.length;
  const hdr = len < 128 ? [tag, len] : len < 256 ? [tag, 0x81, len] : [tag, 0x82, len >> 8, len & 0xff];
  const out = new Uint8Array(hdr.length + len);
  out.set(hdr, 0);
  out.set(value, hdr.length);
  return out;
}

export function buildQr(f: { seller: string; vat: string; timestamp: string; total: string; vatAmount: string; hashB64: string; signatureB64: string; spki: Uint8Array; certSignature: Uint8Array }): string {
  const parts = [
    tlv(1, enc.encode(f.seller)), tlv(2, enc.encode(f.vat)), tlv(3, enc.encode(f.timestamp)),
    tlv(4, enc.encode(f.total)), tlv(5, enc.encode(f.vatAmount)), tlv(6, enc.encode(f.hashB64)),
    tlv(7, enc.encode(f.signatureB64)), tlv(8, f.spki), tlv(9, f.certSignature),
  ];
  const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return bytesToB64(all);
}

const DS = 'xmlns:ds="http://www.w3.org/2000/09/xmldsig#"';

/** كتلة SignedProperties كما تظهر داخل المستند (بدون إعلانات النطاق). */
function signedPropsInDoc(signingTime: string, certDigest: string, issuer: string, serial: string): string {
  const L = (n: number, s: string) => " ".repeat(n) + s;
  return [
    `<xades:SignedProperties Id="xadesSignedProperties">`,
    L(36, `<xades:SignedSignatureProperties>`),
    L(40, `<xades:SigningTime>${signingTime}</xades:SigningTime>`),
    L(40, `<xades:SigningCertificate>`),
    L(44, `<xades:Cert>`),
    L(48, `<xades:CertDigest>`),
    L(52, `<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>`),
    L(52, `<ds:DigestValue>${certDigest}</ds:DigestValue>`),
    L(48, `</xades:CertDigest>`),
    L(48, `<xades:IssuerSerial>`),
    L(52, `<ds:X509IssuerName>${issuer}</ds:X509IssuerName>`),
    L(52, `<ds:X509SerialNumber>${serial}</ds:X509SerialNumber>`),
    L(48, `</xades:IssuerSerial>`),
    L(44, `</xades:Cert>`),
    L(40, `</xades:SigningCertificate>`),
    L(36, `</xades:SignedSignatureProperties>`),
    L(32, `</xades:SignedProperties>`),
  ].join(NL);
}

/** الصيغة المُجزَّأة لـ SignedProperties: إعلانات النطاق على الجذر وعلى كل عنصر ds، وDigestMethod كما هو بوسم ذاتي الإغلاق. */
function signedPropsForHash(inDoc: string): string {
  return inDoc
    .replace("<xades:SignedProperties ", `<xades:SignedProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" `)
    .replace(/<ds:DigestMethod /g, `<ds:DigestMethod ${DS} `)
    .replace(/<ds:(DigestValue|X509IssuerName|X509SerialNumber)>/g, `<ds:$1 ${DS}>`);
}

function extensionsBlock(p: { invoiceDigest: string; spDigest: string; signatureValue: string; certBase64: string; spInDoc: string }): string {
  const L = (n: number, s: string) => " ".repeat(n) + s;
  return [
    `<ext:UBLExtensions>`,
    L(4, `<ext:UBLExtension>`),
    L(8, `<ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>`),
    L(8, `<ext:ExtensionContent>`),
    L(12, `<sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2">`),
    L(16, `<sac:SignatureInformation>`),
    L(20, `<cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>`),
    L(20, `<sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>`),
    L(20, `<ds:Signature ${DS} Id="signature">`),
    L(24, `<ds:SignedInfo>`),
    L(28, `<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>`),
    L(28, `<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>`),
    L(28, `<ds:Reference Id="invoiceSignedData" URI="">`),
    L(32, `<ds:Transforms>`),
    L(36, `<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">`),
    L(40, `<ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath>`),
    L(36, `</ds:Transform>`),
    L(36, `<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">`),
    L(40, `<ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath>`),
    L(36, `</ds:Transform>`),
    L(36, `<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">`),
    L(40, `<ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath>`),
    L(36, `</ds:Transform>`),
    L(36, `<ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>`),
    L(32, `</ds:Transforms>`),
    L(32, `<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>`),
    L(32, `<ds:DigestValue>${p.invoiceDigest}</ds:DigestValue>`),
    L(28, `</ds:Reference>`),
    L(28, `<ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties">`),
    L(32, `<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>`),
    L(32, `<ds:DigestValue>${p.spDigest}</ds:DigestValue>`),
    L(28, `</ds:Reference>`),
    L(24, `</ds:SignedInfo>`),
    L(24, `<ds:SignatureValue>${p.signatureValue}</ds:SignatureValue>`),
    L(24, `<ds:KeyInfo>`),
    L(28, `<ds:X509Data>`),
    L(32, `<ds:X509Certificate>${p.certBase64}</ds:X509Certificate>`),
    L(28, `</ds:X509Data>`),
    L(24, `</ds:KeyInfo>`),
    L(24, `<ds:Object>`),
    L(28, `<xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="signature">`),
    L(32, p.spInDoc),
    L(28, `</xades:QualifyingProperties>`),
    L(24, `</ds:Object>`),
    L(20, `</ds:Signature>`),
    L(16, `</sac:SignatureInformation>`),
    L(12, `</sig:UBLDocumentSignatures>`),
    L(8, `</ext:ExtensionContent>`),
    L(4, `</ext:UBLExtension>`),
    `</ext:UBLExtensions>`,
  ].join(NL);
}

const SIG_ELEMENT =
  `<cac:Signature><cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID><cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod></cac:Signature>`;

const qrElement = (qr: string) =>
  `<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;

/**
 * هاش الفاتورة من نص XML موقّع/قانوني: يحذف العناصر الثلاثة (UBLExtensions وcac:Signature وQR) مع إبقاء
 * المسافات المجاورة كما هي (سلوك تحويلات XPath في C14N)، ثم SHA-256. يفترض أن بقية النص بصيغة C14N أصلًا.
 */
export async function invoiceHashFromXml(xml: string): Promise<string> {
  let s = xml.replace(/^<\?xml[^>]*\?>\s*/, "");
  s = s.replace(/<ext:UBLExtensions>[\s\S]*?<\/ext:UBLExtensions>/, "");
  s = s.replace(/<cac:Signature>[\s\S]*?<\/cac:Signature>/, "");
  s = s.replace(/<cac:AdditionalDocumentReference><cbc:ID>QR<\/cbc:ID>[\s\S]*?<\/cac:AdditionalDocumentReference>/, "");
  return bytesToB64(await sha256(s));
}

export async function signInvoice(input: ZatcaInvoiceInput, creds: SigningCredentials, signingTime: string): Promise<SignedInvoice> {
  const parts = buildInvoiceParts(input);
  const cert: CertInfo = parseCert(b64ToBytes(creds.certBase64));

  // 1) هاش الفاتورة: النص بعد حذف الكتل الثلاث
  const hashDoc = parts.head + NL + parts.afterPih + NL + NL + parts.afterQr;
  const hashBytes = await sha256(hashDoc);
  const invoiceDigest = bytesToB64(hashBytes);

  // 2) التوقيع على بايتات الهاش
  const sigDer = await creds.sign(hashBytes);
  const signatureValue = bytesToB64(sigDer);

  // 3) SignedProperties
  const certDigest = bytesToB64(enc.encode(hexOf(await sha256(creds.certBase64))));
  const spInDoc = signedPropsInDoc(signingTime, certDigest, cert.issuerRfc2253, cert.serialDecimal);
  const spDigest = bytesToB64(enc.encode(hexOf(await sha256(signedPropsForHash(spInDoc)))));

  // 4) QR
  const t = parts.totals;
  const qr = buildQr({
    seller: input.seller.name, vat: input.seller.vat ?? "", timestamp: `${input.issueDate}T${input.issueTime}`,
    total: fmt(t.payable), vatAmount: fmt(t.vat), hashB64: invoiceDigest, signatureB64: signatureValue,
    spki: cert.spki, certSignature: cert.signature,
  });

  const ext = extensionsBlock({ invoiceDigest, spDigest, signatureValue, certBase64: creds.certBase64, spInDoc });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>${NL}` + parts.head + ext + NL + parts.afterPih + qrElement(qr) + NL + SIG_ELEMENT + NL + parts.afterQr;
  return { xml, invoiceHash: invoiceDigest, uuid: input.uuid, qr, signatureValue };
}

/** جسم طلب واجهات compliance/invoices وreporting/clearance. */
export function apiRequestBody(s: SignedInvoice): string {
  return JSON.stringify({ invoiceHash: s.invoiceHash, uuid: s.uuid, invoice: bytesToB64(enc.encode(s.xml)) });
}
