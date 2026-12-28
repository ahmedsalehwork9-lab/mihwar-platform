// =============================================================
// bulkLogic.ts — خطط التعديل الجماعي للأصناف (أسعار / فئة / ماركة) + قالب الاستيراد. دوال نقية للمعاينة قبل الحفظ.
// لا حذف ولا تعديل للكميات أو القيود.
// =============================================================
export type BulkItem = { id: number; code: string; name: string; brand: string; category: string; cost: number; selling: number | null ; shelf?: string | null; reorder?: number | null; min?: number | null; max?: number | null };
export type PriceField = "selling" | "cost";
export type PriceMode = "pct" | "amount" | "set";
export type PriceOpts = { field: PriceField; mode: PriceMode; value: number; dir: "up" | "down"; round: 0 | 2 };
export type PricePlanRow = { id: number; code: string; name: string; oldValue: number | null; newValue: number; skipped: string | null };

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function validatePriceOpts(o: PriceOpts): string | null {
  if (!Number.isFinite(o.value) || o.value < 0) return "VALUE";
  if (o.mode === "pct" && o.dir === "down" && o.value > 100) return "PCT_RANGE";
  if (o.mode === "set" && o.value <= 0) return "SET_ZERO";
  return null;
}
export const PRICE_ERR_TXT: Record<string, { en: string; ar: string }> = {
  VALUE: { en: "Enter a valid non-negative value.", ar: "أدخل قيمة صحيحة غير سالبة." },
  PCT_RANGE: { en: "A decrease cannot exceed 100%.", ar: "لا يمكن أن يتجاوز الخفض 100%." },
  SET_ZERO: { en: "A fixed price must be greater than zero.", ar: "السعر الثابت يجب أن يكون أكبر من صفر." },
};

export function planPriceChange(items: BulkItem[], o: PriceOpts): PricePlanRow[] {
  return items.map((it) => {
    const old = o.field === "cost" ? it.cost : it.selling;
    const base = { id: it.id, code: it.code, name: it.name, oldValue: old };
    if (o.mode === "set") return { ...base, newValue: r2(o.value), skipped: old != null && r2(old) === r2(o.value) ? "SAME" : null };
    if (old == null) return { ...base, newValue: 0, skipped: "NO_PRICE" };   // لا سعر بيع محدد: لا نخمّن
    const delta = o.mode === "pct" ? old * (o.value / 100) : o.value;
    let nv = o.dir === "up" ? old + delta : old - delta;
    nv = o.round === 0 ? Math.round(nv) : r2(nv);
    if (nv < 0) nv = 0;
    return { ...base, newValue: nv, skipped: nv === r2(old) ? "SAME" : null };
  });
}
export const SKIP_TXT: Record<string, { en: string; ar: string }> = {
  SAME: { en: "No change", ar: "بلا تغيير" },
  NO_PRICE: { en: "No selling price set", ar: "لا يوجد سعر بيع محدد" },
};

export type TextPlanRow = { id: number; code: string; name: string; oldBrand: string; oldCategory: string; newBrand: string; newCategory: string; changed: boolean };
/** قيمة فارغة = لا تغيّر ذلك الحقل (لا مسح جماعي بالخطأ). */
export function planTextChange(items: BulkItem[], o: { brand: string; category: string }): TextPlanRow[] {
  const nb = o.brand.trim(); const nc = o.category.trim();
  return items.map((it) => {
    const newBrand = nb || it.brand; const newCategory = nc || it.category;
    return { id: it.id, code: it.code, name: it.name, oldBrand: it.brand, oldCategory: it.category, newBrand, newCategory, changed: newBrand !== it.brand || newCategory !== it.category };
  });
}

// ---- قالب استيراد الأصناف: الأعمدة بنفس ترتيب الاستيراد الحالي (الصف الأول رأس، والبيانات من الثاني) ----
export const ITEM_TEMPLATE_HEADERS = ["product_code", "product_name", "brand", "model", "quantity", "price", "visibility_scope", "barcode", "product_image_url", "shelf_location"] as const;
export const ITEM_TEMPLATE_HELP: { col: string; ar: string; en: string; required: boolean; example: string }[] = [
  { col: "product_code", ar: "كود الصنف (فريد)", en: "Item code (unique)", required: true, example: "ISU-8-97176-123-0" },
  { col: "product_name", ar: "اسم الصنف", en: "Item name", required: true, example: "فلتر زيت" },
  { col: "brand", ar: "الماركة", en: "Brand", required: false, example: "Isuzu" },
  { col: "model", ar: "الموديل", en: "Model", required: false, example: "NPR" },
  { col: "quantity", ar: "الكمية (رقم صحيح ≥ 0)", en: "Quantity (integer ≥ 0)", required: true, example: "10" },
  { col: "price", ar: "سعر التكلفة (≥ 0)", en: "Cost price (≥ 0)", required: true, example: "45.50" },
  { col: "visibility_scope", ar: "نطاق الظهور (اختياري)", en: "Visibility scope (optional)", required: false, example: "" },
  { col: "barcode", ar: "الباركود (اختياري)", en: "Barcode (optional)", required: false, example: "6281000000012" },
  { col: "product_image_url", ar: "رابط الصورة (اختياري)", en: "Image URL (optional)", required: false, example: "" },
  { col: "shelf_location", ar: "موقع الرف (اختياري، حتى 40 حرفًا؛ الخلية الفارغة لا تمسح الموقع الحالي)", en: "Shelf location (optional, max 40 chars; an empty cell keeps the current location)", required: false, example: "A-03-2" },
];
