// =============================================================
// allocApi.ts — سندات قبض العميل + فواتيره الآجلة + التخصيصات. الكتابة عبر دالتين في القاعدة فقط (allocate_receipt / void_receipt_allocation).
// =============================================================
import { supabase } from "../../lib/supabase";
import { outstandingOf, sumBy, type AllocRow, type InvoiceRow, type ReceiptRow } from "./allocLogic";
import type { AgeInv } from "./agingLogic";

export const ALLOC_UNSUPPORTED = "alloc-unsupported";
type Res<T> = { ok: true; data: T } | { ok: false; error: string };
const unsupported = (e: { code?: string; message?: string }): boolean => e.code === "42P01" || e.code === "PGRST202" || e.code === "PGRST205" || /does not exist|schema cache|Could not find/i.test(e.message ?? "");
const fail = (e: { code?: string; message?: string }): { ok: false; error: string } => ({ ok: false, error: unsupported(e) ? ALLOC_UNSUPPORTED : e.message ?? "error" });

export type CustomerData = { receipts: ReceiptRow[]; invoices: InvoiceRow[]; allocs: (AllocRow & { invoiceNo: string; receiptNo: string })[] };

export async function fetchCustomerData(orgId: number, partyId: number, accountId: number): Promise<Res<CustomerData>> {
  const [ln, iv, al] = await Promise.all([
    supabase.from("gl_journal_lines").select("entry_id, debit, credit, gl_journal_entries!inner(id, date, entry_no, entry_year, description, entry_type, status, reversed_by)")
      .eq("account_id", accountId).eq("gl_journal_entries.organization_id", orgId).eq("gl_journal_entries.entry_type", "receipt").eq("gl_journal_entries.status", "posted").is("gl_journal_entries.reversed_by", null)
      .order("entry_id", { ascending: false }).limit(500),
    supabase.from("gl_sales_invoices").select("id, invoice_no, invoice_year, date, due_date, total, paid_amount, payment_type").eq("organization_id", orgId).eq("party_id", partyId).eq("status", "posted")
      .in("payment_type", ["credit", "split"]).order("date", { ascending: true }).limit(1000),
    supabase.from("gl_receipt_allocations").select("id, entry_id, invoice_id, amount").eq("organization_id", orgId).eq("party_id", partyId).eq("voided", false),
  ]);
  if (ln.error) return fail(ln.error); if (iv.error) return fail(iv.error); if (al.error) return fail(al.error);
  const allocs: AllocRow[] = ((al.data as Record<string, unknown>[]) ?? []).map((r) => ({ id: Number(r.id), entryId: Number(r.entry_id), invoiceId: Number(r.invoice_id), amount: Number(r.amount) || 0 }));
  const byEntry = sumBy(allocs, "entryId"); const byInv = sumBy(allocs, "invoiceId");
  const net = new Map<number, ReceiptRow>();
  for (const r of ((ln.data as unknown as Record<string, unknown>[]) ?? [])) {
    const e = (Array.isArray(r.gl_journal_entries) ? r.gl_journal_entries[0] : r.gl_journal_entries) as Record<string, unknown> | undefined; if (!e) continue;
    const id = Number(r.entry_id); const cur = net.get(id) ?? { entryId: id, date: String(e.date ?? ""), no: `${e.entry_year ?? ""}/${e.entry_no ?? ""}`, description: String(e.description ?? ""), amount: 0, allocated: 0, left: 0 };
    cur.amount = Math.round((cur.amount + (Number(r.credit) || 0) - (Number(r.debit) || 0)) * 100) / 100; net.set(id, cur);
  }
  const receipts = [...net.values()].filter((x) => x.amount > 0).map((x) => { const a = byEntry.get(x.entryId) ?? 0; return { ...x, allocated: a, left: Math.max(0, Math.round((x.amount - a) * 100) / 100) }; });
  const allInv = ((iv.data as Record<string, unknown>[]) ?? []).map((r): InvoiceRow => { const a = byInv.get(Number(r.id)) ?? 0; return { id: Number(r.id), no: `${r.invoice_year}/${r.invoice_no}`, date: String(r.date ?? ""), dueDate: r.due_date ? String(r.due_date) : null, total: Number(r.total) || 0, paid: Number(r.paid_amount) || 0, allocated: a, outstanding: outstandingOf(r.total, r.paid_amount, a) }; });
  const invNo = new Map(allInv.map((i) => [i.id, i.no] as const)); const rcNo = new Map(receipts.map((x) => [x.entryId, x.no] as const));
  return { ok: true, data: { receipts, invoices: allInv, allocs: allocs.map((a) => ({ ...a, invoiceNo: invNo.get(a.invoiceId) ?? String(a.invoiceId), receiptNo: rcNo.get(a.entryId) ?? String(a.entryId) })) } };
}

export async function allocateReceipt(orgId: number, entryId: number, invoiceId: number, amount: number): Promise<Res<number>> {
  const { data, error } = await supabase.rpc("allocate_receipt", { p_org: orgId, p_entry: entryId, p_invoice: invoiceId, p_amount: amount });
  return error ? fail(error) : { ok: true, data: Number(data) };
}
export async function voidAllocation(id: number): Promise<Res<null>> {
  const { error } = await supabase.rpc("void_receipt_allocation", { p_alloc: id });
  return error ? fail(error) : { ok: true, data: null };
}

const PAGE = 1000; const MAX_PAGES = 30;
/** كل الفواتير الآجلة المرحّلة المفتوحة في المنشأة بعد خصم الروابط (للأعمار). */
export async function fetchOpenInvoicesForAging(orgId: number, parties: Map<number, { name: string; creditDays: number }>): Promise<Res<AgeInv[]>> {
  const inv: Record<string, unknown>[] = []; const al: { invoice_id: number; amount: number }[] = [];
  for (let from = 0, pg = 0; pg < MAX_PAGES; from += PAGE, pg++) {
    const { data, error } = await supabase.from("gl_sales_invoices").select("id, party_id, invoice_no, invoice_year, date, due_date, total, paid_amount").eq("organization_id", orgId).eq("status", "posted")
      .in("payment_type", ["credit", "split"]).not("party_id", "is", null).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return fail(error); const l = (data as Record<string, unknown>[]) ?? []; inv.push(...l); if (l.length < PAGE) break;
  }
  for (let from = 0, pg = 0; pg < MAX_PAGES; from += PAGE, pg++) {
    const { data, error } = await supabase.from("gl_receipt_allocations").select("invoice_id, amount").eq("organization_id", orgId).eq("voided", false).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return fail(error); const l = (data as { invoice_id: number; amount: number }[]) ?? []; al.push(...l); if (l.length < PAGE) break;
  }
  const used = new Map<number, number>(); for (const a of al) used.set(Number(a.invoice_id), (used.get(Number(a.invoice_id)) ?? 0) + (Number(a.amount) || 0));
  const out: AgeInv[] = [];
  for (const r of inv) {
    const pid = Number(r.party_id); const p = parties.get(pid); const o = outstandingOf(r.total, r.paid_amount, used.get(Number(r.id)) ?? 0); if (o <= 0.005) continue;
    out.push({ partyId: pid, partyName: p?.name ?? String(pid), no: `${r.invoice_year}/${r.invoice_no}`, date: String(r.date ?? ""), dueDate: r.due_date ? String(r.due_date) : null, creditDays: p?.creditDays ?? 0, outstanding: o });
  }
  return { ok: true, data: out };
}
