// =============================================================
// src/pages/inventory/reorder/reorderLogic.ts
// اقتراحات إعادة الطلب: تعتمد على الكميات المتحركة (مبيعات الفترة) وتستبعد الراكد.
// الأولوية للتحويل من فرع عنده فائض، والباقي شراء. دوال نقية (لا تنفّذ شيئًا).
// =============================================================
export type StockRow = { branchId: number; productId: number; code: string; name: string; qty: number; minQty: number; reorderLevel: number; maxQty: number; cost: number };
/** مبيعات صافية لكل (فرع، كود) خلال الفترة + آخر تاريخ بيع. */
export type SalesAgg = { sold: number; lastSale: string | null };
export type Params = { days: number; stagnantDays: number; leadDays: number; coverDays: number };
export const DEFAULT_PARAMS: Params = { days: 90, stagnantDays: 60, leadDays: 7, coverDays: 30 };

export const saleKey = (branchId: number, code: string): string => `${branchId}|${code.trim().toLowerCase()}`;
const n = (x: unknown): number => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
const ceil3 = (x: number): number => Math.ceil(Math.round(x * 1000) / 1000);

export type Urgency = "out" | "critical" | "low";
export type Action = "buy" | "transfer" | "both";
export type TransferPart = { fromBranch: number; qty: number };
export type Suggestion = {
  branchId: number; productId: number; code: string; name: string; qty: number; daily: number; daysLeft: number | null;
  reorderPoint: number; need: number; transfers: TransferPart[]; buyQty: number; action: Action; urgency: Urgency; cost: number; buyValue: number;
};
export type Result = { suggestions: Suggestion[]; stagnant: number; healthy: number };

/** راكد: لا مبيعات في الفترة أو لا مبيعات خلال stagnantDays الأخيرة. */
export function isStagnant(a: SalesAgg | undefined, today: string, p: Params): boolean {
  if (!a || a.sold <= 0 || !a.lastSale) return true;
  const limit = new Date(`${today}T00:00:00Z`).getTime() - p.stagnantDays * 86400000;
  return new Date(`${a.lastSale.slice(0, 10)}T00:00:00Z`).getTime() < limit;
}

export function reorderPoint(r: StockRow, daily: number, p: Params): number {
  return Math.max(n(r.reorderLevel), n(r.minQty), ceil3(daily * p.leadDays));
}

export function computeSuggestions(stock: StockRow[], sales: Map<string, SalesAgg>, today: string, p: Params = DEFAULT_PARAMS): Result {
  const days = Math.max(1, p.days);
  const info = stock.map((r) => {
    const a = sales.get(saleKey(r.branchId, r.code));
    const stagnant = isStagnant(a, today, p);
    const daily = stagnant ? 0 : n(a?.sold) / days;
    return { r, stagnant, daily, rop: reorderPoint(r, daily, p) };
  });
  // الفائض المتاح للتحويل لكل (فرع، كود): الراكد يحتفظ بالحد الأدنى فقط، والمتحرك بنقطة الطلب أو تغطية المدة.
  const surplus = new Map<string, number>();
  const byCode = new Map<string, typeof info>();
  for (const i of info) {
    const c = i.r.code.trim().toLowerCase(); if (!c) continue;
    const keep = i.stagnant ? Math.max(n(i.r.minQty), n(i.r.reorderLevel)) : Math.max(i.rop, ceil3(i.daily * p.coverDays));
    const s = Math.floor(n(i.r.qty) - keep);
    surplus.set(saleKey(i.r.branchId, i.r.code), s > 0 ? s : 0);
    (byCode.get(c) ?? byCode.set(c, []).get(c)!).push(i);
  }
  const needy = info.filter((i) => !i.stagnant && i.rop > 0 && n(i.r.qty) <= i.rop)
    .map((i) => ({ ...i, daysLeft: i.daily > 0 ? n(i.r.qty) / i.daily : null }))
    .sort((a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.r.name.localeCompare(b.r.name));
  const out: Suggestion[] = [];
  for (const i of needy) {
    const target = Math.max(n(i.r.maxQty), ceil3(i.daily * (p.leadDays + p.coverDays)), i.rop);
    const need = Math.max(1, ceil3(target - n(i.r.qty)));
    let left = need; const transfers: TransferPart[] = [];
    const donors = (byCode.get(i.r.code.trim().toLowerCase()) ?? []).filter((d) => d.r.branchId !== i.r.branchId)
      .map((d) => ({ d, s: surplus.get(saleKey(d.r.branchId, d.r.code)) ?? 0 })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    for (const { d, s } of donors) {
      if (left <= 0) break; const take = Math.min(s, left); if (take <= 0) continue;
      transfers.push({ fromBranch: d.r.branchId, qty: take }); left -= take; surplus.set(saleKey(d.r.branchId, d.r.code), s - take);
    }
    const buyQty = Math.max(0, left);
    out.push({
      branchId: i.r.branchId, productId: i.r.productId, code: i.r.code, name: i.r.name, qty: n(i.r.qty), daily: Math.round(i.daily * 1000) / 1000, daysLeft: i.daysLeft == null ? null : Math.round(i.daysLeft * 10) / 10,
      reorderPoint: i.rop, need, transfers, buyQty, action: transfers.length === 0 ? "buy" : buyQty === 0 ? "transfer" : "both",
      urgency: n(i.r.qty) <= 0 ? "out" : i.daysLeft != null && i.daysLeft <= p.leadDays ? "critical" : "low", cost: n(i.r.cost), buyValue: Math.round(buyQty * n(i.r.cost) * 100) / 100,
    });
  }
  return { suggestions: out, stagnant: info.filter((i) => i.stagnant).length, healthy: info.length - needy.length - info.filter((i) => i.stagnant).length };
}

/** تجميع حركات المخزون إلى مبيعات صافية: sale_out (سالبة) − sale_return_in (موجبة). */
export type MoveLite = { branchId: number; code: string; type: string; qty: number; date: string };
export function aggregateSales(moves: MoveLite[]): Map<string, SalesAgg> {
  const m = new Map<string, SalesAgg>();
  for (const v of moves) {
    if (v.type !== "sale_out" && v.type !== "sale_return_in") continue;
    const k = saleKey(v.branchId, v.code); const cur = m.get(k) ?? { sold: 0, lastSale: null };
    cur.sold += v.type === "sale_out" ? Math.abs(n(v.qty)) : -Math.abs(n(v.qty));
    if (v.type === "sale_out" && (!cur.lastSale || v.date > cur.lastSale)) cur.lastSale = v.date;
    m.set(k, cur);
  }
  return m;
}
