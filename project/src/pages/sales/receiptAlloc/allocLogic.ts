// =============================================================
// allocLogic.ts — ربط سندات القبض بفواتير المبيعات الآجلة يدويًا: حسابات وتحقق (دوال نقية).
// المتبقي على الفاتورة = الإجمالي − المدفوع وقت البيع − مجموع التخصيصات غير الملغاة.
// =============================================================
export type ReceiptRow = { entryId: number; date: string; no: string; description: string; amount: number; allocated: number; left: number };
export type InvoiceRow = { id: number; no: string; date: string; dueDate: string | null; total: number; paid: number; allocated: number; outstanding: number };
export type AllocRow = { id: number; entryId: number; invoiceId: number; amount: number };

const r2 = (x: unknown): number => Math.round((Number(x) || 0) * 100) / 100;
export const outstandingOf = (total: unknown, paid: unknown, allocated: unknown): number => Math.max(0, r2(r2(total) - r2(paid) - r2(allocated)));

export function sumBy(allocs: AllocRow[], key: "entryId" | "invoiceId"): Map<number, number> {
  const m = new Map<number, number>();
  for (const a of allocs) m.set(a[key], r2((m.get(a[key]) ?? 0) + r2(a.amount)));
  return m;
}

export type Entered = Map<number, string>; // invoiceId → نص المبلغ
export type RowError = "invalid" | "over_invoice";
export type Check = { total: number; left: number; errors: Map<number, RowError>; overReceipt: boolean; rows: { invoiceId: number; amount: number }[]; canSave: boolean };

/** تحقق مما أدخله المستخدم مقابل المتبقي على كل فاتورة وعلى السند. */
export function checkEntered(receiptLeft: number, invoices: InvoiceRow[], entered: Entered): Check {
  const errors = new Map<number, RowError>(); const rows: { invoiceId: number; amount: number }[] = [];
  for (const inv of invoices) {
    const raw = (entered.get(inv.id) ?? "").trim(); if (!raw) continue;
    const v = Number(raw);
    if (!Number.isFinite(v) || v <= 0) { errors.set(inv.id, "invalid"); continue; }
    if (r2(v) > inv.outstanding + 0.005) { errors.set(inv.id, "over_invoice"); continue; }
    rows.push({ invoiceId: inv.id, amount: r2(v) });
  }
  const total = r2(rows.reduce((s, x) => s + x.amount, 0)); const overReceipt = total > r2(receiptLeft) + 0.005;
  return { total, left: r2(receiptLeft - total), errors, overReceipt, rows, canSave: rows.length > 0 && errors.size === 0 && !overReceipt };
}

/** مبلغ تعبئة سريعة لفاتورة: الأقل من متبقي الفاتورة وما بقي من السند (0 إن لم يبقَ شيء). */
export function fillAmount(receiptLeft: number, alreadyEntered: number, outstanding: number): number {
  return Math.max(0, r2(Math.min(outstanding, receiptLeft - alreadyEntered)));
}
