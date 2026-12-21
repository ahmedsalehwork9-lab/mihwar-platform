// قارئ DER مصغّر لاستخراج ما يلزم من شهادة X.509 ومفتاح EC الخاص. بلا اعتماد على مكتبات.
// يعمل في Node وDeno على حدٍّ سواء.

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export type Tlv = { tag: number; start: number; hdr: number; len: number; end: number };

/** يقرأ عنصر DER واحدًا عند الموضع pos. */
export function readTlv(buf: Uint8Array, pos: number): Tlv {
  const tag = buf[pos];
  let len = buf[pos + 1];
  let hdr = 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[pos + 2 + i];
    hdr = 2 + n;
  }
  return { tag, start: pos, hdr, len, end: pos + hdr + len };
}

/** أبناء عنصر مركّب. */
export function children(buf: Uint8Array, t: Tlv): Tlv[] {
  const out: Tlv[] = [];
  let p = t.start + t.hdr;
  while (p < t.end) {
    const c = readTlv(buf, p);
    out.push(c);
    p = c.end;
  }
  return out;
}

const slice = (buf: Uint8Array, t: Tlv) => buf.slice(t.start + t.hdr, t.end);

const OID_NAMES: Record<string, string> = {
  "2.5.4.3": "CN", "2.5.4.6": "C", "2.5.4.7": "L", "2.5.4.8": "ST", "2.5.4.10": "O", "2.5.4.11": "OU",
  "0.9.2342.19200300.100.1.25": "DC", "1.2.840.113549.1.9.1": "E",
};

function oidToString(b: Uint8Array): string {
  const parts: number[] = [Math.floor(b[0] / 40), b[0] % 40];
  let v = 0;
  for (let i = 1; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) { parts.push(v); v = 0; }
  }
  return parts.join(".");
}

export type CertInfo = {
  der: Uint8Array;
  /** الرقم التسلسلي بالنظام العشري */
  serialDecimal: string;
  /** اسم الجهة المصدِرة بصيغة RFC 2253 (ترتيب معكوس) */
  issuerRfc2253: string;
  /** المفتاح العام SubjectPublicKeyInfo (DER) */
  spki: Uint8Array;
  /** توقيع الهيئة على الشهادة (DER كما في الشهادة) */
  signature: Uint8Array;
};

function dnToString(buf: Uint8Array, name: Tlv): string {
  const rdns = children(buf, name).map((rdn) => {
    const atv = children(buf, children(buf, rdn)[0]);
    const oid = oidToString(slice(buf, atv[0]));
    const val = new TextDecoder().decode(slice(buf, atv[1]));
    return `${OID_NAMES[oid] ?? oid}=${val}`;
  });
  return rdns.reverse().join(", ");
}

export function parseCert(der: Uint8Array): CertInfo {
  const cert = readTlv(der, 0);
  const [tbs, , sigBits] = children(der, cert);
  const f = children(der, tbs);
  let i = 0;
  if (f[0].tag === 0xa0) i = 1; // version
  const serial = slice(der, f[i]);
  let big = 0n;
  for (const b of serial) big = big * 256n + BigInt(b);
  const issuer = f[i + 2];
  const spkiTlv = f[i + 5];
  const sigRaw = slice(der, sigBits); // أول بايت = عدد البتات غير المستخدمة
  return {
    der,
    serialDecimal: big.toString(),
    issuerRfc2253: dnToString(der, issuer),
    spki: der.slice(spkiTlv.start, spkiTlv.end),
    signature: sigRaw.slice(1),
  };
}

/** يستخرج المفتاح الخاص الخام (32 بايت) من DER بصيغة SEC1 أو PKCS#8. */
export function parseEcPrivateKey(der: Uint8Array): Uint8Array {
  const top = readTlv(der, 0);
  const kids = children(der, top);
  // SEC1: SEQ { INTEGER 1, OCTET STRING(32), [0] params, [1] pubkey }
  if (kids[0].tag === 0x02 && kids[1]?.tag === 0x04 && kids[1].len === 32) return slice(der, kids[1]);
  // PKCS#8: SEQ { INTEGER 0, SEQ algId, OCTET STRING { SEC1 } }
  const oct = kids.find((k) => k.tag === 0x04);
  if (oct) return parseEcPrivateKey(slice(der, oct));
  throw new Error("ZATCA_KEY_FORMAT: unsupported EC private key encoding");
}
