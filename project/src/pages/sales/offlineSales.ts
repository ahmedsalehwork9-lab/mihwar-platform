// =============================================================
// src/pages/sales/offlineSales.ts
// ربط فاتورة المبيعات بالعمل بلا إنترنت: نسخة الأصناف، الطابور، معالج الرفع.
// الترحيل يتم بنفس الدالة الذرّية post_sales_invoice ونفس مفتاح التكرار،
// فلا تتكرر الفاتورة حتى لو انقطع الاتصال أثناء الرفع.
// =============================================================
import { saveCache, loadCache, cacheKey } from "../../lib/offline/cache";
import { enqueue, registerOfflineHandler, isNetworkError } from "../../lib/offline/queue";
import * as API from "./salesInvoiceApi";
import { remapInvoiceIds } from "../lib/offlineEntities";
import { deductLocal, offlineNumber, negativeStockWarnings } from "./offlineSalesLogic";

export const SALES_OP = "sales_invoice";

export type SalesOpPayload = { orgId: number; invoice: API.InvoicePayload; offlineNo: string; total: number };

export const productsKey = (branchId: number) => cacheKey("sales-products", branchId);
export const initKey = (shopId: number | null | undefined) => cacheKey("sales-init", shopId);
export const whKey = (orgId: number, branchId: number) => cacheKey("sales-wh", orgId, branchId);

/** يحدّث نسخة أصناف الفرع في الخلفية (عند وجود إنترنت). */
export async function refreshProductSnapshot(branchId: number): Promise<number> {
  const all = await API.fetchAllProducts(branchId);
  await saveCache(productsKey(branchId), all);
  return all.length;
}

export async function loadProductSnapshot(branchId: number): Promise<{ data: API.SaleProduct[]; savedAt: number } | null> {
  return loadCache<API.SaleProduct[]>(productsKey(branchId));
}

async function nextSeq(branchId: number): Promise<number> {
  const k = cacheKey("off-seq", branchId);
  const cur = (await loadCache<number>(k))?.data ?? 0;
  await saveCache(k, cur + 1);
  return cur + 1;
}

/** يحفظ الفاتورة في الطابور ويخصم الكميات من النسخة المحلية. */
export async function queueSalesInvoice(orgId: number, invoice: API.InvoicePayload): Promise<{ offlineNo: string }> {
  const offlineNo = offlineNumber(invoice.branch_id, await nextSeq(invoice.branch_id));
  const payload: SalesOpPayload = { orgId, invoice: { ...invoice, offline: true, offline_ref: offlineNo }, offlineNo, total: invoice.expected_total };
  await enqueue(SALES_OP, payload, `${offlineNo} — ${invoice.expected_total.toFixed(2)}`, { id: invoice.idempotency_key });
  const snap = await loadProductSnapshot(invoice.branch_id);
  if (snap) await saveCache(productsKey(invoice.branch_id), deductLocal(snap.data, invoice.items));
  return { offlineNo };
}

let registered = false;
/** يسجَّل مرة واحدة عند بدء التطبيق ليعمل الرفع حتى لو الصفحة غير مفتوحة. */
export function registerSalesOfflineHandler(): void {
  if (registered) return;
  registered = true;
  registerOfflineHandler<SalesOpPayload>(SALES_OP, async (op) => {
    const mapped = await remapInvoiceIds(op.payload.invoice);
    if (!mapped.ok) return { ok: false, error: `${op.payload.offlineNo}: ${mapped.error}`, retry: false };
    const res = await API.postSalesInvoice(op.payload.orgId, mapped.payload);
    if (res.ok) {
      const w = negativeStockWarnings(res.negativeStock);
      if (res.duplicate) w.push("رُفعت سابقًا — لم تتكرر");
      return { ok: true, warnings: w.length ? w : undefined };
    }
    if (isNetworkError(res.error)) return { ok: false, error: res.error, retry: true };
    return { ok: false, error: `${op.payload.offlineNo}: ${res.error}`, retry: false };
  });
}
