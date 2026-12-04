// =============================================================
// src/pages/sales/targets/targetsApi.ts — قراءة الفواتير/المرتجعات والأهداف؛ الكتابة عبر RPC فقط.
// =============================================================
import { supabase } from "../../lib/supabase";
import { monthEnd, type SaleDoc, type Target } from "./targetsLogic";

const PAGE = 1000;
export const friendly = (m: string): string => (/sales_targets|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING_TABLES" : m);
const num = (x: unknown): number => Number(x) || 0;

export async function fetchTargets(orgId: number, month: string): Promise<{ rows: Target[]; error: string | null }> {
  const { data, error } = await supabase.from("sales_targets").select("id, branch_id, salesperson, month, target_amount, commission_pct, bonus_pct, notes").eq("organization_id", orgId).eq("month", month).order("salesperson");
  if (error) return { rows: [], error: friendly(error.message) };
  return { rows: ((data as Record<string, unknown>[]) || []).map((r) => ({ id: num(r.id), branchId: r.branch_id == null ? null : num(r.branch_id), salesperson: String(r.salesperson), month: String(r.month), target: num(r.target_amount), commissionPct: num(r.commission_pct), bonusPct: num(r.bonus_pct), notes: String(r.notes ?? "") })), error: null };
}

/** فواتير المرحَّلة + مرتجعات الشهر (صافي بلا ضريبة). المرتجع يُنسب لمندوب فاتورته الأصلية. */
export async function fetchSaleDocs(orgId: number, month: string): Promise<{ docs: SaleDoc[]; people: string[]; error: string | null }> {
  const to = monthEnd(month); const docs: SaleDoc[] = []; const invSp = new Map<number, { sp: string | null; br: number | null }>(); const people = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("gl_sales_invoices").select("id, branch_id, salesperson, date, total, tax_amount, status").eq("organization_id", orgId).eq("status", "posted").gte("date", month).lte("date", to).order("id").range(from, from + PAGE - 1);
    if (error) return { docs, people: [], error: error.message };
    const l = (data as Record<string, unknown>[]) || [];
    for (const r of l) { const sp = (r.salesperson as string | null) ?? null; invSp.set(num(r.id), { sp, br: r.branch_id == null ? null : num(r.branch_id) }); if (sp?.trim()) people.add(sp.trim());
      docs.push({ kind: "invoice", branchId: r.branch_id == null ? null : num(r.branch_id), salesperson: sp, netAmount: Math.round((num(r.total) - num(r.tax_amount)) * 100) / 100, date: String(r.date) }); }
    if (l.length < PAGE) break;
  }
  const rets: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("gl_sales_returns").select("id, branch_id, original_invoice_id, date, total, tax_amount, status").eq("organization_id", orgId).gte("date", month).lte("date", to).order("id").range(from, from + PAGE - 1);
    if (error) return { docs, people: [...people], error: error.message };
    const l = (data as Record<string, unknown>[]) || []; rets.push(...l); if (l.length < PAGE) break;
  }
  const missing = [...new Set(rets.map((r) => num(r.original_invoice_id)).filter((id) => id && !invSp.has(id)))];
  for (let i = 0; i < missing.length; i += 150) {
    const { data } = await supabase.from("gl_sales_invoices").select("id, branch_id, salesperson").in("id", missing.slice(i, i + 150));
    for (const r of (data as Record<string, unknown>[]) || []) invSp.set(num(r.id), { sp: (r.salesperson as string | null) ?? null, br: r.branch_id == null ? null : num(r.branch_id) });
  }
  for (const r of rets) { if (r.status && r.status !== "posted") continue; const inv = invSp.get(num(r.original_invoice_id));
    docs.push({ kind: "return", branchId: inv?.br ?? (r.branch_id == null ? null : num(r.branch_id)), salesperson: inv?.sp ?? null, netAmount: Math.round((num(r.total) - num(r.tax_amount)) * 100) / 100, date: String(r.date) }); }
  return { docs, people: [...people].sort(), error: null };
}

export async function saveTarget(orgId: number, p: { id?: number | null; branchId: number | null; salesperson: string; month: string; target: number; commissionPct: number; bonusPct: number; notes: string }): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase.rpc("save_sales_target", { p_org: orgId, p: { id: p.id ?? null, branch_id: p.branchId, salesperson: p.salesperson, month: p.month, target_amount: p.target, commission_pct: p.commissionPct, bonus_pct: p.bonusPct, notes: p.notes } });
  return { ok: !error, error: error ? friendly(error.message) : null };
}
export async function deleteTarget(orgId: number, id: number): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase.rpc("delete_sales_target", { p_org: orgId, p_id: id }); return { ok: !error, error: error ? friendly(error.message) : null };
}
