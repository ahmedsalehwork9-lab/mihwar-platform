// =============================================================
// src/pages/inventory/quality/orgScope.ts — حصر فروع الصفحة في المنشأة النشطة.
// مدير المنصة يرى كل المتاجر (my_branches ترجع الكل)، فلا يصح الاعتماد على قائمة الفروع العامة: تشمل منشآت أخرى ومتاجر تجريبية.
// المنشأة النشطة = منشأة الفرع النشط (ownedShopId)، والفروع = المتاجر الفعّالة التابعة لها فقط.
// =============================================================
import { supabase } from "../../lib/supabase";

export type OrgBranch = { id: number; name: string };

/** يحدد منشأة الفرع النشط ويرجع فروعها الفعّالة. خطأ صريح إن تعذّر تحديد المنشأة (لا تخمين). */
export async function resolveOrgBranches(activeBranchId: number | null): Promise<{ orgId: number; branches: OrgBranch[]; error?: string }> {
  if (activeBranchId == null) return { orgId: 0, branches: [], error: "no_active_branch" };
  const { data: sh, error: e1 } = await supabase.from("shops").select("organization_id").eq("id", activeBranchId).maybeSingle();
  if (e1) return { orgId: 0, branches: [], error: e1.message };
  const orgId = Number((sh as { organization_id?: number | null } | null)?.organization_id ?? 0);
  if (!orgId) return { orgId: 0, branches: [], error: "no_org" };
  const { data, error } = await supabase.from("shops").select("id, shop_name, is_active").eq("organization_id", orgId).order("shop_name");
  if (error) return { orgId, branches: [], error: error.message };
  const branches = ((data as { id: number; shop_name: string | null; is_active: boolean | null }[]) || []).filter((s) => s.is_active !== false).map((s) => ({ id: Number(s.id), name: s.shop_name || `#${s.id}` }));
  return { orgId, branches };
}
