// =============================================================
// loyaltyLogic.ts — منطق نقاط الولاء (دوال نقية قابلة للاختبار). الكسب والاستبدال الفعليان في القاعدة؛
// هذه الدوال للمعاينة والتحقق في الواجهة فقط.
// =============================================================
export type LoyaltySettings = { active: boolean; currency_per_point: number; point_value: number; min_redeem_points: number };
export const DEFAULT_SETTINGS: LoyaltySettings = { active: false, currency_per_point: 10, point_value: 0.1, min_redeem_points: 100 };
export type SettingsForm = { active: boolean; currencyPerPoint: string; pointValue: string; minRedeem: string };
export type SettingsErr = "cpp" | "value" | "min";

const num = (s: string): number => { const n = Number(String(s).replace(/,/g, "").trim()); return Number.isFinite(n) ? n : NaN; };

export const toForm = (s: LoyaltySettings): SettingsForm => ({ active: s.active, currencyPerPoint: String(s.currency_per_point), pointValue: String(s.point_value), minRedeem: String(s.min_redeem_points) });

export function validateSettings(f: SettingsForm): { ok: true; value: LoyaltySettings } | { ok: false; error: SettingsErr } {
  const cpp = num(f.currencyPerPoint); const pv = num(f.pointValue); const min = num(f.minRedeem);
  if (!(cpp > 0)) return { ok: false, error: "cpp" };
  if (!(pv >= 0)) return { ok: false, error: "value" };
  if (!(Number.isInteger(min) && min >= 0)) return { ok: false, error: "min" };
  return { ok: true, value: { active: f.active, currency_per_point: cpp, point_value: pv, min_redeem_points: min } };
}

/** نقاط فاتورة بمبلغ معيّن (نفس صيغة القاعدة: floor(المبلغ ÷ ريال لكل نقطة)) */
export function pointsFor(amount: number, currencyPerPoint: number): number {
  if (!(currencyPerPoint > 0) || !(amount > 0)) return 0;
  return Math.floor(amount / currencyPerPoint);
}
/** قيمة الخصم بالريال لعدد نقاط */
export function discountFor(points: number, pointValue: number): number {
  return Math.round(Math.max(0, points) * Math.max(0, pointValue) * 100) / 100;
}
/** قيمة الاستبدال تساوي كم % من المشتريات (معلومة تسويقية للمعاينة) */
export function cashbackPct(s: LoyaltySettings): number {
  return s.currency_per_point > 0 ? Math.round((s.point_value / s.currency_per_point) * 10000) / 100 : 0;
}

export type BalanceRow = { id: number; name: string; phone: string | null; points: number };
export function buildBalanceRows(customers: { id: number; name: string; phone: string | null }[], balances: { party_id: number; balance: number }[]): BalanceRow[] {
  const m = new Map(balances.map((b) => [b.party_id, b.balance]));
  return customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone, points: m.get(c.id) ?? 0 })).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, "ar"));
}
