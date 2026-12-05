// =============================================================
// loyaltyApi.ts — استدعاءات نقاط الولاء. القراءة من الجداول (RLS)، والكتابة عبر دوال القاعدة فقط.
// لا Service Role في الواجهة.
// =============================================================
import { supabase } from "../../lib/supabase";
import { DEFAULT_SETTINGS, type LoyaltySettings } from "./loyaltyLogic";

export async function fetchSettings(orgId: number): Promise<LoyaltySettings> {
  const { data, error } = await supabase.from("loyalty_settings").select("active, currency_per_point, point_value, min_redeem_points").eq("organization_id", orgId).maybeSingle();
  if (error || !data) return DEFAULT_SETTINGS;
  const d = data as Record<string, unknown>;
  return { active: !!d.active, currency_per_point: Number(d.currency_per_point) || DEFAULT_SETTINGS.currency_per_point, point_value: Number(d.point_value) || 0, min_redeem_points: Number(d.min_redeem_points) || 0 };
}

export async function saveSettings(orgId: number, s: LoyaltySettings): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("save_loyalty_settings", { p_org: orgId, p: s });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function fetchBalances(orgId: number): Promise<{ party_id: number; balance: number }[]> {
  const { data, error } = await supabase.rpc("loyalty_balances", { p_org: orgId });
  if (error || !Array.isArray(data)) return [];
  return (data as { party_id: number; balance: number }[]).map((r) => ({ party_id: Number(r.party_id), balance: Number(r.balance) }));
}

/** كسب نقاط فاتورة مُرحَّلة. لا يُفشل الفاتورة أبدًا: أي خطأ يُرجع points = 0. */
export async function earnForInvoice(orgId: number, partyId: number, invoiceId: number, amount: number): Promise<number> {
  try {
    const { data, error } = await supabase.rpc("loyalty_earn", { p_org: orgId, p_party: partyId, p_invoice: invoiceId, p_amount: amount });
    if (error) return 0;
    return Number((data as { points?: number } | null)?.points) || 0;
  } catch { return 0; }
}
