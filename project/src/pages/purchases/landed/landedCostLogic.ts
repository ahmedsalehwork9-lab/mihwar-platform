// =============================================================
// landedCostLogic.ts — توزيع تكاليف الاستيراد (شحن/جمارك/أخرى) على أصناف فاتورة مشتريات.
// حساب فقط: لا يكتب مخزونًا ولا قيودًا.
// =============================================================
export type LcItem = { key: string; description: string; qty: number; unitCost: number; lineTotal: number };
export type Basis = "value" | "qty" | "equal";
export type ExtraCost = { id: string; label: string; amount: number; basis: Basis };
export type LcRow = LcItem & { allocated: number; newUnitCost: number; newLineTotal: number; pct: number; byCost: Record<string, number> };
export type LcResult = { rows: LcRow[]; totalExtra: number; baseTotal: number; newTotal: number };

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** توزيع مبلغ واحد على الأصناف بحسب الأساس، مع تسوية فرق التقريب على أكبر نصيب لضمان مجموع مطابق. */
export function allocateOne(items: LcItem[], amount: number, basis: Basis): number[] {
  const n = items.length;
  if (!n || !(amount > 0)) return items.map(() => 0);
  const w = items.map((i) => basis === "value" ? Math.max(0, i.lineTotal) : basis === "qty" ? Math.max(0, i.qty) : 1);
  let sum = w.reduce((a, b) => a + b, 0);
  const ws = sum > 0 ? w : items.map(() => 1);
  if (sum <= 0) sum = n;
  const out = ws.map((x) => r2((amount * x) / sum));
  const diff = r2(amount - out.reduce((a, b) => a + b, 0));
  if (diff !== 0) {
    let mi = 0; out.forEach((v, i) => { if (v > out[mi]) mi = i; });
    out[mi] = r2(out[mi] + diff);
  }
  return out;
}

export function computeLanded(items: LcItem[], costs: ExtraCost[]): LcResult {
  const valid = costs.filter((c) => c.amount > 0);
  const per = valid.map((c) => allocateOne(items, c.amount, c.basis));
  const rows: LcRow[] = items.map((it, i) => {
    const byCost: Record<string, number> = {}; let allocated = 0;
    valid.forEach((c, k) => { byCost[c.id] = per[k][i]; allocated += per[k][i]; });
    allocated = r2(allocated);
    const newLineTotal = r2(it.lineTotal + allocated);
    const newUnitCost = it.qty > 0 ? r2(newLineTotal / it.qty) : 0;
    const pct = it.lineTotal > 0 ? r2((allocated / it.lineTotal) * 100) : 0;
    return { ...it, allocated, newUnitCost, newLineTotal, pct, byCost };
  });
  const totalExtra = r2(valid.reduce((a, c) => a + c.amount, 0));
  const baseTotal = r2(items.reduce((a, i) => a + i.lineTotal, 0));
  return { rows, totalExtra, baseTotal, newTotal: r2(baseTotal + totalExtra) };
}
