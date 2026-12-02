// =============================================================
// src/pages/branchRequests/branchRequestLogic.ts
// منطق نقي لطلبات إضافة الفروع (قابل للاختبار): التحقق، الحد، الحمولة، الحالات.
// =============================================================
import { normalizeText } from "../accounting/chart/chartLogic";

export type BranchReqStatus = "pending" | "approved" | "rejected" | "cancelled" | "failed";

export type BranchReqPayload = {
  name: string;
  city?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  address?: string | null;
  copy_from_branch_id?: number | null;
  copy: { map: boolean; print: boolean; margin: boolean };
  warehouse: { create: boolean; name?: string | null };
  user_ids: string[];
};

export type BranchRequest = {
  id: number;
  organization_id: number;
  requested_by: string;
  status: BranchReqStatus;
  payload: BranchReqPayload;
  reject_reason: string | null;
  error: string | null;
  decided_at: string | null;
  result_shop_id: number | null;
  created_at: string;
};

export type Usage = { used: number; pending: number; max: number };

export type Draft = {
  name: string; city: string; phone: string; whatsapp: string; address: string;
  copyFrom: number | null; copyMap: boolean; copyPrint: boolean; copyMargin: boolean;
  createWh: boolean; whName: string; userIds: string[];
};

export const EMPTY_DRAFT: Draft = {
  name: "", city: "", phone: "", whatsapp: "", address: "",
  copyFrom: null, copyMap: true, copyPrint: true, copyMargin: true,
  createWh: true, whName: "", userIds: [],
};

const PHONE_RE = /^\+?[0-9\s-]{8,20}$/;

export type FieldErrors = Partial<Record<"name" | "phone" | "whatsapp" | "whName", { ar: string; en: string }>>;

/** التحقق من الخطوة الأولى + المخزن. existing = أسماء الفروع القائمة والطلبات المعلّقة. */
export function validateDraft(d: Draft, existingNames: string[]): FieldErrors {
  const e: FieldErrors = {};
  const nm = d.name.trim();
  if (nm.length < 2) e.name = { ar: "اسم الفرع مطلوب (حرفان على الأقل)", en: "Branch name is required (2+ characters)" };
  else if (nm.length > 120) e.name = { ar: "الاسم أطول من ١٢٠ حرفًا", en: "Name is longer than 120 characters" };
  else if (existingNames.some((x) => normalizeText(x) === normalizeText(nm))) e.name = { ar: "يوجد فرع أو طلب معلّق بنفس الاسم", en: "A branch or pending request already uses this name" };
  if (d.phone.trim() && !PHONE_RE.test(d.phone.trim())) e.phone = { ar: "رقم الهاتف غير صالح", en: "Invalid phone number" };
  if (d.whatsapp.trim() && !PHONE_RE.test(d.whatsapp.trim())) e.whatsapp = { ar: "رقم واتساب غير صالح", en: "Invalid WhatsApp number" };
  if (d.createWh && d.whName.trim().length > 120) e.whName = { ar: "اسم المخزن طويل", en: "Warehouse name too long" };
  return e;
}

export function limitState(u: Usage): { remaining: number; blocked: boolean; pctUsed: number; pctWithRequest: number } {
  const remaining = u.max - u.used - u.pending;
  const pct = (n: number) => Math.max(0, Math.min(100, u.max > 0 ? Math.round((n / u.max) * 100) : 100));
  return { remaining, blocked: remaining < 1, pctUsed: pct(u.used), pctWithRequest: pct(u.used + u.pending + 1) };
}

const nz = (s: string): string | null => (s.trim() ? s.trim() : null);

export function buildPayload(d: Draft): BranchReqPayload {
  const hasSrc = d.copyFrom != null;
  return {
    name: d.name.trim(), city: nz(d.city), phone: nz(d.phone), whatsapp: nz(d.whatsapp), address: nz(d.address),
    copy_from_branch_id: hasSrc ? d.copyFrom : null,
    copy: { map: hasSrc && d.copyMap, print: hasSrc && d.copyPrint, margin: hasSrc && d.copyMargin },
    warehouse: { create: d.createWh, name: d.createWh ? nz(d.whName) ?? `مخزن ${d.name.trim()}` : null },
    user_ids: [...new Set(d.userIds)],
  };
}

export const STATUS_META: Record<BranchReqStatus, { ar: string; en: string; glyph: string; cls: string }> = {
  pending: { ar: "بانتظار الاعتماد", en: "Pending approval", glyph: "◷", cls: "bg-amber-500/15 text-amber-300 border-amber-500/40" },
  approved: { ar: "معتمد", en: "Approved", glyph: "✓", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40" },
  rejected: { ar: "مرفوض", en: "Rejected", glyph: "✕", cls: "bg-red-500/15 text-red-300 border-red-500/40" },
  cancelled: { ar: "مسحوب", en: "Withdrawn", glyph: "—", cls: "bg-slate-500/15 text-slate-300 border-slate-500/40" },
  failed: { ar: "فشل التنفيذ", en: "Failed", glyph: "!", cls: "bg-red-500/15 text-red-300 border-red-500/40" },
};

export function summarizePayload(p: BranchReqPayload, srcName: string | null, userCount: number, en: boolean): string[] {
  const out: string[] = [];
  out.push(en ? `Branch “${p.name}”${p.city ? ` — ${p.city}` : ""}` : `فرع «${p.name}»${p.city ? ` — ${p.city}` : ""}`);
  const copied = [p.copy.map && (en ? "accounting link" : "الربط المحاسبي"), p.copy.print && (en ? "print settings" : "إعدادات الطباعة"), p.copy.margin && (en ? "default margin" : "الهامش")].filter(Boolean);
  if (p.copy_from_branch_id && copied.length) out.push(en ? `Copy ${copied.join(", ")} from “${srcName ?? p.copy_from_branch_id}”` : `نسخ ${copied.join("، ")} من «${srcName ?? p.copy_from_branch_id}»`);
  if (p.warehouse.create) out.push(en ? `Default warehouse “${p.warehouse.name}”` : `مخزن افتراضي «${p.warehouse.name}»`);
  if (userCount) out.push(en ? `Link ${userCount} user(s)` : `ربط ${userCount} مستخدم`);
  return out;
}

/** بحث ذكي في الطلبات الواردة: يطابق اسم المنشأة/الفرع/المدينة بعد توحيد الحروف العربية. */
export function matchesRequest(r: BranchRequest, orgName: string, q: string): boolean {
  const k = normalizeText(q.trim());
  if (!k) return true;
  const hay = normalizeText([orgName, r.payload.name, r.payload.city ?? "", r.payload.address ?? ""].join(" "));
  return k.split(/\s+/).every((tok) => hay.includes(tok));
}
