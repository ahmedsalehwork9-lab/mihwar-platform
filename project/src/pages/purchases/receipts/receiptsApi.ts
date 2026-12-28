// =============================================================
// src/pages/purchases/receipts/receiptsApi.ts
// قراءة سندات الاستلام وأوامر الشراء المرتبطة (قراءة فقط عبر RLS). الإنشاء/الإلغاء عبر grnApi (دوال الخادم).
// الجدول مقترح SQL قد لا يكون مُطبَّقًا بعد: نعيد GRN_UNSUPPORTED بدل خطأ خام.
// =============================================================
import { supabase } from "../../lib/supabase";
import { GRN_UNSUPPORTED, toGrn } from "../orders/grnApi";
import { toPO } from "../orders/poApi";
import type { PurchaseOrder } from "../orders/poLogic";
import type { GrnRec } from "./receiptsLogic";

export { GRN_UNSUPPORTED };
type Res<T> = { ok: true; data: T } | { ok: false; error: string };
const missing = (e: { code?: string; message?: string }): boolean => e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || "");
const fail = <T,>(e: { code?: string; message?: string }): Res<T> => ({ ok: false, error: missing(e) ? GRN_UNSUPPORTED : e.message || "request failed" });
const COLS = "id, po_id, grn_no, grn_year, date, status, items, notes, cancel_reason";

export async function fetchReceiptsInRange(orgId: number, from: string, to: string): Promise<Res<GrnRec[]>> {
  const { data, error } = await supabase.from("gl_goods_receipts").select(COLS).eq("organization_id", orgId).gte("date", from).lte("date", to).order("id", { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: ((data as Record<string, unknown>[]) ?? []).map(toGrn) };
}

export async function fetchPOsByIds(orgId: number, ids: number[]): Promise<Res<PurchaseOrder[]>> {
  const out: PurchaseOrder[] = [];
  const uniq = [...new Set(ids)];
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await supabase.from("gl_purchase_orders").select("*").eq("organization_id", orgId).in("id", uniq.slice(i, i + 200));
    if (error) return { ok: false, error: error.message };
    out.push(...((data as Record<string, unknown>[]) ?? []).map(toPO));
  }
  return { ok: true, data: out };
}

/** أوامر الشراء المُرسَلة (أي تاريخ) مع كل استلاماتها، لحساب ما بقي للاستلام. */
export async function fetchOpenOrdersWithReceipts(orgId: number): Promise<Res<{ pos: PurchaseOrder[]; grns: GrnRec[] }>> {
  const { data, error } = await supabase.from("gl_purchase_orders").select("*").eq("organization_id", orgId).eq("status", "sent").order("date", { ascending: false }).limit(500);
  if (error) return { ok: false, error: error.message };
  const pos = ((data as Record<string, unknown>[]) ?? []).map(toPO);
  const grns: GrnRec[] = [];
  for (let i = 0; i < pos.length; i += 200) {
    const g = await supabase.from("gl_goods_receipts").select(COLS).eq("organization_id", orgId).in("po_id", pos.slice(i, i + 200).map((p) => p.id));
    if (g.error) return fail(g.error);
    grns.push(...((g.data as Record<string, unknown>[]) ?? []).map(toGrn));
  }
  return { ok: true, data: { pos, grns } };
}
