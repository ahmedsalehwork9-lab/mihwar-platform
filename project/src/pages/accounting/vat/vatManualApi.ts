// =============================================================
// src/pages/accounting/vat/vatManualApi.ts — قراءة/حفظ الخانات اليدوية للإقرار (gl_vat_return_manual).
// الكتابة عبر الدالة gl_vat_manual_save فقط (صلاحية + إقفال + تدقيق على الخادم).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { Manual } from "./vatLogic";
import { manualPayload, toManual } from "./vatManualLogic";

export type ManualRow = { data: Manual; updated_at: string } | null;

export async function fetchManualRow(orgId: number, from: string, to: string): Promise<{ row: ManualRow; error?: string }> {
  const { data, error } = await supabase.from("gl_vat_return_manual").select("data, updated_at").eq("organization_id", orgId).eq("period_from", from).eq("period_to", to).maybeSingle();
  if (error) return { row: null, error: error.message };
  if (!data) return { row: null };
  const r = data as { data: unknown; updated_at: string };
  return { row: { data: toManual(r.data), updated_at: r.updated_at } };
}

export async function saveManualRow(orgId: number, from: string, to: string, m: Manual, reason?: string): Promise<{ data?: Manual; error?: string }> {
  const { data, error } = await supabase.rpc("gl_vat_manual_save", { p_org: orgId, p_from: from, p_to: to, p_data: manualPayload(m), p_reason: reason ?? null });
  if (error) return { error: error.message };
  return { data: toManual((data as { data?: unknown } | null)?.data) };
}
