// =============================================================
// جلب مدخلات قائمة فحص الإقفال — قراءة فقط. أي فشل في بند يعيد null فيُتخطّى البند.
// =============================================================
import { supabase } from "../../lib/supabase";
import { fetchAssets } from "../../lib/accountingDb";
import { listRecurring } from "../journal/journalApi";
import { buildRows, EPS, type AssetLike } from "../assets/assetsLogic";
import { monthEnd } from "./periodLogic";
import type { CheckInputs } from "./closeChecklistLogic";

async function count(q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  try { const r = await q; return r.error ? null : (r.count ?? 0); } catch { return null; }
}

export async function fetchChecklistInputs(orgId: number, ym: string, drafts: number, unbalanced: number): Promise<CheckInputs> {
  const end = monthEnd(ym);
  const [pendingApproval, prepaidDue, openBankStatements, recurring, assets] = await Promise.all([
    count(supabase.from("gl_journal_entries").select("id", { count: "exact", head: true }).eq("organization_id", orgId).eq("approval_state", "pending").lte("date", end)),
    count(supabase.from("gl_prepaid_periods").select("id", { count: "exact", head: true }).eq("organization_id", orgId).is("entry_id", null).lte("due_date", end)),
    count(supabase.from("bank_statements").select("id", { count: "exact", head: true }).eq("organization_id", orgId).eq("status", "open").lte("period_to", end)),
    listRecurring(orgId).then((r) => r, () => null),
    fetchAssets(orgId).then((r) => r, () => null),
  ]);
  const overdueRecurring = recurring == null ? null
    : recurring.filter((r) => r.is_active && r.next_run <= end && (!r.end_date || r.end_date >= r.next_run)).map((r) => ({ name: r.name, next_run: r.next_run }));
  let depreciation: CheckInputs["depreciation"] = null;
  if (assets) {
    const due = buildRows((assets as unknown as AssetLike[]).filter((a) => a.is_active !== false), end).filter((r) => r.due > EPS);
    depreciation = { count: due.length, amount: Math.round(due.reduce((s, r) => s + r.due, 0) * 100) / 100 };
  }
  return { ym, drafts, unbalanced, pendingApproval, overdueRecurring, depreciation, prepaidDue, openBankStatements };
}
