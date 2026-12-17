// =============================================================
// debitApi.ts — إشعارات المدين: القراءة من الجدول، والإنشاء عبر الدالة الذرّية post_sales_debit_note فقط.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { IssueSnapshot } from "../issueSnapshot";

export const DEBIT_UNSUPPORTED = "debit-unsupported";
const unsupported = (e: { code?: string; message?: string }): boolean => e.code === "42P01" || e.code === "PGRST202" || e.code === "PGRST205" || /does not exist|schema cache|Could not find/i.test(e.message ?? "");

export type DebitNote = {
  id: number; organization_id: number; branch_id: number | null; debit_no: number; debit_year: number; date: string;
  original_invoice_id: number; original_invoice_no: number; original_invoice_year: number; party_id: number | null; customer_name: string | null;
  subtotal: number; tax_amount: number; total: number; items: { description: string; qty: number; unit_price: number; line_total: number }[];
  reason: string; mode: "cash" | "credit"; entry_id: number | null; status: string; created_at: string; issued_at: string | null; issue_snapshot: IssueSnapshot | null;
};
export type DebitPayload = { idempotency_key: string; original_invoice_id: number; date: string; reason: string; mode: "cash" | "credit"; cash_account_id: number | null; revenue_account_id: number; items: { description: string; qty: number; unit_price: number }[] };
export type InvoiceLite = { id: number; branch_id: number | null; invoice_no: number; invoice_year: number; date: string; customer_name: string | null; party_id: number | null; total: number; tax_rate: number | null };

export async function fetchDebitNotes(orgId: number, branchId: number | null): Promise<{ ok: true; data: DebitNote[] } | { ok: false; error: string }> {
  let q = supabase.from("gl_sales_debit_notes").select("*").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(300);
  if (branchId != null) q = q.eq("branch_id", branchId);
  const { data, error } = await q;
  if (error) return { ok: false, error: unsupported(error) ? DEBIT_UNSUPPORTED : error.message };
  return { ok: true, data: (data ?? []) as DebitNote[] };
}

/** فواتير صادرة حديثة للاختيار (بحث ذكي في الواجهة). */
export async function fetchInvoicesForDebit(orgId: number, branchId: number | null): Promise<InvoiceLite[]> {
  let q = supabase.from("gl_sales_invoices").select("id, branch_id, invoice_no, invoice_year, date, customer_name, party_id, total, tax_rate").eq("organization_id", orgId).eq("status", "posted").order("date", { ascending: false }).order("id", { ascending: false }).limit(1000);
  if (branchId != null) q = q.eq("branch_id", branchId);
  const { data } = await q;
  return (data ?? []) as InvoiceLite[];
}

export async function postDebitNote(orgId: number, p: DebitPayload): Promise<{ ok: true; id: number; debitNo: number; debitYear: number; duplicate: boolean } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("post_sales_debit_note", { p_org: orgId, p });
  if (error) return { ok: false, error: unsupported(error) ? DEBIT_UNSUPPORTED : error.message };
  const r = (data ?? {}) as { id?: number; debit_no?: number; debit_year?: number; duplicate?: boolean };
  return { ok: true, id: Number(r.id), debitNo: Number(r.debit_no), debitYear: Number(r.debit_year), duplicate: !!r.duplicate };
}
