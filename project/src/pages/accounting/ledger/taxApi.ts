// =============================================================
// src/pages/accounting/ledger/taxApi.ts
// قراءة/كتابة ضرائب القيود اليدوية (gl_taxes). لا حذف: التعطيل فقط.
// إن لم يكن الجدول مطبّقًا بعد، تُرجع القراءة قائمة فارغة بدل كسر الشاشة.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { TaxDef, TaxKind } from "./journalTaxLogic";

const COLS = "id, name, rate, price_included, kind, vat_account_id, is_active";

export async function fetchTaxes(orgId: number, includeInactive = false): Promise<{ taxes: TaxDef[]; missing: boolean }> {
  let q = supabase.from("gl_taxes").select(COLS).eq("organization_id", orgId).order("name");
  if (!includeInactive) q = q.eq("is_active", true);
  const { data, error } = await q;
  if (error) { const miss = /gl_taxes|does not exist|schema cache/i.test(error.message); if (!miss) console.error("fetchTaxes", error); return { taxes: [], missing: miss }; }
  return { taxes: ((data as Record<string, unknown>[]) || []).map((r) => ({ ...(r as unknown as TaxDef), rate: Number(r.rate) })), missing: false };
}

export type TaxInput = { id?: number; name: string; rate: number; price_included: boolean; kind: TaxKind; vat_account_id: number | null; is_active?: boolean };

export function validateTax(t: TaxInput): string | null {
  if (t.name.trim().length < 2) return "name";
  if (!Number.isFinite(t.rate) || t.rate < 0 || t.rate > 100) return "rate";
  if (t.kind !== "sales" && t.kind !== "purchases") return "kind";
  if (!t.vat_account_id) return "accounts";
  return null;
}

export async function saveTax(orgId: number, t: TaxInput): Promise<{ ok: boolean; error?: string }> {
  const row = { name: t.name.trim(), rate: t.rate, price_included: !!t.price_included, kind: t.kind, vat_account_id: t.vat_account_id, is_active: t.is_active ?? true };
  const r = t.id
    ? await supabase.from("gl_taxes").update(row).eq("id", t.id).eq("organization_id", orgId).select("id")
    : await supabase.from("gl_taxes").insert({ ...row, organization_id: orgId }).select("id");
  if (r.error) return { ok: false, error: r.error.message };
  if (!r.data || r.data.length === 0) return { ok: false, error: "no_permission" };
  return { ok: true };
}
