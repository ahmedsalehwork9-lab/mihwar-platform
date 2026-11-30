// =============================================================
// src/pages/accounting/pos/offlineShiftExpense.ts
// مصروف نقدي من درج الوردية بلا إنترنت: يُحفظ في الطابور ويُرحَّل عبر الدالة الذرّية post_shift_expense.
// الوردية المحلية (فُتحت بلا إنترنت) تُحوَّل لرقمها الحقيقي عند الرفع. الطابور FIFO فيُرفع المصروف قبل إغلاق الوردية.
// =============================================================
import { supabase } from "../../lib/supabase";
import { enqueue, listOps, registerOfflineHandler, isNetworkError } from "../../../lib/offline/queue";
import { resolveShiftId } from "./offlineShift";
import { belongsToShift } from "./offlinePosLogic";

export const SHIFT_EXPENSE_OP = "pos_shift_expense";

export type ShiftExpenseRpcPayload = {
  idempotency_key: string; shift_id: number | null; shift_local_key?: string | null; branch_id: number | null; date: string;
  amount: number; reason: string | null; expense_account_id: number; cash_account_id: number;
};
export type ShiftExpenseOp = { orgId: number; payload: ShiftExpenseRpcPayload; label: string };

export function expenseLabel(amount: number, reason: string | null): string {
  return `مصروف نقدي ${amount.toFixed(2)}${reason ? ` — ${reason}` : ""}`;
}

export async function queueShiftExpense(orgId: number, payload: ShiftExpenseRpcPayload): Promise<void> {
  const label = expenseLabel(payload.amount, payload.reason);
  await enqueue<ShiftExpenseOp>(SHIFT_EXPENSE_OP, { orgId, payload, label }, label, { id: payload.idempotency_key });
}

/** مجموع مصروفات الطابور (لم تُرفع) الخاصة بهذه الوردية — لتقدير رصيد الدرج بلا إنترنت. */
export async function queuedExpensesTotal(shift: { id: number; local_key?: string }): Promise<number> {
  let sum = 0;
  for (const op of await listOps()) {
    if (op.type !== SHIFT_EXPENSE_OP || op.status !== "pending") continue;
    const p = (op.payload as ShiftExpenseOp).payload;
    if (belongsToShift({ shift_id: p.shift_id, shift_local_key: p.shift_local_key ?? null }, shift)) sum += Number(p.amount) || 0;
  }
  return Math.round(sum * 100) / 100;
}

export type ExpenseRpcResult = { ok: true; duplicate: boolean } | { ok: false; error: string; missing: boolean };
export async function postShiftExpenseRpc(orgId: number, payload: ShiftExpenseRpcPayload): Promise<ExpenseRpcResult> {
  const { shift_local_key: _k, ...body } = payload;
  void _k;
  const { data, error } = await supabase.rpc("post_shift_expense", { p_org: orgId, p: body });
  if (error) return { ok: false, error: error.message, missing: error.code === "PGRST202" || /could not find the function|schema cache/i.test(error.message || "") };
  const r = data as { ok?: boolean; duplicate?: boolean } | null;
  return r?.ok ? { ok: true, duplicate: Boolean(r.duplicate) } : { ok: false, error: "empty response", missing: false };
}

let registered = false;
export function registerShiftExpenseHandler(): void {
  if (registered) return;
  registered = true;
  registerOfflineHandler<ShiftExpenseOp>(SHIFT_EXPENSE_OP, async (op) => {
    const { shift_local_key, shift_id } = op.payload.payload;
    const sid = await resolveShiftId(shift_id, shift_local_key ?? null);
    if (sid === "pending" || sid == null) return { ok: false, error: `${op.payload.label}: الوردية المحلية لم تُرفع بعد`, retry: false };
    const r = await postShiftExpenseRpc(op.payload.orgId, { ...op.payload.payload, shift_id: sid });
    if (r.ok) return r.duplicate ? { ok: true, warnings: ["رُفع سابقًا — لم يتكرر"] } : { ok: true };
    if (isNetworkError(r.error)) return { ok: false, error: r.error, retry: true };
    if (r.missing) return { ok: false, error: "دالة post_shift_expense غير مُركَّبة في قاعدة البيانات بعد.", retry: false };
    return { ok: false, error: `${op.payload.label}: ${r.error}`, retry: false };
  });
}
