// اختبارات مكتبة الفوترة. مواد fixtures خاصة ببيئة الاختبار (Sandbox) فقط وليست مفاتيح حقيقية.
import { createPrivateKey, createPublicKey, createSign, createVerify } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeTotals, fmt, toHalala, validateInput, type ZatcaInvoiceInput } from "./build.ts";
import { b64ToBytes, bytesToB64, parseCert, parseEcPrivateKey } from "./der.ts";
import { apiRequestBody, buildQr, invoiceHashFromXml, signInvoice, tlv, type EcdsaSigner } from "./sign.ts";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8").trim();
const CERT = fx("sandbox-cert.b64.txt");
const KEY_B64 = fx("sandbox-key-sec1.b64.txt");

const keyPem = `-----BEGIN EC PRIVATE KEY-----\n${KEY_B64.match(/.{1,64}/g)!.join("\n")}\n-----END EC PRIVATE KEY-----\n`;
const nodeSigner: EcdsaSigner = async (m) => {
  const s = createSign("sha256");
  s.update(m);
  return new Uint8Array(s.sign(createPrivateKey(keyPem)));
};

const base: ZatcaInvoiceInput = {
  number: "INV-2026-000001", uuid: "5fb0844e-a123-4899-b075-61347ae210df",
  issueDate: "2026-12-20", issueTime: "16:18:17", kind: "simplified", icv: 1,
  pih: "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==",
  seller: { name: "مؤسسة سما السابعة التجارية", vat: "399999999900003", crn: "7007095305", street: "عمر بن الخطاب", building: "8372", district: "صناعية دلة", city: "الدمام", postal: "32442" },
  lines: [{ name: "CLIP كلبس (HY86590-28000)", qty: 1, unitPrice: 3 }],
  documentAllowance: { amount: 2, reason: "خصم على الفاتورة" },
};

describe("money", () => {
  it("halala rounding and formatting", () => {
    expect(toHalala(1.15)).toBe(115);
    expect(toHalala(0.285)).toBe(29);
    expect(fmt(5)).toBe("0.05");
    expect(fmt(-250)).toBe("-2.50");
  });
  it("totals: line tax on net, doc VAT on (net - allowance)", () => {
    const { totals, lines } = computeTotals(base);
    expect(lines[0]).toEqual({ net: 300, tax: 45 });
    expect(totals).toMatchObject({ lineExtension: 300, allowance: 200, taxExclusive: 100, vat: 15, payable: 115 });
  });
  it("rejects unsupported rates", () => {
    expect(() => computeTotals({ ...base, vatRate: 5 })).toThrow(/ZATCA_UNSUPPORTED/);
  });
});

describe("validation", () => {
  it("accepts a complete seller and reports each gap", () => {
    expect(validateInput(base)).toEqual([]);
    const bad = { ...base, seller: { ...base.seller, building: "83", postal: "3244", vat: "123" } };
    const e = validateInput(bad).join("|");
    expect(e).toMatch(/building/); expect(e).toMatch(/postal/); expect(e).toMatch(/vat/);
  });
  it("standard invoice requires a buyer", () => {
    expect(validateInput({ ...base, kind: "standard" }).join("|")).toMatch(/buyer\.name/);
  });
});

describe("DER", () => {
  it("reads the sandbox certificate", () => {
    const c = parseCert(b64ToBytes(CERT));
    expect(c.issuerRfc2253).toBe("CN=eInvoicing");
    expect(c.serialDecimal).toBe("1797775330511");
    expect(c.spki.length).toBe(88);
  });
  it("extracts the raw EC private key from SEC1", () => {
    expect(parseEcPrivateKey(b64ToBytes(KEY_B64)).length).toBe(32);
  });
});

