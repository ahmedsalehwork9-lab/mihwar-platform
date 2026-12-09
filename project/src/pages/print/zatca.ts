// =============================================================
// src/pages/print/zatca.ts
// رمز QR للفاتورة الضريبية المبسّطة — المرحلة الأولى (الإصدار) من هيئة الزكاة والضريبة والجمارك.
// TLV (وسم، طول، قيمة) ثم Base64: 1 اسم البائع، 2 الرقم الضريبي، 3 الوقت ISO-8601، 4 الإجمالي شامل الضريبة، 5 مبلغ الضريبة.
// الرسم محلي بلا خدمات خارجية (مكتبة qrcode-generator) ويُنتج SVG مضمّنًا.
// =============================================================
import qrcode from "qrcode-generator";

export type ZatcaInput = { seller: string; vatNumber: string; timestamp: string; total: number; vat: number };

const enc = new TextEncoder();
function tlv(tag: number, value: string): number[] {
  const b = enc.encode(value);
  if (b.length > 255) throw new RangeError("zatca: field too long");
  return [tag, b.length, ...b];
}
const fixed2 = (n: number): string => (Math.round((Number(n) + Number.EPSILON) * 100) / 100).toFixed(2);

export function zatcaBytes(i: ZatcaInput): Uint8Array {
  return Uint8Array.from([...tlv(1, i.seller), ...tlv(2, i.vatNumber), ...tlv(3, i.timestamp), ...tlv(4, fixed2(i.total)), ...tlv(5, fixed2(i.vat))]);
}
export function zatcaBase64(i: ZatcaInput): string {
  const bytes = zatcaBytes(i); let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
/** الرقم الضريبي السعودي: 15 رقمًا يبدأ وينتهي بـ 3. */
export const isSaudiVatNumber = (v: string | null | undefined): boolean => /^3\d{13}3$/.test((v ?? "").trim());

/** SVG للـ QR (مستوى تصحيح M، مصفوفة تلقائية). */
export function qrSvg(text: string, px = 110): string {
  const q = qrcode(0, "M"); q.addData(text, "Byte"); q.make();
  const n = q.getModuleCount(); let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  const s = n + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** كتلة QR جاهزة للإدراج، أو سلسلة فارغة إذا نقصت بيانات البائع (لا نطبع رمزًا غير صالح). */
export function zatcaQrHTML(i: ZatcaInput | null): string {
  if (!i || !i.seller.trim() || !i.vatNumber.trim()) return "";
  return `<div data-zatca-qr style="break-inside:avoid">${qrSvg(zatcaBase64(i), 110)}</div>`;
}

/** رمز الزكاة (المرحلة 1) خاص بالمملكة: لا يُطبع إلا لمنشأة دولتها SA ولها رقم ضريبي. */
export function qrAllowed(org: { country?: string | null; tax_number?: string | null }): boolean {
  return (org.country ?? "").toUpperCase() === "SA" && !!(org.tax_number ?? "").trim();
}

/** QR كـ data URL (SVG) للاستعمال في <img src> — بلا خدمات خارجية وبلا اتصال. */
export function qrDataUrl(text: string, px = 300): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(text, px))}`;
}

/**
 * عنوان الفاتورة حسب المشتري: بوجود رقم ضريبي للمشتري تكون «فاتورة ضريبية» (قياسية B2B)،
 * وبدونه «فاتورة ضريبية مبسطة» (B2C). الإشعارات (دائن/مدين) وسائر المستندات لا تتأثر.
 */
export function invoiceTitle(buyerVat: string | null | undefined, suffix?: { en: string; ar: string }): { en: string; ar: string } {
  const std = !!(buyerVat ?? "").trim();
  const en = std ? "Tax Invoice" : "Simplified Tax Invoice"; const ar = std ? "فاتورة ضريبية" : "فاتورة ضريبية مبسطة";
  return suffix ? { en: `${en} — ${suffix.en}`, ar: `${ar} — ${suffix.ar}` } : { en, ar };
}

/** وقت الإصدار HH:MM بتوقيت جهاز العرض (المطلوب في الفاتورة الضريبية: تاريخ ووقت الإصدار). null إن لم يتوفر وقت صالح. */
export function issueTime(createdAt: string | null | undefined): string | null {
  const t = createdAt ? Date.parse(createdAt) : NaN; if (Number.isNaN(t)) return null;
  const d = new Date(t); const p = (n: number): string => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * نواقص بيانات المشتري في الفاتورة القياسية (B2B): إذا كان للعميل رقم ضريبي فالفاتورة قياسية
 * ويلزم اسم المشتري وعنوانه. تُرجع أسماء الحقول الناقصة (فارغة = لا نواقص أو الفاتورة مبسطة).
 */
export function standardInvoiceGaps(buyer: { name?: string | null; tax_number?: string | null; address?: string | null } | null | undefined): Array<"name" | "address"> {
  if (!buyer || !(buyer.tax_number ?? "").trim()) return [];
  const gaps: Array<"name" | "address"> = [];
  if (!(buyer.name ?? "").trim()) gaps.push("name");
  if (!(buyer.address ?? "").trim()) gaps.push("address");
  return gaps;
}

/** طابع زمني ISO للـ QR من وقت إنشاء الفاتورة؛ يرجع لمنتصف ليل التاريخ إن لم يتوفر وقت صالح. */
export function qrTimestamp(createdAt: string | null | undefined, date: string): string {
  const t = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isNaN(t) ? `${date}T00:00:00Z` : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}
