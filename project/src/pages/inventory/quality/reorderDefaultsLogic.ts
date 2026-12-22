// =============================================================
// src/pages/inventory/quality/reorderDefaultsLogic.ts — حدود إعادة الطلب الافتراضية حسب التصنيف. دوال نقية.
// لا أرقام افتراضية من عندي: الكميات قرار تجاري، تُدخَل لكل تصنيف ويُترك الفارغ بلا تطبيق.
// يُطبَّق فقط على الأصناف المصنَّفة التي لا حد أدنى ولا حد إعادة طلب لها.
// =============================================================
import type { QItem } from "./qualityLogic";

export type DefaultsTable = Record<string, { min: string; reorder: string }>; // مفاتيح = اسم التصنيف كما هو، القيم نصوص حقول الإدخال
export type ParsedDefault = { min: number; reorder: number };
export type DefaultRow = { id: number; code: string; name: string; branchId: number; category: string; min: number; reorder: number };

const num = (s: string): number | null => { const t = String(s ?? "").replace(/[,\s٬]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))); if (t === "") return null; const n = Number(t); return Number.isFinite(n) ? n : null; };

/** يقرأ صف التصنيف: كلا الحقلين مطلوبان، reorder ≥ min ≥ 0. null = غير مكتمل أو غير صالح (يُتجاهل) */
export function parseDefault(e: { min: string; reorder: string } | undefined): ParsedDefault | null {
  if (!e) return null; const min = num(e.min), reorder = num(e.reorder);
  if (min == null || reorder == null || min < 0 || reorder < min) return null;
  return { min: Math.round(min * 1000) / 1000, reorder: Math.round(reorder * 1000) / 1000 };
}

export const needsLimits = (i: Pick<QItem, "reorderLevel" | "minQty">): boolean => i.reorderLevel == null && i.minQty == null;

/** التصنيفات الموجودة مع عدد الأصناف المحتاجة لحدود (مرتبة بالأكثر) */
export function categoryCounts(items: QItem[]): { category: string; total: number; missing: number }[] {
  const m = new Map<string, { total: number; missing: number }>();
  for (const i of items) { const c = i.category.trim(); if (!c) continue; const x = m.get(c) ?? { total: 0, missing: 0 }; x.total++; if (needsLimits(i)) x.missing++; m.set(c, x); }
  return [...m.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.missing - a.missing || a.category.localeCompare(b.category));
}

export function planDefaults(items: QItem[], table: DefaultsTable): { rows: DefaultRow[]; invalidCategories: string[] } {
  const parsed = new Map<string, ParsedDefault>(); const invalid: string[] = [];
  for (const [cat, e] of Object.entries(table)) {
    const touched = (e?.min ?? "").trim() !== "" || (e?.reorder ?? "").trim() !== "";
    const p = parseDefault(e); if (p) parsed.set(cat, p); else if (touched) invalid.push(cat);
  }
  const rows: DefaultRow[] = [];
  for (const i of items) {
    const c = i.category.trim(); const p = parsed.get(c); if (!p || !needsLimits(i)) continue;
    rows.push({ id: i.id, code: i.code, name: i.name, branchId: i.branchId, category: c, min: p.min, reorder: p.reorder });
  }
  return { rows, invalidCategories: invalid };
}
