// =============================================================
// src/pages/settings/zatca/readinessApi.ts — قراءة فقط: وحدات الإصدار (مع الشهادة العامة) وحالات المستندات. لا مفاتيح ولا أسرار.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { DocRow, UnitWithCert } from "./readinessLogic";

const UNIT_COLS = "id, branch_id, environment, status, icv_last, activated_at, cert_b64";
export async function fetchReadinessData(branchIds: number[]): Promise<{ units: UnitWithCert[]; docs: DocRow[]; error?: string }> {
  if (!branchIds.length) return { units: [], docs: [] };
  const [u, d] = await Promise.all([
    supabase.from("zatca_units").select(UNIT_COLS).in("branch_id", branchIds),
    supabase.from("zatca_documents").select("branch_id, status, created_at").in("branch_id", branchIds).order("created_at", { ascending: false }).limit(5000),
  ]);
  const err = u.error?.message || d.error?.message; if (err) return { units: [], docs: [], error: err };
  return { units: (u.data ?? []) as UnitWithCert[], docs: (d.data ?? []) as DocRow[] };
}
/** للوحة التحكم: وحدات المؤسسة الفعّالة غير التجريبية + مستنداتها المرفوضة/ذات الخطأ فقط. */
export async function fetchAlertData(orgId: number): Promise<{ units: UnitWithCert[]; docs: DocRow[]; error?: string }> {
  const u = await supabase.from("zatca_units").select(UNIT_COLS).eq("organization_id", orgId).eq("status", "active").neq("environment", "sandbox");
  if (u.error) return { units: [], docs: [], error: u.error.message };
  const units = (u.data ?? []) as UnitWithCert[]; if (!units.length) return { units, docs: [] };
  const d = await supabase.from("zatca_documents").select("branch_id, status").in("unit_id", units.map((x) => x.id)).in("status", ["rejected", "error"]).limit(2000);
  if (d.error) return { units, docs: [], error: d.error.message };
  return { units, docs: (d.data ?? []) as DocRow[] };
}
