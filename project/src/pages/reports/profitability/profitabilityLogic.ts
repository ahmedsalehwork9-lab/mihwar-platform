// =============================================================
// profitabilityLogic.ts — ربحية المبيعات بالصنف وبالعميل (دوال نقية).
// المبيعات = إجمالي الفاتورة قبل الضريبة (subtotal) موزَّعًا على الأسطر بنسبة line_total (فيشمل الخصم).
// التكلفة = الكمية × متوسط التكلفة الحالي للصنف: تقديرية لأن الفاتورة لا تحفظ التكلفة وقت البيع، وتُحتسب مرتجعات المبيعات خارجها.
// =============================================================
export type PItem = { description?: string; qty?: number; unit_price?: number; line_total?: number; product_id?: number; code?: string };
export type PInvoice = { id: number; date: string; party_id: number | null; customer_name: string | null; subtotal: number; status?: string | null; items: PItem[] | null };
export type PAgg = { key: string; label: string; code?: string; qty: number; sales: number; cost: number; profit: number; pct: number | null; invoices: number; unknownSales: number };
export type PResult = { byItem: PAgg[]; byCustomer: PAgg[]; total: PAgg; unknownShare: number; invoices: number };

const EXCLUDED = new Set(["draft", "cancelled", "canceled", "void", "voided"]);
const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const num = (x: unknown): number => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

type Line = { itemKey: string; itemLabel: string; code: string; qty: number; sales: number; cost: number; known: boolean };

/** أسطر فاتورة واحدة بعد توزيع الصافي قبل الضريبة. التكلفة المجهولة (صنف بلا تكلفة) تُعلَّم known=false وتُحسب بصفر. */
export function invoiceLines(inv: PInvoice, costOf: (productId: number) => number | null): Line[] {
  const items = (inv.items ?? []).filter((i) => num(i.qty) > 0 || num(i.line_total) > 0);
  const gross = items.reduce((s, i) => s + Math.max(0, num(i.line_total)), 0);
  const base = num(inv.subtotal);
  return items.map((i) => {
    const lt = Math.max(0, num(i.line_total));
    const sales = gross > 0 ? (lt / gross) * base : 0;
    const c = i.product_id != null ? costOf(i.product_id) : null;
    const known = c != null && c > 0;
    const code = (i.code ?? "").trim();
    const itemKey = i.product_id != null ? `p${i.product_id}` : code ? `c${code.toLowerCase()}` : `d${(i.description ?? "").trim().toLowerCase()}`;
    return { itemKey, itemLabel: (i.description ?? "").trim() || code || "—", code, qty: num(i.qty), sales, cost: known ? (c as number) * num(i.qty) : 0, known };
  });
}

const blank = (key: string, label: string, code?: string): PAgg => ({ key, label, code, qty: 0, sales: 0, cost: 0, profit: 0, pct: null, invoices: 0, unknownSales: 0 });
const fin = (a: PAgg): PAgg => { const sales = r2(a.sales), cost = r2(a.cost); const profit = r2(sales - cost); return { ...a, qty: Math.round(a.qty * 1000) / 1000, sales, cost, profit, pct: sales > 0 ? Math.round((profit / sales) * 1000) / 10 : null, unknownSales: r2(a.unknownSales) }; };

export function computeProfitability(invoices: PInvoice[], costOf: (productId: number) => number | null): PResult {
  const items = new Map<string, PAgg>(); const custs = new Map<string, PAgg>(); const tot = blank("total", "total");
  const seenItemInv = new Set<string>(); let n = 0;
  for (const inv of invoices) {
    if (EXCLUDED.has(String(inv.status ?? "").toLowerCase())) continue;
    n++;
    const ck = inv.party_id != null ? `p${inv.party_id}` : `n${(inv.customer_name ?? "").trim().toLowerCase()}`;
    const cl = (inv.customer_name ?? "").trim() || "—";
    const c = custs.get(ck) ?? blank(ck, cl); c.invoices++; custs.set(ck, c); tot.invoices++;
    for (const l of invoiceLines(inv, costOf)) {
      const a = items.get(l.itemKey) ?? blank(l.itemKey, l.itemLabel, l.code);
      a.qty += l.qty; a.sales += l.sales; a.cost += l.cost; if (!l.known) a.unknownSales += l.sales;
      if (!seenItemInv.has(`${l.itemKey}|${inv.id}`)) { a.invoices++; seenItemInv.add(`${l.itemKey}|${inv.id}`); }
      items.set(l.itemKey, a);
      c.qty += l.qty; c.sales += l.sales; c.cost += l.cost; if (!l.known) c.unknownSales += l.sales;
      tot.qty += l.qty; tot.sales += l.sales; tot.cost += l.cost; if (!l.known) tot.unknownSales += l.sales;
    }
  }
  const total = fin(tot);
  return { byItem: [...items.values()].map(fin), byCustomer: [...custs.values()].map(fin), total, unknownShare: total.sales > 0 ? Math.round((total.unknownSales / total.sales) * 1000) / 10 : 0, invoices: n };
}

export type SortKey = "profit" | "pct" | "sales" | "qty" | "label";
export function sortAgg(list: PAgg[], key: SortKey, dir: "asc" | "desc"): PAgg[] {
  const v = (a: PAgg): number | string => (key === "label" ? a.label : key === "pct" ? a.pct ?? -1e9 : a[key]);
  const m = dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => { const x = v(a), y = v(b); return (typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number)) * m || a.label.localeCompare(b.label); });
}
