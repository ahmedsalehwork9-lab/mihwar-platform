// =============================================================
// stockInApi.ts — قراءة سندات الإدخال + استدعاء gl_stock_in_create / gl_stock_in_cancel (RPC فقط، لا كتابة مباشرة).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { InReason, InRow, InStatus } from "./stockInLogic";

export { fetchBranchItems } from "../branchTransfer/transferApi";
export const friendlyIn = (m: string): "MISSING" | "OTHER" => (/gl_stock_in|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING" : "OTHER");

export async function fetchStockIns(orgId: number, names: Map<number, string>): Promise<{ rows: InRow[]; error: string | null }> {
  const { data, error } = await supabase.from("gl_stock_ins")
    .select("id, in_no, in_year, branch_id, date, reason, source, credit_account_id, notes, status, total_cost, created_at, cancel_reason")
    .eq("organization_id", orgId).order("id", { ascending: false }).limit(500);
  if (error) return { rows: [], error: friendlyIn(error.message) === "MISSING" ? "MISSING" : error.message };
  const rows = ((data as Record<string, unknown>[]) || []).map((r): InRow => ({
    id: Number(r.id), no: Number(r.in_no), year: Number(r.in_year), branchId: Number(r.branch_id), branchName: names.get(Number(r.branch_id)) ?? `#${r.branch_id}`,
    date: String(r.date ?? "").slice(0, 10), reason: r.reason as InReason, source: String(r.source ?? ""), creditAccountId: Number(r.credit_account_id),
    notes: String(r.notes ?? ""), status: r.status as InStatus, total: Number(r.total_cost) || 0, createdAt: String(r.created_at ?? ""), cancelReason: String(r.cancel_reason ?? ""),
  }));
  return { rows, error: null };
}

export type InItemRow = { id: number; code: string; name: string; qty: number; unitCost: number; oldCost: number | null; newCost: number | null };
export async function fetchStockInItems(id: number): Promise<InItemRow[]> {
  const { data } = await supabase.from("gl_stock_in_items").select("id, product_code, product_name, qty, unit_cost, old_cost, new_cost").eq("stock_in_id", id).order("id");
  return ((data as Record<string, unknown>[]) || []).map((r) => ({ id: Number(r.id), code: String(r.product_code ?? ""), name: String(r.product_name ?? ""), qty: Number(r.qty) || 0, unitCost: Number(r.unit_cost) || 0,
    oldCost: r.old_cost == null ? null : Number(r.old_cost), newCost: r.new_cost == null ? null : Number(r.new_cost) }));
}

type Rpc = { ok: boolean; error: string | null; data: Record<string, unknown> | null };
async function rpc(fn: string, args: Record<string, unknown>): Promise<Rpc> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: friendlyIn(error.message) === "MISSING" ? "MISSING" : error.message, data: null };
  return { ok: true, error: null, data: (data as Record<string, unknown>) ?? null };
}
export const createStockIn = (orgId: number, payload: Record<string, unknown>) => rpc("gl_stock_in_create", { p_org: orgId, p: payload });
export const cancelStockIn = (orgId: number, id: number, reason: string) => rpc("gl_stock_in_cancel", { p_org: orgId, p_id: id, p_reason: reason });
