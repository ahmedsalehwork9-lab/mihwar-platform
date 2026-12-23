// =============================================================
// src/pages/accounting/audit/auditLogic.ts
// سجل التدقيق: تسميات الإجراءات، ملخص سطر السجل، ومقارنة قبل/بعد للتعديل — منطق نقي.
// شكل البيانات: create/update → { header, lines[] }؛ update.before → { header: صف القيد كاملًا, lines: صفوف الأسطر }؛
// reverse → { reversal_entry }؛ period_* → { lock_through }.
// =============================================================
export type AuditRow = { id: number; entry_id: number | null; action: string; actor: string | null; at: string; before_data: unknown; after_data: unknown; reason: string | null };
export type EntryInfo = { id: number; entry_no: number; entry_year: number | null; date: string; description: string | null; status: string };

export const ACTION_LABEL: Record<string, [string, string]> = {
  create: ["Created", "إنشاء"], update: ["Edited", "تعديل"], request_approval: ["Sent for approval", "إرسال للاعتماد"], approve: ["Approved", "اعتماد"], post: ["Posted", "ترحيل"],
  reverse: ["Reversed", "عكس"], delete_draft: ["Draft deleted", "حذف مسودة"], return_to_draft: ["Returned to draft", "إعادة لمسودة"], period_close: ["Period closed", "إقفال فترة"], period_reopen: ["Period reopened", "إعادة فتح فترة"], vat_manual_save: ["VAT return boxes saved", "حفظ خانات الإقرار الضريبي"],
  reorder_create: ["Reorder request sent", "إرسال طلب إعادة طلب"], reorder_approve: ["Reorder request approved", "اعتماد طلب إعادة طلب"], reorder_reject: ["Reorder request rejected", "رفض طلب إعادة طلب"], reorder_cancel: ["Reorder request cancelled", "إلغاء طلب إعادة طلب"],
};
export const actionLabel = (a: string, ar: boolean): string => { const l = ACTION_LABEL[a]; return l ? (ar ? l[1] : l[0]) : a; };
export type Tone = "good" | "warn" | "bad" | "info";
export const actionTone = (a: string): Tone => (a === "reverse" || a === "delete_draft" || a === "period_reopen" || a === "reorder_reject" ? "bad" : a === "update" || a === "return_to_draft" ? "warn" : a === "post" || a === "approve" || a === "reorder_approve" || a === "period_close" ? "good" : "info");

export const jvRef = (e: Pick<EntryInfo, "entry_no" | "entry_year"> | undefined): string => (e ? `JV-${e.entry_year ?? ""}-${String(e.entry_no).padStart(4, "0")}` : "");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number => Number(v) || 0;
const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export type LineSnap = { account_id: number; debit: number; credit: number; branch_id: number | null; party_id: number | null; note: string | null };
const snapLine = (l: unknown): LineSnap | null => isObj(l) ? { account_id: num(l.account_id), debit: r2(num(l.debit)), credit: r2(num(l.credit)), branch_id: l.branch_id == null || l.branch_id === "" ? null : num(l.branch_id), party_id: l.party_id == null || l.party_id === "" ? null : num(l.party_id), note: l.note == null || l.note === "" ? null : String(l.note) } : null;
export const linesOf = (d: unknown): LineSnap[] => (isObj(d) && Array.isArray(d.lines) ? (d.lines.map(snapLine).filter(Boolean) as LineSnap[]) : []);
export const headerOf = (d: unknown): Record<string, unknown> => (isObj(d) && isObj(d.header) ? d.header : {});
export const totalDebit = (d: unknown): number => r2(linesOf(d).reduce((s, l) => s + l.debit, 0));

const lineKey = (l: LineSnap): string => `${l.account_id}|${l.debit}|${l.credit}|${l.branch_id ?? ""}|${l.party_id ?? ""}|${l.note ?? ""}`;
export const HEADER_FIELDS = ["date", "description", "branch_id", "entry_type", "notes", "external_ref", "currency_code", "fx_rate", "project", "cost_center"] as const;
export type HeaderChange = { field: string; before: string; after: string };
export type UpdateDiff = { header: HeaderChange[]; removed: LineSnap[]; added: LineSnap[]; debitBefore: number; debitAfter: number };
const norm = (v: unknown): string => (v == null || v === "" ? "" : String(v));

