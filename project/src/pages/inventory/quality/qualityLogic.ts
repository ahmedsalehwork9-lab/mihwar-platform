// =============================================================
// src/pages/inventory/quality/qualityLogic.ts — فحوصات جودة بيانات الأصناف + اقتراح أسعار البيع. دوال نقية.
// =============================================================
export type QItem = {
  id: number; branchId: number; code: string; name: string; brand: string; category: string; barcode: string; image: string;
  qty: number; cost: number; selling: number | null; marginPct: number | null; reorderLevel: number | null; minQty: number | null;
};

export type IssueKey = "stocked_no_price" | "negative_qty" | "stocked_zero_cost" | "no_cost" | "below_cost" | "no_price" | "no_category" | "no_barcode" | "no_reorder" | "no_brand" | "no_image";
export type Severity = "high" | "medium" | "low";

export const ISSUES: { key: IssueKey; sev: Severity; en: string; ar: string; hEn: string; hAr: string; scored?: false }[] = [
  { key: "stocked_no_price", sev: "high", en: "In stock, no selling price", ar: "برصيد وبلا سعر بيع", hEn: "Has quantity but no selling price or margin", hAr: "لديه رصيد ولا سعر بيع ولا هامش" },
  { key: "negative_qty", sev: "high", en: "Negative quantity", ar: "رصيد سالب", hEn: "Quantity is below zero", hAr: "الكمية أقل من صفر" },
  { key: "stocked_zero_cost", sev: "high", en: "In stock, zero cost", ar: "برصيد وتكلفة صفر", hEn: "Has quantity but cost is zero", hAr: "لديه رصيد وتكلفته صفر" },
  { key: "no_cost", sev: "medium", en: "Zero cost", ar: "تكلفة صفر", hEn: "Cost is zero (any quantity) — the first purchase or an opening balance will set it; margin-based prices cannot be calculated until then", hAr: "التكلفة صفر (أي رصيد) — تتحدد بأول شراء أو رصيد افتتاحي، ولا يمكن حساب سعر البيع بالهامش قبلها" },
  { key: "below_cost", sev: "high", en: "Selling below cost", ar: "سعر البيع أقل من التكلفة", hEn: "Effective price is below cost", hAr: "السعر الفعلي أقل من التكلفة" },
  { key: "no_price", sev: "medium", en: "No selling price", ar: "بلا سعر بيع", hEn: "No selling price or margin (any quantity)", hAr: "بلا سعر بيع ولا هامش (أي رصيد)" },
  { key: "no_category", sev: "medium", en: "No category", ar: "بلا تصنيف", hEn: "Category is empty", hAr: "التصنيف فارغ" },
  { key: "no_reorder", sev: "medium", en: "No reorder level", ar: "بلا حد إعادة طلب", hEn: "No reorder level or minimum", hAr: "لا حد إعادة طلب ولا حد أدنى" },
  { key: "no_barcode", sev: "low", scored: false, en: "Barcode not stored", ar: "باركود غير مخزَّن", hEn: "No stored barcode; the system generates a fallback from branch + code, so scanning still works (not counted in the score)", hAr: "لا باركود مخزَّن؛ يولّد النظام باركودًا احتياطيًا من الفرع والكود فيعمل المسح (لا يدخل في نسبة الاكتمال)" },
  { key: "no_brand", sev: "low", en: "No brand", ar: "بلا ماركة", hEn: "Brand is empty", hAr: "الماركة فارغة" },
  { key: "no_image", sev: "low", en: "No image", ar: "بلا صورة", hEn: "Image is empty", hAr: "الصورة فارغة" },
];

const r2 = (n: number): number => Math.round(n * 100) / 100;
const blank = (s: string): boolean => s.trim() === "";

/** السعر الفعلي: سعر ثابت وإلا من الهامش، وإلا لا شيء */
export function effectivePrice(i: Pick<QItem, "cost" | "selling" | "marginPct">): number | null {
  if (i.selling != null) return i.selling;
  if (i.marginPct != null && i.cost > 0) return r2(i.cost * (1 + i.marginPct / 100));
  return null;
}
const hasPriceSource = (i: Pick<QItem, "selling" | "marginPct">): boolean => i.selling != null || i.marginPct != null;

