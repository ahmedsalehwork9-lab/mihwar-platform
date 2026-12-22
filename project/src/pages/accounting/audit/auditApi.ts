// =============================================================
// src/pages/accounting/audit/auditApi.ts — قراءة فقط: صفحات سجل التدقيق + بيانات القيود والمستخدمين لعرضها.
// =============================================================
import { supabase } from "../../lib/supabase";
import { dayEndRiyadh, dayStartRiyadh, type AuditRow, type EntryInfo } from "./auditLogic";

export const PAGE = 200;
export type Query = { from: string; to: string; action: string; actor: string };

export async function fetchAuditPage(orgId: number, q: Query, offset: number): Promise<{ rows: AuditRow[]; total: number; error?: string }> {
  let b = supabase.from("gl_journal_audit").select("id, entry_id, action, actor, at, before_data, after_data, reason", { count: "exact" }).eq("organization_id", orgId)
    .gte("at", dayStartRiyadh(q.from)).lte("at", dayEndRiyadh(q.to)).order("at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + PAGE - 1);
  if (q.action) b = b.eq("action", q.action); if (q.actor) b = b.eq("actor", q.actor);
  const { data, error, count } = await b;
  if (error) return { rows: [], total: 0, error: error.message };
  return { rows: (data as AuditRow[]) || [], total: count ?? 0 };
}

export async function fetchEntries(ids: number[]): Promise<Map<number, EntryInfo>> {
  const out = new Map<number, EntryInfo>(); const u = [...new Set(ids.filter((x) => Number.isFinite(x)))];
  for (let i = 0; i < u.length; i += 200) {
    const { data } = await supabase.from("gl_journal_entries").select("id, entry_no, entry_year, date, description, status").in("id", u.slice(i, i + 200));
    for (const r of (data as EntryInfo[]) || []) out.set(r.id, r);
  }
  return out;
}

export async function fetchActors(orgId: number): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase.from("gl_journal_audit").select("actor").eq("organization_id", orgId).not("actor", "is", null).order("id", { ascending: false }).limit(3000);
  const ids = [...new Set(((data as { actor: string }[]) || []).map((r) => r.actor))];
  if (!ids.length) return [];
  const { data: p } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
  const nm = new Map(((p as { id: string; full_name: string | null; email: string | null }[]) || []).map((r) => [r.id, r.full_name || r.email || r.id.slice(0, 8)]));
  return ids.map((id) => ({ id, name: nm.get(id) || id.slice(0, 8) })).sort((a, b) => a.name.localeCompare(b.name));
}
