// =============================================================
// src/pages/accounting/vat/vatManualLogic.ts — منطق نقي لحفظ الخانات اليدوية للإقرار على الخادم.
// =============================================================
import { EMPTY_MANUAL, type Manual } from "./vatLogic";

const KEYS = Object.keys(EMPTY_MANUAL) as (keyof Manual)[];
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** يحوّل JSON القادم من الخادم/المتصفح إلى Manual سليم: مفاتيح معروفة وأرقام منتهية فقط */
export function toManual(raw: unknown): Manual {
  const out: Manual = { ...EMPTY_MANUAL };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const k of KEYS) { const v = (raw as Record<string, unknown>)[k]; const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN; if (Number.isFinite(n)) out[k] = r2(n); }
  return out;
}

/** الحمولة المرسلة للخادم: القيم غير الصفرية فقط */
export function manualPayload(m: Manual): Record<string, number> {
  const p: Record<string, number> = {};
  for (const k of KEYS) { const n = r2(Number(m[k]) || 0); if (n !== 0) p[k] = n; }
  return p;
}

export const hasManualValues = (m: Manual): boolean => Object.keys(manualPayload(m)).length > 0;
export const manualEqual = (a: Manual, b: Manual): boolean => KEYS.every((k) => r2(Number(a[k]) || 0) === r2(Number(b[k]) || 0));

/** الفترة مغلقة لهذا الإقرار إذا تقاطعت مع الإقفال (نفس قاعدة الخادم: from <= lock_through) */
export const periodLocked = (from: string, lock: string | null): boolean => !!lock && from <= lock;

/** هل ننقل قيم المتصفح للخادم؟ فقط إذا لا صف على الخادم، وفي المتصفح قيم، والفترة غير مغلقة */
export const shouldMigrate = (serverRow: boolean, local: Manual, locked: boolean): boolean => !serverRow && !locked && hasManualValues(local);
