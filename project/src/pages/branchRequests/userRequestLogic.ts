// =============================================================
// src/pages/branchRequests/userRequestLogic.ts
// منطق نقي لطلبات إضافة موظف: التحقق، المطابقة، كلمة المرور المؤقتة.
// =============================================================
import { normalizeText } from "../accounting/chart/chartLogic";

export type UserReqStatus = "pending" | "approved" | "rejected" | "cancelled";
export type UserReqPayload = { full_name: string; email: string; phone: string | null; branch_id: number; user_id?: string; pages?: string[]; read_only?: boolean; all_branches?: boolean };
export type UserRequest = {
  id: number; organization_id: number; requested_by: string; status: UserReqStatus; payload: UserReqPayload;
  reject_reason: string | null; decided_at: string | null; result_user_id: string | null; created_at: string;
};
export type UserDraft = { fullName: string; email: string; phone: string; branchId: number | null; password: string; pages: string[]; readOnly: boolean; allBranches: boolean };
export const EMPTY_USER_DRAFT: UserDraft = { fullName: "", email: "", phone: "", branchId: null, password: "", pages: ["dashboard"], readOnly: false, allBranches: false };

/** الصفحات التي يستطيع المالك منحها للموظف (بلا صفحات إدارة المنصة). */
export const ASSIGNABLE_PAGES: { id: string; ar: string; en: string; group: "ops" | "reports" | "settings" }[] = [
  { id: "dashboard", ar: "الرئيسية", en: "Home", group: "ops" },
  { id: "pos", ar: "نقطة البيع", en: "POS", group: "ops" },
  { id: "sales-invoice", ar: "فاتورة مبيعات", en: "Sales invoice", group: "ops" },
  { id: "quotation", ar: "عروض الأسعار", en: "Quotations", group: "ops" },
  { id: "sales-reconciliation", ar: "تسوية المبيعات", en: "Sales reconciliation", group: "ops" },
  { id: "end-customers", ar: "عملاء مراكز الصيانة", en: "Service-center customers", group: "ops" },
  { id: "purchases", ar: "المشتريات", en: "Purchases", group: "ops" },
  { id: "purchase-invoices", ar: "فواتير المشتريات", en: "Purchase invoices", group: "ops" },
  { id: "purchase-returns", ar: "مرتجعات المشتريات", en: "Purchase returns", group: "ops" },
  { id: "supplier-payments", ar: "مدفوعات الموردين", en: "Supplier payments", group: "ops" },
  { id: "inventory", ar: "المخزون", en: "Inventory", group: "ops" },
  { id: "stock-adjustments", ar: "تسويات المخزون", en: "Stock adjustments", group: "ops" },
  { id: "item-movement", ar: "حركة الصنف", en: "Item movement", group: "ops" },
  { id: "orders", ar: "الطلبات", en: "Orders", group: "ops" },
  { id: "search", ar: "المتجر", en: "Marketplace", group: "ops" },
  { id: "fixed-expenses", ar: "المصروفات الثابتة", en: "Fixed expenses", group: "ops" },
  { id: "accounting", ar: "الحسابات", en: "Accounting", group: "reports" },
  { id: "financial-report", ar: "التقرير المالي", en: "Financial report", group: "reports" },
  { id: "reports-center", ar: "مركز التقارير", en: "Reports center", group: "reports" },
  { id: "reports", ar: "التقارير", en: "Reports", group: "reports" },
  { id: "business-analytics", ar: "تحليلات الأعمال", en: "Business analytics", group: "reports" },
  { id: "inventory-analytics", ar: "تحليلات المخزون", en: "Inventory analytics", group: "reports" },
  { id: "alerts", ar: "التنبيهات", en: "Alerts", group: "settings" },
  { id: "shop-settings", ar: "إعدادات الشركة والفروع", en: "Company & branch settings", group: "settings" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9\s-]{8,20}$/;
export type UserFieldErrors = Partial<Record<"fullName" | "email" | "phone" | "branchId" | "password" | "pages", { ar: string; en: string }>>;

/** takenEmails = بريد الطلبات المعلّقة والمستخدمين الظاهرين. */
export function validateUserDraft(d: UserDraft, takenEmails: string[]): UserFieldErrors {
  const e: UserFieldErrors = {};
  if (d.fullName.trim().length < 2) e.fullName = { ar: "الاسم الكامل مطلوب", en: "Full name is required" };
  const em = d.email.trim().toLowerCase();
  if (!EMAIL_RE.test(em)) e.email = { ar: "بريد إلكتروني غير صالح", en: "Invalid email" };
  else if (takenEmails.some((x) => x.trim().toLowerCase() === em)) e.email = { ar: "البريد مستخدم أو عليه طلب معلّق", en: "Email is in use or has a pending request" };
  if (d.phone.trim() && !PHONE_RE.test(d.phone.trim())) e.phone = { ar: "رقم الهاتف غير صالح", en: "Invalid phone number" };
  if (!d.allBranches && d.branchId == null) e.branchId = { ar: "اختر الفرع", en: "Select a branch" };
  const pw = validateTempPassword(d.password); if (pw) e.password = pw;
  if (d.pages.length < 1) e.pages = { ar: "حدّد صفحة واحدة على الأقل", en: "Select at least one page" };
  return e;
}

/** الحمولة لا تحوي كلمة المرور أبدًا؛ user_id يضاف بعد إنشاء الحساب. */
/** homeBranchId: فرع الحساب الأساسي عند «كل الفروع» (الخادم يربط الموظف بكل فروع المنشأة عند الاعتماد). */
export function buildUserPayload(d: UserDraft, userId?: string, homeBranchId?: number | null): UserReqPayload {
  const ok = new Set(ASSIGNABLE_PAGES.map((p) => p.id));
  return { full_name: d.fullName.trim(), email: d.email.trim().toLowerCase(), phone: d.phone.trim() || null, branch_id: (d.allBranches ? (homeBranchId ?? d.branchId) : d.branchId) as number,
    ...(userId ? { user_id: userId } : {}), pages: [...new Set(d.pages)].filter((p) => ok.has(p)), read_only: d.readOnly === true,
    ...(d.allBranches ? { all_branches: true } : {}) };
}

export function validateTempPassword(p: string): { ar: string; en: string } | null {
  return p.length >= 8 ? null : { ar: "كلمة المرور ٨ أحرف على الأقل", en: "Password must be at least 8 characters" };
}

export function matchesUserRequest(r: UserRequest, orgName: string, q: string): boolean {
  const k = normalizeText(q.trim());
  if (!k) return true;
  const hay = normalizeText([orgName, r.payload.full_name, r.payload.email, r.payload.phone ?? ""].join(" "));
  return k.split(/\s+/).every((tok) => hay.includes(tok));
}
