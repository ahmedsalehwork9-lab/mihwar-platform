// منطق نقي لصفحة «تصفير بيانات التجربة» (للأدمن). الحماية الفعلية في الخادم؛ هذه طبقة عرض وتأكيد.
/** نطاق الفرع: `RESET <org>/<branch>`؛ نطاق المنشأة: `RESET <org>`. */
export const confirmPhrase = (orgId: number, branchId: number | null = null): string => (branchId == null ? `RESET ${orgId}` : `RESET ${orgId}/${branchId}`);
export const confirmOk = (orgId: number | null, typed: string, branchId: number | null = null): boolean => orgId != null && typed.trim() === confirmPhrase(orgId, branchId);

export type ResetCounts = Record<string, number>;
export const COUNT_LABELS: { key: string; ar: string; en: string }[] = [
  { key: "gl_journal_entries", ar: "قيود اليومية", en: "Journal entries" },
  { key: "gl_journal_lines", ar: "أسطر القيود", en: "Journal lines" },
  { key: "gl_sales_invoices", ar: "فواتير المبيعات", en: "Sales invoices" },
  { key: "gl_sales_payments", ar: "مدفوعات المبيعات", en: "Sales payments" },
  { key: "gl_sales_returns", ar: "مرتجعات المبيعات", en: "Sales returns" },
  { key: "gl_purchase_invoices", ar: "فواتير المشتريات", en: "Purchase invoices" },
  { key: "gl_stock_moves", ar: "حركات المخزون", en: "Stock moves" },
  { key: "gl_price_history", ar: "سجل الأسعار", en: "Price history" },
  { key: "gl_journal_entry_counters", ar: "عدّادات ترقيم القيود", en: "Entry counters" },
  { key: "gl_sales_return_sequences", ar: "عدّادات ترقيم المرتجعات", en: "Return sequences" },
  { key: "orders", ar: "الطلبات الداخلية (مع بنودها)", en: "Internal orders (with items)" },
  { key: "inventory_transfers", ar: "التحويلات المخزنية الداخلية", en: "Internal stock transfers" },
  { key: "products_with_stock", ar: "أصناف بكمية (ستُصفَّر)", en: "Products with stock (to zero)" },
];
/** قيود الفرع التي فيها أسطر لفرع آخر: يرفض الخادم التنفيذ إن وُجدت. */
export const hasMixed = (c: ResetCounts): boolean => (Number(c.mixed_branch_lines) || 0) > 0;
export const totalToDelete = (c: ResetCounts): number => COUNT_LABELS.filter((l) => l.key !== "products_with_stock").reduce((s, l) => s + (Number(c[l.key]) || 0), 0);
export const normalizeCounts = (raw: unknown): ResetCounts => {
  const out: ResetCounts = {};
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw as Record<string, unknown>)) out[k] = Number(v) || 0;
  return out;
};

/** طلبات مع منشآت خارج النطاق: لا تُحذف. */
export const externalKept = (c: ResetCounts): number => Number(c.orders_external_kept) || 0;
