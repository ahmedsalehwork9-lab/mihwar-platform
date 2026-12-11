/**
 * مشتريات القيود اليومية: قيود مُرحّلة تُسجّل الشراء دون فاتورة شراء (مثل «فاتورة مشتريات نقدًا/بنكي/آجل»)،
 * فلا تظهر في التقارير المبنية على جدول فواتير الشراء. نحوّل كل قيد إلى «فاتورة افتراضية» (أو مردود) تُدمج مع الفواتير.
 *
 * التصنيف بتركيب القيد لا بنوعه (بعض المشتريات تُسجَّل كقيد «عام»):
 *  • شراء  = مخزون مدين + طرف مقابل دائن من (مورد | بنك | خزنة) [+ ضريبة مدخلات].
 *  • مردود = مخزون دائن + طرف مقابل مدين من (مورد | بنك | خزنة).
 *  • «عكس قيد JV-…» = تصحيح لقيد سابق: يُخصم من المشتريات/المردودات ولا يُحسب مردودًا حقيقيًا.
 *  • تحويل مخزون بين الفروع (مخزون مقابل مخزون بلا مورد/بنك/خزنة) يُستبعد كليًا.
 * قيود فواتير الشراء ومرتجعاتها (المرتبطة) تُستبعد لأن فواتيرها محسوبة أصلًا؛ والمسودات خارج الحساب.
 */
import { descendantsOf, type JAcc, type JEntry } from "./journalSales";
import type { InvLite } from "./reportsLogic";

export type PAcc = JAcc & { code?: string | null; name?: string | null };
export type PurchaseScope = { inv: Set<number>; cp: Set<number>; supp: Set<number>; vat: Set<number> };
export type JournalPurchase = InvLite & { source: "journal"; entry_id: number; entry_no?: number; kind: "purchase" | "return" | "reversal" };

const r2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const byPrefix = (accounts: PAcc[], prefix: string): number[] => accounts.filter((a) => (a.code || "").startsWith(prefix)).map((a) => a.id);

/** عائلات الحسابات: الأدوار المربوطة إن وُجدت، وإلا أكواد الشجرة القياسية (1101 صندوق، 1102 بنك، 1104 مخزون، 2101 موردون، 1106 ضريبة مدخلات). */
export function purchaseScope(accounts: PAcc[], mapped: { role: string; account_id: number }[]): PurchaseScope {
  const ids = (r: string): number[] => mapped.filter((m) => m.role === r).map((m) => m.account_id);
  const inv = descendantsOf([...ids("inventory"), ...byPrefix(accounts, "1104")], accounts);
  const supp = descendantsOf(byPrefix(accounts, "2101"), accounts);
  const cp = new Set<number>([...byPrefix(accounts, "1101"), ...byPrefix(accounts, "1102"), ...supp]);
  const vat = descendantsOf([...ids("input_vat"), ...ids("output_vat"), ...byPrefix(accounts, "1106")], accounts);
  return { inv, cp, supp, vat };
}

const jvLabel = (e: { entry_year?: number | null; entry_no?: number }): string | null => (e.entry_year != null && e.entry_no != null ? `JV-${e.entry_year}-${String(e.entry_no).padStart(4, "0")}` : null);
const isReversalText = (d: string | null | undefined): boolean => /(^|\s)عكس\s+قيد|reversal\s+of/i.test(d || "");

/**
 * @param linkedEntryIds قيود فواتير الشراء ومرتجعاتها (تُستبعد)
 * @param branchId null = كل الفروع؛ وإلا تُحسب أسطر المخزون والضريبة التابعة للفرع فقط
 * @returns purchases (تشمل التصحيحات السالبة) و returns (مردودات حقيقية موجبة، وعكسها سالب)
 */
