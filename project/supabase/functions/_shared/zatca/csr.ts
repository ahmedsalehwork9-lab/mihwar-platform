// طلب شهادة (CSR) بصيغة هيئة الزكاة: مفتاح secp256k1، توقيع ECDSA-SHA256، وامتدادات القالب وSAN.
import { bytesToB64 } from "./der.ts";
import { bitString, cat, ctx, int, octet, oid, printable, seq, set, utf8 } from "./der-write.ts";
import type { EcdsaSigner } from "./sign.ts";

export type CsrParams = {
  /** CN، مثل TST-… أو اسم الوحدة */ commonName: string;
  /** SN: 1-<المصنّع>|2-<الطراز>|3-<معرّف الجهاز> */ serial: string;
  /** UID: الرقم الضريبي (15 رقمًا) */ vat: string;
  /** OU: اسم الفرع */ branchName: string;
  /** O: اسم المنشأة */ orgName: string;
  /** title: نوع الفواتير المصدَرة: 1100 = ضريبية ومبسطة */ invoiceType: string;
  /** registeredAddress */ address: string;
  /** businessCategory */ category: string;
  /** اسم القالب حسب البيئة */ template: "ZATCA-Code-Signing" | "PREZATCA-Code-Signing" | "TSTZATCA-Code-Signing";
};

const rdn = (o: string, v: Uint8Array) => set(seq(oid(o), v));
const OID = { C: "2.5.4.6", OU: "2.5.4.11", O: "2.5.4.10", CN: "2.5.4.3", SN: "2.5.4.4", UID: "0.9.2342.19200300.100.1.1", title: "2.5.4.12", addr: "2.5.4.26", cat: "2.5.4.15" };

/** القالب المقابل لكل بيئة (sandbox مطابق لما قبلته بوابة التطوير فعليًا). */
export const templateFor = (env: "sandbox" | "simulation" | "production"): CsrParams["template"] =>
  env === "production" ? "ZATCA-Code-Signing" : env === "simulation" ? "PREZATCA-Code-Signing" : "ZATCA-Code-Signing";

/** نص PEM للـCSR. publicKey = نقطة غير مضغوطة (65 بايت). */
export async function buildCsrPem(p: CsrParams, publicKey: Uint8Array, sign: EcdsaSigner): Promise<string> {
  const subject = seq(rdn(OID.C, printable("SA")), rdn(OID.OU, utf8(p.branchName)), rdn(OID.O, utf8(p.orgName)), rdn(OID.CN, utf8(p.commonName)));
  const spki = seq(seq(oid("1.2.840.10045.2.1"), oid("1.3.132.0.10")), bitString(publicKey));
  const dirName = seq(rdn(OID.SN, utf8(p.serial)), rdn(OID.UID, utf8(p.vat)), rdn(OID.title, utf8(p.invoiceType)), rdn(OID.addr, utf8(p.address)), rdn(OID.cat, utf8(p.category)));
  const san = seq(ctx(4, dirName));
  const exts = seq(
    seq(oid("1.3.6.1.4.1.311.20.2"), octet(utf8(p.template))),
    seq(oid("2.5.29.17"), octet(san)),
  );
  const attrs = ctx(0, seq(oid("1.2.840.113549.1.9.14"), set(exts)));
  const tbs = seq(int(0), subject, spki, attrs);
  const sig = await sign(tbs);
  const der = seq(tbs, seq(oid("1.2.840.10045.4.3.2")), bitString(sig));
  const b64 = bytesToB64(der).replace(/(.{64})/g, "$1\n").replace(/\n$/, "");
  return `-----BEGIN CERTIFICATE REQUEST-----\n${b64}\n-----END CERTIFICATE REQUEST-----`;
}

/** جسم طلب POST /compliance: base64 لنص PEM. */
export const csrRequestBody = (pem: string): string => JSON.stringify({ csr: btoa(pem) });

/** مفتاح EC خاص بصيغة SEC1 (Base64) كما يخزّنه المشروع ويقرؤه parseEcPrivateKey. */
export function sec1PrivateKeyB64(priv: Uint8Array, pub: Uint8Array): string {
  const der = seq(int(1), octet(priv), ctx(0, oid("1.3.132.0.10")), ctx(1, bitString(pub)));
  return bytesToB64(der);
}
