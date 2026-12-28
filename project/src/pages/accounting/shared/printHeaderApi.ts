// printHeaderApi.ts — قراءة ترويسة الطباعة (المنشأة + الفروع + المقر الرئيسي). قراءة فقط.
import { supabase } from "../../lib/supabase";
import { buildHeader, type HdrShop, type HeaderInfo } from "./printHeaderLogic";

export const SHOP_COLS = "id, shop_name, logo_url, commercial_registration, phone, email, address, street_name, building_number, district, city, postal_code, is_active, shop_type";

/** المقر المحدَّد صراحةً (organizations.hq_branch_id)؛ العمود اختياري، وغيابه يعيد null فيُستنتج المقر من اكتمال العنوان. */
export async function fetchHqId(orgId: number): Promise<number | null> {
  const { data, error } = await supabase.from("organizations").select("hq_branch_id").eq("id", orgId).maybeSingle();
  if (error || !data) return null;
  const v = (data as { hq_branch_id?: number | null }).hq_branch_id;
  return v == null ? null : Number(v);
}

export async function fetchOrgShops(orgId: number): Promise<HdrShop[]> {
  const { data } = await supabase.from("shops").select(SHOP_COLS).eq("organization_id", orgId).order("id");
  return ((data as HdrShop[] | null) ?? []).map((s) => ({ ...s, id: Number(s.id) }));
}

export async function fetchHeader(orgId: number): Promise<HeaderInfo | null> {
  const [o, shops, hq] = await Promise.all([
    supabase.from("organizations").select("name, legal_name, tax_number").eq("id", orgId).maybeSingle(),
    fetchOrgShops(orgId), fetchHqId(orgId),
  ]);
  if (!o.data) return null;
  return buildHeader(o.data as { name?: string | null; legal_name?: string | null; tax_number?: string | null }, shops, hq);
}
