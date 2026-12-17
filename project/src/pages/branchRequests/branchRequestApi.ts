// =============================================================
// src/pages/branchRequests/branchRequestApi.ts
// استدعاءات الخادم لطلبات الفروع. كل الكتابة عبر دوال RPC (لا كتابة مباشرة في الجداول).
// =============================================================
import { supabase } from "../lib/supabase";
import type { BranchReqPayload, BranchRequest, Usage } from "./branchRequestLogic";

export type ApiRes<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
const err = (e: { message?: string } | null | undefined, fb: string): { ok: false; error: string } => ({ ok: false, error: e?.message || fb });

export async function fetchUsage(orgId: number): Promise<ApiRes<Usage>> {
  const { data, error } = await supabase.rpc("org_branch_usage", { p_org: orgId });
  if (error || !data) return err(error, "usage failed");
  const d = data as { used: number; pending: number; max: number };
  return { ok: true, data: { used: Number(d.used), pending: Number(d.pending), max: Number(d.max) } };
}

export async function listRequests(orgId: number | null): Promise<ApiRes<BranchRequest[]>> {
  let q = supabase.from("branch_requests").select("id, organization_id, requested_by, status, payload, reject_reason, error, decided_at, result_shop_id, created_at").order("created_at", { ascending: false }).limit(300);
  if (orgId != null) q = q.eq("organization_id", orgId);
  const { data, error } = await q;
  if (error) return err(error, "load failed");
  return { ok: true, data: ((data as unknown) as BranchRequest[]) || [] };
}

type RpcOut = { ok?: boolean; error?: string; status?: string; id?: number; shop_id?: number };
async function rpc(name: string, args: Record<string, unknown>): Promise<ApiRes<RpcOut>> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) return err(error, "request failed");
  const d = (data ?? {}) as RpcOut;
  if (d.ok === false) return { ok: false, error: d.error || "failed" };
  return { ok: true, data: d };
}

export const submitRequest = (orgId: number, payload: BranchReqPayload) => rpc("submit_branch_request", { p_org: orgId, p_payload: payload });
export const approveRequest = (id: number) => rpc("approve_branch_request", { p_id: id });
export const rejectRequest = (id: number, reason: string) => rpc("reject_branch_request", { p_id: id, p_reason: reason });
export const cancelRequest = (id: number) => rpc("cancel_branch_request", { p_id: id });

export type OrgUser = { id: string; full_name: string | null; email: string | null; role: string | null };

/** مستخدمو المنشأة (قراءة فقط). قد يرى غير المدير جزءًا فقط بحسب RLS على profiles. */
export async function fetchOrgUsers(shopIds: number[]): Promise<OrgUser[]> {
  if (!shopIds.length) return [];
  const rows = new Map<string, OrgUser>();
  const p1 = await supabase.from("profiles").select("id, full_name, email, role").in("store_id", shopIds);
  for (const r of ((p1.data as unknown) as OrgUser[]) || []) rows.set(r.id, r);
  const ub = await supabase.from("user_branches").select("user_id").in("branch_id", shopIds);
  const missing = [...new Set(((ub.data as { user_id: string }[] | null) || []).map((r) => r.user_id))].filter((i) => !rows.has(i));
  if (missing.length) {
    const p2 = await supabase.from("profiles").select("id, full_name, email, role").in("id", missing);
    for (const r of ((p2.data as unknown) as OrgUser[]) || []) rows.set(r.id, r);
  }
  return [...rows.values()];
}

export async function fetchOrgNames(ids: number[]): Promise<Record<number, string>> {
  if (!ids.length) return {};
  const { data } = await supabase.from("organizations").select("id, name").in("id", ids);
  const out: Record<number, string> = {};
  for (const r of ((data as { id: number; name: string }[] | null) || [])) out[Number(r.id)] = r.name;
  return out;
}

export async function fetchOrgBranches(orgId: number): Promise<{ id: number; shop_name: string }[]> {
  const { data } = await supabase.from("shops").select("id, shop_name").eq("organization_id", orgId).eq("shop_type", "branch").order("id");
  return ((data as unknown) as { id: number; shop_name: string }[]) || [];
}

/* ───────── طلبات إضافة موظف ───────── */
import { buildUserPayload, type UserDraft, type UserRequest } from "./userRequestLogic";

