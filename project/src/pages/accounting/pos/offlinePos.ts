// =============================================================
// src/pages/accounting/pos/offlinePos.ts
// ربط نقطة البيع بالعمل بلا إنترنت: حزمة التهيئة المحلية، الطابور، معالج الرفع.
// الرفع بالدالة الذرّية post_pos_invoice ومفتاح التكرار (idempotency_key) — لا تتكرر الفاتورة.
// الورديات وفتح/إغلاق الصندوق تبقى أونلاين فقط (تُفتح الوردية قبل انقطاع الإنترنت).
// =============================================================
import { supabase } from "../../lib/supabase";
import { remapInvoiceIds } from "../../lib/offlineEntities";
import { saveCache, loadCache, cacheKey } from "../../../lib/offline/cache";
import { enqueue, registerOfflineHandler, isNetworkError } from "../../../lib/offline/queue";
import { posOfflineNumber, type PosRpcPayload } from "./offlinePosLogic";
import { resolveShiftId } from "./offlineShift";

export const POS_OP = "pos_invoice";
export type PosOpPayload = { orgId: number; payload: PosRpcPayload; offlineNo: string; total: number };

export const posInitKey = (shopId: number) => cacheKey("pos-init", shopId);

async function nextSeq(branchId: number): Promise<number> {
  const k = cacheKey("off-seq", branchId);
  const cur = (await loadCache<number>(k))?.data ?? 0;
  await saveCache(k, cur + 1);
  return cur + 1;
}

export async function queuePosInvoice(orgId: number, payload: PosRpcPayload): Promise<{ offlineNo: string }> {
  const offlineNo = posOfflineNumber(payload.branch_id, await nextSeq(payload.branch_id));
  const body: PosOpPayload = { orgId, payload: { ...payload, offline: true, offline_ref: offlineNo }, offlineNo, total: payload.expected_total };
  await enqueue(POS_OP, body, `POS ${offlineNo} — ${payload.expected_total.toFixed(2)}`, { id: payload.idempotency_key });
  return { offlineNo };
}

let registered = false;
export function registerPosOfflineHandler(): void {
  if (registered) return;
  registered = true;
  registerOfflineHandler<PosOpPayload>(POS_OP, async (op) => {
    const { shift_local_key, ...rest } = op.payload.payload;
    const sid = await resolveShiftId(rest.shift_id, shift_local_key ?? null);
    if (sid === "pending") return { ok: false, error: `${op.payload.offlineNo}: الوردية المحلية لم تُرفع بعد (افتح الوردية من جديد أو راجع عملية «فتح وردية»)`, retry: false };
    const mapped = await remapInvoiceIds(rest);
    if (!mapped.ok) return { ok: false, error: `${op.payload.offlineNo}: ${mapped.error}`, retry: false };
    const { data, error } = await supabase.rpc("post_pos_invoice", { p_org: op.payload.orgId, p: { ...mapped.payload, shift_id: sid } });
    if (error) {
      if (isNetworkError(error.message)) return { ok: false, error: error.message, retry: true };
      if ((error as { code?: string }).code === "PGRST202") return { ok: false, error: `${op.payload.offlineNo}: دالة post_pos_invoice غير مُركَّبة بعد على قاعدة البيانات`, retry: false };
      return { ok: false, error: `${op.payload.offlineNo}: ${error.message}`, retry: false };
    }
    const r = (data ?? {}) as { duplicate?: boolean; negative_stock?: string[] };
    const w: string[] = [];
    if (r.negative_stock?.length) w.push(`${op.payload.offlineNo}: مخزون سالب بعد الرفع — ${r.negative_stock.join("، ")}`);
    if (r.duplicate) w.push("رُفعت سابقًا — لم تتكرر");
    return { ok: true, warnings: w.length ? w : undefined };
  });
}