describe("hash vs the official SDK", () => {
  it("golden: this exact input hashes to the value the SDK validator accepted", async () => {
    // قيمة مأخوذة من فاتورة ولّدتها هذه المكتبة واجتازت فحوص أداة الهيئة الستة (XSD/EN/KSA/QR/SIGNATURE/PIH).
    const s = await signInvoice(base, { certBase64: CERT, sign: nodeSigner }, "2026-12-20T17:20:00");
    expect(s.invoiceHash).toBe("uiCxRiIhYwl4JGIuO743wFjm86ewmD+AWTqDJxwRN2A=");
  });
  it("removal keeps the neighbouring whitespace and drops the XML declaration", async () => {
    const x = '<?xml version="1.0" encoding="UTF-8"?>\n<Invoice>\n<ext:UBLExtensions>x</ext:UBLExtensions>\n<a>1</a>\n</Invoice>';
    const y = '<Invoice>\n\n<a>1</a>\n</Invoice>';
    const dig = async (t: string) => bytesToB64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))));
    expect(await invoiceHashFromXml(x)).toBe(await dig(y));
  });
});

describe("signInvoice", () => {
  it("is internally consistent: hash, signature, QR", async () => {
    const s = await signInvoice(base, { certBase64: CERT, sign: nodeSigner }, "2026-12-20T16:18:17");
    expect(await invoiceHashFromXml(s.xml)).toBe(s.invoiceHash);
    // التوقيع صالح على بايتات الهاش
    const pub = createPublicKey({ key: Buffer.from(parseCert(b64ToBytes(CERT)).spki), format: "der", type: "spki" });
    const v = createVerify("sha256");
    v.update(b64ToBytes(s.invoiceHash));
    expect(v.verify(pub, Buffer.from(b64ToBytes(s.signatureValue)))).toBe(true);
    // QR: 9 وسوم بالترتيب
    const bytes = b64ToBytes(s.qr);
    const tags: number[] = [];
    for (let i = 0; i < bytes.length; ) { tags.push(bytes[i]); i += 2 + bytes[i + 1]; }
    expect(tags).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new TextDecoder().decode(bytes.slice(2, 2 + bytes[1]))).toBe(base.seller.name);
  });
  it("is deterministic for the same input and time", async () => {
    const a = await signInvoice(base, { certBase64: CERT, sign: nodeSigner }, "2026-12-20T16:18:17");
    const b = await signInvoice(base, { certBase64: CERT, sign: nodeSigner }, "2026-12-20T16:18:17");
    expect(a.invoiceHash).toBe(b.invoiceHash);
  });
  it("the hash changes when the PIH or ICV change (chain)", async () => {
    const a = await signInvoice(base, { certBase64: CERT, sign: nodeSigner }, "2026-12-20T16:18:17");
    const b = await signInvoice({ ...base, icv: 2, pih: a.invoiceHash }, { certBase64: CERT, sign: nodeSigner }, "2026-12-20T16:18:17");
    expect(b.invoiceHash).not.toBe(a.invoiceHash);
  });
  it("API body carries hash, uuid and base64 XML", async () => {
    const s = await signInvoice(base, { certBase64: CERT, sign: nodeSigner }, "2026-12-20T16:18:17");
    const body = JSON.parse(apiRequestBody(s));
    expect(Object.keys(body).sort()).toEqual(["invoice", "invoiceHash", "uuid"]);
    expect(new TextDecoder().decode(b64ToBytes(body.invoice))).toBe(s.xml);
  });
});

describe("tlv", () => {
  it("encodes short and long values", () => {
    expect(Array.from(tlv(1, new Uint8Array([65])))).toEqual([1, 1, 65]);
    expect(tlv(7, new Uint8Array(130))[1]).toBe(0x81);
  });
  it("builds a base64 QR", () => {
    const q = buildQr({ seller: "s", vat: "v", timestamp: "t", total: "1.00", vatAmount: "0.13", hashB64: "h", signatureB64: "g", spki: new Uint8Array(2), certSignature: new Uint8Array(2) });
    expect(bytesToB64(b64ToBytes(q))).toBe(q);
  });
});
