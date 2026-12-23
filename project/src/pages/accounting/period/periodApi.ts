// =============================================================
// src/pages/accounting/period/periodApi.ts — قراءة الإقفال وسجله، وتغييره عبر RPC مُدقَّق (gl_period_set_lock).
// =============================================================
import { supabase } from "../../lib/supabase";

export type PeriodAudit = { id: number; action: string; at: string; reason: string | null; before: string | null; after: string | null };

export async function fetchLock(orgId: number): Promise<string | null> {
  const { data } = await supabase.from("gl_journal_settings").select("lock_through").eq("organization_id", orgId).maybeSingle();
  return ((data as { lock_through?: string | null } | null)?.lock_through) ?? null;
}

export async function fetchPeriodAudit(orgId: number): Promise<PeriodAudit[]> {
  const { data } = await supabase.from("gl_journal_audit").select("id, action, at, reason, before_data, after_data").eq("organization_id", orgId).in("action", ["period_close", "period_reopen"]).order("id", { ascending: false }).limit(30);
  return ((data as { id: number; action: string; at: string; reason: string | null; before_data: { lock_through?: string | null } | null; after_data: { lock_through?: string | null } | null }[]) || [])
    .map((r) => ({ id: r.id, action: r.action, at: r.at, reason: r.reason, before: r.before_data?.lock_through ?? null, after: r.after_data?.lock_through ?? null }));
}

export async function setLock(orgId: number, through: string | null, reason: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("gl_period_set_lock", { p_org: orgId, p_through: through, p_reason: reason });
  return error ? { ok: false, error: error.message } : { ok: true };
}

// ---- إقفال الفترة لكل فرع (sql/branch_period_lock.sql) ----
export async function fetchBranchLocks(orgId: number): Promise<Map<number, string>> {
  const { data, error } = await supabase.from("gl_branch_period_locks").select("branch_id, lock_through").eq("organization_id", orgId);
  const m = new Map<number, string>(); if (error) return m;
  for (const r of ((data as { branch_id: number; lock_through: string }[]) || [])) m.set(Number(r.branch_id), r.lock_through);
  return m;
}
export async function setBranchLock(orgId: number, branchId: number, through: string | null, reason: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("gl_branch_period_set_lock", { p_org: orgId, p_branch: branchId, p_through: through, p_reason: reason });
  return error ? { ok: false, error: error.message } : { ok: true };
}
