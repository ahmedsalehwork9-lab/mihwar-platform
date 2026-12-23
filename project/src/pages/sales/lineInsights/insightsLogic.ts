// =============================================================
// insightsLogic.ts — خيارات قائمة السطر بحسب الصلاحيات (دوال نقية).
// =============================================================
export type InsightTab = "movement" | "branches" | "alternatives" | "prices" | "cost";
export const TAB_ORDER: InsightTab[] = ["movement", "prices", "branches", "alternatives", "cost"];
export type InsightCaps = { movement: boolean; cost: boolean };

/** الخيارات المتاحة: حركة الصنف بصلاحيتها، والتكلفة والهامش فقط عند عرض الهامش، والباقي دائمًا */
export function availableTabs(c: InsightCaps): InsightTab[] {
  return TAB_ORDER.filter((x) => (x === "movement" ? c.movement : x === "cost" ? c.cost : true));
}
export const TAB_LABEL: Record<InsightTab, { en: string; ar: string }> = {
  movement: { en: "Item movement", ar: "حركة الصنف" }, prices: { en: "Previous prices", ar: "أسعار سابقة" }, branches: { en: "Other branches", ar: "الفروع الأخرى" },
  alternatives: { en: "Alternatives", ar: "البدائل" }, cost: { en: "Cost & margin", ar: "التكلفة والهامش" },
};
