// =============================================================
// src/pages/accounting/treasury/transferLogic.ts
// قيد التحويل بين الخزن/البنوك مع عمولة اختيارية (تسوية الشبكة «مدى»):
//   مدين البنك (المبلغ − العمولة) + مدين مصروف العمولة (العمولة) = دائن حساب الشبكة المؤقت (المبلغ).
// دوال نقية قابلة للاختبار.
// =============================================================
export type TLine = { account_id: number; debit: number; credit: number; branch_id: number | null; note: string };
export type TransferSide = { account_id: number; branch_id: number | null; name: string };
export type TransferErr = "AMOUNT" | "FEE" | "FEE_ACC" | "UNLINKED";

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
export const isNetworkLike = (name: string, kind?: string | null): boolean => kind === "pos" || /شبكة|مدى|mada|\bpos\b|visa|فيزا/i.test(name);

export function buildTransferLines(a: { from: TransferSide; to: TransferSide; amount: number; fee?: { account_id: number | null; amount: number; label: string } | null }): { ok: true; lines: TLine[] } | { ok: false; error: TransferErr } {
  const amt = r2(a.amount); if (amt <= 0) return { ok: false, error: "AMOUNT" };
  const fee = a.fee ? r2(a.fee.amount) : 0;
  if (fee < 0 || fee >= amt) return { ok: false, error: "FEE" };
  if (fee > 0 && !a.fee?.account_id) return { ok: false, error: "FEE_ACC" };
  if (!a.from.account_id || !a.to.account_id) return { ok: false, error: "UNLINKED" };
  const lines: TLine[] = [{ account_id: a.to.account_id, debit: r2(amt - fee), credit: 0, branch_id: a.to.branch_id, note: a.to.name }];
  if (fee > 0) lines.push({ account_id: a.fee!.account_id as number, debit: fee, credit: 0, branch_id: a.from.branch_id, note: a.fee!.label });
  lines.push({ account_id: a.from.account_id, debit: 0, credit: amt, branch_id: a.from.branch_id, note: a.from.name });
  return { ok: true, lines };
}
