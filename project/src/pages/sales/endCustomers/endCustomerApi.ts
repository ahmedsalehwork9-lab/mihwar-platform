// src/pages/sales/endCustomers/endCustomerApi.ts — الوصول لقاعدة البيانات (RLS + RPC)
import { supabase } from "../../lib/supabase";
import { buildEndPayload, buildVehiclePayload, type EndCustomer, type EndCustomerDraft, type EndVehicle, type InvoiceRow, type VehicleDraft } from "./endCustomerLogic";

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
const VEH_COLS = "id, organization_id, end_customer_id, plate, model, notes, is_active";
export async function listVehicles(orgId: number, endCustomerId?: number | null): Promise<ApiRes<EndVehicle[]>> {
  let q = supabase.from("gl_end_customer_vehicles").select(VEH_COLS).eq("organization_id", orgId).order("id");
  if (endCustomerId != null) q = q.eq("end_customer_id", endCustomerId);
  const { data, error } = await q;
  if (error) return { ok: false, error: error.message, notInstalled: missing(error) };
  return { ok: true, data: (data as EndVehicle[]) ?? [] };
}
export async function updateVehicle(id: number, d: VehicleDraft): Promise<ApiRes<null>> {
  const { error } = await supabase.from("gl_end_customer_vehicles").update({ ...buildVehiclePayload(d), is_active: d.active }).eq("id", id);
  return error ? { ok: false, error: error.message } : { ok: true, data: null };
}
export async function createVehicle(orgId: number, endCustomerId: number, d: VehicleDraft): Promise<ApiRes<EndVehicle>> {
  const { data, error } = await supabase.from("gl_end_customer_vehicles").insert({ organization_id: orgId, end_customer_id: endCustomerId, is_active: d.active, ...buildVehiclePayload(d) }).select(VEH_COLS).single();
  if (error) return { ok: false, error: error.message, notInstalled: missing(error) };
  return { ok: true, data: data as EndVehicle };
}
/** ربط الفاتورة بعميل وسيارة. إن لم تُركَّب الهجرة الجديدة وكانت السيارة فارغة نعود إلى الدالة القديمة. */
export async function setInvoiceEndLink(invoiceId: number, endId: number | null, vehicleId: number | null): Promise<ApiRes<null>> {
  const { error } = await supabase.rpc("set_invoice_end_link", { p_invoice: invoiceId, p_end: endId, p_vehicle: vehicleId });
  if (!error) return { ok: true, data: null };
  if (missing(error) && vehicleId == null) return setInvoiceEndCustomer(invoiceId, endId);
  return { ok: false, error: error.message, notInstalled: missing(error) };
}
export async function fetchInvoiceRows(orgId: number, from: string, to: string): Promise<ApiRes<InvoiceRow[]>> {
  const run = (cols: string) => supabase.from("gl_sales_invoices").select(cols)
    .eq("organization_id", orgId).gte("date", from).lte("date", to).not("party_id", "is", null)
    .order("date", { ascending: false }).limit(5000);
  const base = "id, invoice_no, invoice_year, date, party_id, customer_name, end_customer_id, total, paid_amount, status";
  let { data, error } = await run(base + ", end_vehicle_id");
  // عمود السيارة غير موجود بعد (الهجرة لم تُنفَّذ): نكمل بدونه
  if (error && /end_vehicle_id/.test(error.message)) ({ data, error } = await run(base));
  if (error) return { ok: false, error: error.message, notInstalled: missing(error) };
  return { ok: true, data: ((data as unknown) as InvoiceRow[]) ?? [] };
}
