// =============================================================
// src/pages/accounting/pos/offlineShift.ts
// فتح وإغلاق وردية الكاشير بلا إنترنت.
//  • الفتح: وردية محلية (id سالب + local_key) + عملية في الطابور. عند الرفع تُنشأ الوردية الحقيقية
//    (أو تُربَط بوردية مفتوحة موجودة للفرع) ويُحفظ الربط local_key → id الحقيقي.
//  • فواتير POS المرتبطة بوردية محلية تحمل shift_local_key وتُحوَّل لرقم الوردية عند الرفع.
//  • الإغلاق: يُسجَّل المبلغ الفعلي ووقت الإغلاق؛ الخادم يحسب «المتوقّع» الدقيق عند الرفع.
//  • المصروفات النقدية من الصندوق تبقى أونلاين فقط.
// =============================================================
import { supabase } from "../../lib/supabase";
import * as DB from "../../lib/accountingDb";
import { saveCache, loadCache, cacheKey } from "../../../lib/offline/cache";
import { enqueue, registerOfflineHandler, isNetworkError, newOpId } from "../../../lib/offline/queue";

export const SHIFT_OPEN_OP = "pos_shift_open";
export const SHIFT_CLOSE_OP = "pos_shift_close";

export type LocalShift = DB.GLShift & { local_key?: string };
export type ShiftOpenPayload = { orgId: number; local_key: string; branch_id: number | null; cashier: string | null; opening_cash: number; opened_at: string };
export type ShiftClosePayload = { orgId: number; shift_id: number | null; local_key: string | null; closing_cash: number; closed_at: string; estimated_expected: number };

export const shiftMapKey = (localKey: string) => cacheKey("pos-shift-map", localKey);
export const shiftSummaryKey = (shiftId: number) => cacheKey("pos-shift-sum", shiftId);

export async function resolveShiftId(shiftId: number | null, localKey?: string | null): Promise<number | null | "pending"> {
  if (localKey) { const m = await loadCache<number>(shiftMapKey(localKey)); return m ? m.data : "pending"; }
  return shiftId;
}

export async function queueOpenShift(orgId: number, a: { branch_id: number | null; cashier: string | null; opening_cash: number }): Promise<LocalShift> {
  const local_key = newOpId();
  const opened_at = new Date().toISOString();
  const opening_cash = Math.round((Number(a.opening_cash) || 0) * 100) / 100;
  await enqueue<ShiftOpenPayload>(SHIFT_OPEN_OP, { orgId, local_key, branch_id: a.branch_id, cashier: a.cashier, opening_cash, opened_at }, `فتح وردية — ${opening_cash.toFixed(2)}`, { id: local_key });
  return { id: -Date.now(), organization_id: orgId, branch_id: a.branch_id, cashier: a.cashier, opened_at, opening_cash, closed_at: null, closing_cash: null, expected_cash: null, status: "open", notes: null, local_key };
}

export async function queueCloseShift(orgId: number, shift: LocalShift, closing_cash: number, estimated_expected: number): Promise<void> {
  const closed_at = new Date().toISOString();
  const payload: ShiftClosePayload = { orgId, shift_id: shift.id > 0 ? shift.id : null, local_key: shift.id > 0 ? null : (shift.local_key ?? null), closing_cash: Math.round((Number(closing_cash) || 0) * 100) / 100, closed_at, estimated_expected };
  await enqueue(SHIFT_CLOSE_OP, payload, `إغلاق وردية — فعلي ${payload.closing_cash.toFixed(2)}`, { id: `close-${shift.local_key ?? shift.id}` });
}

let registered = false;
export function registerShiftOfflineHandlers(): void {
  if (registered) return;
  registered = true;

  registerOfflineHandler<ShiftOpenPayload>(SHIFT_OPEN_OP, async (op) => {
    const p = op.payload;
    try {
      if ((await loadCache<number>(shiftMapKey(p.local_key)))) return { ok: true };
      const existing = await DB.fetchOpenShift(p.orgId, p.branch_id);
      if (existing) {
        await saveCache(shiftMapKey(p.local_key), existing.id);
        return { ok: true, warnings: [`وردية مفتوحة موجودة للفرع (#${existing.id}) — رُبطت المبيعات بها. الرصيد الافتتاحي المُدخل بلا إنترنت: ${p.opening_cash.toFixed(2)}`] };
      }
      const { data, error } = await supabase.from("gl_pos_shifts").insert({ organization_id: p.orgId, branch_id: p.branch_id, cashier: p.cashier, opening_cash: p.opening_cash, status: "open", opened_at: p.opened_at }).select("id").single();
      if (error) return isNetworkError(error.message) ? { ok: false, error: error.message, retry: true } : { ok: false, error: `فتح الوردية: ${error.message}`, retry: false };
      await saveCache(shiftMapKey(p.local_key), (data as { id: number }).id);
      return { ok: true };
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      return { ok: false, error: m, retry: isNetworkError(m) };
    }
  });

  registerOfflineHandler<ShiftClosePayload>(SHIFT_CLOSE_OP, async (op) => {
    const p = op.payload;
    try {
      const sid = await resolveShiftId(p.shift_id, p.local_key);
      if (sid === "pending" || sid == null) return { ok: false, error: "وردية الفتح لم تُرفع — أعد المحاولة بعد رفعها", retry: false };
      const { data, error } = await supabase.from("gl_pos_shifts").select("*").eq("id", sid).single();
      if (error) return isNetworkError(error.message) ? { ok: false, error: error.message, retry: true } : { ok: false, error: `إغلاق الوردية: ${error.message}`, retry: false };
      const shift = data as DB.GLShift;
      if (shift.status === "closed") return { ok: true, warnings: ["الوردية مغلقة مسبقًا"] };
      const sum = await DB.shiftSummary(p.orgId, shift);
      const res = await DB.closeShift(p.orgId, sid, p.closing_cash, sum.expected, p.closed_at);
      if (!res.ok) return isNetworkError(res.error) ? { ok: false, error: res.error ?? "", retry: true } : { ok: false, error: `إغلاق الوردية: ${res.error}`, retry: false };
      const diff = Math.round((p.closing_cash - sum.expected) * 100) / 100;
      const w = [`الوردية #${sid}: المتوقّع الدقيق ${sum.expected.toFixed(2)} — الفعلي ${p.closing_cash.toFixed(2)} — ${diff === 0 ? "مطابق" : diff > 0 ? `زيادة ${diff.toFixed(2)}` : `عجز ${Math.abs(diff).toFixed(2)}`}`];
      return { ok: true, warnings: w };
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      return { ok: false, error: m, retry: isNetworkError(m) };
    }
  });
}
