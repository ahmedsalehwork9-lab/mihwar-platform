// =============================================================
// autoPoLogic.ts — أوامر شراء تلقائية: كميات الشراء من اقتراحات إعادة الطلب (حركة المخزون + حد الطلب)،
// وأفضل مورّد لكل صنف من آخر أسعار الشراء الفعلية. دوال نقية: لا تقرأ ولا تكتب في القاعدة.
// =============================================================
import type { Suggestion } from "../../inventory/reorder/reorderLogic";

export type PricePoint = { code: string; partyId: number | null; supplier: string; date: string; unitCost: number };
export type SupplierQuote = { partyId: number; supplier: string; cost: number; date: string };
export type AutoLine = {
  code: string; name: string; productId: number; qty: number; estCost: number;
  best: SupplierQuote | null; alts: SupplierQuote[]; /** وفر الأفضل مقابل أقرب بديل (≥ 0) */ saving: number; branches: { branchId: number; qty: number }[];
};
export type AutoGroup = { partyId: number | null; supplier: string; lines: AutoLine[]; total: number };

const r2 = (x: unknown): number => Math.round((Number(x) || 0) * 100) / 100;
const r3 = (x: unknown): number => Math.round((Number(x) || 0) * 1000) / 1000;
export const codeKey = (c: string): string => c.trim().toLowerCase();

/** لكل كود: آخر سعر لكل مورّد خلال النافذة، مرتّبة من الأرخص (والأحدث عند التساوي). */
export function quotesByCode(points: PricePoint[], today: string, windowDays = 365): Map<string, SupplierQuote[]> {
  const limit = new Date(`${today}T00:00:00Z`).getTime() - Math.max(1, windowDays) * 86400000;
  const latest = new Map<string, SupplierQuote>();
  for (const p of points) {
    const k = codeKey(p.code); const cost = Number(p.unitCost);
    if (!k || p.partyId == null || !(cost > 0) || !p.date) continue;
    if (new Date(`${p.date.slice(0, 10)}T00:00:00Z`).getTime() < limit) continue;
    const key = `${k}|${p.partyId}`; const cur = latest.get(key);
    if (!cur || p.date > cur.date) latest.set(key, { partyId: p.partyId, supplier: p.supplier, cost: r2(cost), date: p.date.slice(0, 10) });
  }
  const out = new Map<string, SupplierQuote[]>();
  for (const [key, q] of latest) { const k = key.slice(0, key.lastIndexOf("|")); (out.get(k) ?? out.set(k, []).get(k)!).push(q); }
  for (const l of out.values()) l.sort((a, b) => a.cost - b.cost || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return out;
}

/** تجميع كميات الشراء بالكود عبر الفروع ثم توزيعها على الموردين (الأرخص، أو اختيار يدوي من overrides). */
export function buildAutoGroups(sugs: Suggestion[], quotes: Map<string, SupplierQuote[]>, overrides: Map<string, number | null> = new Map()): AutoGroup[] {
  const agg = new Map<string, { code: string; name: string; productId: number; qty: number; costSum: number; branches: { branchId: number; qty: number }[] }>();
  for (const s of sugs) {
    if (!(s.buyQty > 0)) continue;
    const k = codeKey(s.code) || `#${s.productId}`;
    const c = agg.get(k) ?? { code: s.code, name: s.name, productId: s.productId, qty: 0, costSum: 0, branches: [] };
    c.qty = r3(c.qty + s.buyQty); c.costSum += (Number(s.cost) || 0) * s.buyQty; c.branches.push({ branchId: s.branchId, qty: r3(s.buyQty) }); agg.set(k, c);
  }
  const groups = new Map<number | "none", AutoGroup>();
  for (const [k, c] of agg) {
    const qs = quotes.get(k) ?? [];
    const ov = overrides.get(k);
    const best = (ov !== undefined && ov !== null ? qs.find((q) => q.partyId === ov) : undefined) ?? (ov === null ? null : qs[0] ?? null);
    const alts = qs.filter((q) => q.partyId !== best?.partyId);
    const est = c.qty > 0 ? r2(c.costSum / c.qty) : 0;
    const cost = best ? best.cost : est;
    const line: AutoLine = { code: c.code, name: c.name, productId: c.productId, qty: c.qty, estCost: cost, best, alts, saving: best && alts.length ? Math.max(0, r2((alts[0].cost - best.cost) * c.qty)) : 0, branches: c.branches };
    const gk: number | "none" = best ? best.partyId : "none";
    const g = groups.get(gk) ?? { partyId: best ? best.partyId : null, supplier: best ? best.supplier : "", lines: [], total: 0 };
    g.lines.push(line); g.total = r2(g.total + cost * c.qty); groups.set(gk, g);
  }
  const list = [...groups.values()];
  for (const g of list) g.lines.sort((a, b) => a.name.localeCompare(b.name));
  return list.sort((a, b) => (a.partyId == null ? 1 : 0) - (b.partyId == null ? 1 : 0) || b.total - a.total);
}

export const totalSaving = (gs: AutoGroup[]): number => r2(gs.reduce((s, g) => s + g.lines.reduce((x, l) => x + l.saving, 0), 0));
