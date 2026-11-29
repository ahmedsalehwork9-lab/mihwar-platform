// =============================================================
// src/pages/branchSettings/companyAccess.ts
// صلاحية «التوطين» (الدولة/العملة/الضريبة/التوقيت/السنة المالية): لمالك المنصة (is_admin) فقط.
// تُحدَّد عند إنشاء الشركة ويعدّلها الأدمن وحده؛ تغييرها من موظف يُربك الحسابات.
// هذا الإخفاء طبقة واجهة؛ الحماية الفعلية في القاعدة (supabase/proposals/20261129_org_localization_lock.sql).
// =============================================================
export const canManageLocalization = (isAdmin: boolean | null | undefined): boolean => isAdmin === true;

/** التبويبات الظاهرة: تبويب «الشركة» (التوطين) للأدمن فقط. */
export function visibleTabs<T extends { id: string }>(tabs: readonly T[], isAdmin: boolean | null | undefined): T[] {
  return canManageLocalization(isAdmin) ? [...tabs] : tabs.filter((x) => x.id !== "company");
}
export const defaultTab = (isAdmin: boolean | null | undefined): "company" | "basic" => (canManageLocalization(isAdmin) ? "company" : "basic");
