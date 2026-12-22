// =============================================================
// src/pages/accounting/integrity/integrityAlert.ts
// تنبيه سلامة البيانات للوحة التحكم (منطق نقي): تلخيص نتائج الفحوص، تخزين مؤقت ساعة لكل مؤسسة، وصياغة بند «تحتاج انتباهك».
// يستعمل نفس runChecks للشاشة فلا يختلف الرقم بين اللوحة والشاشة.
// =============================================================
import { orderChecks, type Check } from "./integrityLogic";

export type AlertTop = { id: string; titleAr: string; titleEn: string; sev: "error" | "warn"; count: number };
export type IntegrityAlert = { at: number; errors: number; warns: number; top: AlertTop | null };
export const ALERT_TTL_MS = 60 * 60 * 1000;
export const alertKey = (orgId: number): string => `integrity-alert:v1:${orgId}`;

/** عدد الفحوص الفاشلة (أخطاء/تحذيرات؛ المعلومات لا تُنبّه) وأخطرها. */
export function summarizeAlert(cs: Check[], now: number): IntegrityAlert {
  const bad = orderChecks(cs).filter((c) => c.count > 0 && (c.sev === "error" || c.sev === "warn"));
  const errors = bad.filter((c) => c.sev === "error").length, warns = bad.length - errors; const t = bad[0];
  return { at: now, errors, warns, top: t ? { id: t.id, titleAr: t.titleAr, titleEn: t.titleEn, sev: t.sev as "error" | "warn", count: t.count } : null };
}
export function parseAlert(raw: string | null): IntegrityAlert | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<IntegrityAlert>;
    if (!v || typeof v.at !== "number" || typeof v.errors !== "number" || typeof v.warns !== "number") return null;
    const top = v.top && typeof v.top === "object" && typeof v.top.id === "string" ? v.top : null;
    return { at: v.at, errors: v.errors, warns: v.warns, top: top as AlertTop | null };
  } catch { return null; }
}
export const isFresh = (a: IntegrityAlert | null, now: number): boolean => !!a && now - a.at >= 0 && now - a.at < ALERT_TTL_MS;
export const alertCount = (a: IntegrityAlert | null): number => (a ? a.errors + a.warns : 0);
/** السطر الفرعي تحت البند (أخطر فحص)، مع «+N أخرى». */
export function alertSub(a: IntegrityAlert | null, ar: boolean): string {
  if (!a || !a.top) return "";
  const rest = alertCount(a) - 1; const name = ar ? a.top.titleAr : a.top.titleEn;
  return `${name} (${a.top.count})${rest > 0 ? (ar ? ` · +${rest} أخرى` : ` · +${rest} more`) : ""}`;
}
export const alertHasErrors = (a: IntegrityAlert | null): boolean => !!a && a.errors > 0;
