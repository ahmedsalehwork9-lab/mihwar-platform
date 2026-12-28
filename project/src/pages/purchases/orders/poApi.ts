// =============================================================
// poApi.ts — أوامر الشراء المحفوظة (gl_purchase_orders). قراءة/كتابة عبر RLS؛ لا Service Role.
// الجدول مقترح SQL قد لا يكون مُطبَّقًا بعد: نعيد PO_UNSUPPORTED بدل خطأ خام.
// =============================================================
import { supabase } from "../../lib/supabase";
import { computeTotals, nextPoNo, parseItems, type POItem, type POStatus, type PurchaseOrder } from "./poLogic";

export const PO_UNSUPPORTED = "po-unsupported";
type Res<T> = { ok: true; data: T } | { ok: false; error: string };
const missing = (e: { code?: string; message?: string }): boolean => e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || "");
const fail = <T,>(e: { code?: string; message?: string }): Res<T> => ({ ok: false, error: missing(e) ? PO_UNSUPPORTED : e.message || "request failed" });

export const toPO = (r: Record<string, unknown>): PurchaseOrder => ({
  id: Number(r.id), organization_id: Number(r.organization_id), branch_id: r.branch_id == null ? null : Number(r.branch_id), po_no: Number(r.po_no), po_year: Number(r.po_year),
  date: String(r.date ?? ""), expected_date: r.expected_date ? String(r.expected_date) : null, party_id: r.party_id == null ? null : Number(r.party_id),
  supplier_name: r.supplier_name == null ? null : String(r.supplier_name), items: parseItems(r.items), subtotal: Number(r.subtotal) || 0, discount_amount: Number(r.discount_amount) || 0,
  tax_rate: Number(r.tax_rate) || 0, tax_amount: Number(r.tax_amount) || 0, total: Number(r.total) || 0, notes: r.notes == null ? null : String(r.notes),
  status: (["draft", "sent", "received", "cancelled"].includes(String(r.status)) ? String(r.status) : "draft") as POStatus, purchase_invoice_id: r.purchase_invoice_id == null ? null : Number(r.purchase_invoice_id),
});

export async function fetchPOs(orgId: number, from: string, to: string, branchId: number | null): Promise<Res<PurchaseOrder[]>> {
  let q = supabase.from("gl_purchase_orders").select("*").eq("organization_id", orgId).gte("date", from).lte("date", to).order("date", { ascending: false }).order("po_no", { ascending: false });
  if (branchId != null) q = q.eq("branch_id", branchId);
  const { data, error } = await q; if (error) return fail(error);
  return { ok: true, data: ((data as Record<string, unknown>[]) ?? []).map(toPO) };
}

export type POInput = { branch_id: number | null; date: string; expected_date: string | null; party_id: number | null; supplier_name: string | null; items: POItem[]; discount: number; tax_rate: number; notes: string | null };
const rowOf = (i: POInput) => { const items = parseItems(i.items); const t = computeTotals(items, i.discount, i.tax_rate);
  return { branch_id: i.branch_id, date: i.date, expected_date: i.expected_date || null, party_id: i.party_id, supplier_name: i.supplier_name?.trim() || null, items, subtotal: t.subtotal, discount_amount: t.discount, tax_rate: i.tax_rate, tax_amount: t.tax, total: t.total, notes: i.notes?.trim() || null }; };

/** إنشاء بترقيم تالٍ داخل المنشأة والسنة؛ عند تعارض الرقم (مستخدمان معًا) يُعاد المحاولة. */
export async function createPO(orgId: number, input: POInput): Promise<Res<PurchaseOrder>> {
  const year = Number(input.date.slice(0, 4)) || new Date().getFullYear();
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: last, error: e0 } = await supabase.from("gl_purchase_orders").select("po_no").eq("organization_id", orgId).eq("po_year", year).order("po_no", { ascending: false }).limit(1);
    if (e0) return fail(e0);
    const no = nextPoNo(((last as { po_no: number }[]) ?? []).map((r) => r.po_no));
    const { data, error } = await supabase.from("gl_purchase_orders").insert({ organization_id: orgId, po_no: no, po_year: year, status: "draft", ...rowOf(input) }).select("*").single();
    if (!error) return { ok: true, data: toPO(data as Record<string, unknown>) };
    if (error.code !== "23505") return fail(error);
  }
  return { ok: false, error: "تعذّر حجز رقم الأمر، أعد المحاولة" };
}
export async function updatePO(id: number, input: POInput): Promise<Res<null>> {
  const { data, error } = await supabase.from("gl_purchase_orders").update({ ...rowOf(input), updated_at: new Date().toISOString() }).eq("id", id).select("id");
  if (error) return fail(error);
  return (data ?? []).length ? { ok: true, data: null } : { ok: false, error: "لم يُحفظ التعديل (قد يكون الحساب للقراءة فقط)" };
}
export async function setPOStatus(id: number, status: POStatus): Promise<Res<null>> {
  const { data, error } = await supabase.from("gl_purchase_orders").update({ status, updated_at: new Date().toISOString() }).eq("id", id).select("id");
  if (error) return fail(error);
  return (data ?? []).length ? { ok: true, data: null } : { ok: false, error: "لم تتغير الحالة (قد يكون الحساب للقراءة فقط)" };
}
export async function deletePO(id: number): Promise<Res<null>> {
  const { data, error } = await supabase.from("gl_purchase_orders").delete().eq("id", id).select("id");
  if (error) return fail(error);
  return (data ?? []).length ? { ok: true, data: null } : { ok: false, error: "لم يُحذف (قد يكون الحساب للقراءة فقط)" };
}
