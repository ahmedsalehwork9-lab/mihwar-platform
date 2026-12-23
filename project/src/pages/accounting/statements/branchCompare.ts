// =============================================================
// src/pages/accounting/statements/branchCompare.ts
// قائمة الدخل المقارنة بين الفروع (دوال نقية). عمود لكل فرع + «غير موزّع» (قيود بلا فرع) + الإجمالي.
// الربط صارم: سطر القيد يُنسب لفرعه فقط، والسطر بلا فرع (أو لفرع خارج القائمة) يذهب إلى «غير موزّع»،
// فمجموع الأعمدة = إجمالي المنشأة دائمًا ولا يتكرر سطر بين فرعين.
// Strict per-branch income statement: columns sum exactly to the company total.
// =============================================================
import type { GLAccount } from "../../lib/accountingDb";
import { entryCounts, isCogsAccount, signedOf } from "./statementsLogic";
import type { StmtEntry } from "./statementsLogic";

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const RET = /مردود|مرتجع|return/i;
/** حساب إيراد يمثّل مردودات/مرتجعات مبيعات. */
export const isSalesReturnAccount = (a: GLAccount): boolean => a.type === "revenue" && RET.test(a.name);

export type Col = { key: string; branchId: number | null; unallocated: boolean };
export type Figures = { sales: number; returns: number; netRevenue: number; cogs: number; grossProfit: number; opex: number; net: number; grossMargin: number | null; netMargin: number | null };
export type Comparison = { cols: Col[]; figures: Record<string, Figures>; total: Figures; hasUnallocated: boolean };

const blank = (): Omit<Figures, "netRevenue" | "grossProfit" | "net" | "grossMargin" | "netMargin"> => ({ sales: 0, returns: 0, cogs: 0, opex: 0 });
function finish(b: ReturnType<typeof blank>): Figures {
  const sales = r2(b.sales), returns = r2(b.returns), cogs = r2(b.cogs), opex = r2(b.opex);
  const netRevenue = r2(sales - returns), grossProfit = r2(netRevenue - cogs), net = r2(grossProfit - opex);
  return { sales, returns, netRevenue, cogs, grossProfit, opex, net, grossMargin: netRevenue > 0.005 ? r2((grossProfit / netRevenue) * 100) : null, netMargin: netRevenue > 0.005 ? r2((net / netRevenue) * 100) : null };
}

export function buildBranchComparison(
  entries: StmtEntry[], accById: Map<number, GLAccount>, from: string, to: string, includeDrafts: boolean, branchIds: number[], skipTypes: readonly string[] = ["closing"],
  /** فروع مختارة للعرض (null = الكل). فروع القائمة غير المختارة تُستبعد كليًا (لا تُحسب «غير موزّع»)؛ والإجمالي = مجموع المختار. */
  include: number[] | null = null,
): Comparison {
  const ids = new Set(branchIds); const shown = include == null ? ids : new Set(include.filter((x) => ids.has(x)));
  branchIds = branchIds.filter((x) => shown.has(x));
  const acc = new Map<string, ReturnType<typeof blank>>(); const key = (b: number | null): string => (b != null && shown.has(b) ? String(b) : "u");
  for (const id of branchIds) acc.set(String(id), blank()); acc.set("u", blank());
  for (const e of entries) {
    if (!entryCounts(e, includeDrafts)) continue;
    if (skipTypes.length && e.entry_type && skipTypes.includes(e.entry_type)) continue;
    if (e.date < from || e.date > to) continue;
    for (const l of e.lines || []) {
      const a = accById.get(l.account_id); if (!a) continue;
      if (a.type !== "revenue" && a.type !== "expense") continue;
      const lb = l.branch_id == null ? null : Number(l.branch_id);
      if (lb != null && ids.has(lb) && !shown.has(lb)) continue;   // فرع معروف لكنه غير مختار للعرض
      const v = signedOf(a.type, l.debit, l.credit); const bucket = acc.get(key(lb))!;
      if (a.type === "revenue") { if (isSalesReturnAccount(a)) bucket.returns = r2(bucket.returns - v); else bucket.sales = r2(bucket.sales + v); }
      else if (isCogsAccount(a)) bucket.cogs = r2(bucket.cogs + v);
      else bucket.opex = r2(bucket.opex + v);
    }
  }
  const figures: Record<string, Figures> = {}; const tot = blank();
  for (const [k, b] of acc) { figures[k] = finish(b); tot.sales += b.sales; tot.returns += b.returns; tot.cogs += b.cogs; tot.opex += b.opex; }
  const u = figures["u"]; const hasUnallocated = [u.sales, u.returns, u.cogs, u.opex].some((x) => Math.abs(x) > 0.005);
  const cols: Col[] = [...branchIds.map((id) => ({ key: String(id), branchId: id, unallocated: false })), ...(hasUnallocated ? [{ key: "u", branchId: null, unallocated: true }] : [])];
  return { cols, figures, total: finish(tot), hasUnallocated };
}

export type RowDef = { id: keyof Figures; ar: string; en: string; kind: "line" | "sub" | "pct" };
export const COMPARE_ROWS: RowDef[] = [
  { id: "sales", ar: "المبيعات", en: "Sales", kind: "line" },
  { id: "returns", ar: "مردودات المبيعات", en: "Sales returns", kind: "line" },
  { id: "netRevenue", ar: "صافي الإيرادات", en: "Net revenue", kind: "sub" },
  { id: "cogs", ar: "تكلفة المبيعات", en: "Cost of sales", kind: "line" },
  { id: "grossProfit", ar: "مجمل الربح", en: "Gross profit", kind: "sub" },
  { id: "grossMargin", ar: "هامش مجمل الربح %", en: "Gross margin %", kind: "pct" },
  { id: "opex", ar: "المصروفات التشغيلية", en: "Operating expenses", kind: "line" },
  { id: "net", ar: "صافي الربح", en: "Net profit", kind: "sub" },
  { id: "netMargin", ar: "هامش صافي الربح %", en: "Net margin %", kind: "pct" },
];