export function issuesOf(i: QItem): IssueKey[] {
  const out: IssueKey[] = [];
  const stocked = i.qty > 0, noPrice = !hasPriceSource(i);
  if (stocked && noPrice) out.push("stocked_no_price");
  if (i.qty < 0) out.push("negative_qty");
  if (stocked && !(i.cost > 0)) out.push("stocked_zero_cost");
  if (!(i.cost > 0) && !stocked) out.push("no_cost");
  const eff = effectivePrice(i);
  if (eff != null && i.cost > 0 && eff < i.cost) out.push("below_cost");
  if (noPrice) out.push("no_price");
  if (blank(i.category)) out.push("no_category");
  if (i.reorderLevel == null && i.minQty == null) out.push("no_reorder");
  if (blank(i.barcode)) out.push("no_barcode");
  if (blank(i.brand)) out.push("no_brand");
  if (blank(i.image)) out.push("no_image");
  return out;
}

export type Summary = { total: number; counts: Record<IssueKey, number>; stockedValue: number; clean: number; score: number };

/** نسبة الاكتمال = متوسط اكتمال الفحوصات على كل الأصناف (0..100) */
export function summarize(items: QItem[]): Summary {
  const counts = Object.fromEntries(ISSUES.map((x) => [x.key, 0])) as Record<IssueKey, number>;
  let clean = 0, stockedValue = 0;
  for (const it of items) { const is = issuesOf(it); if (!is.filter((k) => ISSUES.find((x) => x.key === k)?.scored !== false).length) clean++; for (const k of is) counts[k]++; if (it.qty > 0 && it.cost > 0) stockedValue += it.qty * it.cost; }
  const scoredIssues = ISSUES.filter((x) => x.scored !== false);
  const total = items.length; const fails = scoredIssues.reduce((s, x) => s + counts[x.key], 0);
  const score = total === 0 ? 100 : Math.round((1 - fails / (total * scoredIssues.length)) * 1000) / 10;
  return { total, counts, stockedValue: r2(stockedValue), clean, score };
}

export const filterByIssue = (items: QItem[], key: IssueKey | "all"): QItem[] => (key === "all" ? items : items.filter((i) => issuesOf(i).includes(key)));

export type RoundMode = "none" | "0.5" | "1";
export type PriceMethod = "sibling" | "tiers" | "flat";
export type SuggestRow = { id: number; code: string; name: string; branchId: number; qty: number; cost: number; newPrice: number | null; skipped: "no_cost" | "has_price" | "below_cost" | null; method?: PriceMethod; ratio?: number };

export const roundTo = (n: number, m: RoundMode): number => (m === "none" ? r2(n) : m === "1" ? Math.ceil(n - 1e-9) : Math.ceil(n * 2 - 1e-9) / 2);

/** اقتراح سعر بيع (تكلفة × (1 + هامش)) للأصناف التي لا مصدر سعر لها. التقريب دائمًا لأعلى فلا ينزل السعر عن الهامش المطلوب. */
export function suggestPrices(items: QItem[], marginPct: number, mode: RoundMode, onlyStocked = true): SuggestRow[] {
  if (!(marginPct >= 0) || !Number.isFinite(marginPct)) return [];
  const rows: SuggestRow[] = [];
  for (const i of items) {
    if (onlyStocked && !(i.qty > 0)) continue;
    const base = { id: i.id, code: i.code, name: i.name, branchId: i.branchId, qty: i.qty, cost: i.cost };
    if (hasPriceSource(i)) { rows.push({ ...base, newPrice: null, skipped: "has_price" }); continue; }
    if (!(i.cost > 0)) { rows.push({ ...base, newPrice: null, skipped: "no_cost" }); continue; }
    rows.push({ ...base, newPrice: roundTo(i.cost * (1 + marginPct / 100), mode), skipped: null });
  }
  return rows;
}

/** الصفوف التي ستُطبَّق فعلًا */
export const applicable = (rows: SuggestRow[]): SuggestRow[] => rows.filter((r) => r.skipped == null && r.newPrice != null && r.newPrice > 0);