export function journalPurchases(entries: JEntry[], accounts: PAcc[], scope: PurchaseScope, linkedEntryIds: Set<number>, from: string, to: string, branchId: number | null): { purchases: JournalPurchase[]; returns: JournalPurchase[] } {
  const name = new Map<number, string>(accounts.map((a) => [a.id, a.name || ""]));
  const linkedLabels = new Set<string>();
  for (const e of entries) if (linkedEntryIds.has(e.id)) { const l = jvLabel(e); if (l) linkedLabels.add(l); }
  const purchases: JournalPurchase[] = [], returns: JournalPurchase[] = [];
  for (const e of entries) {
    if ((e.status || "") !== "posted" || e.date < from || e.date > to || linkedEntryIds.has(e.id)) continue;
    const rev = isReversalText(e.description);
    const ref = /JV-\d{4}-\d{4}/.exec(e.description || ""); if (rev && ref && linkedLabels.has(ref[0])) continue;
    const lines = e.lines || [];
    let invNet = 0, vatNet = 0, cpDebitNet = 0, hasInv = false, supplier: string | null = null;
    for (const l of lines) {
      const d = Number(l.debit) || 0, c = Number(l.credit) || 0;
      if (scope.cp.has(l.account_id)) { cpDebitNet += d - c; if (!supplier && scope.supp.has(l.account_id)) supplier = name.get(l.account_id) || null; }
      if (branchId != null && (l.branch_id ?? e.branch_id ?? null) !== branchId) continue;
      if (scope.inv.has(l.account_id)) { invNet += d - c; hasInv = true; } else if (scope.vat.has(l.account_id)) vatNet += d - c;
    }
    // لا مخزون، أو لا طرف مقابل (مورد/بنك/خزنة) = ليس شراءً ولا مردودًا (مثل تحويل المخزون بين الفروع)
    if (!hasInv || Math.abs(invNet) < 0.005) continue;
    // الاتجاه لازم يتطابق: مخزون مدين ↔ طرف دائن، ومخزون دائن ↔ طرف مدين
    if (!(invNet > 0 ? cpDebitNet < -0.005 : cpDebitNet > 0.005)) continue;
    const base = { source: "journal" as const, entry_id: e.id, entry_no: e.entry_no, date: e.date, status: "posted", branch_id: e.branch_id ?? null, payment_type: "journal", supplier_name: supplier, items: [] };
    if (invNet > 0) {
      // مخزون مدين: شراء. ولو كان قيد عكس فهو عكس مردود سابق فيُخصم من المردودات.
      if (rev) returns.push({ ...base, kind: "reversal", subtotal: -r2(invNet), tax_amount: -r2(vatNet), total: -r2(invNet + vatNet) });
      else purchases.push({ ...base, kind: "purchase", subtotal: r2(invNet), tax_amount: r2(vatNet), total: r2(invNet + vatNet) });
    } else {
      const amt = -invNet, tax = -vatNet;
      // مخزون دائن: مردود حقيقي، ولو كان عكسًا فهو تصحيح لشراء سابق (يُخصم من المشتريات)
      if (rev) purchases.push({ ...base, kind: "reversal", subtotal: -r2(amt), tax_amount: -r2(tax), total: -r2(amt + tax) });
      else returns.push({ ...base, kind: "return", subtotal: r2(amt), tax_amount: r2(tax), total: r2(amt + tax) });
    }
  }
  return { purchases, returns };
}

/** صافي المشتريات للتحليل: المشتريات (بعد التصحيحات) − المردودات الحقيقية، كصفوف فواتير افتراضية. */
export function netPurchaseRows(jp: { purchases: JournalPurchase[]; returns: JournalPurchase[] }): InvLite[] {
  const neg = (x: JournalPurchase): InvLite => ({ ...x, subtotal: -(x.subtotal ?? 0), tax_amount: -(x.tax_amount ?? 0), total: -(x.total ?? 0) });
  return [...jp.purchases, ...jp.returns.map(neg)];
}
export const sumTotal = (rows: { total?: number | null }[]): number => r2(rows.reduce((s, x) => s + (Number(x.total) || 0), 0));
