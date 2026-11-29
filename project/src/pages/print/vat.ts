// =============================================================
// src/pages/print/vat.ts
// إعداد ضريبة القيمة المضافة المركزي للمستندات المطبوعة والقوالب الجديدة.
// المستندات التاريخية تحتفظ بنسبتها المخزّنة (inv.tax_rate) ولا تُعاد حسابها هنا.
// =============================================================
export const DEFAULT_VAT_RATE = 15;

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** نسبة الضريبة المستعملة للعرض: المخزّنة إن كانت صالحة، وإلا الافتراضية المركزية. */
export function effectiveRate(stored: number | null | undefined, fallback: number = DEFAULT_VAT_RATE): number {
  if (stored == null) return fallback;
  const n = Number(stored);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}
export const vatOf = (net: number, rate: number = DEFAULT_VAT_RATE): number => r2(net * rate / 100);
/** فصل مبلغ شامل الضريبة إلى صافٍ وضريبة. */
export function splitInclusive(gross: number, rate: number = DEFAULT_VAT_RATE): { net: number; vat: number } {
  const net = r2(gross / (1 + rate / 100));
  return { net, vat: r2(gross - net) };
}
