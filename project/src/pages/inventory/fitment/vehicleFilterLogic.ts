// =============================================================
// vehicleFilterLogic.ts — منطق فلتر المركبة داخل بحث الأصناف (عروض الأسعار والفواتير). دوال نقية.
// الحالة: ماركة/طراز/سنة (نصوص فارغة = غير محددة). النتيجة: أكواد الأصناف المناسبة (بحالة أحرفها كما خُزّنت + مفاتيح صغيرة للمقارنة).
// =============================================================
import { normAr, rowFits, type FitRow, type Vehicle } from "./fitmentLogic";

export type VState = { make: string; model: string; year: string };
export const EMPTY_V: VState = { make: "", model: "", year: "" };
export const vActive = (s: VState): boolean => !!(s.make || s.model || s.year);
export function toVehicle(s: VState): Vehicle {
  const y = Number(s.year);
  return { make: s.make || undefined, model: s.model || undefined, year: s.year && Number.isInteger(y) ? y : null };
}
export type VCodes = { keys: Set<string>; list: string[] };
export function vehicleCodes(rows: FitRow[], s: VState): VCodes {
  const v = toVehicle(s); const keys = new Set<string>(); const list: string[] = [];
  for (const r of rows) { if (!rowFits(r, v)) continue; const k = r.code.trim().toLowerCase(); if (!k || keys.has(k)) continue; keys.add(k); list.push(r.code.trim()); }
  return { keys, list };
}
/** يُبقي من نتائج البحث الأصناف التي كودها ضمن المفاتيح (دون اعتبار حالة الأحرف). */
export const filterByCodes = <T extends { product_code: string | null }>(items: T[], keys: Set<string>): T[] => items.filter((p) => keys.has((p.product_code ?? "").trim().toLowerCase()));
/** بعد تغيير الماركة/الطراز: تُصفَّر الاختيارات التي لم تعد صالحة. */
export function reconcile(rows: FitRow[], s: VState, makes: string[], models: string[], years: number[]): VState {
  const has = (arr: string[], x: string): boolean => !x || arr.some((a) => normAr(a) === normAr(x));
  const make = has(makes, s.make) ? s.make : ""; const model = make === s.make && has(models, s.model) ? s.model : "";
  const year = model === s.model && (!s.year || years.includes(Number(s.year))) ? s.year : "";
  void rows; return { make, model, year };
}
export const chunkList = <T,>(a: T[], n: number): T[][] => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
