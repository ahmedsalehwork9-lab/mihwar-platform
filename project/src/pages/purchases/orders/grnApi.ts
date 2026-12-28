// =============================================================
// grnApi.ts — استلام البضاعة على أوامر الشراء. القراءة عبر RLS، والكتابة عبر دوال الخادم (لا كتابة مباشرة ولا Service Role).
// الجدول مقترح SQL قد لا يكون مُطبَّقًا بعد: نعيد GRN_UNSUPPORTED بدل خطأ خام.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { Grn, GrnLine, InvItem } from "./matchLogic";

export const GRN_UNSUPPORTED = "grn-unsupported";
type Res<T> = { ok: true; data: T } | { ok: false; error: string };
const missing = (e: { code?: string; message?: string }): boolean => e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || /does not exist|schema cache|could not find the function/i.test(e.message || "");
const fail = <T,>(e: { code?: string; message?: string }): Res<T> => ({ ok: false, error: missing(e) ? GRN_UNSUPPORTED : e.message || "request failed" });

export const toGrn = (r: Record<string, unknown>): Grn & { po_id: number } => ({
  id: Number(r.id), po_id: Number(r.po_id), grn_no: Number(r.grn_no), grn_year: Number(r.grn_year), date: String(r.date ?? ""), status: r.status === "cancelled" ? "cancelled" : "posted",
  items: Array.isArray(r.items) ? (r.items as Record<string, unknown>[]).map((x) => ({ line: Number(x.line), qty: Number(x.qty) || 0 })).filter((x) => Number.isInteger(x.line) && x.line >= 0) : [],
  notes: r.notes == null ? null : String(r.notes), cancel_reason: r.cancel_reason == null ? null : String(r.cancel_reason),
});

export async function fetchReceipts(orgId: number, poIds: number[]): Promise<Res<(Grn & { po_id: number })[]>> {
  if (!poIds.length) return { ok: true, data: [] };
  const out: (Grn & { po_id: number })[] = [];
  for (let i = 0; i < poIds.length; i += 200) {
    const { data, error } = await supabase.from("gl_goods_receipts").select("id, po_id, grn_no, grn_year, date, status, items, notes, cancel_reason").eq("organization_id", orgId).in("po_id", poIds.slice(i, i + 200)).order("id", { ascending: true });
    if (error) return fail(error);
    out.push(...((data as Record<string, unknown>[]) ?? []).map(toGrn));
  }
  return { ok: true, data: out };
}

export async function createReceipt(orgId: number, poId: number, date: string, items: GrnLine[], notes: string): Promise<Res<{ id: number; grn_no: number; grn_year: number }>> {
  const { data, error } = await supabase.rpc("gl_grn_create", { p_org: orgId, p_po: poId, p_date: date, p_items: items, p_notes: notes.trim() || null });
  if (error) return fail(error);
  const r = data as { id?: number; grn_no?: number; grn_year?: number } | null;
  return r?.id ? { ok: true, data: { id: r.id, grn_no: Number(r.grn_no), grn_year: Number(r.grn_year) } } : { ok: false, error: "empty response" };
}
export async function cancelReceipt(orgId: number, grnId: number, reason: string): Promise<Res<null>> {
  const { error } = await supabase.rpc("gl_grn_cancel", { p_org: orgId, p_grn: grnId, p_reason: reason.trim() });
  return error ? fail(error) : { ok: true, data: null };
}

/** بنود فاتورة المشتريات المرتبطة بالأمر (للقراءة فقط). */
export async function fetchInvoiceItems(invoiceId: number): Promise<Res<InvItem[]>> {
  const { data, error } = await supabase.from("gl_purchase_invoices").select("items").eq("id", invoiceId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  const raw = (data as { items?: unknown } | null)?.items;
  const list = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  return { ok: true, data: list.map((x) => ({ product_id: x.product_id == null || !Number.isFinite(Number(x.product_id)) ? null : Number(x.product_id), description: String(x.description ?? x.name ?? ""), qty: Number(x.qty) || 0, unit_cost: Number(x.unit_cost) || 0, line_total: x.line_total == null ? null : Number(x.line_total) })) };
}

/** يربط الأمر بالفاتورة التي أُنشئت منه (يبحث عنها برقمها وسنتها داخل المنشأة). فشل الربط لا يوقف الحفظ. */
export async function linkPOInvoice(orgId: number, poId: number, invoiceNo: number, invoiceYear: number): Promise<boolean> {
  const { data: inv, error } = await supabase.from("gl_purchase_invoices").select("id").eq("organization_id", orgId).eq("invoice_no", invoiceNo).eq("invoice_year", invoiceYear).maybeSingle();
  const id = (inv as { id?: number } | null)?.id; if (error || !id) return false;
  const { data, error: e2 } = await supabase.from("gl_purchase_orders").update({ purchase_invoice_id: id, updated_at: new Date().toISOString() }).eq("id", poId).eq("organization_id", orgId).select("id");
  return !e2 && (data ?? []).length > 0;
}
