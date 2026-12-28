// =============================================================
// hubLogic.ts — منطق نقي لمركز التقارير (لوحة بيانات): الفترات، مبيعات الفروع، المخزون المنخفض، فلترة القائمة.
// =============================================================
import { periodRange } from "../accounting/dash/dashLogic";

export type HubRangeKey = "month" | "last_month" | "quarter" | "year" | "custom";

const iso = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/** نطاق الفترة: الشهر الحالي/الماضي (كاملًا)، الربع/السنة حتى اليوم، أو نطاق مخصص صحيح. */
export function hubRange(key: HubRangeKey, today: string, custom?: { from: string; to: string }): { from: string; to: string } {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  if (key === "last_month") { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return { from: iso(py, pm, 1), to: iso(py, pm + 1, 0) }; }
  if (key === "month") return { from: iso(y, m, 1), to: iso(y, m + 1, 0) };
  return periodRange(key === "quarter" ? "quarter" : key === "year" ? "year" : "custom", today, custom) ;
}

type SaleRow = { branch_id?: number | null; status?: string | null; total?: number | null };
/** مبيعات الفواتير الحيّة مجمّعة حسب الفرع، الأكبر أولًا. */
export function salesByBranch(rows: SaleRow[], isLive: (s: string | null | undefined) => boolean, nameOf: (id: number) => string): { label: string; value: number }[] {
  const m = new Map<number, number>();
  for (const r of rows) { if (!isLive(r.status) || r.branch_id == null) continue; m.set(Number(r.branch_id), (m.get(Number(r.branch_id)) ?? 0) + (Number(r.total) || 0)); }
  return [...m.entries()].map(([id, v]) => ({ label: nameOf(id), value: Math.round(v * 100) / 100 })).sort((a, b) => b.value - a.value);
}

type StockRow = { qty: number; min_quantity: number | null; reorder_level: number | null };
/** أصناف لها رصيد موجب وهو عند حد إعادة الطلب (أو الحد الأدنى) أو أقل. الأصناف بلا حد لا تُحسب. */
export function lowStockCount(rows: StockRow[]): number {
  let n = 0;
  for (const r of rows) { const lvl = Number(r.reorder_level ?? r.min_quantity ?? 0); if (r.qty > 0 && lvl > 0 && r.qty <= lvl) n++; }
  return n;
}

export type HubSide = "dashboard" | "favorites" | string;
type R = { id: string; cat: string; en: string; ar: string; dEn: string; dAr: string };
const normQ = (x: string): string => x.toLowerCase().replace(/[ً-ٰٟـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

/** قائمة التقارير الظاهرة حسب الشريط الجانبي والبحث (البحث يشمل كل التصنيفات). */
export function listFor<T extends R>(reports: T[], side: HubSide, q: string, favIds: string[], allowed: (r: T) => boolean): T[] {
  const s = normQ(q.trim());
  return reports.filter((r) => {
    if (!allowed(r)) return false;
    if (s) return normQ(`${r.en} ${r.ar} ${r.dEn} ${r.dAr}`).includes(s);
    if (side === "favorites") return favIds.includes(r.id);
    if (side === "dashboard") return false;
    return r.cat === side;
  });
}

export function sideCounts<T extends R>(reports: T[], favIds: string[], allowed: (r: T) => boolean): Record<string, number> {
  const out: Record<string, number> = { favorites: 0 };
  for (const r of reports) { if (!allowed(r)) continue; out[r.cat] = (out[r.cat] ?? 0) + 1; if (favIds.includes(r.id)) out.favorites++; }
  return out;
}
