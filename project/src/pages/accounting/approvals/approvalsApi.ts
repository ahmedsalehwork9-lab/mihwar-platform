// =============================================================
// src/pages/accounting/approvals/approvalsApi.ts — القيود المنتظرة/المعتمدة غير المرحّلة (قراءة) + الاعتماد/الإرجاع عبر RPC الموجودة.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { PendingEntry } from "./approvalsLogic";

type Raw = { id: number; entry_no: number; entry_year: number; date: string; description: string | null; created_by: string | null; created_at: string | null; approval_state: string; reversed_of: number | null; gl_journal_lines: { debit: number | string | null }[] | null };
export async function fetchInbox(orgId: number): Promise<{ rows: PendingEntry[]; error?: string }> {
  const { data, error } = await supabase.from("gl_journal_entries").select("id, entry_no, entry_year, date, description, created_by, created_at, approval_state, reversed_of, gl_journal_lines(debit)").eq("organization_id", orgId).eq("status", "draft").in("approval_state", ["pending", "approved"]).order("created_at", { ascending: true }).limit(1000);
  if (error) return { rows: [], error: error.message };
  const raw = (data as unknown as Raw[]) || [];
  const ids = raw.map((r) => r.id); const att = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 200) { const { data: a } = await supabase.from("gl_journal_attachments").select("entry_id").in("entry_id", ids.slice(i, i + 200)); for (const x of (a as { entry_id: number }[]) || []) att.set(x.entry_id, (att.get(x.entry_id) || 0) + 1); }
  return { rows: raw.map((r) => ({ id: r.id, entry_no: r.entry_no, entry_year: r.entry_year, date: r.date, description: r.description, created_by: r.created_by, created_at: r.created_at, approval_state: r.approval_state, reversed_of: r.reversed_of, totalCents: Math.round((r.gl_journal_lines || []).reduce((s, l) => s + (Number(l.debit) || 0), 0) * 100), attachments: att.get(r.id) || 0 })) };
}
