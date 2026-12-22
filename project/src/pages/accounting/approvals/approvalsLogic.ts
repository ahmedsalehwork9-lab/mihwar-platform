// =============================================================
// src/pages/accounting/approvals/approvalsLogic.ts
// سياسة الاعتماد (نقية): هل يلزم الاعتماد؟ هل يلزم مرفق؟ من يستطيع الاعتماد؟ ترتيب صندوق الاعتمادات.
// المرجع الملزم هو الخادم (gl_journal_post / gl_journal_approve)؛ هذا المنطق يعكسه ليُظهر الأزرار الصحيحة فقط.
// =============================================================
export type ApprovalPolicy = { require_approval?: boolean | null; approval_over?: number | string | null; attachment_required_over?: number | string | null };
const cents = (v: unknown): number | null => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) : null; };

/** هل يلزم اعتماد قبل ترحيل قيد بهذا المجموع؟ القيد العكسي معفى. */
export function approvalNeeded(p: ApprovalPolicy | null | undefined, totalCents: number, isReversal: boolean): boolean {
  if (!p || !p.require_approval || isReversal) return false;
  const lim = cents(p.approval_over); return lim == null || totalCents >= lim;
}
/** هل يلزم مرفق عند الاعتماد/الحفظ المباشر؟ */
export function attachmentNeeded(p: ApprovalPolicy | null | undefined, totalCents: number, isReversal: boolean): boolean {
  if (!p || isReversal) return false;
  const lim = cents(p.attachment_required_over); return lim != null && totalCents >= lim;
}

export type PendingEntry = { id: number; entry_no: number; entry_year: number; date: string; description: string | null; created_by: string | null; created_at: string | null; approval_state: string; totalCents: number; attachments: number; reversed_of?: number | null };
export type Blocker = "own" | "no_perm" | "attachment" | "";
/** سبب منع هذا المستخدم من اعتماد القيد (يطابق شروط الخادم)؛ "" = مسموح. */
export function approveBlocker(e: PendingEntry, o: { userId: string | null; isAdmin: boolean; canApprove: boolean; policy: ApprovalPolicy | null }): Blocker {
  if (!o.isAdmin && !o.canApprove) return "no_perm";
  if (e.created_by && e.created_by === o.userId && !o.isAdmin) return "own";
  if (attachmentNeeded(o.policy, e.totalCents, !!e.reversed_of) && e.attachments === 0) return "attachment";
  return "";
}
export const ageDays = (iso: string | null, now: Date): number => { if (!iso) return 0; const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.floor((now.getTime() - t) / 86400000)) : 0; };
/** الأقدم أولًا؛ المنتظرة قبل المعتمدة غير المرحّلة. */
export function sortInbox(rows: PendingEntry[]): PendingEntry[] {
  const rank = (e: PendingEntry) => (e.approval_state === "pending" ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || (a.created_at || "").localeCompare(b.created_at || "") || a.id - b.id);
}
export type InboxKpis = { pending: number; approved: number; pendingCents: number; oldestDays: number };
export function inboxKpis(rows: PendingEntry[], now: Date): InboxKpis {
  let pending = 0, approved = 0, pendingCents = 0, oldestDays = 0;
  for (const e of rows) { if (e.approval_state === "pending") { pending++; pendingCents += e.totalCents; oldestDays = Math.max(oldestDays, ageDays(e.created_at, now)); } else approved++; }
  return { pending, approved, pendingCents, oldestDays };
}
export const blockerText = (b: Blocker, ar: boolean): string => b === "own" ? (ar ? "لا يمكنك اعتماد قيد أنشأته" : "You cannot approve your own entry") : b === "no_perm" ? (ar ? "ليست لديك صلاحية الاعتماد" : "You do not have approval permission") : b === "attachment" ? (ar ? "يلزم إرفاق مستند قبل الاعتماد" : "Attach a document before approval") : "";
