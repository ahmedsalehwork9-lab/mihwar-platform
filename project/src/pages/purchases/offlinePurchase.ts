// =============================================================
// src/pages/purchases/offlinePurchase.ts
// فاتورة مشتريات بلا إنترنت: تُحفظ في الطابور وتُرحَّل لاحقًا عبر الدالة الذرّية post_purchase_invoice
// (قيد + فاتورة + استلام مخزون بالمتوسط المرجّح) بمفتاح تكرار ثابت → لا تتكرر الفاتورة.
// =============================================================
import { supabase } from "../lib/supabase";
import { saveCache, loadCache, cacheKey } from "../../lib/offline/cache";
import { enqueue, registerOfflineHandler, isNetworkError } from "../../lib/offline/queue";
import type { SaleProduct } from "../sales/salesInvoiceApi";
import { remapInvoiceIds } from "../lib/offlineEntities";

export const PURCHASE_OP = "purchase_invoice";

export type PurchaseItemPayload = { product_id: number | null; description: string; qty: number; unit_cost: number; line_total: number };
export type PurchaseRpcPayload = {
  idempotency_key: string; branch_id: number | null; date: string; due_date: string | null; party_id: number | null;
  supplier_name: string | null; supplier_invoice_no: string | null; purchase_kind: "inventory" | "expense" | "asset";
  debit_account_id: number; tax_account_id: number | null; payment_type: "cash" | "credit" | "partial" | "card";
  treasury_account_id: number | null; supplier_account_id: number | null; tax_rate: number; tax_inclusive: boolean;
  paid_amount: number; notes: string | null; items: PurchaseItemPayload[];
};
export type PurchaseOp = { orgId: number; payload: PurchaseRpcPayload; label: string; total: number };

export const purchaseInitKey = (shopId: number | null | undefined) => cacheKey("purch-init", shopId);

export function purchaseLabel(supplier: string | null, total: number, date: string): string {
  return `فاتورة مشتريات ${supplier || "مورد نقدي"} — ${total.toFixed(2)} — ${date}`;
}

/** يضيف الكميات المستلَمة إلى نسخة أصناف الفرع المحلية (نفس نسخة فاتورة المبيعات). */
export function receiveLocal(all: SaleProduct[], items: { product_id: number | null; qty: number }[]): SaleProduct[] {
  const m = new Map<number, number>();
  for (const i of items) if (i.product_id != null && i.qty > 0) m.set(i.product_id, (m.get(i.product_id) ?? 0) + i.qty);
  return all.map((p) => (m.has(p.id) ? { ...p, quantity: p.quantity + (m.get(p.id) ?? 0) } : p));
}

export async function queuePurchaseInvoice(orgId: number, payload: PurchaseRpcPayload, total: number): Promise<void> {
  const label = purchaseLabel(payload.supplier_name, total, payload.date);
  await enqueue<PurchaseOp>(PURCHASE_OP, { orgId, payload, label, total }, label, { id: payload.idempotency_key });
  if (payload.branch_id != null && payload.purchase_kind === "inventory") {
    const k = cacheKey("sales-products", payload.branch_id);
    const snap = await loadCache<SaleProduct[]>(k);
    if (snap) await saveCache(k, receiveLocal(snap.data, payload.items));
  }
}

export type PurchaseRpcResult = { ok: true; duplicate: boolean; invoiceNo: number | null; invoiceYear: number | null } | { ok: false; error: string; missing: boolean };

export async function postPurchaseRpc(orgId: number, payload: PurchaseRpcPayload): Promise<PurchaseRpcResult> {
  const { data, error } = await supabase.rpc("post_purchase_invoice", { p_org: orgId, p: payload });
  if (error) {
    const missing = error.code === "PGRST202" || /could not find the function|schema cache/i.test(error.message || "");
    return { ok: false, error: error.message, missing };
  }
  const r = data as { ok?: boolean; duplicate?: boolean; invoice_no?: number; invoice_year?: number } | null;
  if (!r?.ok) return { ok: false, error: "empty response", missing: false };
  return { ok: true, duplicate: Boolean(r.duplicate), invoiceNo: r.invoice_no ?? null, invoiceYear: r.invoice_year ?? null };
}

let registered = false;
export function registerPurchaseOfflineHandler(): void {
  if (registered) return;
  registered = true;
  registerOfflineHandler<PurchaseOp>(PURCHASE_OP, async (op) => {
    const mapped = await remapInvoiceIds(op.payload.payload);
    if (!mapped.ok) return { ok: false, error: `${op.payload.label}: ${mapped.error}`, retry: false };
    const r = await postPurchaseRpc(op.payload.orgId, mapped.payload);
    if (r.ok) return r.duplicate ? { ok: true, warnings: ["رُفعت سابقًا — لم تتكرر"] } : { ok: true };
    if (isNetworkError(r.error)) return { ok: false, error: r.error, retry: true };
    if (r.missing) return { ok: false, error: "دالة post_purchase_invoice غير مُركَّبة في قاعدة البيانات بعد.", retry: false };
    return { ok: false, error: `${op.payload.label}: ${r.error}`, retry: false };
  });
}
