// =============================================================
// levelsLogic.ts — تعديل جماعي لموقع الرف وحدود المخزون (حد إعادة الطلب/الأدنى/الأقصى). دوال نقية.
// لكل حقل وضع: keep (بلا تغيير) | set (تحديد قيمة) | clear (مسح). لا مسح بالخطأ: الافتراضي keep.
// الصنف الذي تنتج عنه حدود متناقضة (الأقصى أقل من الأدنى) يُتخطى بدل أن يُكتب.
// =============================================================
import type { BulkItem } from "./bulkLogic";

export type LvMode = "keep" | "set" | "clear";
export type LvOpts = { shelf: { mode: LvMode; value: string }; reorder: { mode: LvMode; value: string }; min: { mode: LvMode; value: string }; max: { mode: LvMode; value: string } };
export const EMPTY_LV: LvOpts = { shelf: { mode: "keep", value: "" }, reorder: { mode: "keep", value: "" }, min: { mode: "keep", value: "" }, max: { mode: "keep", value: "" } };
export const SHELF_MAX = 40;
export type LvField = "shelf" | "reorder" | "min" | "max";
export type LvErr = "SHELF_LEN" | "SHELF_EMPTY" | "NUM_INVALID" | null;

/** يتحقق من الخيارات قبل المعاينة. */
export function validateLevels(o: LvOpts): { field: LvField; err: Exclude<LvErr, null> } | null {
  if (o.shelf.mode === "set") { const v = o.shelf.value.trim(); if (!v) return { field: "shelf", err: "SHELF_EMPTY" }; if (v.length > SHELF_MAX) return { field: "shelf", err: "SHELF_LEN" }; }
  for (const f of ["reorder", "min", "max"] as const) {
    if (o[f].mode !== "set") continue; const raw = o[f].value.trim(); const n = Number(raw);
    if (raw === "" || !Number.isFinite(n) || n < 0) return { field: f, err: "NUM_INVALID" };
  }
  return null;
}
export const hasChange = (o: LvOpts): boolean => (["shelf", "reorder", "min", "max"] as const).some((f) => o[f].mode !== "keep");

export type LvRow = {
  id: number; code: string; name: string;
  old: { shelf: string; reorder: number | null; min: number | null; max: number | null };
  next: { shelf: string; reorder: number | null; min: number | null; max: number | null };
  patch: Record<string, string | number | null>; changed: boolean; skipped: "RANGE" | null;
};
const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

export function planLevels(items: BulkItem[], o: LvOpts): LvRow[] {
  return items.map((it) => {
    const old = { shelf: (it.shelf ?? "").trim(), reorder: num(it.reorder), min: num(it.min), max: num(it.max) };
    const next = { ...old };
    if (o.shelf.mode === "set") next.shelf = o.shelf.value.trim(); else if (o.shelf.mode === "clear") next.shelf = "";
    for (const f of ["reorder", "min", "max"] as const) { if (o[f].mode === "set") next[f] = r3(Number(o[f].value)); else if (o[f].mode === "clear") next[f] = null; }
    const patch: LvRow["patch"] = {};
    if (next.shelf !== old.shelf) patch.shelf_location = next.shelf || null;
    if (next.reorder !== old.reorder) patch.reorder_level = next.reorder;
    if (next.min !== old.min) patch.min_quantity = next.min;
    if (next.max !== old.max) patch.max_quantity = next.max;
    const bad = next.min != null && next.max != null && next.max < next.min;
    const changed = Object.keys(patch).length > 0 && !bad;
    return { id: it.id, code: it.code, name: it.name, old, next, patch: changed ? patch : {}, changed, skipped: bad ? "RANGE" : null };
  });
}
export const LV_ERR_TXT: Record<string, { en: string; ar: string }> = {
  SHELF_LEN: { en: `Shelf location is limited to ${SHELF_MAX} characters`, ar: `موقع الرف حتى ${SHELF_MAX} حرفًا` },
  SHELF_EMPTY: { en: "Enter the shelf location (or choose Clear)", ar: "أدخل موقع الرف (أو اختر مسح)" },
  NUM_INVALID: { en: "Enter a number of zero or more", ar: "أدخل رقمًا صفرًا أو أكثر" },
};
export const LV_SKIP_TXT: Record<string, { en: string; ar: string }> = { RANGE: { en: "Max is below Min — skipped", ar: "الأقصى أقل من الأدنى — تم التخطي" } };
