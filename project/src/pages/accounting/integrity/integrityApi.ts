// =============================================================
// src/pages/accounting/integrity/integrityApi.ts — قراءة فقط: يجلب ما تحتاجه فحوص السلامة (لا يكتب شيئًا).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { GLAccount } from "../../lib/accountingDb";
import type { IEntry, ILine, ITreasury, IParty, IWarehouse, IntegrityData } from "./integrityLogic";

const PAGE = 1000;
async function paged<T>(make: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<{ rows: T[]; error?: string }> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) return { rows: out, error: error.message };
    const r = (data as T[]) || []; out.push(...r);
    if (r.length < PAGE) break;
  }
  return { rows: out };
}

export async function loadIntegrityData(orgId: number, accounts: GLAccount[], branchCount: number, today: string): Promise<{ data?: IntegrityData; error?: string }> {
  const [en, ln, tr, pa, wh] = await Promise.all([
    paged<IEntry>((a, b) => supabase.from("gl_journal_entries").select("id, entry_no, entry_year, entry_type, status, date, branch_id, reversed_of, reversed_by").eq("organization_id", orgId).order("id").range(a, b)),
    paged<ILine & { entry?: unknown }>((a, b) => supabase.from("gl_journal_lines").select("id, entry_id, account_id, debit, credit, party_id, branch_id, entry:gl_journal_entries!inner(organization_id, status)").eq("entry.organization_id", orgId).eq("entry.status", "posted").order("id").range(a, b)),
    paged<ITreasury>((a, b) => supabase.from("gl_treasuries").select("id, name, branch_id, account_id, opening_balance, is_active").eq("organization_id", orgId).order("id").range(a, b)),
    paged<IParty>((a, b) => supabase.from("gl_parties").select("id, account_id").eq("organization_id", orgId).order("id").range(a, b)),
    paged<IWarehouse>((a, b) => supabase.from("warehouses").select("id, name, inventory_account_id, is_active").eq("organization_id", orgId).order("id").range(a, b)),
  ]);
  const err = en.error || ln.error || tr.error || pa.error || wh.error;
  if (err) return { error: err };
  const lines: ILine[] = ln.rows.map((l) => ({ id: l.id, entry_id: l.entry_id, account_id: l.account_id, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, party_id: l.party_id ?? null, branch_id: l.branch_id ?? null }));
  const treasuries = tr.rows.map((t) => ({ ...t, opening_balance: Number(t.opening_balance) || 0 }));
  return { data: { accounts, entries: en.rows, lines, treasuries, parties: pa.rows, warehouses: wh.rows, branchCount, today } };
}
