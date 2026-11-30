// =============================================================
// src/pages/purchases/offlineReturns.ts
// مرتجعات المشتريات/المبيعات بلا إنترنت: تُحفظ في الطابور وتُرحَّل لاحقًا عبر الدالتين الذرّيتين
// post_purchase_return / post_sales_return. الخادم هو المرجع في الكميات المتاحة والمبالغ.
// =============================================================
import { supabase } from "../lib/supabase";
import { saveCache, loadCache, cacheKey } from "../../lib/offline/cache";
import { enqueue, listOps, registerOfflineHandler, isNetworkError } from "../../lib/offline/queue";

export const PURCHASE_RETURN_OP = "purchase_return";
export const SALES_RETURN_OP = "sales_return";
export type ReturnKind = "purchase" | "sales";

export type ReturnRpcPayload = {
  idempotency_key: string; original_invoice_id: number; date: string; refund_mode: "cash" | "credit";
  refund_account_id: number | null; notes: string | null; items: { original_item_index: number; qty: number }[];
  return_account_id?: number | null; tax_account_id?: number | null;   // مبيعات فقط
};
export type ReturnOp = { orgId: number; kind: ReturnKind; payload: ReturnRpcPayload; label: string; total: number };

const opType = (k: ReturnKind) => (k === "purchase" ? PURCHASE_RETURN_OP : SALES_RETURN_OP);
const rpcName = (k: ReturnKind) => (k === "purchase" ? "post_purchase_return" : "post_sales_return");

/** نسخة محلية: الكميات المرتجعة سابقًا لكل فاتورة {invoiceId: {itemIndex: qty}} */
export type ReturnedMap = Record<number, Record<number, number>>;
export const returnedMapKey = (kind: ReturnKind, orgId: number) => cacheKey("ret-qty-map", kind, orgId);
export const returnsInitKey = (kind: ReturnKind, orgId: number, shopId: number | null | undefined) => cacheKey("ret-init", kind, orgId, shopId);
export const returnsInvoicesKey = (kind: ReturnKind, orgId: number, shopId: number | null | undefined) => cacheKey("ret-inv", kind, orgId, shopId);

export function buildReturnedMap(returns: { original_invoice_id: number; status?: string; items: { original_item_index: number; qty: number }[] }[]): ReturnedMap {
  const m: ReturnedMap = {};
  for (const r of returns) {
    if (r.status && r.status !== "posted") continue;
    const inv = (m[r.original_invoice_id] ||= {});
    for (const it of r.items || []) inv[Number(it.original_item_index)] = (inv[Number(it.original_item_index)] || 0) + (Number(it.qty) || 0);
  }
  return m;
}

/** كميات مرتجعات محفوظة في الطابور ولم تُرفع بعد (تُحسب من الطابور نفسه فلا تتكرر). */
export async function pendingReturnedQty(kind: ReturnKind, invoiceId: number): Promise<Record<number, number>> {
  const out: Record<number, number> = {};
  for (const op of await listOps()) {
    if (op.type !== opType(kind) || op.status !== "pending") continue;
    const o = op.payload as ReturnOp;
    if (o.payload.original_invoice_id !== invoiceId) continue;
    for (const it of o.payload.items) out[it.original_item_index] = (out[it.original_item_index] || 0) + (Number(it.qty) || 0);
  }
  return out;
}

/** الكمية المرتجعة سابقًا = ما في النسخة المحلية + ما في الطابور. */
export async function returnedQtyOffline(kind: ReturnKind, orgId: number, invoiceId: number): Promise<Record<number, number>> {
  const base = (await loadCache<ReturnedMap>(returnedMapKey(kind, orgId)))?.data?.[invoiceId] ?? {};
  const pend = await pendingReturnedQty(kind, invoiceId);
  const out: Record<number, number> = { ...base };
  for (const [k, v] of Object.entries(pend)) out[Number(k)] = (out[Number(k)] || 0) + v;
  return out;
}

export async function saveReturnedMap(kind: ReturnKind, orgId: number, map: ReturnedMap): Promise<void> { await saveCache(returnedMapKey(kind, orgId), map); }

export function returnLabel(kind: ReturnKind, total: number, date: string): string {
  return `${kind === "purchase" ? "مرتجع مشتريات" : "مرتجع مبيعات"} ${total.toFixed(2)} — ${date}`;
}

export async function queueReturn(kind: ReturnKind, orgId: number, payload: ReturnRpcPayload, total: number): Promise<void> {
  const label = returnLabel(kind, total, payload.date);
  await enqueue<ReturnOp>(opType(kind), { orgId, kind, payload, label, total }, label, { id: payload.idempotency_key });
}

export type ReturnRpcResult =
  | { ok: true; duplicate: boolean; returnNo: number | null; returnYear: number | null; warning?: string }
  | { ok: false; error: string; missing: boolean };

export async function postReturnRpc(kind: ReturnKind, orgId: number, payload: ReturnRpcPayload): Promise<ReturnRpcResult> {
  const { data, error } = await supabase.rpc(rpcName(kind), { p_org: orgId, p: payload });
  if (error) {
    const missing = error.code === "PGRST202" || /could not find the function|schema cache/i.test(error.message || "");
    return { ok: false, error: error.message, missing };
  }
  const r = data as { ok?: boolean; duplicate?: boolean; return_no?: number; return_year?: number; warning?: string | null } | null;
  if (!r?.ok) return { ok: false, error: "empty response", missing: false };
  return { ok: true, duplicate: Boolean(r.duplicate), returnNo: r.return_no ?? null, returnYear: r.return_year ?? null, warning: r.warning || undefined };
}

let registered = false;
export function registerReturnOfflineHandlers(): void {
  if (registered) return;
  registered = true;
  for (const kind of ["purchase", "sales"] as ReturnKind[]) {
    registerOfflineHandler<ReturnOp>(opType(kind), async (op) => {
      const r = await postReturnRpc(kind, op.payload.orgId, op.payload.payload);
      if (r.ok) {
        const w: string[] = [];
        if (r.duplicate) w.push("رُفع سابقًا — لم يتكرر");
        if (r.warning) w.push(`لم يُعَد المخزون/التكلفة: ${r.warning}`);
        return w.length ? { ok: true, warnings: w } : { ok: true };
      }
      if (isNetworkError(r.error)) return { ok: false, error: r.error, retry: true };
      if (r.missing) return { ok: false, error: `دالة ${rpcName(kind)} غير مُركَّبة في قاعدة البيانات بعد.`, retry: false };
      return { ok: false, error: `${op.payload.label}: ${r.error}`, retry: false };
    });
  }
}
