// =============================================================
// src/pages/lib/creditLimit.ts
// «سقف البيع الآجل» لموظفي الفروع — الواجهة (sql/credit_limits.sql). الفرض الحقيقي في الخادم؛ هنا تنبيه مبكر وإدارة السقوف.
// Per-employee credit-sale ceiling: early UI check + admin helpers.
// =============================================================
import { supabase } from "./supabase";
import { saveCache, loadCache, cacheKey } from "../../lib/offline/cache";
import type { KV } from "../../lib/offline/storage";

export type LimitRow = { user_id: string | null; max_credit_amount: number };
const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const NOT_DEPLOYED = /my_credit_limit|schema cache|PGRST202|does not exist|Could not find the function/i;
async function limitKey(orgId: number): Promise<string> {
  let uid: string | null = null;
  try { uid = (await supabase.auth?.getSession())?.data?.session?.user?.id ?? null; } catch { uid = null; }
  return cacheKey("credit-limit", orgId, uid);
}
/**
 * السقف الفعّال للمستخدم الحالي (null = لا سقف أو الدالة غير مُنفَّذة بعد).
 * عند فشل الشبكة نستعمل آخر سقف محفوظ لهذا المستخدم (فحص مبكر في وضع عدم الاتصال؛ الفرض الحقيقي في الخادم عند المزامنة).
 */
export async function fetchMyCreditLimit(orgId: number, kv?: KV): Promise<number | null> {
  let key: string | null = null;
  try {
    key = await limitKey(orgId);
    const { data, error } = await supabase.rpc("my_credit_limit", { p_org: orgId });
    if (error) {
      if (NOT_DEPLOYED.test(error.message || "")) return null;
      const c = await loadCache<number | null>(key, kv); return c ? c.data : null;
    }
    const n = data == null ? null : Number(data); const v = n != null && Number.isFinite(n) ? n : null;
    await saveCache<number | null>(key, v, kv); return v;
  } catch {
    if (!key) return null;
    const c = await loadCache<number | null>(key, kv); return c ? c.data : null;
  }
}
export async function fetchCreditLimits(orgId: number): Promise<LimitRow[]> {
  const { data, error } = await supabase.from("gl_user_limits").select("user_id, max_credit_amount").eq("organization_id", orgId);
  if (error) return [];
  return ((data as { user_id: string | null; max_credit_amount: number | string }[]) || []).map((r) => ({ user_id: r.user_id, max_credit_amount: Number(r.max_credit_amount) }));
}
export async function setCreditLimit(orgId: number, userId: string | null, amount: number | null): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("gl_set_credit_limit", { p_org: orgId, p_user: userId, p_amount: amount });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** فحص مبكر: الآجل مقابل السقف. بلا سقف أو آجل صفر ⇒ مسموح. */
export function creditCheck(credit: number, limit: number | null): { ok: true } | { ok: false; credit: number; limit: number; excess: number } {
  const c = r2(credit);
  if (limit == null || c <= 0.005 || c <= r2(limit) + 1e-9) return { ok: true };
  return { ok: false, credit: c, limit: r2(limit), excess: r2(c - limit) };
}
const f2 = (n: number): string => r2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const creditMessage = (c: { credit: number; limit: number; excess: number }, ar: boolean): string =>
  ar ? `تجاوز سقف البيع الآجل المسموح لك: الآجل ${f2(c.credit)} والسقف ${f2(c.limit)} (الزيادة ${f2(c.excess)}). اطلب من المدير إصدار الفاتورة أو رفع السقف.`
     : `Credit-sale ceiling exceeded: credit ${f2(c.credit)} vs limit ${f2(c.limit)} (over by ${f2(c.excess)}). Ask a manager to issue it or raise the limit.`;

/** رسالة خطأ الخادم (إن تجاوز السقف رغم الفحص المبكر) بصيغة مفهومة. */
export function friendlyCreditError(msg: string, ar: boolean): string | null {
  const m = /credit limit exceeded \(credit ([\d.]+), limit ([\d.]+)\)/i.exec(msg || ""); if (!m) return null;
  const credit = Number(m[1]), limit = Number(m[2]); return creditMessage({ credit, limit, excess: r2(credit - limit) }, ar);
}
export function friendlyLimitSetError(msg: string, ar: boolean): string {
  if (/gl_set_credit_limit|schema cache|PGRST202|does not exist|Could not find the function/i.test(msg)) return ar ? "يلزم تنفيذ ترقية قاعدة البيانات الخاصة بسقوف الآجل أولًا." : "The credit-limit database upgrade has not been applied yet.";
  if (/only an administrator/i.test(msg)) return ar ? "تغيير السقوف للمدير أو مالك المنشأة فقط." : "Only an administrator or the organization owner can change limits.";
  if (/invalid amount/i.test(msg)) return ar ? "مبلغ غير صالح." : "Invalid amount.";
  if (/does not belong/i.test(msg)) return ar ? "المستخدم لا يتبع المنشأة." : "The user does not belong to the organization.";
  return msg;
}
/** يحوّل نص الإدخال إلى رقم سقف (فارغ = null = بلا سقف). NaN/سالب ⇒ "invalid". */
export function parseLimitInput(s: string): number | null | "invalid" {
  const t = (s ?? "").trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, ""); if (t === "") return null;
  const n = Number(t); return Number.isFinite(n) && n >= 0 ? r2(n) : "invalid";
}
