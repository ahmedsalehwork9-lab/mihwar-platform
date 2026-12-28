// =============================================================
// priceListLogic.ts — قوائم الأسعار لعروض الأسعار. دوال نقية.
// القاعدة: (الكل | فئة | ماركة) + حد أدنى للكمية + نسبة فوق/تحت سعر البيع (سالب = خصم).
// الاختيار: الأكثر تخصيصًا أولًا (ماركة ثم فئة ثم الكل)، ثم أعلى حد كمية تحقّقه الكمية. السعر الأساس = سعر البيع المسجَّل (لا يُستعمل سعر التكلفة).
// =============================================================
export type MatchKind = "all" | "category" | "brand";
export type PLRule = { matchKind: MatchKind; matchValue: string; minQty: number; pct: number };
export type PriceList = { id: number; name: string; notes: string; active: boolean; rules: PLRule[] };
export type Base = { category: string; brand: string; selling: number | null };
export type PlanLine = { key: string; productId: number | null; qty: number; price: number };
export type PlanRow = { key: string; oldPrice: number; newPrice: number; rule: PLRule | null; skipped: "NO_PRODUCT" | "NO_BASE" | "NO_RULE" | "SAME" | null };

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const norm = (s: string): string => s.trim().toLowerCase();
const SPEC: Record<MatchKind, number> = { brand: 3, category: 2, all: 1 };

export function validateList(l: { name: string; rules: PLRule[] }): string | null {
  if (!l.name.trim()) return "NAME";
  if (l.name.trim().length > 80) return "NAME_LEN";
  if (l.rules.length === 0) return "NO_RULES";
  if (l.rules.length > 200) return "TOO_MANY";
  const seen = new Set<string>();
  for (const r of l.rules) {
    if (r.matchKind !== "all" && !r.matchValue.trim()) return "VALUE";
    if (!(r.minQty > 0)) return "MIN_QTY";
    if (!Number.isFinite(r.pct) || r.pct < -100 || r.pct > 1000) return "PCT";
    const k = `${r.matchKind}|${r.matchKind === "all" ? "" : norm(r.matchValue)}|${r.minQty}`; if (seen.has(k)) return "DUP"; seen.add(k);
  }
  return null;
}
export const LIST_ERR_TXT: Record<string, { en: string; ar: string }> = {
  NAME: { en: "Name is required.", ar: "الاسم مطلوب." }, NAME_LEN: { en: "Name is limited to 80 characters.", ar: "الاسم حتى 80 حرفًا." },
  NO_RULES: { en: "Add at least one rule.", ar: "أضف قاعدة واحدة على الأقل." }, TOO_MANY: { en: "At most 200 rules.", ar: "حتى 200 قاعدة." },
  VALUE: { en: "Choose the category or brand for each rule.", ar: "اختر الفئة أو الماركة لكل قاعدة." }, MIN_QTY: { en: "Minimum quantity must be above 0.", ar: "الحد الأدنى للكمية يجب أن يكون أكبر من 0." },
  PCT: { en: "Percentage must be between -100 and 1000.", ar: "النسبة بين -100 و1000." }, DUP: { en: "Duplicate rule (same target and quantity).", ar: "قاعدة مكررة (نفس الهدف ونفس الكمية)." },
};

/** أفضل قاعدة لصنف وكمية، أو null. */
export function pickRule(rules: PLRule[], b: { category: string; brand: string }, qty: number): PLRule | null {
  let best: PLRule | null = null;
  for (const r of rules) {
    if (!(qty >= r.minQty)) continue;
    if (r.matchKind === "brand" && norm(r.matchValue) !== norm(b.brand)) continue;
    if (r.matchKind === "category" && norm(r.matchValue) !== norm(b.category)) continue;
    if (!best || SPEC[r.matchKind] > SPEC[best.matchKind] || (SPEC[r.matchKind] === SPEC[best.matchKind] && r.minQty > best.minQty)) best = r;
  }
  return best;
}
export const priceWith = (base: number, pct: number): number => Math.max(0, r2(base * (1 + pct / 100)));

export function planApply(lines: PlanLine[], bases: Map<number, Base>, rules: PLRule[]): PlanRow[] {
  return lines.map((l): PlanRow => {
    const row = { key: l.key, oldPrice: l.price, newPrice: l.price, rule: null as PLRule | null };
    if (l.productId == null) return { ...row, skipped: "NO_PRODUCT" };
    const b = bases.get(l.productId); if (!b || b.selling == null || !(b.selling > 0)) return { ...row, skipped: "NO_BASE" };
    const rule = pickRule(rules, b, l.qty > 0 ? l.qty : 1); if (!rule) return { ...row, skipped: "NO_RULE" };
    const np = priceWith(b.selling, rule.pct);
    return { ...row, newPrice: np, rule, skipped: np === r2(l.price) ? "SAME" : null };
  });
}
export const SKIP_TXT: Record<string, { en: string; ar: string }> = {
  NO_PRODUCT: { en: "Free line (no item)", ar: "بند حر (بلا صنف)" }, NO_BASE: { en: "No selling price recorded", ar: "لا يوجد سعر بيع مسجَّل" },
  NO_RULE: { en: "No matching rule", ar: "لا توجد قاعدة مطابقة" }, SAME: { en: "No change", ar: "بلا تغيير" },
};
export const ruleLabel = (r: PLRule, l: "ar" | "en"): string => {
  const target = r.matchKind === "all" ? (l === "en" ? "All items" : "كل الأصناف") : r.matchKind === "brand" ? `${l === "en" ? "Brand" : "ماركة"} ${r.matchValue}` : `${l === "en" ? "Category" : "فئة"} ${r.matchValue}`;
  const qty = r.minQty > 1 ? (l === "en" ? ` · qty ≥ ${r.minQty}` : ` · كمية ≥ ${r.minQty}`) : "";
  return `${target}${qty} · ${r.pct > 0 ? "+" : ""}${r.pct}%`;
};
