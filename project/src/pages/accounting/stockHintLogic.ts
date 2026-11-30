// =============================================================
// src/pages/accounting/stockHintLogic.ts
// تنبيه شاشة الأرصدة الافتتاحية: مقارنة قيمة مخزون الوحدة برصيد حساب المخزون الفعلي في الدفتر
// (افتتاحي + مشتريات + مبيعات…) بدل مقارنتها بالمُدخل الافتتاحي فقط — لتفادي اقتراح تعبئة تُضاعف القيمة.
// Compares warehouse stock value with the real ledger balance of the inventory account.
// =============================================================

export type StockHintKind = "matched" | "gap" | "empty" | "none";
export type StockHint = { kind: StockHintKind; stock: number; ledger: number; diff: number; canFill: boolean };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * matched: الفرق ≤ max(1 ريال، 1%) → لا تُعرض أي تعبئة
 * gap:     الدفتر فيه حركة لكن الفرق أكبر → للمراجعة فقط (لا زر تعبئة)
 * empty:   لا رصيد ولا حركة على الحساب → يظهر زر التعبئة
 * none:    لا مخزون في الوحدة
 */
export function stockHint(stockValue: number, ledgerNet: number, ledgerLines: number): StockHint {
  const stock = r2(stockValue), ledger = r2(ledgerNet), diff = r2(stock - ledger);
  if (!(stock > 0)) return { kind: "none", stock, ledger, diff, canFill: false };
  if (ledgerLines === 0 && Math.abs(ledger) < 0.005) return { kind: "empty", stock, ledger, diff, canFill: true };
  const tol = Math.max(1, stock * 0.01);
  if (Math.abs(diff) <= tol) return { kind: "matched", stock, ledger, diff, canFill: false };
  return { kind: "gap", stock, ledger, diff, canFill: false };
}
