// =============================================================
// repsApi.ts — سجل المناديب: قراءة مباشرة (RLS)، والكتابة عبر RPC فقط. غياب الجدول = قائمة فارغة.
// =============================================================
import { supabase } from "../../lib/supabase";

export type Rep = { id: number; name: string; phone: string | null; branchId: number | null; commissionPct: number; active: boolean; notes: string | null };
export type RepInput = { id: number | null; name: string; phone: string; branchId: number | null; commissionPct: number; notes: string };

export const friendly = (m: string): string => (/sales_reps|save_sales_rep|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING_TABLES" : /already exists/i.test(m) ? "DUPLICATE" : m);
const num = (x: unknown): number => Number(x) || 0;

export async function fetchReps(orgId: number, onlyActive = false): Promise<{ rows: Rep[]; error: string | null }> {
  let q = supabase.from("sales_reps").select("id, name, phone, branch_id, default_commission_pct, active, notes").eq("organization_id", orgId).order("name", { ascending: true });
  if (onlyActive) q = q.eq("active", true);
  const { data, error } = await q;
  if (error) return { rows: [], error: friendly(error.message) };
  return { rows: ((data as Record<string, unknown>[]) || []).map((r) => ({ id: num(r.id), name: String(r.name ?? ""), phone: (r.phone as string | null) ?? null, branchId: r.branch_id == null ? null : num(r.branch_id), commissionPct: num(r.default_commission_pct), active: r.active !== false, notes: (r.notes as string | null) ?? null })), error: null };
}

export async function saveRep(orgId: number, r: RepInput): Promise<{ ok: boolean; name: string; error: string | null }> {
  const { data, error } = await supabase.rpc("save_sales_rep", { p_org: orgId, p: { id: r.id, name: r.name.trim(), phone: r.phone.trim(), branch_id: r.branchId, default_commission_pct: r.commissionPct, notes: r.notes.trim() } });
  const nm = (data as { name?: string } | null)?.name ?? r.name.trim();
  return { ok: !error, name: nm, error: error ? friendly(error.message) : null };
}

export async function setRepActive(orgId: number, id: number, active: boolean): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase.rpc("set_sales_rep_active", { p_org: orgId, p_id: id, p_active: active });
  return { ok: !error, error: error ? friendly(error.message) : null };
}
