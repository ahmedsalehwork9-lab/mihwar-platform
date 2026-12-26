// =============================================================
// src/pages/accounting/budget/budgetApi.ts — قراءة الموازنات والفعلي، وحفظها عبر RPC (gl_budget_save).
// لا مفتاح خدمة في الواجهة؛ الصلاحية والتحقق على الخادم. قبل تنفيذ SQL يعيد missing=true.
// =============================================================
import { supabase } from "../../lib/supabase";
import { monthOf, type ActualLine, type BudgetCell } from "./budgetLogic";

export type Res<T> = { ok: true; data: T } | { ok: false; error: string; missing?: boolean };
const isMissing = (e: { code?: string; message?: string } | null): boolean => !!e && (e.code === "42P01" || e.code === "PGRST205" || /gl_budgets|gl_budget_save/.test(e.message ?? "") && /does not exist|schema cache|not find/i.test(e.message ?? ""));

export async function listBudgets(orgId: number, year: number): Promise<Res<BudgetCell[]>> {
  const out: BudgetCell[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("gl_budgets").select("account_id, branch_id, month, amount").eq("organization_id", orgId).eq("fiscal_year", year).order("id").range(from, from + 999);
    if (error) return { ok: false, error: error.message, missing: isMissing(error) };
    const rows = (data as { account_id: number; branch_id: number | null; month: number; amount: number | string }[]) || [];
    for (const r of rows) out.push({ account_id: Number(r.account_id), branch_id: r.branch_id == null ? null : Number(r.branch_id), month: Number(r.month), amount: Number(r.amount) });
    if (rows.length < 1000) break;
  }
  return { ok: true, data: out };
}

export async function saveBudgets(orgId: number, year: number, cells: BudgetCell[]): Promise<Res<{ saved: number }>> {
  const rows = cells.map((c) => ({ account_id: c.account_id, branch_id: c.branch_id, month: c.month, amount: c.amount }));
  const { data, error } = await supabase.rpc("gl_budget_save", { p_org: orgId, p_year: year, p_rows: rows });
  if (error) return { ok: false, error: error.message, missing: isMissing(error) };
  return { ok: true, data: { saved: Number((data as { saved?: number } | null)?.saved ?? 0) } };
}

/** أسطر القيود المرحّلة لسنة كاملة (ترقيم 1000 سطر). الفرع: سطر الفرع وإلا فرع القيد. */
export async function fetchYearLines(orgId: number, year: number): Promise<Res<ActualLine[]>> {
  const out: ActualLine[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("gl_journal_lines")
      .select("id, account_id, debit, credit, branch_id, entry:gl_journal_entries!inner(date, status, branch_id, organization_id)")
      .eq("entry.organization_id", orgId).eq("entry.status", "posted").gte("entry.date", `${year}-01-01`).lte("entry.date", `${year}-12-31`)
      .order("id").range(from, from + 999);
    if (error) return { ok: false, error: error.message };
    type Row = { account_id: number; debit: number | string; credit: number | string; branch_id: number | null; entry: { date: string; branch_id: number | null } | { date: string; branch_id: number | null }[] };
    const rows = (data as unknown as Row[]) || [];
    for (const r of rows) {
      const e = Array.isArray(r.entry) ? r.entry[0] : r.entry; if (!e) continue;
      const b = r.branch_id ?? e.branch_id ?? null;
      out.push({ account_id: Number(r.account_id), debit: Number(r.debit) || 0, credit: Number(r.credit) || 0, month: monthOf(e.date), branch_id: b == null ? null : Number(b) });
    }
    if (rows.length < 1000) break;
  }
  return { ok: true, data: out };
}
