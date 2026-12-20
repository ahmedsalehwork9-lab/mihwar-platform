// كتابة DER الدنيا اللازمة لطلب الشهادة (CSR) ومفتاح SEC1. بلا اعتماديات.
const enc = new TextEncoder();
export const cat = (...a: Uint8Array[]): Uint8Array => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
function len(n: number): Uint8Array { if (n < 128) return Uint8Array.of(n); const b: number[] = []; for (let v = n; v > 0; v >>= 8) b.unshift(v & 255); return Uint8Array.of(0x80 | b.length, ...b); }
export const tlv = (tag: number, v: Uint8Array): Uint8Array => cat(Uint8Array.of(tag), len(v.length), v);
export const seq = (...c: Uint8Array[]) => tlv(0x30, cat(...c));
export const set = (...c: Uint8Array[]) => tlv(0x31, cat(...c));
export const int = (n: number) => tlv(0x02, Uint8Array.of(n));
export const octet = (v: Uint8Array) => tlv(0x04, v);
export const bitString = (v: Uint8Array) => tlv(0x03, cat(Uint8Array.of(0), v));
export const utf8 = (s: string) => tlv(0x0c, enc.encode(s));
export const printable = (s: string) => tlv(0x13, enc.encode(s));
export const ctx = (n: number, v: Uint8Array, constructed = true) => tlv((constructed ? 0xa0 : 0x80) | n, v);
export function oid(dotted: string): Uint8Array {
  const p = dotted.split(".").map(Number); const out: number[] = [p[0] * 40 + p[1]];
  for (const x of p.slice(2)) { const b = [x & 127]; for (let v = x >> 7; v > 0; v >>= 7) b.unshift((v & 127) | 128); out.push(...b); }
  return tlv(0x06, Uint8Array.from(out));
}
