// =============================================================
// orgFeatures.ts — ميزات اختيارية تُفعَّل لكل شركة (organizations.features jsonb). غياب العمود أو المفتاح = مطفأة.
// أول ميزة: vehicle_fitment (توافق الأصناف مع المركبات) لشركات قطع الغيار. التغيير عبر الدالة gl_org_feature_set فقط.
// =============================================================
import { supabase } from "./supabase";

export type FeatureKey = "vehicle_fitment";
export const FEATURE_KEYS: readonly FeatureKey[] = ["vehicle_fitment"];
export const FEATURE_TXT: Record<FeatureKey, { en: string; ar: string; hintEn: string; hintAr: string }> = {
  vehicle_fitment: {
    en: "Spare-parts activity (vehicle fitment)", ar: "نشاط قطع الغيار (توافق المركبات)",
    hintEn: "Shows the Vehicle Fitment page and the vehicle filter in quotations and invoices. Entered data is kept if you turn it off.",
    hintAr: "يُظهر صفحة توافق المركبات وفلتر المركبة في عروض الأسعار والفواتير. البيانات المُدخلة تبقى كما هي لو أوقفتها.",
  },
};

export type Features = Partial<Record<FeatureKey, boolean>>;
/** تنظيف القيمة القادمة من القاعدة: كائن مفاتيحه معروفة وقيمها boolean صريحة فقط. */
export function parseFeatures(raw: unknown): Features {
  const out: Features = {}; if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const o = raw as Record<string, unknown>; for (const k of FEATURE_KEYS) if (o[k] === true) out[k] = true; else if (o[k] === false) out[k] = false;
  return out;
}
export const featureOn = (f: Features | undefined | null, k: FeatureKey): boolean => !!f && f[k] === true;
/** يظهر عنصر القائمة/الصفحة: الميزة مفعّلة، ولا شيء أثناء التحميل (لتفادي الوميض). */
export const featureVisible = (f: Features | undefined | null, k: FeatureKey, loading: boolean): boolean => !loading && featureOn(f, k);

/** قراءة متسامحة: العمود غير موجود بعد = لا ميزات (لا تكسر بقية إعدادات الشركة). */
export async function fetchOrgFeatures(orgId: number): Promise<Features> {
  if (!orgId) return {};
  try {
    const { data, error } = await supabase.from("organizations").select("features").eq("id", orgId).maybeSingle();
    if (error || !data) return {};
    return parseFeatures((data as { features?: unknown }).features);
  } catch { return {}; }
}
export async function setOrgFeature(orgId: number, key: FeatureKey, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("gl_org_feature_set", { p_org: orgId, p_feature: key, p_enabled: enabled });
  return error ? { ok: false, error: /gl_org_feature_set|does not exist|schema cache|PGRST20/i.test(error.message) ? "MISSING" : /42501|only|read-only/i.test(error.message) ? "NOT_ALLOWED" : error.message } : { ok: true };
}
