// =============================================================
// src/pages/settings/zatca/certExpiry.ts
// قراءة صلاحية شهادة X.509 (notBefore/notAfter) من cert_b64 في المتصفح — بلا مكتبات. الشهادة عامة؛ المفتاح الخاص لا يصل هنا.
// يتحمّل الترميز المزدوج (base64 لنص PEM/base64) ويعيد null لأي مدخل غير مفهوم بدل أن يرمي.
// =============================================================
type Tlv = { tag: number; start: number; end: number; next: number };

function readTlv(b: Uint8Array, pos: number): Tlv | null {
  if (pos + 2 > b.length) return null;
  const tag = b[pos]; let len = b[pos + 1]; let p = pos + 2;
  if (len & 0x80) {
    const n = len & 0x7f; if (n < 1 || n > 4 || p + n > b.length) return null;
    len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[p + i]; p += n;
  }
  if (p + len > b.length) return null;
  return { tag, start: p, end: p + len, next: p + len };
}

const isAsciiText = (b: Uint8Array): boolean => b.length > 0 && b.every((c) => c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127));
function fromB64(s: string): Uint8Array | null {
  try { const bin = atob(s.replace(/\s+/g, "")); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; } catch { return null; }
}
/** يفكّ الترميز حتى يصل إلى DER (يبدأ بـ SEQUENCE 0x30). */
export function certDer(raw: string | null | undefined): Uint8Array | null {
  let cur = (raw ?? "").trim(); if (!cur) return null;
  for (let round = 0; round < 4; round++) {
    cur = cur.replace(/-----(BEGIN|END)[^-]*-----/g, "").replace(/\s+/g, "");
    const b = fromB64(cur); if (!b || b.length < 4) return null;
    if (b[0] === 0x30) return b;
    if (!isAsciiText(b)) return null;
    cur = String.fromCharCode(...b);
  }
  return null;
}

function parseTime(b: Uint8Array, t: Tlv): string | null {
  const s = String.fromCharCode(...b.slice(t.start, t.end));
  let y: number, rest: string;
  if (t.tag === 0x17) { const m = /^(\d{2})(\d{10})Z$/.exec(s); if (!m) return null; const yy = Number(m[1]); y = yy >= 50 ? 1900 + yy : 2000 + yy; rest = m[2]; }
  else if (t.tag === 0x18) { const m = /^(\d{4})(\d{10})Z$/.exec(s); if (!m) return null; y = Number(m[1]); rest = m[2]; }
  else return null;
  const iso = `${String(y).padStart(4, "0")}-${rest.slice(0, 2)}-${rest.slice(2, 4)}T${rest.slice(4, 6)}:${rest.slice(6, 8)}:${rest.slice(8, 10)}Z`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

/** {notBefore, notAfter} بصيغة ISO (UTC)، أو null إن تعذّرت القراءة. */
export function certValidity(raw: string | null | undefined): { notBefore: string; notAfter: string } | null {
  const b = certDer(raw); if (!b) return null;
  const cert = readTlv(b, 0); if (!cert || cert.tag !== 0x30) return null;
  const tbs = readTlv(b, cert.start); if (!tbs || tbs.tag !== 0x30) return null;
  let pos = tbs.start; let idx = 0;
  // الإصدار [0] اختياري، ثم: serial · signature · issuer · validity
  const first = readTlv(b, pos); if (!first) return null; if (first.tag === 0xa0) pos = first.next;
  for (; idx < 4; idx++) {
    const t = readTlv(b, pos); if (!t) return null;
    if (idx === 3) {
      if (t.tag !== 0x30) return null;
      const nb = readTlv(b, t.start); if (!nb) return null; const na = readTlv(b, nb.next); if (!na) return null;
      const a = parseTime(b, nb), c = parseTime(b, na); return a && c ? { notBefore: a, notAfter: c } : null;
    }
    pos = t.next;
  }
  return null;
}

export type CertLevel = "none" | "unreadable" | "ok" | "soon" | "expired";
export const CERT_WARN_DAYS = 30;
/** الأيام المتبقية (سالبة = منتهية). */
export const daysLeft = (notAfterIso: string, now: Date): number => Math.floor((Date.parse(notAfterIso) - now.getTime()) / 86400000);
export function certLevel(raw: string | null | undefined, now: Date): { level: CertLevel; notAfter: string | null; days: number | null } {
  if (!raw || !raw.trim()) return { level: "none", notAfter: null, days: null };
  const v = certValidity(raw); if (!v) return { level: "unreadable", notAfter: null, days: null };
  const days = daysLeft(v.notAfter, now);
  return { level: days < 0 ? "expired" : days <= CERT_WARN_DAYS ? "soon" : "ok", notAfter: v.notAfter, days };
}
