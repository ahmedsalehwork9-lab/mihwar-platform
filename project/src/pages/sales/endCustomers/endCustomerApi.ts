// src/pages/sales/endCustomers/endCustomerApi.ts — الوصول لقاعدة البيانات (RLS + RPC)
import { supabase } from "../../lib/supabase";
import { buildEndPayload, type EndCustomer, type EndCustomerDraft, type InvoiceRow } from "./endCustomerLogic";

export type ApiRes<T> = { ok: true; data: T } | { ok: false; error: string; notInstalled?: boolean };
const missing = (e: { code?: string; message?: string }) => e.code === "42P01" || e.code === "PGRST202" || e.code === "PGRST205" || /does not exist|schema cache|could not find/i.test(e.message ?? "");

export async function listEndCustomers(orgId: number, partyId?: number | null): Promise<ApiRes<EndCustomer[]>> {
  let q = supabase.from("gl_end_customers").select("id, organization_id, party_id, name, phone, vehicle, notes, is_active").eq("organization_id", orgId).order("name");
  if (partyId != null) q = q.eq("party_id", partyId);
  const { data, error } = await q;
  if (error) return { ok: false, error: error.message, notInstalled: missing(error) };
  return { ok: true, data: (data as EndCustomer[]) ?? [] };
}
export async function createEndCustomer(orgId: number, partyId: number, d: EndCustomerDraft): Promise<ApiRes<EndCustomer>> {
  const { data, error } = await supabase.from("gl_end_customers").insert({ organization_id: orgId, party_id: partyId, ...buildEndPayload(d) })
    .select("id, organization_id, party_id, name, phone, vehicle, notes, is_active").single();
  if (error) return { ok: false, error: error.message, notInstalled: missing(error) };
  return { ok: true, data: data as EndCustomer };
}
export async function updateEndCustomer(id: number, d: EndCustomerDraft, isActive: boolean): Promise<ApiRes<null>> {
  const { error } = await supabase.from("gl_end_customers").update({ ...buildEndPayload(d), is_active: isActive }).eq("id", id);
  return error ? { ok: false, error: error.message } : { ok: true, data: null };
}
export async function setInvoiceEndCustomer(invoiceId: number, endId: number | null): Promise<ApiRes<null>> {
  const { error } = await supabase.rpc("set_invoice_end_customer", { p_invoice: invoiceId, p_end: endId });
  return error ? { ok: false, error: error.message, notInstalled: missing(error) } : { ok: true, data: null };
}
export async function fetchInvoiceRows(orgId: number, from: string, to: string): Promise<ApiRes<InvoiceRow[]>> {
  const { data, error } = await supabase.from("gl_sales_invoices")
    .select("id, invoice_no, invoice_year, date, party_id, customer_name, end_customer_id, total, paid_amount, status")
    .eq("organization_id", orgId).gte("date", from).lte("date", to).not("party_id", "is", null)
    .order("date", { ascending: false }).limit(5000);
  if (error) return { ok: false, error: error.message, notInstalled: missing(error) };
  return { ok: true, data: ((data as unknown) as InvoiceRow[]) ?? [] };
}
