// =============================================================
// src/pages/accounting/pos/offlinePosLogic.ts
// منطق نقي لنقطة البيع أثناء انقطاع الإنترنت: بناء حمولة الترحيل، الخصم المحلي، الترقيم المؤقت.
// =============================================================
export type PosItem = { product_id?: number; description: string; qty: number; unit_price: number; line_total: number };
export type PosTender = { method: "cash" | "card" | "credit"; account_id: number; party_id?: number | null; amount: number };

export type PosRpcPayload = {
  idempotency_key: string;
  branch_id: number;
  date: string;
  party_id: number | null;
  customer_name: string | null;
  revenue_account_id: number;
  tax_account_id: number | null;
  tax_rate: number;
  shift_id: number | null;
  shift_local_key?: string | null;   // وردية فُتحت بلا إنترنت: تُحوَّل لرقمها الحقيقي عند الرفع
  items: PosItem[];
  tenders: PosTender[];
  expected_total: number;
  offline: boolean;
  offline_ref?: string;
};

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** إجمالي الفاتورة بنفس قاعدة الخادم (ضريبة على الصافي، غير شاملة). */
export function posTotal(items: { qty: number; unit_price: number }[], taxRate: number): number {
  const gross = r2(items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0));
  return r2(gross + r2(gross * (Number(taxRate) || 0) / 100));
}

/** يخصم الكميات المبيعة من نسخة الأصناف المحلية (للعرض فقط). لا يُنتج كمية سالبة محليًا. */
export function deductPosLocal<T extends { id: number; quantity: number }>(products: T[], items: PosItem[]): T[] {
  const sold = new Map<number, number>();
  for (const it of items) if (it.product_id != null) sold.set(it.product_id, (sold.get(it.product_id) ?? 0) + it.qty);
  if (!sold.size) return products;
  return products.map((p) => (sold.has(p.id) ? { ...p, quantity: Math.max(0, (Number(p.quantity) || 0) - (sold.get(p.id) as number)) } : p));
}

export function posOfflineNumber(branchId: number, seq: number): string {
  return `OFF-${branchId}-${String(seq).padStart(4, "0")}`;
}

// ── الورديات بلا إنترنت ──────────────────────────────────────────────
export type ShiftSummaryLite = { count: number; cashCollected: number; cardCollected: number; creditTotal: number; salesTotal: number; expenses: number; expected: number };

/** وردية مفتوحة محليًا (id سالب) إلى أن تُرفع؛ local_key هو مفتاح العملية في الطابور. */
export const isLocalShift = (s: { id: number } | null | undefined): boolean => !!s && s.id < 0;

/**
 * ملخص تقديري للوردية بلا إنترنت = آخر ملخص محفوظ (مبيعات الأونلاين) + فواتير الطابور لنفس الوردية.
 * مصروفات الدرج = المحفوظة في الملخص + ما في الطابور. الرقم الدقيق يُحسب في الخادم عند الرفع.
 */
export function estimateShiftSummary(base: ShiftSummaryLite | null, openingCash: number, queued: { tenders: PosTender[]; expected_total: number }[], queuedExpenses = 0): ShiftSummaryLite {
  const b: ShiftSummaryLite = base ? { ...base } : { count: 0, cashCollected: 0, cardCollected: 0, creditTotal: 0, salesTotal: 0, expenses: 0, expected: 0 };
  for (const q of queued) {
    b.count += 1;
    b.salesTotal += q.expected_total;
    for (const t of q.tenders) {
      if (t.method === "cash") b.cashCollected += t.amount;
      else if (t.method === "card") b.cardCollected += t.amount;
      else b.creditTotal += t.amount;
    }
  }
  b.expenses += Number(queuedExpenses) || 0;   // مصروفات الدرج المحفوظة بلا إنترنت
  const r = (n: number) => Math.round(n * 100) / 100;
  b.cashCollected = r(b.cashCollected); b.cardCollected = r(b.cardCollected); b.creditTotal = r(b.creditTotal);
  b.salesTotal = r(b.salesTotal); b.expenses = r(b.expenses);
  b.expected = r((Number(openingCash) || 0) + b.cashCollected - b.expenses);
  return b;
}

/** هل فاتورة الطابور تخص هذه الوردية؟ (id حقيقي أو مفتاح محلي) */
export function belongsToShift(p: { shift_id: number | null; shift_local_key?: string | null }, shift: { id: number; local_key?: string }): boolean {
  if (shift.id > 0) return p.shift_id === shift.id;
  return !!shift.local_key && p.shift_local_key === shift.local_key;
}
