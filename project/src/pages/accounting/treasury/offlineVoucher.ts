// =============================================================
// src/pages/accounting/treasury/offlineVoucher.ts
// سند قبض/صرف بلا إنترنت: يُحفظ في الطابور ويُرحَّل لاحقًا عبر الدالة الذرّية
// post_voucher (مفتاح تكرار ثابت → لا يتكرر السند حتى لو انقطع الاتصال أثناء الرفع).
// =============================================================
import { supabase } from "../../lib/supabase";
import { enqueue, registerOfflineHandler, isNetworkError } from "../../../lib/offline/queue";

export const VOUCHER_OP = "voucher";

export type VoucherRpcPayload = {
  idempotency_key: string; kind: "receipt" | "payment"; date: string;
  treasury_account_id: number; counter_account_id: number; amount: number;
  description: string | null; notes: string | null; branch_id: number | null; party_id: number | null;
};
export type VoucherOp = { orgId: number; payload: VoucherRpcPayload; label: string };

export function voucherLabel(kind: "receipt" | "payment", amount: number, date: string): string {
  return `${kind === "receipt" ? "سند قبض" : "سند صرف"} ${amount.toFixed(2)} — ${date}`;
}

export async function queueVoucher(orgId: number, payload: VoucherRpcPayload): Promise<void> {
  const label = voucherLabel(payload.kind, payload.amount, payload.date);
  await enqueue<VoucherOp>(VOUCHER_OP, { orgId, payload, label }, label, { id: payload.idempotency_key });
}

let registered = false;
export function registerVoucherOfflineHandler(): void {
  if (registered) return;
  registered = true;
  registerOfflineHandler<VoucherOp>(VOUCHER_OP, async (op) => {
    const { data, error } = await supabase.rpc("post_voucher", { p_org: op.payload.orgId, p: op.payload.payload });
    if (error) {
      const missing = error.code === "PGRST202" || /could not find the function|schema cache/i.test(error.message || "");
      if (isNetworkError(error.message)) return { ok: false, error: error.message, retry: true };
      if (missing) return { ok: false, error: "دالة post_voucher غير مُركَّبة في قاعدة البيانات بعد.", retry: false };
      return { ok: false, error: `${op.payload.label}: ${error.message}`, retry: false };
    }
    const r = data as { ok?: boolean; duplicate?: boolean } | null;
    if (!r?.ok) return { ok: false, error: `${op.payload.label}: empty response`, retry: false };
    return r.duplicate ? { ok: true, warnings: ["رُفع سابقًا — لم يتكرر"] } : { ok: true };
  });
}
