// =============================================================
// src/pages/inventory/goodsIssue/issueApi.ts
// قراءة سندات الإخراج + استدعاء gl_goods_issue_create / gl_goods_issue_cancel (RPC فقط، لا كتابة مباشرة).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { IssueReason, IssueRow, IssueStatus } from "./issueLogic";

export { fetchBranchItems } from "../branchTransfer/transferApi";

export async function fetchIssues(orgId: number, names: Map<number, string>): Promise<{ rows: IssueRow[]; error: string | null }> {
  const { data, error } = await supabase.from("gl_goods_issues")
    .select("id, issue_no, issue_year, branch_id, date, reason, recipient, debit_account_id, notes, status, total_cost, created_at, cancel_reason")
    .eq("organization_id", orgId).order("id", { ascending: false }).limit(500);
  if (error) return { rows: [], error: error.message };
  const rows = ((data as Record<string, unknown>[]) || []).map((r): IssueRow => ({
    id: Number(r.id), no: Number(r.issue_no), year: Number(r.issue_year), branchId: Number(r.branch_id), branchName: names.get(Number(r.branch_id)) ?? `#${r.branch_id}`,
    date: String(r.date ?? "").slice(0, 10), reason: r.reason as IssueReason, recipient: String(r.recipient ?? ""), debitAccountId: Number(r.debit_account_id),
    notes: String(r.notes ?? ""), status: r.status as IssueStatus, total: Number(r.total_cost) || 0, createdAt: String(r.created_at ?? ""), cancelReason: String(r.cancel_reason ?? ""),
  }));
  return { rows, error: null };
}

export type IssueItemRow = { id: number; code: string; name: string; qty: number; cost: number };
export async function fetchIssueItems(id: number): Promise<IssueItemRow[]> {
  const { data } = await supabase.from("gl_goods_issue_items").select("id, product_code, product_name, qty, unit_cost").eq("issue_id", id).order("id");
  return ((data as Record<string, unknown>[]) || []).map((r) => ({ id: Number(r.id), code: String(r.product_code ?? ""), name: String(r.product_name ?? ""), qty: Number(r.qty) || 0, cost: Number(r.unit_cost) || 0 }));
}

type Rpc = { ok: boolean; error: string | null; data: Record<string, unknown> | null };
async function rpc(fn: string, args: Record<string, unknown>): Promise<Rpc> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: error.message, data: null };
  return { ok: true, error: null, data: (data as Record<string, unknown>) ?? null };
}
export const createIssue = (orgId: number, payload: Record<string, unknown>) => rpc("gl_goods_issue_create", { p_org: orgId, p: payload });
export const cancelIssue = (orgId: number, id: number, reason: string) => rpc("gl_goods_issue_cancel", { p_org: orgId, p_id: id, p_reason: reason });
