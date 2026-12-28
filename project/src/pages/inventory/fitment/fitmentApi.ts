// =============================================================
// fitmentApi.ts — قراءة التوافق (RLS) والكتابة عبر الدالتين gl_fitment_set / gl_fitment_import فقط. غياب الجدول = «غير مفعّل بعد».
// =============================================================
import { supabase } from "../../lib/supabase";
import { chunk, type FitRow } from "./fitmentLogic";

export const friendlyFit = (m: string): "MISSING" | "NOT_ALLOWED" | "UNKNOWN_CODE" | "OTHER" =>
  /gl_item_fitment|gl_fitment|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING" : /42501|permission|read-only|no permission/i.test(m) ? "NOT_ALLOWED" : /not found/i.test(m) ? "UNKNOWN_CODE" : "OTHER";

export async function fetchFitment(orgId: number): Promise<{ rows: FitRow[]; error: string | null }> {
  const out: FitRow[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await supabase.from("gl_item_fitment").select("product_code, make, model, year_from, year_to, notes").eq("organization_id", orgId).order("id").range(from, from + 999);
    if (error) return { rows: out, error: friendlyFit(error.message) };
    const list = (data as Record<string, unknown>[]) || [];
    for (const r of list) out.push({ code: String(r.product_code ?? ""), make: String(r.make ?? ""), model: String(r.model ?? ""), yearFrom: r.year_from == null ? null : Number(r.year_from), yearTo: r.year_to == null ? null : Number(r.year_to), notes: String(r.notes ?? "") });
    if (list.length < 1000) break;
  }
  return { rows: out, error: null };
}

export async function setFitment(orgId: number, code: string, rows: FitRow[]): Promise<{ ok: boolean; error: string | null; kind?: string }> {
  const { error } = await supabase.rpc("gl_fitment_set", { p_org: orgId, p_code: code, p_rows: rows.map((r) => ({ make: r.make.trim(), model: r.model.trim(), year_from: r.yearFrom, year_to: r.yearTo, notes: r.notes.trim() || null })) });
  return error ? { ok: false, error: error.message, kind: friendlyFit(error.message) } : { ok: true, error: null };
}

export type ImportResult = { inserted: number; duplicates: number; unknown: number; invalid: number; error: string | null };
export async function importFitment(orgId: number, rows: FitRow[], onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const res: ImportResult = { inserted: 0, duplicates: 0, unknown: 0, invalid: 0, error: null }; let done = 0;
  for (const part of chunk(rows, 500)) {
    const { data, error } = await supabase.rpc("gl_fitment_import", { p_org: orgId, p_rows: part.map((r) => ({ code: r.code.trim(), make: r.make.trim(), model: r.model.trim(), year_from: r.yearFrom, year_to: r.yearTo, notes: r.notes.trim() || null })) });
    if (error) { res.error = friendlyFit(error.message); return res; }
    const d = (data as Record<string, unknown>) || {};
    res.inserted += Number(d.inserted) || 0; res.duplicates += Number(d.duplicates) || 0; res.unknown += Number(d.unknown_code) || 0; res.invalid += Number(d.invalid) || 0;
    done += part.length; onProgress?.(done, rows.length);
  }
  return res;
}
