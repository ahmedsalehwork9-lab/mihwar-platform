// =============================================================
// src/pages/sales/installments/installmentsApi.ts — قراءة مباشرة، كتابة عبر RPC فقط (متابعة، بلا قيود).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { Inst, SchedItem } from "./installmentsLogic";

export const friendly = (m: string): string => (/installment|does not exist|schema cache|PGRST20/i.test(m) && !/exceed|already|Invalid|not found|cancelled|voided|remaining/i.test(m) ? "MISSING_TABLES" : m);
const num = (x: unknown): number => Number(x) || 0;
export type PlanInfo = { id: number; invoiceId: number; branchId: number | null; customer: string; partyId: number | null; total: number; notes: string; invoiceLabel: string };
export type Row = Inst & { plan: PlanInfo };
export type InvoiceOpt = { id: number; label: string; customer: string; date: string; outstanding: number; branchId: number | null; partyId: number | null };
export type Payment = { id: number; amount: number; date: string; note: string; voided: boolean };

export async function fetchRows(orgId: number): Promise<{ rows: Row[]; error: string | null }> {
  const { data: pl, error } = await supabase.from("installment_plans").select("id, invoice_id, branch_id, party_id, customer_name, total_amount, notes").eq("organization_id", orgId).eq("status", "active").order("id", { ascending: false }).limit(1000);
  if (error) return { rows: [], error: friendly(error.message) };
  const plans = (pl as Record<string, unknown>[]) || []; if (!plans.length) return { rows: [], error: null };
  const invIds = plans.map((p) => num(p.invoice_id)); const labels = new Map<number, string>();
  for (let i = 0; i < invIds.length; i += 150) { const { data } = await supabase.from("gl_sales_invoices").select("id, invoice_no, invoice_year").in("id", invIds.slice(i, i + 150)); for (const r of (data as Record<string, unknown>[]) || []) labels.set(num(r.id), `INV-${r.invoice_year}-${String(r.invoice_no).padStart(4, "0")}`); }
  const info = new Map<number, PlanInfo>(plans.map((p) => [num(p.id), { id: num(p.id), invoiceId: num(p.invoice_id), branchId: p.branch_id == null ? null : num(p.branch_id), customer: String(p.customer_name ?? ""), partyId: p.party_id == null ? null : num(p.party_id), total: num(p.total_amount), notes: String(p.notes ?? ""), invoiceLabel: labels.get(num(p.invoice_id)) ?? `#${p.invoice_id}` }]));
  const rows: Row[] = []; const ids = [...info.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    for (let from = 0; ; from += 1000) {
      const { data, error: e2 } = await supabase.from("installments").select("id, plan_id, seq, due_date, amount, paid_amount").in("plan_id", ids.slice(i, i + 100)).order("due_date").order("id").range(from, from + 999);
      if (e2) return { rows, error: friendly(e2.message) };
      const l = (data as Record<string, unknown>[]) || [];
      for (const r of l) { const plan = info.get(num(r.plan_id)); if (plan) rows.push({ id: num(r.id), planId: plan.id, seq: num(r.seq), due: String(r.due_date), amount: num(r.amount), paid: num(r.paid_amount), plan }); }
      if (l.length < 1000) break;
    }
  }
  return { rows, error: null };
}

/** فواتير مرحّلة عليها رصيد ولا توجد لها خطة نشطة (آخر 300). */
export async function fetchInvoiceOptions(orgId: number): Promise<InvoiceOpt[]> {
  const { data } = await supabase.from("gl_sales_invoices").select("id, invoice_no, invoice_year, date, customer_name, party_id, branch_id, total, paid_amount").eq("organization_id", orgId).eq("status", "posted").order("id", { ascending: false }).limit(300);
  const list = ((data as Record<string, unknown>[]) || []).map((r) => ({ id: num(r.id), label: `INV-${r.invoice_year}-${String(r.invoice_no).padStart(4, "0")}`, customer: String(r.customer_name ?? ""), date: String(r.date), outstanding: Math.round((num(r.total) - num(r.paid_amount)) * 100) / 100, branchId: r.branch_id == null ? null : num(r.branch_id), partyId: r.party_id == null ? null : num(r.party_id) })).filter((x) => x.outstanding > 0);
  const { data: act } = await supabase.from("installment_plans").select("invoice_id").eq("organization_id", orgId).eq("status", "active"); const used = new Set(((act as Record<string, unknown>[]) || []).map((r) => num(r.invoice_id)));
  return list.filter((x) => !used.has(x.id));
}
export async function fetchPayments(installmentId: number): Promise<Payment[]> {
  const { data } = await supabase.from("installment_payments").select("id, amount, paid_date, note, voided").eq("installment_id", installmentId).order("id", { ascending: false });
  return ((data as Record<string, unknown>[]) || []).map((r) => ({ id: num(r.id), amount: num(r.amount), date: String(r.paid_date), note: String(r.note ?? ""), voided: !!r.voided }));
}
type R = { ok: boolean; error: string | null };
const rpc = async (name: string, args: Record<string, unknown>): Promise<R> => { const { error } = await supabase.rpc(name, args); return { ok: !error, error: error ? friendly(error.message) : null }; };
export const createPlan = (orgId: number, invoiceId: number, items: SchedItem[], notes: string) => rpc("create_installment_plan", { p_org: orgId, p: { invoice_id: invoiceId, notes, items: items.map((x) => ({ seq: x.seq, due: x.due, amount: x.amount })) } });
export const recordPayment = (orgId: number, instId: number, amount: number, date: string, note: string) => rpc("record_installment_payment", { p_org: orgId, p_installment: instId, p_amount: amount, p_date: date, p_note: note || null });
export const voidPayment = (orgId: number, id: number) => rpc("void_installment_payment", { p_org: orgId, p_payment: id });
export const cancelPlan = (orgId: number, id: number) => rpc("cancel_installment_plan", { p_org: orgId, p_plan: id });
