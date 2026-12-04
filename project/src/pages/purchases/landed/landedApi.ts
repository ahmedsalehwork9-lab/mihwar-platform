// =============================================================
// landedApi.ts — قراءة أرصدة الأصناف وسجل ترحيل تكلفة الاستيراد؛ الترحيل نفسه عبر RPC فقط (post_landed_cost).
// =============================================================
import { supabase } from "../../lib/supabase";

export const friendly = (m: string): string => (/gl_landed_costs|post_landed_cost|lc_allocate|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING_TABLES" : m);
export type PostedLanded = { id: number; date: string; total: number; inventoryPart: number; cogsPart: number; entryId: number | null };

export async function fetchOnHand(productIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>(); if (!productIds.length) return out;
  const { data } = await supabase.from("products").select("id, quantity").in("id", productIds);
  for (const r of (data as { id: number; quantity: number | null }[]) || []) out.set(Number(r.id), Number(r.quantity) || 0);
  return out;
}

export async function fetchPosted(invoiceId: number): Promise<{ posted: PostedLanded | null; error: string | null }> {
  const { data, error } = await supabase.from("gl_landed_costs").select("id, date, total_extra, inventory_part, cogs_part, entry_id").eq("purchase_invoice_id", invoiceId).maybeSingle();
  if (error) return { posted: null, error: friendly(error.message) };
  const r = data as Record<string, unknown> | null;
  return { posted: r ? { id: Number(r.id), date: String(r.date), total: Number(r.total_extra) || 0, inventoryPart: Number(r.inventory_part) || 0, cogsPart: Number(r.cogs_part) || 0, entryId: r.entry_id == null ? null : Number(r.entry_id) } : null, error: null };
}

export type PostCost = { label: string; amount: number; basis: "value" | "qty" | "equal"; creditAccountId: number };
export async function postLandedCost(orgId: number, p: { invoiceId: number; date: string; cogsAccountId: number | null; costs: PostCost[] }): Promise<{ ok: boolean; error: string | null; entryId?: number }> {
  const { data, error } = await supabase.rpc("post_landed_cost", { p_org: orgId, p: {
    invoice_id: p.invoiceId, date: p.date, cogs_account_id: p.cogsAccountId,
    costs: p.costs.map((c) => ({ label: c.label, amount: c.amount, basis: c.basis, credit_account_id: c.creditAccountId })) } });
  if (error) return { ok: false, error: friendly(error.message) };
  return { ok: true, error: null, entryId: Number((data as { entry_id?: number } | null)?.entry_id) || undefined };
}
