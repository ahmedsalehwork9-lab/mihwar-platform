// =============================================================
// requestsApi.ts — قراءة طلبات إعادة الطلب (RLS) والكتابة عبر الدوال gl_reorder_request_* فقط (لا كتابة مباشرة على الجدول).
// =============================================================
import { supabase } from "../../lib/supabase";
import { parseRequest, type ReorderRequest } from "./requestsLogic";

export async function fetchRequests(orgId: number): Promise<{ rows: ReorderRequest[]; error?: string }> {
  const { data, error } = await supabase.from("gl_reorder_requests")
    .select("id, branch_id, req_year, req_no, status, items, items_count, est_value, notes, created_by, created_at, decided_by, decided_at, decision_reason")
    .eq("organization_id", orgId).order("id", { ascending: false }).limit(500);
  if (error) return { rows: [], error: error.message };
  const rows: ReorderRequest[] = [];
  for (const r of (data as Record<string, unknown>[]) || []) { const p = parseRequest(r); if (p) rows.push(p); }
  return { rows };
}

/** عدد الطلبات المعلّقة (للتنبيه في لوحة التحكم). أي خطأ = null (لا بند). */
export async function fetchPendingCount(orgId: number): Promise<number | null> {
  const { count, error } = await supabase.from("gl_reorder_requests").select("id", { count: "exact", head: true }).eq("organization_id", orgId).eq("status", "pending");
  return error ? null : (count ?? 0);
}

export async function createRequest(orgId: number, branchId: number, items: { product_id: number; qty: number; suggested: number }[], notes: string): Promise<{ id?: number; no?: number; year?: number; error?: string }> {
  const { data, error } = await supabase.rpc("gl_reorder_request_create", { p_org: orgId, p_branch: branchId, p_items: items, p_notes: notes.trim() || null });
  if (error) return { error: error.message };
  const d = data as { id?: number; req_no?: number; req_year?: number } | null;
  return { id: d?.id, no: d?.req_no, year: d?.req_year };
}

export async function decideRequest(orgId: number, id: number, action: "approve" | "reject", reason: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc("gl_reorder_request_decide", { p_org: orgId, p_id: id, p_action: action, p_reason: reason.trim() || null });
  return error ? { error: error.message } : {};
}

export async function cancelRequest(orgId: number, id: number, reason: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc("gl_reorder_request_cancel", { p_org: orgId, p_id: id, p_reason: reason.trim() || null });
  return error ? { error: error.message } : {};
}
