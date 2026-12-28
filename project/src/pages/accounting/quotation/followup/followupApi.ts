// followupApi.ts — قراءة العروض المفتوحة وتطبيق تعديل حالة/متابعة. الكتابة عبر جدول العروض نفسه (RLS: يمنع للقراءة فقط)، بحارس: لا فاتورة + نفس الحالة المتوقعة.
import { supabase } from "../../../lib/supabase";
import type { GLQuotation } from "../../../lib/accountingDb";
import type { Patch } from "./followupLogic";

/** عروض المنشأة غير المحوَّلة وغير المرفوضة (أي تاريخ)، الأحدث أولًا. */
export async function fetchOpenQuotations(orgId: number, branchId: number | null): Promise<{ rows: GLQuotation[]; error: string | null }> {
  let q = supabase.from("gl_sales_quotations").select("*").eq("organization_id", orgId).is("invoice_id", null).in("status", ["draft", "sent", "accepted", "expired"]).order("date", { ascending: false }).limit(1000);
  if (branchId != null) q = q.eq("branch_id", branchId);
  const { data, error } = await q;
  return error ? { rows: [], error: error.message } : { rows: (data as GLQuotation[]) ?? [], error: null };
}

export type ApplyRes = { ok: true } | { ok: false; error: string };
export async function applyPatch(id: number, p: Patch): Promise<ApplyRes> {
  const upd: Record<string, unknown> = { extra: p.extra, updated_at: new Date().toISOString() };
  if (p.status) upd.status = p.status;
  if (p.valid_until) upd.valid_until = p.valid_until;
  const { data, error } = await supabase.from("gl_sales_quotations").update(upd).eq("id", id).is("invoice_id", null).eq("status", p.expect).select("id").maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "changed" };
  return { ok: true };
}
