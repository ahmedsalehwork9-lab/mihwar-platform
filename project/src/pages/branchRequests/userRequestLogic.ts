// =============================================================
// src/pages/branchRequests/userRequestLogic.ts
// منطق نقي لطلبات إضافة موظف: التحقق، المطابقة، كلمة المرور المؤقتة.
// =============================================================
import { normalizeText } from "../accounting/chart/chartLogic";

export type UserReqStatus = "pending" | "approved" | "rejected" | "cancelled";
export type UserReqPayload = { full_name: string; email: string; phone: string | null; branch_id: number };
export type UserRequest = {
  id: number; organization_id: number; requested_by: string; status: UserReqStatus; payload: UserReqPayload;
  reject_reason: string | null; decided_at: string | null; result_user_id: string | null; created_at: string;
};
export type UserDraft = { fullName: string; email: string; phone: string; branchId: number | null };
export const EMPTY_USER_DRAFT: UserDraft = { fullName: "", email: "", phone: "", branchId: null };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9\s-]{8,20}$/;
export type UserFieldErrors = Partial<Record<"fullName" | "email" | "phone" | "branchId", { ar: string; en: string }>>;

/** takenEmails = بريد الطلبات المعلّقة والمستخدمين الظاهرين. */
export function validateUserDraft(d: UserDraft, takenEmails: string[]): UserFieldErrors {
  const e: UserFieldErrors = {};
  if (d.fullName.trim().length < 2) e.fullName = { ar: "الاسم الكامل مطلوب", en: "Full name is required" };
  const em = d.email.trim().toLowerCase();
  if (!EMAIL_RE.test(em)) e.email = { ar: "بريد إلكتروني غير صالح", en: "Invalid email" };
  else if (takenEmails.some((x) => x.trim().toLowerCase() === em)) e.email = { ar: "البريد مستخدم أو عليه طلب معلّق", en: "Email is in use or has a pending request" };
  if (d.phone.trim() && !PHONE_RE.test(d.phone.trim())) e.phone = { ar: "رقم الهاتف غير صالح", en: "Invalid phone number" };
  if (d.branchId == null) e.branchId = { ar: "اختر الفرع", en: "Select a branch" };
  return e;
}

export function buildUserPayload(d: UserDraft): UserReqPayload {
  return { full_name: d.fullName.trim(), email: d.email.trim().toLowerCase(), phone: d.phone.trim() || null, branch_id: d.branchId as number };
}

export function validateTempPassword(p: string): { ar: string; en: string } | null {
  return p.length >= 8 ? null : { ar: "كلمة المرور ٨ أحرف على الأقل", en: "Password must be at least 8 characters" };
}

/** كلمة مرور مؤقتة عشوائية بلا حروف ملتبسة (0/O/1/l/I). */
export function generateTempPassword(rand: (n: number) => number = (n) => Math.floor(Math.random() * n)): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  return Array.from({ length: 10 }, () => chars[rand(chars.length)]).join("") + "#7";
}

export function matchesUserRequest(r: UserRequest, orgName: string, q: string): boolean {
  const k = normalizeText(q.trim());
  if (!k) return true;
  const hay = normalizeText([orgName, r.payload.full_name, r.payload.email, r.payload.phone ?? ""].join(" "));
  return k.split(/\s+/).every((tok) => hay.includes(tok));
}
