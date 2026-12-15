// =============================================================
// creditLimitLogic.ts — حد ائتمان العميل (دوال نقية).
// الانكشاف = الرصيد الحالي + الجزء الآجل من الفاتورة الجديدة. التنبيه لا يمنع: يطلب تأكيدًا.
// =============================================================
export type LimitStatus = "none" | "ok" | "near" | "exceeded";
export type LimitCheck = { status: LimitStatus; limit: number; exposure: number; over: number; remaining: number; usedPct: number };
export const NEAR_PCT = 80;
const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** تحويل مدخل الحقل إلى حد صالح: فارغ/صفر/سالب → null (بلا حد) */
export function parseLimit(v: unknown): number | null {
  if (v === "" || v == null) return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? r2(n) : null;
}

export function checkLimit(limit: number | null | undefined, balance: number | null | undefined, newCredit = 0): LimitCheck {
  const lim = parseLimit(limit);
  const exposure = r2((Number(balance) || 0) + Math.max(0, Number(newCredit) || 0));
  if (lim == null) return { status: "none", limit: 0, exposure, over: 0, remaining: 0, usedPct: 0 };
  const over = r2(Math.max(0, exposure - lim));
  const usedPct = Math.round((Math.max(0, exposure) / lim) * 1000) / 10;
  const status: LimitStatus = exposure > lim + 0.004 ? "exceeded" : usedPct >= NEAR_PCT ? "near" : "ok";
  return { status, limit: lim, exposure, over, remaining: r2(Math.max(0, lim - exposure)), usedPct };
}
