// productPricing.ts — حسابات التسعير في نموذج الصنف (دوال نقية قابلة للاختبار).
// الدلالة المحفوظة في قاعدة البيانات لم تتغير: إما سعر بيع ثابت (selling_price) أو هامش خاص (margin_percent)،
// والآخر null. النموذج يعرض القيمة المشتقة فقط، ولا يخزّن الاثنين معًا.

export type PriceSource = 'selling' | 'margin' | null;

const r2 = (n: number): number => Math.round(n * 100) / 100;
const num = (s: string): number | null => {
  const t = s.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** سعر البيع المشتق من التكلفة والهامش (%). */
export function sellingFromMargin(cost: string, marginPct: string): number | null {
  const c = num(cost), m = num(marginPct);
  if (c == null || m == null || c < 0 || m < 0) return null;
  return r2(c * (1 + m / 100));
}

/** الهامش (%) المشتق من التكلفة وسعر البيع. */
export function marginFromSelling(cost: string, selling: string): number | null {
  const c = num(cost), s = num(selling);
  if (c == null || s == null || c <= 0 || s < 0) return null;
  return Math.round(((s - c) / c) * 1000) / 10;
}

export type ProfitInfo = { selling: number; profit: number; marginPct: number | null } | null;

/** ربح الوحدة المتوقع من المصدر الذي أدخله المستخدم. */
export function profitInfo(cost: string, selling: string, marginPct: string): ProfitInfo {
  const c = num(cost);
  if (c == null) return null;
  const s = num(selling) ?? sellingFromMargin(cost, marginPct);
  if (s == null) return null;
  return { selling: r2(s), profit: r2(s - c), marginPct: c > 0 ? Math.round(((s - c) / c) * 1000) / 10 : null };
}

/** مصدر السعر عند فتح صنف موجود. */
export function sourceOf(selling: string, margin: string): PriceSource {
  if (selling.trim() !== '') return 'selling';
  if (margin.trim() !== '') return 'margin';
  return null;
}
