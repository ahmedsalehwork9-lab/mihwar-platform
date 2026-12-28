// =============================================================
// followupLogic.ts — متابعة عروض الأسعار: تصنيف (منتهٍ/ينتهي قريبًا/مرسل بلا رد/مقبول لم يُحوَّل/مسودة قديمة)،
// وبناء تعديلات الحالة. منطق نقيّ بلا React/قاعدة بيانات. لا يحوّل عروضًا إلى فواتير (التحويل من شاشة العروض).
// تواريخ المتابعة تُخزَّن في عمود extra (JSON) فلا حاجة لتغيير قاعدة البيانات.
// =============================================================
import type { GLQuotation } from "../../../lib/accountingDb";
import { smartMatch } from "../../../lib/smartSearch";
import { effStatus, quoteNo } from "../quotationLogic";

export type Bucket = "expired" | "accepted_open" | "expiring" | "no_reply" | "draft_stale";
export const BUCKET_ORDER: Bucket[] = ["expired", "accepted_open", "expiring", "no_reply", "draft_stale"];
export type FollowExtra = { sent_at?: string; accepted_at?: string; closed_at?: string; closed_reason?: string; follow_note?: string; last_followup?: string; [k: string]: unknown };
export type Opts = { noReplyDays: number; soonDays: number; draftDays: number };
export const DEFAULT_OPTS: Opts = { noReplyDays: 3, soonDays: 3, draftDays: 2 };

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
export const extraOf = (q: Pick<GLQuotation, "extra">): FollowExtra => ((q.extra ?? {}) as FollowExtra);
const day = (s: string): number => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);
/** فرق الأيام (b - a) بالتواريخ yyyy-mm-dd. */
export const daysBetween = (a: string, b: string): number => { const x = day(a), y = day(b); return Number.isFinite(x) && Number.isFinite(y) ? Math.round((y - x) / 86400000) : 0; };
export const addDays = (s: string, n: number): string => new Date(day(s) + n * 86400000).toISOString().slice(0, 10);

export type FollowRow = { q: GLQuotation; key: string; label: string; customer: string; phone: string; bucket: Bucket; total: number; sinceDays: number; toExpiry: number | null; note: string };

export function bucketOf(q: GLQuotation, today: string, o: Opts = DEFAULT_OPTS): Bucket | null {
  if (q.invoice_id || q.status === "converted" || q.status === "rejected") return null;
  const st = effStatus(q, today);
  if (st === "converted" || st === "rejected") return null;
  if (st === "expired") return "expired";
  if (st === "accepted") return "accepted_open";
  const toExp = q.valid_until ? daysBetween(today, q.valid_until) : null;
  if (toExp != null && toExp >= 0 && toExp <= o.soonDays) return "expiring";
  const x = extraOf(q);
  if (st === "sent") return daysBetween(x.sent_at ?? q.date, today) >= o.noReplyDays ? "no_reply" : null;
  if (st === "draft") return daysBetween(q.date, today) >= o.draftDays ? "draft_stale" : null;
  return null;
}

export function buildRows(rows: GLQuotation[], partyName: (q: GLQuotation) => string, phoneOf: (q: GLQuotation) => string, today: string, o: Opts = DEFAULT_OPTS): FollowRow[] {
  const out: FollowRow[] = [];
  for (const q of rows) {
    const b = bucketOf(q, today, o); if (!b) continue;
    const x = extraOf(q);
    out.push({ q, key: `q-${q.id}`, label: quoteNo(q), customer: partyName(q), phone: phoneOf(q), bucket: b, total: r2(q.total), sinceDays: Math.max(0, daysBetween(x.sent_at ?? q.date, today)), toExpiry: q.valid_until ? daysBetween(today, q.valid_until) : null, note: String(x.follow_note ?? "") });
  }
  return out.sort((a, b) => BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket) || b.total - a.total || a.q.id - b.q.id);
}

export function matchFollow(r: FollowRow, q: string): boolean { return smartMatch(q, r.label, r.customer, r.phone, r.note, r.q.date, r.q.notes ?? ""); }
export function countByBucket(rows: FollowRow[]): Record<Bucket, { count: number; total: number }> {
  const m = Object.fromEntries(BUCKET_ORDER.map((b) => [b, { count: 0, total: 0 }])) as Record<Bucket, { count: number; total: number }>;
  for (const r of rows) { m[r.bucket].count += 1; m[r.bucket].total = r2(m[r.bucket].total + r.total); }
  return m;
}

export type Action = "sent" | "accepted" | "rejected" | "extend" | "note";
export type Patch = { status?: GLQuotation["status"]; valid_until?: string; extra: FollowExtra; expect: GLQuotation["status"] };
export type PatchResult = { ok: true; patch: Patch } | { ok: false; error: "converted" | "not_allowed" | "reason_required" | "days_invalid" };

/** يبني التعديل المطلوب أو يرفضه. expect = الحالة المخزّنة المتوقعة (حارس تزامن عند الكتابة). */
export function buildPatch(q: GLQuotation, action: Action, today: string, arg?: { reason?: string; days?: number; note?: string }): PatchResult {
  if (q.invoice_id || q.status === "converted") return { ok: false, error: "converted" };
  const x = { ...extraOf(q) }; const expect = q.status;
  switch (action) {
    case "sent":
      if (q.status !== "draft") return { ok: false, error: "not_allowed" };
      return { ok: true, patch: { status: "sent", extra: { ...x, sent_at: today, last_followup: today }, expect } };
    case "accepted":
      if (q.status !== "draft" && q.status !== "sent") return { ok: false, error: "not_allowed" };
      return { ok: true, patch: { status: "accepted", extra: { ...x, accepted_at: today, last_followup: today }, expect } };
    case "rejected": {
      if (q.status === "rejected") return { ok: false, error: "not_allowed" };
      const reason = (arg?.reason ?? "").trim(); if (!reason) return { ok: false, error: "reason_required" };
      return { ok: true, patch: { status: "rejected", extra: { ...x, closed_at: today, closed_reason: reason, last_followup: today }, expect } };
    }
    case "extend": {
      const n = Math.floor(Number(arg?.days)); if (!Number.isFinite(n) || n < 1 || n > 365) return { ok: false, error: "days_invalid" };
      if (q.status === "rejected") return { ok: false, error: "not_allowed" };
      const base = q.valid_until && q.valid_until > today ? q.valid_until : today;
      return { ok: true, patch: { valid_until: addDays(base, n), extra: { ...x, last_followup: today }, expect } };
    }
    case "note": {
      const note = (arg?.note ?? "").trim().slice(0, 500);
      return { ok: true, patch: { extra: { ...x, follow_note: note, last_followup: today }, expect } };
    }
  }
}

/** الإجراءات المتاحة لعرض حسب حالته المخزّنة. */
export function allowedActions(q: GLQuotation): Action[] {
  if (q.invoice_id || q.status === "converted" || q.status === "rejected") return [];
  const a: Action[] = ["note", "extend"];
  if (q.status === "draft") a.unshift("sent");
  if (q.status === "draft" || q.status === "sent") a.push("accepted");
  a.push("rejected");
  return a;
}
