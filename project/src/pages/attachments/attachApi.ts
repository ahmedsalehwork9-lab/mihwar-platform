// attachApi.ts — الرفع إلى الحاوية الخاصة ثم التسجيل عبر دالة الخادم (تراجع الرفع إن فشل التسجيل)، القائمة، الرابط الموقّع القصير، الإزالة المنطقية.
import { supabase } from "../lib/supabase";
import { ATT_BUCKET } from "../lib/accountingDb";
import type { DocType } from "../activity/activityLogic";
import { buildPath, checkFile, parseRow, type AttachKind, type AttachRow } from "./attachLogic";

const missing = (e: { code?: string; message?: string }): boolean => e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42883" || /does not exist|schema cache|could not find/i.test(e.message ?? "");
const msg = (e: { message?: string }): string => (e.message ?? "").replace(/^.*?—\s*/, "").trim() || (e.message ?? "error");
export type ListRes = { ok: true; rows: AttachRow[] } | { ok: false; missing: boolean; error: string };

export async function listAttachments(orgId: number, type: DocType, id: number): Promise<ListRes> {
  const { data, error } = await supabase.from("gl_doc_attachments").select("id, doc_type, doc_id, kind, file_name, file_path, mime_type, size_bytes, created_at, uploaded_by").eq("organization_id", orgId).eq("doc_type", type).eq("doc_id", id).is("removed_at", null).order("id", { ascending: false }).limit(100);
  if (error) return { ok: false, missing: missing(error), error: error.message };
  return { ok: true, rows: ((data as Record<string, unknown>[]) ?? []).map(parseRow) };
}
export type UpRes = { ok: true } | { ok: false; error: string };
export async function uploadAttachment(orgId: number, type: DocType, id: number, kind: AttachKind, file: File): Promise<UpRes> {
  const c = checkFile(file); if (!c.ok) return { ok: false, error: c.reason };
  const path = buildPath(orgId, type, id, file.name);
  const up = await supabase.storage.from(ATT_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (up.error) return { ok: false, error: up.error.message };
  const { error } = await supabase.rpc("gl_doc_attachment_add", { p_org: orgId, p_type: type, p_id: id, p_kind: kind, p_path: path, p_name: file.name, p_mime: file.type || null, p_size: file.size });
  if (error) { try { await supabase.storage.from(ATT_BUCKET).remove([path]); } catch { /* best effort */ } return { ok: false, error: missing(error) ? "unsupported" : msg(error) }; }
  return { ok: true };
}
export async function openAttachment(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(ATT_BUCKET).createSignedUrl(path, 300);
  return error ? null : data?.signedUrl ?? null;
}
export async function removeAttachment(orgId: number, id: number, reason: string): Promise<UpRes> {
  const { error } = await supabase.rpc("gl_doc_attachment_remove", { p_org: orgId, p_id: id, p_reason: reason });
  return error ? { ok: false, error: msg(error) } : { ok: true };
}
