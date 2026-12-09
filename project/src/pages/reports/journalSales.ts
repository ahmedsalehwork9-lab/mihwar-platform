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
export function journalSales(entries: JEntry[], revIds: Set<number>, vatIds: Set<number>, linkedEntryIds: Set<number>, from: string, to: string, branchId: number | null): JournalSale[] {
  const linkedLabels = new Set<string>();
  for (const e of entries) if (linkedEntryIds.has(e.id)) { const l = jvLabel(e); if (l) linkedLabels.add(l); }
  const out: JournalSale[] = [];
  for (const e of entries) {
    if ((e.status || "") !== "posted" || e.date < from || e.date > to || linkedEntryIds.has(e.id)) continue;
    // عكس قيد فاتورة/مرتجع: الأصل مستبعد فنستبعد عكسه كي لا يُخصم مرتين
    const ref = /JV-\d{4}-\d{4}/.exec(e.description || ""); if (ref && /عكس|reversal/i.test(e.description || "") && linkedLabels.has(ref[0])) continue;
    let net = 0, vat = 0, hit = false;
    for (const l of e.lines || []) {
      if (branchId != null && (l.branch_id ?? e.branch_id ?? null) !== branchId) continue;
      const v = (Number(l.credit) || 0) - (Number(l.debit) || 0);
      if (revIds.has(l.account_id)) { net += v; hit = true; } else if (vatIds.has(l.account_id)) vat += v;
    }
    if (!hit || Math.abs(net) < 0.005) continue;
    out.push({ source: "journal", entry_id: e.id, entry_no: e.entry_no, date: e.date, status: "posted", branch_id: e.branch_id ?? null, subtotal: r2(net), tax_amount: r2(vat), total: r2(net + vat), payment_type: "journal", items: [] });
  }
  return out;
}
