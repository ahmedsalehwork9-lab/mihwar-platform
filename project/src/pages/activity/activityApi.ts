// activityApi.ts — قراءة سجل نشاط مستند، وتسجيل حدث من الواجهة (طباعة/إرسال) بأفضل جهد: لا يوقف العمل إن لم يكن الجدول مُفعَّلًا بعد.
import { supabase } from "../lib/supabase";
import { parseRow, sortActivity, type ActivityRow, type DocType } from "./activityLogic";

const missing = (e: { code?: string; message?: string }): boolean => e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42883" || /does not exist|schema cache|could not find/i.test(e.message ?? "");
export type ActivityRes = { ok: true; rows: ActivityRow[] } | { ok: false; missing: boolean; error: string };

export async function fetchActivity(orgId: number, docType: DocType, docId: number): Promise<ActivityRes> {
  const { data, error } = await supabase.from("gl_doc_activity").select("id, doc_type, doc_id, action, actor, actor_name, at, changes, note").eq("organization_id", orgId).eq("doc_type", docType).eq("doc_id", docId).order("id", { ascending: false }).limit(300);
  if (error) return { ok: false, missing: missing(error), error: error.message };
  return { ok: true, rows: sortActivity(((data as Record<string, unknown>[]) ?? []).map(parseRow)) };
}
export type LoggedAction = "printed" | "shared_whatsapp" | "shared_email" | "shared_file" | "pdf_downloaded";
export async function logActivity(orgId: number, docType: DocType, docId: number, action: LoggedAction, note?: string): Promise<void> {
  try { await supabase.rpc("gl_doc_activity_note", { p_org: orgId, p_type: docType, p_id: docId, p_action: action, p_note: note ?? null }); } catch { /* best effort */ }
}
