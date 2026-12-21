/**
 * مبيعات القيود اليومية: قيود مُرحّلة تُسجّل إيراد مبيعات (مثل قيد المبيعات النقدية اليومي) دون فاتورة،
 * فلا تظهر في التقارير المبنية على جدول الفواتير. نحوّل كل قيد إلى «فاتورة افتراضية» تُدمج مع الفواتير.
 * القاعدة: المبيعات = الفواتير + قيود الإيراد المُرحّلة غير المرتبطة بفاتورة أو مرتجع (المسودات خارج الحساب).
 */
import type { InvLite } from "./reportsLogic";

export type JEntry = {
  id: number; date: string; status?: string | null; entry_no?: number; entry_year?: number | null; description?: string | null; branch_id?: number | null;
  lines: { account_id: number; debit: number; credit: number; branch_id?: number | null }[];
};
export type JAcc = { id: number; parent_id: number | null };
export type JournalSale = InvLite & { source: "journal"; entry_id: number; entry_no?: number };

/** حسابات العملاء الفرعية (كود يبدأ بـ 1103 وأطول منه) → اسم العميل. المراكز الرئيسية (is_group) تُستبعد. */
export function customerAccountNames(accounts: { id: number; code?: string | null; name?: string | null; is_group?: boolean | null }[]): Map<number, string> {
  const m = new Map<number, string>();
  for (const a of accounts) { const c = a.code || ""; if (c.startsWith("1103") && c.length > 4 && !a.is_group) m.set(a.id, a.name || ""); }
  return m;
}

const r2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** كل الحسابات المربوطة + أبناؤها (أي عمق) */
export function descendantsOf(rootIds: number[], accounts: JAcc[]): Set<number> {
  const out = new Set<number>(rootIds); let grew = true;
  while (grew) { grew = false; for (const a of accounts) if (a.parent_id != null && out.has(a.parent_id) && !out.has(a.id)) { out.add(a.id); grew = true; } }
  return out;
}

/** حسابات الإيراد المربوطة + إخوتها تحت نفس الحساب الأب (مثل مبيعات كل فرع ومردودات المبيعات) + أبناؤها. */
export function revenueFamily(mappedIds: number[], accounts: JAcc[]): Set<number> {
  const parents = accounts.filter((a) => mappedIds.includes(a.id) && a.parent_id != null).map((a) => a.parent_id as number);
  return descendantsOf([...mappedIds, ...parents], accounts);
}

const jvLabel = (e: { entry_year?: number | null; entry_no?: number }): string | null => (e.entry_year != null && e.entry_no != null ? `JV-${e.entry_year}-${String(e.entry_no).padStart(4, "0")}` : null);

/**
 * @param linkedEntryIds قيود الفواتير والمرتجعات (تُستبعد لأن فواتيرها محسوبة)
 * @param branchId null = كل الفروع
 */
export function journalSales(entries: JEntry[], revIds: Set<number>, vatIds: Set<number>, linkedEntryIds: Set<number>, from: string, to: string, branchId: number | null, custNames?: Map<number, string>): JournalSale[] {
  const linkedLabels = new Set<string>();
  for (const e of entries) if (linkedEntryIds.has(e.id)) { const l = jvLabel(e); if (l) linkedLabels.add(l); }
  const out: JournalSale[] = [];
  for (const e of entries) {
    if ((e.status || "") !== "posted" || e.date < from || e.date > to || linkedEntryIds.has(e.id)) continue;
    // عكس قيد فاتورة/مرتجع: الأصل مستبعد فنستبعد عكسه كي لا يُخصم مرتين
    const ref = /JV-\d{4}-\d{4}/.exec(e.description || ""); if (ref && /عكس|reversal/i.test(e.description || "") && linkedLabels.has(ref[0])) continue;
    let net = 0, vat = 0, hit = false; const revBranches = new Set<number>(); const custDebit = new Map<string, number>();
    for (const l of e.lines || []) {
      if (custNames?.has(l.account_id)) { const dv = (Number(l.debit) || 0) - (Number(l.credit) || 0); if (dv > 0) custDebit.set(custNames.get(l.account_id) || "", (custDebit.get(custNames.get(l.account_id) || "") || 0) + dv); }
      if (branchId != null && (l.branch_id ?? e.branch_id ?? null) !== branchId) continue;
      const v = (Number(l.credit) || 0) - (Number(l.debit) || 0);
      if (revIds.has(l.account_id)) { net += v; hit = true; if (l.branch_id != null) revBranches.add(Number(l.branch_id)); } else if (vatIds.has(l.account_id)) vat += v;
    }
    if (!hit || Math.abs(net) < 0.005) continue;
    // العميل = أكبر مدين على حسابات العملاء في القيد (البيع الآجل)؛ ومبلغه هو المدين لا كل القيد (قد يكون جزء منه نقدًا/بنكًا)
    let cust: string | null = null, custAmt = 0; for (const [n, v] of custDebit) if (v > custAmt) { cust = n; custAmt = v; }
    out.push({ source: "journal", entry_id: e.id, entry_no: e.entry_no, date: e.date, status: "posted", branch_id: e.branch_id ?? (revBranches.size === 1 ? [...revBranches][0] : null), customer_name: cust, customer_amount: cust ? r2(custAmt) : undefined, subtotal: r2(net), tax_amount: r2(vat), total: r2(net + vat), payment_type: "journal", items: [] });
  }
  return out;
}

export type ReturnsStat = { amount: number; count: number };
/**
 * مردودات المبيعات من الدفتر: صافي مدين حسابات عائلة الإيراد التي اسمها مردودات/مرتجع (قيود مُرحّلة فقط).
 * تشمل مرتجعات الفواتير وقيود المردودات اليدوية على السواء.
 */
export function ledgerSalesReturns(entries: JEntry[], accounts: Array<JAcc & { name?: string | null }>, familyIds: Set<number>, from: string, to: string, branchId: number | null): ReturnsStat {
  const ret = new Set(accounts.filter((a) => familyIds.has(a.id) && /مردود|مرتجع|return/i.test(a.name || "")).map((a) => a.id));
  let amount = 0; let count = 0;
  for (const e of entries) {
    if ((e.status || "") !== "posted" || e.date < from || e.date > to) continue;
    let v = 0;
    for (const l of e.lines || []) { if (!ret.has(l.account_id)) continue; if (branchId != null && (l.branch_id ?? e.branch_id ?? null) !== branchId) continue; v += (Number(l.debit) || 0) - (Number(l.credit) || 0); }
    if (Math.abs(v) > 0.004) { amount += v; count++; }
  }
  return { amount: r2(amount), count };
}