// ---------------------------------------------------------------
// تسعير الكتالوج: (1) سعر الصنف نفسه (نفس الكود) في فرع آخر بنفس معامل السعر÷التكلفة، (2) هامش حسب شريحة التكلفة، (3) هامش ثابت.
// ---------------------------------------------------------------
export type Tier = { upTo: number | null; margin: number }; // upTo: التكلفة أقل من هذا الحد؛ null = ما فوق. margin بالنسبة المئوية فوق التكلفة.
/** الوسيط الفعلي لتسعير فرع 72 عندك (السعر÷التكلفة: 2.50 / 2.25 / 1.88 / 1.58 / 1.46). تُعدَّل من الواجهة. */
export const DEFAULT_TIERS: Tier[] = [{ upTo: 10, margin: 150 }, { upTo: 30, margin: 125 }, { upTo: 100, margin: 88 }, { upTo: 300, margin: 58 }, { upTo: null, margin: 46 }];

export const validTiers = (t: Tier[]): boolean => t.length > 0 && t.every((x, i) => Number.isFinite(x.margin) && x.margin >= 0 && (i === t.length - 1 ? x.upTo === null : x.upTo !== null && x.upTo > 0 && (i === 0 || x.upTo > (t[i - 1].upTo as number))));
export function tierMargin(cost: number, tiers: Tier[]): number | null {
  if (!(cost > 0) || !validTiers(tiers)) return null;
  for (const t of tiers) if (t.upTo === null || cost < t.upTo) return t.margin;
  return null;
}

const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const codeKey = (c: string): string => c.trim().replace(/\s+/g, " ").toLowerCase();

/** معامل السعر÷التكلفة لنفس الكود في فروع أخرى (الوسيط إن تعددت). فقط للأصناف المسعَّرة بتكلفة موجبة وبمعامل ≥ 1. */
export function siblingRatios(all: QItem[]): Map<string, { ratio: number; branches: Set<number> }> {
  const by = new Map<string, { ratios: number[]; branches: Set<number> }>();
  for (const i of all) {
    const eff = effectivePrice(i); if (eff == null || !(i.cost > 0) || eff < i.cost) continue;
    const k = codeKey(i.code); if (!k) continue; let g = by.get(k); if (!g) { g = { ratios: [], branches: new Set() }; by.set(k, g); }
    g.ratios.push(eff / i.cost); g.branches.add(i.branchId);
  }
  const out = new Map<string, { ratio: number; branches: Set<number> }>();
  for (const [k, g] of by) out.set(k, { ratio: median(g.ratios), branches: g.branches });
  return out;
}

export type PlanOpts = { method: "tiers" | "flat"; flatMargin: number; tiers: Tier[]; useSibling: boolean; mode: RoundMode; onlyStocked: boolean };

/** خطة التسعير. `all` = أصناف كل الفروع (مصدر النظائر)، `items` = ما سيُسعَّر (قد يكون فرعًا واحدًا). لا يُسعَّر ما له سعر/هامش، ولا ما سيصبح أقل من تكلفته. */
export function planPrices(items: QItem[], all: QItem[], o: PlanOpts): SuggestRow[] {
  const sib = o.useSibling ? siblingRatios(all) : new Map<string, { ratio: number; branches: Set<number> }>();
  const rows: SuggestRow[] = [];
  for (const i of items) {
    if (o.onlyStocked && !(i.qty > 0)) continue;
    const base = { id: i.id, code: i.code, name: i.name, branchId: i.branchId, qty: i.qty, cost: i.cost };
    if (hasPriceSource(i)) { rows.push({ ...base, newPrice: null, skipped: "has_price" }); continue; }
    if (!(i.cost > 0)) { rows.push({ ...base, newPrice: null, skipped: "no_cost" }); continue; }
    let method: PriceMethod | null = null; let ratio = 0;
    const s = o.useSibling ? sib.get(codeKey(i.code)) : undefined;
    const other = s && [...s.branches].some((b) => b !== i.branchId);
    if (s && other) { method = "sibling"; ratio = s.ratio; }
    else if (o.method === "tiers") { const m = tierMargin(i.cost, o.tiers); if (m != null) { method = "tiers"; ratio = 1 + m / 100; } }
    else if (o.flatMargin >= 0 && Number.isFinite(o.flatMargin)) { method = "flat"; ratio = 1 + o.flatMargin / 100; }
    if (method == null) { rows.push({ ...base, newPrice: null, skipped: "no_cost" }); continue; }
    const price = roundTo(i.cost * ratio, o.mode);
    if (price < i.cost) { rows.push({ ...base, newPrice: null, skipped: "below_cost", method, ratio }); continue; }
    rows.push({ ...base, newPrice: price, skipped: null, method, ratio: Math.round((price / i.cost) * 100) / 100 });
  }
  return rows;
}
