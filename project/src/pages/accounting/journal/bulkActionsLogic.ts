// =============================================================
// src/pages/accounting/journal/bulkActionsLogic.ts
// إجراءات القيود بالجملة (ترحيل / اعتماد / إرسال للاعتماد): تحديد الأهلية بنفس قواعد الصف المنفرد، وتنفيذ تسلسلي
// مع تجميع الأخطاء. لا يُغيّر أي قيد مُرحّل؛ الترحيل نفسه يتم في الخادم بنفس دالة الترحيل الفردي.
// =============================================================
import { stateOf, type JEntry } from "./reviewLogic";

export type BulkAction = "post" | "approve" | "request" | "draft";

/** هل يصلح القيد لهذا الإجراء؟ (نفس شروط أزرار الصف والدرج) */
export type NeedApproval = boolean | ((e: JEntry) => boolean);
export function canBulk(e: JEntry, action: BulkAction, need: NeedApproval): boolean {
  const st = stateOf(e); const needApproval = typeof need === "function" ? need(e) : need;
  if (action === "post") return needApproval ? st === "approved" : st === "draft" || st === "approved";
  if (action === "approve") return st === "pending" && (typeof need === "function" || needApproval);
  if (action === "draft") return st === "pending" || st === "approved";   // غير المُرحّل فقط؛ المُرحّل يُصحَّح بقيد عكسي
  return needApproval && st === "draft";
}

export type BulkPlan = { eligible: number[]; skipped: number[] };
export function planBulk(entries: JEntry[], selected: ReadonlySet<number>, action: BulkAction, needApproval: NeedApproval): BulkPlan {
  const eligible: number[] = [], skipped: number[] = [];
  for (const e of entries) { if (!selected.has(e.id)) continue; (canBulk(e, action, needApproval) ? eligible : skipped).push(e.id); }
  return { eligible, skipped };
}

export type BulkResult = { done: number; failed: { id: number; error: string }[] };
/** ينفّذ بالتسلسل (قيد بعد قيد) ولا يتوقف عند الفشل. أي استثناء غير متوقع يُسجَّل كفشل لذلك القيد فقط. */
export async function runBulk(ids: number[], fn: (id: number) => Promise<{ ok: boolean; error?: string }>, onProgress?: (done: number, total: number) => void): Promise<BulkResult> {
  const out: BulkResult = { done: 0, failed: [] };
  for (const [i, id] of ids.entries()) {
    try { const r = await fn(id); if (r.ok) out.done++; else out.failed.push({ id, error: r.error || "error" }); }
    catch (err) { out.failed.push({ id, error: err instanceof Error ? err.message : "error" }); }
    onProgress?.(i + 1, ids.length);
  }
  return out;
}
