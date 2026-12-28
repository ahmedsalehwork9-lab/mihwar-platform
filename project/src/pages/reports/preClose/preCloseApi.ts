// preCloseApi.ts — قراءة فقط: بيانات تقرير ما قبل الإقفال (RLS بالمنشأة). لا كتابة ولا RPC.
import { supabase } from "../../lib/supabase";
import { fetchPOsByIds, fetchReceiptsInRange } from "../../purchases/receipts/receiptsApi";
import { fetchNotesForInvoices } from "../../sales/delivery/deliveryApi";
import type { InvoiceItemRaw } from "../../sales/delivery/deliveryLogic";
import type { GrnRec } from "../../purchases/receipts/receiptsLogic";
import type { PurchaseOrder } from "../../purchases/orders/poLogic";
import type { IssueLite, SalesInv } from "./preCloseLogic";

export type PreCloseData = { grns: GrnRec[]; pos: PurchaseOrder[]; invoices: SalesInv[]; notes: { invoice_id: number; status: "delivered" | "cancelled"; items: never[] }[]; issues: IssueLite[]; warnings: string[] };
const missing = (e: { code?: string; message?: string } | null): boolean => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

export async function fetchPreClose(orgId: number, from: string, to: string): Promise<PreCloseData> {
  const warnings: string[] = [];
  const g = await fetchReceiptsInRange(orgId, "2000-01-01", to);
  const grns = g.ok ? g.data : []; if (!g.ok) warnings.push(g.error);
  const active = grns.filter((x) => x.status !== "cancelled");
  const p = active.length ? await fetchPOsByIds(orgId, active.map((x) => x.po_id)) : { ok: true as const, data: [] as PurchaseOrder[] };
  if (!p.ok) warnings.push(p.error);

  const inv = await supabase.from("gl_sales_invoices").select("id, invoice_no, invoice_year, date, customer_name, branch_id, total, source, items")
    .eq("organization_id", orgId).eq("status", "posted").lte("date", to).or("source.is.null,source.neq.pos").order("date", { ascending: false }).limit(2000);
  if (inv.error) warnings.push(inv.error.message);
  const invoices = ((inv.data as Record<string, unknown>[] | null) ?? []).map((r): SalesInv => ({
    id: Number(r.id), invoice_no: Number(r.invoice_no), invoice_year: r.invoice_year == null ? null : Number(r.invoice_year), date: String(r.date ?? "").slice(0, 10),
    customer_name: r.customer_name == null ? null : String(r.customer_name), branch_id: Number(r.branch_id), total: Number(r.total) || 0, source: r.source == null ? null : String(r.source),
    items: (Array.isArray(r.items) ? r.items : []) as InvoiceItemRaw[],
  }));
  let notes: PreCloseData["notes"] = [];
  const ids = invoices.map((i) => i.id);
  for (let i = 0; i < ids.length; i += 200) {
    const n = await fetchNotesForInvoices(orgId, ids.slice(i, i + 200));
    if (n.ok) notes = notes.concat(n.data as never); else if (!n.missing) warnings.push(n.error);
  }

  const gi = await supabase.from("gl_goods_issues").select("id, issue_no, issue_year, branch_id, date, reason, recipient, status, total_cost").eq("organization_id", orgId).gte("date", from).lte("date", to).order("date").limit(1000);
  if (gi.error && !missing(gi.error)) warnings.push(gi.error.message);
  const issues = ((gi.data as Record<string, unknown>[] | null) ?? []).map((r): IssueLite => ({
    id: Number(r.id), issue_no: Number(r.issue_no), issue_year: Number(r.issue_year), branch_id: Number(r.branch_id), date: String(r.date ?? "").slice(0, 10), reason: String(r.reason ?? ""),
    recipient: String(r.recipient ?? ""), status: String(r.status ?? ""), total_cost: Number(r.total_cost) || 0,
  }));
  return { grns, pos: p.ok ? p.data : [], invoices, notes, issues, warnings };
}
