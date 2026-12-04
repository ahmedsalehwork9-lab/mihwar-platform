// =============================================================
// discountApi.ts — قراءة قواعد الخصم؛ الكتابة عبر RPC فقط. غياب الجدول = لا قواعد (الكاشير لا يتأثر).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { Rule, RuleKind } from "./discountEngine";

export const friendly = (m: string): string => (/discount_rules|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING_TABLES" : m);
const num = (x: unknown): number => Number(x) || 0;
const COLS = "id, branch_id, name, kind, product_codes, min_qty, min_total, discount_pct, discount_amount, starts_on, ends_on, active";

const toRule = (r: Record<string, unknown>): Rule => ({
  id: num(r.id), name: String(r.name ?? ""), kind: r.kind as RuleKind, branchId: r.branch_id == null ? null : num(r.branch_id),
  codes: Array.isArray(r.product_codes) ? (r.product_codes as unknown[]).map(String) : [], minQty: num(r.min_qty), minTotal: num(r.min_total),
  pct: num(r.discount_pct), amount: num(r.discount_amount), startsOn: (r.starts_on as string | null) ?? null, endsOn: (r.ends_on as string | null) ?? null, active: r.active !== false,
});

export async function fetchRules(orgId: number, onlyActive = false): Promise<{ rows: Rule[]; error: string | null }> {
  let q = supabase.from("discount_rules").select(COLS).eq("organization_id", orgId).order("id", { ascending: false });
  if (onlyActive) q = q.eq("active", true);
  const { data, error } = await q;
  if (error) return { rows: [], error: friendly(error.message) };
  return { rows: ((data as Record<string, unknown>[]) || []).map(toRule), error: null };
}

export async function saveRule(orgId: number, r: Omit<Rule, "id"> & { id: number | null }): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase.rpc("save_discount_rule", { p_org: orgId, p: {
    id: r.id, branch_id: r.branchId, name: r.name, kind: r.kind, product_codes: r.codes, min_qty: r.minQty, min_total: r.minTotal,
    discount_pct: r.pct, discount_amount: r.amount, starts_on: r.startsOn, ends_on: r.endsOn, active: r.active } });
  return { ok: !error, error: error ? friendly(error.message) : null };
}
export async function deleteRule(orgId: number, id: number): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase.rpc("delete_discount_rule", { p_org: orgId, p_id: id });
  return { ok: !error, error: error ? friendly(error.message) : null };
}
