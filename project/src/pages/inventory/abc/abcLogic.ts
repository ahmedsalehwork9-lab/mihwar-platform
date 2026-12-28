// =============================================================
// abcLogic.ts — تحليل ABC للأصناف (باريتو). دوال نقية فوق بيانات مركز التحليلات (Prod / SalesStat).
// الأساس: صافي المبيعات (مبيعات − مرتجعات) أو الكمية المباعة أو قيمة المخزون. الصنف الواحد يُجمَّع عبر الفروع بالكود
// (لأن products صف لكل فرع). الفئة تُحدَّد بالنسبة التراكمية قبل الصنف: < A → فئة A، < B → فئة B، وإلا C؛
// فأول صنف دائمًا A، والصنف الذي يعبر الحد يبقى في الفئة الأعلى. الصنف بلا قيمة موجبة = N (بلا حركة).
// =============================================================
import { r2, r3, valueOf, type Prod, type SalesStat } from "../analytics/analyticsLogic";

export type AbcBasis = "net" | "qty" | "stock";
export type AbcClass = "A" | "B" | "C" | "N";
export type AbcTh = { a: number; b: number };
export const DEFAULT_ABC: AbcTh = { a: 80, b: 95 };
export const validateTh = (t: AbcTh): boolean => Number.isFinite(t.a) && Number.isFinite(t.b) && t.a > 0 && t.a < t.b && t.b <= 100;

export type AbcRow = {
  key: string; code: string; name: string; brand: string; category: string; branches: number;
  soldQty: number; net: number; stockQty: number; stockValue: number;
  metric: number; share: number; cum: number; rank: number; cls: AbcClass;
};
export type AbcSummary = { cls: AbcClass; items: number; itemsPct: number; metric: number; share: number; stockValue: number; stockPct: number };

const keyOf = (p: Prod): string => (p.code || "").trim().toLowerCase() || `id:${p.id}`;

export function buildAbc(prods: Prod[], stats: Map<number, SalesStat>, basis: AbcBasis, th: AbcTh = DEFAULT_ABC): AbcRow[] {
  const m = new Map<string, Omit<AbcRow, "metric" | "share" | "cum" | "rank" | "cls">>();
  for (const p of prods) {
    const k = keyOf(p); let r = m.get(k);
    if (!r) { r = { key: k, code: p.code || "", name: p.name, brand: p.brand || "", category: p.category || "", branches: 0, soldQty: 0, net: 0, stockQty: 0, stockValue: 0 }; m.set(k, r); }
    r.branches++; if (!r.brand && p.brand) r.brand = p.brand; if (!r.category && p.category) r.category = p.category;
    const s = stats.get(p.id);
    if (s) { r.soldQty = r3(r.soldQty + (s.qty - s.retQty)); r.net = r2(r.net + (s.net - s.retNet)); }
    if (p.qty > 0) { r.stockQty = r3(r.stockQty + p.qty); r.stockValue = r2(r.stockValue + valueOf(p)); }
  }
  const rows = [...m.values()].map((r) => ({ ...r, metric: basis === "net" ? r.net : basis === "qty" ? r.soldQty : r.stockValue }));
  const pos = rows.filter((r) => r.metric > 0).sort((x, y) => y.metric - x.metric || x.code.localeCompare(y.code));
  const total = pos.reduce((s, r) => s + r.metric, 0);
  const out: AbcRow[] = []; let cum = 0; let rank = 0;
  for (const r of pos) {
    const before = total > 0 ? (cum / total) * 100 : 0; cum += r.metric; rank++;
    const cls: AbcClass = before < th.a ? "A" : before < th.b ? "B" : "C";
    out.push({ ...r, metric: r2(r.metric), share: total > 0 ? r2((r.metric / total) * 100) : 0, cum: total > 0 ? r2((cum / total) * 100) : 0, rank, cls });
  }
  const none = rows.filter((r) => r.metric <= 0).sort((x, y) => x.code.localeCompare(y.code)).map((r): AbcRow => ({ ...r, metric: r2(r.metric), share: 0, cum: 100, rank: 0, cls: "N" }));
  return [...out, ...none];
}

export function summarize(rows: AbcRow[]): AbcSummary[] {
  const totItems = rows.length; const totMetric = rows.reduce((s, r) => s + Math.max(0, r.metric), 0); const totStock = rows.reduce((s, r) => s + r.stockValue, 0);
  return (["A", "B", "C", "N"] as AbcClass[]).map((c) => {
    const rs = rows.filter((r) => r.cls === c); const metric = r2(rs.reduce((s, r) => s + Math.max(0, r.metric), 0)); const sv = r2(rs.reduce((s, r) => s + r.stockValue, 0));
    return { cls: c, items: rs.length, itemsPct: totItems > 0 ? r2((rs.length / totItems) * 100) : 0, metric, share: totMetric > 0 ? r2((metric / totMetric) * 100) : 0, stockValue: sv, stockPct: totStock > 0 ? r2((sv / totStock) * 100) : 0 };
  });
}
export const CLASS_TXT: Record<AbcClass, { en: string; ar: string; hint: { en: string; ar: string } }> = {
  A: { en: "A — top", ar: "A — الأهم", hint: { en: "Never run out; review often", ar: "لا يجوز نفاده؛ راجعه باستمرار" } },
  B: { en: "B — medium", ar: "B — متوسط", hint: { en: "Normal control", ar: "متابعة عادية" } },
  C: { en: "C — long tail", ar: "C — الذيل", hint: { en: "Keep lean; avoid over-stocking", ar: "خزّن أقل ما يلزم" } },
  N: { en: "No movement", ar: "بلا حركة", hint: { en: "No sales (or no stock) in the basis", ar: "بلا مبيعات (أو بلا مخزون) في الأساس" } },
};