export async function listUserRequests(orgId: number | null): Promise<ApiRes<UserRequest[]>> {
  let q = supabase.from("user_requests").select("id, organization_id, requested_by, status, payload, reject_reason, decided_at, result_user_id, created_at").order("created_at", { ascending: false }).limit(300);
  if (orgId != null) q = q.eq("organization_id", orgId);
  const { data, error } = await q;
  if (error) return err(error, "load failed");
  return { ok: true, data: ((data as unknown) as UserRequest[]) || [] };
}
/** المالك: ينشئ حساب الدخول بكلمة مروره (عميل مؤقت بلا Service Role) ثم يرسل الطلب. الحساب يبقى محظورًا حتى اعتماد صاحب المنصة. */
export async function submitUserRequestWithAccount(orgId: number, draft: UserDraft, homeBranchId?: number | null): Promise<ApiRes<{ id: number }>> {
  const { createClient } = await import("@supabase/supabase-js");
  const tmp = createClient(import.meta.env.VITE_SUPABASE_URL as string, import.meta.env.VITE_SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = draft.email.trim().toLowerCase();
  const { data, error } = await tmp.auth.signUp({ email, password: draft.password });
  if (error) return err(error, "signup failed");
  const uid = data.user?.id;
  try { await tmp.auth.signOut(); } catch { /* ignore */ }
  if (!uid) return { ok: false, error: "تعذّر إنشاء الحساب" };
  // بريد مسجّل مسبقًا: Supabase يرجع مستخدمًا بلا identities بدل خطأ
  if (Array.isArray(data.user?.identities) && data.user.identities.length === 0) return { ok: false, error: "هذا البريد مسجّل مسبقًا" };
  const r = await rpc("submit_user_request", { p_org: orgId, p_payload: buildUserPayload(draft, uid, homeBranchId) });
  if (!r.ok) return r;
  return { ok: true, data: { id: Number(r.data.id) } };
}
export const rejectUserRequest = (id: number, reason: string) => rpc("reject_user_request", { p_id: id, p_reason: reason });
export const cancelUserRequest = (id: number) => rpc("cancel_user_request", { p_id: id });

/** صاحب المنصة: يعتمد فيُفعَّل الحساب ويُربط بالفرع وتُطبَّق صفحات المالك (كل ذلك على الخادم). */
export const approveUserRequest = (id: number) => rpc("approve_user_request", { p_id: id });

/* ───────── موظفو المنشأة وصلاحياتهم (للمالك؛ دوال خادم منضبطة) ───────── */
import { parseEmployees, saveArgs, type Employee, type EmployeeDraft } from "./employeeLogic";
const fnMissing = (e: { code?: string; message?: string }): boolean => e.code === "PGRST202" || e.code === "42883" || /could not find the function|does not exist/i.test(e.message || "");
export const EMPLOYEES_UNSUPPORTED = "employees-unsupported";

export async function listEmployees(orgId: number): Promise<ApiRes<Employee[]>> {
  const { data, error } = await supabase.rpc("owner_list_employees", { p_org: orgId });
  if (error) return fnMissing(error) ? { ok: false, error: EMPLOYEES_UNSUPPORTED } : err(error, "load failed");
  return { ok: true, data: parseEmployees(data) };
}
export async function saveEmployeeAccess(orgId: number, userId: string, draft: EmployeeDraft, orgBranchIds: number[], orig?: Employee): Promise<ApiRes<null>> {
  const { error } = await supabase.rpc("owner_set_employee_access", saveArgs(orgId, userId, draft, orgBranchIds, orig));
  if (error) return fnMissing(error) ? { ok: false, error: EMPLOYEES_UNSUPPORTED } : err(error, "save failed");
  return { ok: true, data: null };
}

/** إعادة تعيين كلمة مرور موظف (دالة خادم منضبطة؛ الكلمة لا تُخزَّن ولا تُسجَّل). */
export async function resetEmployeePassword(orgId: number, userId: string, password: string): Promise<ApiRes<null>> {
  const { error } = await supabase.rpc("owner_reset_employee_password", { p_org: orgId, p_user: userId, p_password: password });
  if (error) return fnMissing(error) ? { ok: false, error: EMPLOYEES_UNSUPPORTED } : err(error, "reset failed");
  return { ok: true, data: null };
}
