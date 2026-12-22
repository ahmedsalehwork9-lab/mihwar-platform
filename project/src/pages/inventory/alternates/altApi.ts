// =============================================================
// src/pages/inventory/alternates/altApi.ts — قراءة الروابط (RLS) وإضافة/حذف عبر الدالتين gl_item_alt_add / gl_item_alt_remove فقط.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { AltLink } from "./altLogic";

export async function fetchLinks(orgId: number): Promise<{ links: AltLink[]; error?: string }> {
  const out: AltLink[] = [];
  for (let from = 0; from < 60000; from += 1000) {
    const { data, error } = await supabase.from("gl_item_alternates").select("id, code_a, code_b, note").eq("organization_id", orgId).order("id").range(from, from + 999);
    if (error) return { links: out, error: error.message };
    const list = (data as { id: number; code_a: string; code_b: string; note: string | null }[]) || [];
    for (const r of list) out.push({ id: Number(r.id), a: r.code_a, b: r.code_b, note: r.note ?? "" });
    if (list.length < 1000) break;
  }
  return { links: out };
}

export async function addLink(orgId: number, code: string, alt: string, note: string): Promise<{ created?: boolean; error?: string }> {
  const { data, error } = await supabase.rpc("gl_item_alt_add", { p_org: orgId, p_code: code, p_alt: alt, p_note: note || null });
  if (error) return { error: error.message };
  return { created: !!(data as { created?: boolean } | null)?.created };
}

export async function removeLink(orgId: number, id: number): Promise<{ error?: string }> {
  const { error } = await supabase.rpc("gl_item_alt_remove", { p_org: orgId, p_id: id });
  return error ? { error: error.message } : {};
}
