// =============================================================
// deviceApi.ts — استدعاءات RPC لنظام تتبع الأجهزة. التحقق الفعلي يتم في الخادم (SECURITY DEFINER)؛ الواجهة تعرض فقط.
// =============================================================
import { supabase } from "./supabase";
import { getDeviceId, isRpcMissing, parseCheckin, parseUserAgent, type CheckinResult, type CompanyRow } from "./deviceModel";
import type { OrgGroup, OrgShop, ProfileStore } from "./deviceHierarchy";

let warnedMissing = false;

/** تسجيل/نبض الجهاز. أي فشل شبكة أو غياب الدالة = يُسمح بالمتابعة (لا نحجب مستخدمًا بسبب عطل عابر)،
 *  لكن الرفض (limit_reached / revoked / rate_limited) يأتي من الخادم فقط. */
export async function deviceCheckin(timeoutMs = 8000): Promise<CheckinResult> {
  // مهلة: لو تعلّق الاتصال لا نُبقي الواجهة على شاشة الانتظار للأبد
  return Promise.race([doCheckin(), new Promise<CheckinResult>((res) => setTimeout(() => res({ status: "ok" }), timeoutMs))]);
}

async function doCheckin(): Promise<CheckinResult> {
  try {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const { browser, os } = parseUserAgent(ua);
    const { data, error } = await supabase.rpc("device_checkin", { p_device_id: getDeviceId(), p_user_agent: ua.slice(0, 400), p_browser: browser, p_os: os });
    if (error) {
      if (isRpcMissing(error) && !warnedMissing) { warnedMissing = true; console.warn("[devices] device_checkin غير موجودة بعد — طبّق ملف SQL"); }
      return { status: "ok" };
    }
    return parseCheckin(data) ?? { status: "ok" };
  } catch { return { status: "ok" }; }
}

/** تحرير هذا الجهاز عند تسجيل الخروج ليتحرر مكانه من حد الأجهزة المتزامنة. لا يعطّل الخروج أبدًا: أي فشل أو تأخّر يُتجاهل
 *  (الجهاز يسقط تلقائيًا من الخادم بعد توقف نبضاته)، والدالة المفقودة (SQL لم يُطبَّق) لا تُحدث خطأً. */
export async function releaseDevice(timeoutMs = 3000): Promise<boolean> {
  const call = async (): Promise<boolean> => {
    try {
      const { data, error } = await supabase.rpc("device_release", { p_device_id: getDeviceId() });
      if (error) return false;
      return !!(data as { released?: boolean } | null)?.released;
    } catch { return false; }
  };
  return Promise.race([call(), new Promise<boolean>((res) => setTimeout(() => res(false), timeoutMs))]);
}

export type MyDevice = { id: string; device_id: string; browser: string | null; os: string | null; ip: string | null; first_seen_at: string; last_seen_at: string; status: "active" | "revoked" };
export async function myDevices(): Promise<MyDevice[]> {
  const { data, error } = await supabase.rpc("my_devices");
  if (error) throw error;
  return (data ?? []) as MyDevice[];
}
export async function removeMyDevice(id: string): Promise<{ removed: boolean; device_id?: string }> {
  const { data, error } = await supabase.rpc("remove_my_device", { p_id: id });
  if (error) throw error;
  return (data ?? { removed: false }) as { removed: boolean; device_id?: string };
}

// ── مالك المنصة ──
export type OwnerDeviceRow = {
  user_id: string; email: string | null; full_name: string | null; user_limit: number; limit_overridden: boolean; active_count: number;
  device_row_id: string | null; device_id: string | null; browser: string | null; os: string | null; ip: string | null; user_agent: string | null;
  first_seen_at: string | null; last_seen_at: string | null; status: "active" | "revoked" | null;
};
export type AuditRow = { id: number; at: string; actor_id: string | null; actor_email: string | null; action: string; target_user_id: string | null; target_email: string | null; company_id: number | null; device_row_id: string | null; details: Record<string, unknown> };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
export const ownerOverview = () => call<CompanyRow[]>("owner_devices_overview");
export const ownerCompanyDevices = (company: number) => call<OwnerDeviceRow[]>("owner_company_devices", { p_company: company });
export const ownerRevokeDevice = (id: string, reason?: string) => call<{ revoked: boolean }>("owner_revoke_device", { p_id: id, p_reason: reason ?? null });
export const ownerResetUser = (user: string) => call<{ removed: number }>("owner_reset_user_devices", { p_user: user });
export const ownerSetCompanyLimit = (company: number, max: number | null, type?: "demo" | "paid") => call<{ updated: boolean }>("owner_set_company_limit", { p_company: company, p_max: max, p_type: type ?? null });
export const ownerSetUserLimit = (user: string, max: number | null) => call<{ updated: boolean }>("owner_set_user_limit", { p_user: user, p_max: max });
export const ownerAudit = (company?: number | null, limit = 200) => call<AuditRow[]>("owner_device_audit", { p_company: company ?? null, p_limit: limit });

// ── الهيكل (حساب ← مجموعة فرعية ← فرع) للعرض فقط. قراءة مباشرة بصلاحيات مالك المنصة (RLS)؛ أي فشل = نعرض القائمة المسطّحة. ──
async function pageRows<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []; const step = 1000;
  for (let from = 0; from < 20000; from += step) {
    const { data, error } = await q(from, from + step - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < step) break;
  }
  return out;
}
export async function ownerStructure(): Promise<{ groups: OrgGroup[]; shops: OrgShop[]; profiles: ProfileStore[] }> {
  const [groups, shops, profiles] = await Promise.all([
    pageRows<OrgGroup>((f, t) => supabase.from("organization_groups").select("id, organization_id, name").order("id").range(f, t)),
    pageRows<OrgShop>((f, t) => supabase.from("shops").select("id, organization_id, shop_name, group_id, owner_id").order("id").range(f, t)),
    pageRows<ProfileStore>((f, t) => supabase.from("profiles").select("id, store_id").not("store_id", "is", null).order("id").range(f, t)),
  ]);
  return { groups, shops, profiles };
}