/** مقارنة تعديل مسودة: حقول الرأس المتغيّرة والأسطر المحذوفة/المضافة (مقارنة كمجموعات متعددة). */
export function diffUpdate(before: unknown, after: unknown): UpdateDiff {
  const hb = headerOf(before), ha = headerOf(after); const header: HeaderChange[] = [];
  for (const f of HEADER_FIELDS) { const b = norm(hb[f]), a = norm(ha[f]); if (b !== a && !(f === "fx_rate" && Number(b) === Number(a))) header.push({ field: f, before: b, after: a }); }
  const bl = linesOf(before), al = linesOf(after); const pool = new Map<string, number>();
  for (const l of al) pool.set(lineKey(l), (pool.get(lineKey(l)) || 0) + 1);
  const removed: LineSnap[] = [];
  for (const l of bl) { const k = lineKey(l); const c = pool.get(k) || 0; if (c > 0) pool.set(k, c - 1); else removed.push(l); }
  const poolB = new Map<string, number>(); for (const l of bl) poolB.set(lineKey(l), (poolB.get(lineKey(l)) || 0) + 1);
  const added: LineSnap[] = [];
  for (const l of al) { const k = lineKey(l); const c = poolB.get(k) || 0; if (c > 0) poolB.set(k, c - 1); else added.push(l); }
  return { header, removed, added, debitBefore: totalDebit(before), debitAfter: totalDebit(after) };
}

export const reversalIdOf = (r: AuditRow): number | null => (r.action === "reverse" && isObj(r.after_data) && r.after_data.reversal_entry != null ? num(r.after_data.reversal_entry) : null);
export const lockOf = (r: AuditRow): { before: string | null; after: string | null } | null => (r.action.startsWith("period_") ? { before: isObj(r.before_data) ? (r.before_data.lock_through as string | null) ?? null : null, after: isObj(r.after_data) ? (r.after_data.lock_through as string | null) ?? null : null } : null);

/** نص ملخص قصير يظهر في الجدول. */
export function summaryOf(r: AuditRow, ar: boolean, refOf: (id: number | null) => string): string {
  const L = lockOf(r); if (L) return `${L.before ?? "—"} → ${L.after ?? "—"}`;
  const rev = reversalIdOf(r); if (rev != null) return ar ? `القيد العكسي ${refOf(rev) || `#${rev}`}` : `Reversal ${refOf(rev) || `#${rev}`}`;
  if (r.action === "update") { const d = diffUpdate(r.before_data, r.after_data); const parts: string[] = []; if (d.header.length) parts.push(ar ? `رأس: ${d.header.map((h) => h.field).join("، ")}` : `header: ${d.header.map((h) => h.field).join(", ")}`); if (d.removed.length || d.added.length) parts.push(ar ? `أسطر −${d.removed.length} +${d.added.length}` : `lines −${d.removed.length} +${d.added.length}`); if (d.debitBefore !== d.debitAfter) parts.push(`${d.debitBefore} → ${d.debitAfter}`); return parts.join(" · "); }
  if (r.action === "create") { const n = linesOf(r.after_data).length; return n ? (ar ? `${n} أسطر · ${totalDebit(r.after_data)}` : `${n} lines · ${totalDebit(r.after_data)}`) : ""; }
  return "";
}

/** مبلغ القيد (مجموع المدين) إن وُجد في السجل. */
export const amountOf = (r: AuditRow): number | null => { const a = linesOf(r.after_data); if (a.length) return totalDebit(r.after_data); const b = linesOf(r.before_data); return b.length ? totalDebit(r.before_data) : null; };

/** أول/آخر تاريخ بتوقيت الرياض بصيغة ISO للاستعلام. */
export const dayStartRiyadh = (d: string): string => `${d}T00:00:00+03:00`;
export const dayEndRiyadh = (d: string): string => `${d}T23:59:59.999+03:00`;
export const fmtRiyadh = (iso: string): string => { try { const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso)); const g = (t: string) => f.find((p) => p.type === t)?.value ?? ""; return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}`; } catch { return iso; } };
