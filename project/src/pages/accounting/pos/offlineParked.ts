// =============================================================
// src/pages/accounting/pos/offlineParked.ts
// الفواتير المعلّقة بلا إنترنت:
//  • التعليق بلا إنترنت يُحفظ محليًا (رقم سالب) + عملية في الطابور تُدخله في قاعدة البيانات عند عودة الاتصال
//    (يمنع التكرار بمفتاح opKey داخل data). استرجاع معلّقة محلية قبل رفعها يلغي عمليتها.
//  • حذف/استرجاع معلّقة من الخادم بلا إنترنت: يُحفظ كعملية حذف في الطابور وتختفي من القائمة فورًا.
// =============================================================
import { supabase } from "../../lib/supabase";
import { saveCache, loadCache, cacheKey } from "../../../lib/offline/cache";
import { enqueue, removeOp, registerOfflineHandler, isNetworkError, newOpId } from "../../../lib/offline/queue";
import type { GLParked, ParkedData } from "../../lib/accountingDb";

export const PARK_OP = "pos_park";
export const UNPARK_OP = "pos_unpark";

export type ParkOp = { orgId: number; branch_id: number | null; cashier: string | null; label: string | null; data: ParkedData; localId: number };
export type UnparkOp = { parkedId: number };

export const localParkedKey = (orgId: number, branchId: number | null) => cacheKey("pos-parked-local", orgId, branchId);
export const serverParkedKey = (orgId: number, branchId: number | null) => cacheKey("pos-parked-server", orgId, branchId);

export type LocalParked = GLParked & { opKey: string };

export async function loadLocalParked(orgId: number, branchId: number | null): Promise<LocalParked[]> {
  return (await loadCache<LocalParked[]>(localParkedKey(orgId, branchId)))?.data ?? [];
}

export async function parkLocally(orgId: number, branchId: number | null, a: { cashier: string | null; label: string | null; data: ParkedData }): Promise<LocalParked> {
  const opKey = newOpId();
  const localId = -(Date.now() * 1000 + Math.floor(Math.random() * 1000));
  const data: ParkedData = { ...a.data, opKey };
  const item: LocalParked = { id: localId, organization_id: orgId, branch_id: branchId, cashier: a.cashier, label: a.label, data, created_at: new Date().toISOString(), opKey };
  await enqueue<ParkOp>(PARK_OP, { orgId, branch_id: branchId, cashier: a.cashier, label: a.label, data, localId }, `تعليق فاتورة${a.label ? `: ${a.label}` : ""}`, { id: opKey });
  await saveCache(localParkedKey(orgId, branchId), [item, ...(await loadLocalParked(orgId, branchId))]);
  return item;
}

/** يزيل معلّقة محلية (عند الاسترجاع/الحذف) ويلغي عملية رفعها إن لم تُرفع بعد. */
export async function dropLocalParked(orgId: number, branchId: number | null, item: LocalParked): Promise<void> {
  await removeOp(item.opKey);
  await saveCache(localParkedKey(orgId, branchId), (await loadLocalParked(orgId, branchId)).filter((x) => x.id !== item.id));
}

/** حذف معلّقة من الخادم بلا إنترنت: عملية في الطابور + إخفاؤها من النسخة المحلية للقائمة. */
export async function unparkLater(orgId: number, branchId: number | null, parkedId: number): Promise<void> {
  await enqueue<UnparkOp>(UNPARK_OP, { parkedId }, `حذف فاتورة معلّقة #${parkedId}`, { id: `unpark-${parkedId}` });
  const c = await loadCache<GLParked[]>(serverParkedKey(orgId, branchId));
  if (c) await saveCache(serverParkedKey(orgId, branchId), c.data.filter((x) => x.id !== parkedId));
}

let registered = false;
export function registerParkedOfflineHandlers(): void {
  if (registered) return;
  registered = true;
  registerOfflineHandler<ParkOp>(PARK_OP, async (op) => {
    const o = op.payload;
    const key = o.data.opKey;
    if (key) {
      const ex = await supabase.from("gl_pos_parked").select("id").eq("organization_id", o.orgId).eq("data->>opKey", key).limit(1);
      if (ex.error) return { ok: false, error: ex.error.message, retry: isNetworkError(ex.error.message) };
      if ((ex.data as unknown[] | null)?.length) { await dropFromLocal(o); return { ok: true }; }
    }
    const { error } = await supabase.from("gl_pos_parked").insert({ organization_id: o.orgId, branch_id: o.branch_id, cashier: o.cashier, label: o.label, data: o.data });
    if (error) return { ok: false, error: `تعليق فاتورة: ${error.message}`, retry: isNetworkError(error.message) };
    await dropFromLocal(o);
    return { ok: true };
  });
  registerOfflineHandler<UnparkOp>(UNPARK_OP, async (op) => {
    const { error } = await supabase.from("gl_pos_parked").delete().eq("id", op.payload.parkedId);
    if (error) return { ok: false, error: error.message, retry: isNetworkError(error.message) };
    return { ok: true };
  });
}
async function dropFromLocal(o: ParkOp): Promise<void> {
  const k = localParkedKey(o.orgId, o.branch_id);
  const cur = (await loadCache<LocalParked[]>(k))?.data ?? [];
  await saveCache(k, cur.filter((x) => x.id !== o.localId));
}
