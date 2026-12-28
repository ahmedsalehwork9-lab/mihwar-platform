// deliveryApi.ts — مذكرات التسليم: قراءة مباشرة (RLS بالمنشأة) وكتابة عبر RPC فقط. صامت عند عدم وجود الجدول بعد.
import { supabase } from "../../lib/supabase";
import type { DeliveryNote, InvoiceItemRaw } from "./deliveryLogic";

const isMissing = (e: { code?: string; message?: string } | null): boolean => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache|could not find the table/i.test(e.message ?? ""));
export type Res<T> = { ok: true; data: T } | { ok: false; error: string; missing?: boolean };
const msgOf = (e: { message?: string } | null): string => (e?.message ?? "").replace(/^.*?—\s*/, "").trim() || (e?.message ?? "error");

const NOTE_COLS = "id, organization_id, branch_id, invoice_id, note_year, note_no, note_date, status, receiver_name, receiver_phone, driver_name, vehicle_no, notes, items, items_count, total_qty, created_by, created_at, cancelled_at, cancel_reason";

/** موقع الرف لأصناف المذكرة (للطباعة فقط). أي فشل أو غياب للعمود يُرجع خريطة فارغة فتُطبع المذكرة بلا عمود الرف. */
export async function fetchShelves(productIds: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>(); const ids = [...new Set(productIds.filter((x) => Number.isInteger(x)))]; if (!ids.length) return out;
  const cols: string = "id, shelf_location";
  const { data, error } = await supabase.from("products").select(cols).in("id", ids.slice(0, 500));
  if (error) return out;
  for (const r of ((data as unknown as { id: number; shelf_location: string | null }[]) ?? [])) { const s = (r.shelf_location ?? "").trim(); if (s) out.set(Number(r.id), s); }
  return out;
}

export async function fetchNotes(orgId: number, limit = 500): Promise<Res<DeliveryNote[]>> {
  const { data, error } = await supabase.from("gl_delivery_notes").select(NOTE_COLS).eq("organization_id", orgId).order("note_date", { ascending: false }).order("id", { ascending: false }).limit(limit);
  if (error) return { ok: false, error: msgOf(error), missing: isMissing(error) };
  return { ok: true, data: ((data as unknown as DeliveryNote[]) || []).map((n) => ({ ...n, total_qty: Number(n.total_qty) || 0 })) };
}
export async function fetchNotesForInvoices(orgId: number, invoiceIds: number[]): Promise<Res<Pick<DeliveryNote, "invoice_id" | "status" | "items">[]>> {
  if (!invoiceIds.length) return { ok: true, data: [] };
  const { data, error } = await supabase.from("gl_delivery_notes").select("invoice_id, status, items").eq("organization_id", orgId).eq("status", "delivered").in("invoice_id", invoiceIds);
  if (error) return { ok: false, error: msgOf(error), missing: isMissing(error) };
  return { ok: true, data: (data as unknown as Pick<DeliveryNote, "invoice_id" | "status" | "items">[]) || [] };
}

export type InvoiceLite = { id: number; invoice_no: number; invoice_year: number | null; date: string; customer_name: string | null; party_id: number | null; branch_id: number; total: number; items: InvoiceItemRaw[] };
const INV_COLS = "id, invoice_no, invoice_year, date, customer_name, party_id, branch_id, total, items";
/** فواتير مرحَّلة للاختيار: برقم الفاتورة أو جزء من اسم العميل. */
export async function searchPostedInvoices(orgId: number, q: string, limit = 40): Promise<Res<InvoiceLite[]>> {
  let b = supabase.from("gl_sales_invoices").select(INV_COLS).eq("organization_id", orgId).eq("status", "posted");
  const s = q.trim().replace(/[,()%*\\"]/g, " ").trim();
  if (/^\d{1,9}$/.test(s)) b = b.eq("invoice_no", Number(s)); else if (s) b = b.ilike("customer_name", `%${s}%`);
  const { data, error } = await b.order("date", { ascending: false }).order("id", { ascending: false }).limit(limit);
  if (error) return { ok: false, error: msgOf(error) };
  return { ok: true, data: ((data as unknown as InvoiceLite[]) || []).map((r) => ({ ...r, total: Number(r.total) || 0 })) };
}
export async function fetchInvoicesByIds(orgId: number, ids: number[]): Promise<Res<InvoiceLite[]>> {
  if (!ids.length) return { ok: true, data: [] };
  const { data, error } = await supabase.from("gl_sales_invoices").select(INV_COLS).eq("organization_id", orgId).in("id", ids);
  if (error) return { ok: false, error: msgOf(error) };
  return { ok: true, data: ((data as unknown as InvoiceLite[]) || []).map((r) => ({ ...r, total: Number(r.total) || 0 })) };
}

export type CreateArgs = { orgId: number; invoiceId: number; date: string; items: { product_id: number; qty: number }[]; receiver?: string; phone?: string; driver?: string; vehicle?: string; notes?: string };
export async function createNote(a: CreateArgs): Promise<Res<{ id: number; note_no: number; note_year: number }>> {
  const { data, error } = await supabase.rpc("gl_delivery_note_create", { p_org: a.orgId, p_invoice: a.invoiceId, p_date: a.date, p_items: a.items, p_receiver: a.receiver || null, p_phone: a.phone || null, p_driver: a.driver || null, p_vehicle: a.vehicle || null, p_notes: a.notes || null });
  if (error) return { ok: false, error: msgOf(error), missing: isMissing(error) };
  return { ok: true, data: data as { id: number; note_no: number; note_year: number } };
}
export async function cancelNote(orgId: number, id: number, reason: string): Promise<Res<true>> {
  const { error } = await supabase.rpc("gl_delivery_note_cancel", { p_org: orgId, p_id: id, p_reason: reason || null });
  return error ? { ok: false, error: msgOf(error) } : { ok: true, data: true };
}
