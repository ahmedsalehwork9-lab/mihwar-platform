// =============================================================
// src/pages/accounting/statements/branchKpis.ts
// مؤشرات أداء الفروع من نتيجة المقارنة (دوال نقية، بلا استعلامات): الحصة من المبيعات، نسبة المردودات، الأعلى/الأضعف.
// Branch KPIs derived from the comparison. Read-only.
// =============================================================
import type { Comparison } from "./branchCompare";

const r1 = (n: number): number => Math.round(n * 10) / 10;
export type BranchKpis = {
  /** حصة كل عمود من إجمالي المبيعات % (null إن لم توجد مبيعات) */
  share: Record<string, number | null>;
  /** مردودات ÷ مبيعات % لكل عمود وللإجمالي (مفتاح total) */
  returnRate: Record<string, number | null>;
  /** أعلى فرع مبيعًا / أعلى هامش صافي / أعلى نسبة مردودات — فقط عند وجود فرعين فأكثر بمبيعات */
  topSales: { branchId: number; value: number } | null;
  bestNetMargin: { branchId: number; value: number } | null;
  highestReturns: { branchId: number; value: number } | null;
};

export function branchKpis(c: Comparison): BranchKpis {
  const real = c.cols.filter((x) => !x.unallocated && x.branchId != null);
  const withSales = real.filter((x) => c.figures[x.key].sales > 0.005);
  const share: Record<string, number | null> = {}; const returnRate: Record<string, number | null> = {};
  const ts = c.total.sales;
  for (const col of c.cols) {
    const f = c.figures[col.key];
    share[col.key] = ts > 0.005 ? r1((f.sales / ts) * 100) : null;
    returnRate[col.key] = f.sales > 0.005 ? r1((f.returns / f.sales) * 100) : null;
  }
  returnRate["total"] = ts > 0.005 ? r1((c.total.returns / ts) * 100) : null;
  const pick = (vals: { branchId: number; value: number }[]): { branchId: number; value: number } | null => (vals.length >= 2 ? vals.reduce((a, b) => (b.value > a.value ? b : a)) : null);
  const topSales = pick(withSales.map((x) => ({ branchId: x.branchId as number, value: c.figures[x.key].sales })));
  const bestNetMargin = pick(withSales.filter((x) => c.figures[x.key].netMargin != null).map((x) => ({ branchId: x.branchId as number, value: c.figures[x.key].netMargin as number })));
  const rr = withSales.map((x) => ({ branchId: x.branchId as number, value: returnRate[x.key] ?? 0 })).filter((x) => x.value > 0);
  const highestReturns = withSales.length >= 2 && rr.length ? rr.reduce((x, y) => (y.value > x.value ? y : x)) : null;
  return { share, returnRate, topSales, bestNetMargin, highestReturns };
}
