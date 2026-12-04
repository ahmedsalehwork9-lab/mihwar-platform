// =============================================================
// landedCostLogic.ts — توزيع تكاليف الاستيراد (شحن/جمارك/أخرى) على أصناف فاتورة مشتريات.
// الحساب هنا نقي؛ الترحيل الفعلي عبر landedApi (post_landed_cost) بعد تأكيد المستخدم.
// =============================================================
export type LcItem = { key: string; description: string; qty: number; unitCost: number; lineTotal: number; productId?: number | null };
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

// ── معاينة الترحيل: تقسيم الحصة بين المخزون (الكمية المتبقية) وتكلفة المبيعات (الوحدات المباعة). تطابق منطق post_landed_cost. ──
export type PostRow = { key: string; productId: number; allocated: number; toInventory: number; toCogs: number; sold: number };
export type PostPreview = { rows: PostRow[]; sumInventory: number; sumCogs: number; blocked: string | null };

/** onHand: الرصيد الحالي لكل صنف (مفتاح = productId). الوحدات المباعة = المشتراة − الرصيد، والرصيد يُستهلك بالترتيب عند تكرار الصنف. */
export function previewPosting(rows: { key: string; productId?: number | null; qty: number; allocated: number }[], onHand: Map<number, number>): PostPreview {
  const rem = new Map<number, number>(); const out: PostRow[] = []; let si = 0, sc = 0;
  for (const r of rows) {
    if (!r.productId || !(r.qty > 0)) return { rows: [], sumInventory: 0, sumCogs: 0, blocked: "UNLINKED" };
    if (!rem.has(r.productId)) rem.set(r.productId, Math.max(0, onHand.get(r.productId) ?? 0));
    const keep = Math.min(rem.get(r.productId) ?? 0, r.qty); rem.set(r.productId, (rem.get(r.productId) ?? 0) - keep);
    const inv = r2((r.allocated * keep) / r.qty); const cogs = r2(r.allocated - inv);
    si = r2(si + inv); sc = r2(sc + cogs);
    out.push({ key: r.key, productId: r.productId, allocated: r.allocated, toInventory: inv, toCogs: cogs, sold: r2(r.qty - keep) });
  }
  return { rows: out, sumInventory: si, sumCogs: sc, blocked: null };
}
