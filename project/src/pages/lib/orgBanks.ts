// =============================================================
// src/pages/lib/orgBanks.ts
// الحسابات البنكية للمنشأة (تظهر أسفل المستندات المطبوعة). الجدول org_bank_accounts مقترح وغير مُطبَّق بعد؛
// إن لم يوجد تعمل الدوال بلا أخطاء (قائمة فارغة + missing=true) ولا يتعطل أي مستند.
// =============================================================
import { supabase } from "./supabase";

import { normIban, validateBank } from "./orgBanksLogic";
import type { BankInput, OrgBank } from "./orgBanksLogic";
export type { BankInput, OrgBank } from "./orgBanksLogic";

export async function fetchBanks(orgId: number, includeInactive = false): Promise<{ rows: OrgBank[]; missing: boolean }> {
  let q = supabase.from("org_bank_accounts").select("*").eq("organization_id", orgId).order("sort_order").order("id");
  if (!includeInactive) q = q.eq("is_active", true);
  const { data, error } = await q;
  if (error) return { rows: [], missing: true };
  return { rows: ((data as unknown) as OrgBank[]) || [], missing: false };
}

const clean = (b: BankInput) => ({
  bank_name: b.bank_name.trim(), bank_name_en: (b.bank_name_en ?? "").trim() || null, account_holder: (b.account_holder ?? "").trim() || null,
  account_number: (b.account_number ?? "").trim() || null, iban: normIban(b.iban ?? "") || null, show_on_docs: b.show_on_docs,
});

export async function saveBank(orgId: number, id: number | null, b: BankInput, sortOrder = 0): Promise<{ ok: boolean; error?: string }> {
  const v = validateBank(b); if (v) return { ok: false, error: v.ar };
  const { error } = id == null
    ? await supabase.from("org_bank_accounts").insert({ organization_id: orgId, sort_order: sortOrder, ...clean(b) })
    : await supabase.from("org_bank_accounts").update(clean(b)).eq("id", id).eq("organization_id", orgId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** إخفاء/إظهار بدل الحذف (لا حذف في هذه الجداول). */
export async function setBankActive(orgId: number, id: number, active: boolean): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.from("org_bank_accounts").update({ is_active: active }).eq("id", id).eq("organization_id", orgId);
  return error ? { ok: false, error: error.message } : { ok: true };
}
