// =============================================================
// requestsLogic.ts — طلبات إعادة الطلب لكل فرع (دوال نقية: تحليل الصفوف، مسودة الطلب، تحقق الكميات، تصفية).
// لا تكتب في القاعدة؛ الكتابة والتحقق الحقيقي في الدوال gl_reorder_request_* على الخادم.
// =============================================================
import type { Suggestion } from "./reorderLogic";

export type ReqStatus = "pending" | "approved" | "rejected" | "cancelled";
export const STATUSES: ReqStatus[] = ["pending", "approved", "rejected", "cancelled"];
export const STATUS_LABEL: Record<ReqStatus, { ar: string; en: string; tone: string }> = {
  pending: { ar: "بانتظار الاعتماد", en: "Pending approval", tone: "bg-amber-500/20 text-amber-300" },
  approved: { ar: "معتمد", en: "Approved", tone: "bg-emerald-500/20 text-emerald-300" },
  rejected: { ar: "مرفوض", en: "Rejected", tone: "bg-red-500/20 text-red-300" },
  cancelled: { ar: "ملغى", en: "Cancelled", tone: "bg-slate-500/20 text-slate-300" },
};

export type ReqItem = { productId: number; code: string; name: string; onHand: number; reorderLevel: number | null; minQty: number | null; cost: number; suggested: number; qty: number };
export type ReorderRequest = {
  id: number; branchId: number; year: number; no: number; status: ReqStatus; items: ReqItem[]; itemsCount: number; estValue: number;
  notes: string; createdBy: string | null; createdAt: string; decidedBy: string | null; decidedAt: string | null; reason: string;
};

const num = (x: unknown): number => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
const numOrNull = (x: unknown): number | null => (x == null || x === "" ? null : (Number.isFinite(Number(x)) ? Number(x) : null));
export const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
export const r3 = (n: number): number => Math.round((Number(n) || 0) * 1000) / 1000;

export const reqNumber = (r: Pick<ReorderRequest, "year" | "no">): string => `RR-${r.year}-${String(r.no).padStart(4, "0")}`;

export function parseItems(raw: unknown): ReqItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ReqItem[] = [];
  for (const e of raw as Record<string, unknown>[]) {
    if (!e || typeof e !== "object") continue;
    const productId = num(e.product_id); if (!productId) continue;
    out.push({ productId, code: String(e.code ?? ""), name: String(e.name ?? "—"), onHand: num(e.on_hand), reorderLevel: numOrNull(e.reorder_level), minQty: numOrNull(e.min_qty), cost: num(e.cost), suggested: num(e.suggested), qty: num(e.qty) });
  }
  return out;
}

export function parseRequest(row: Record<string, unknown>): ReorderRequest | null {
  const id = num(row.id); const st = String(row.status ?? "") as ReqStatus;
  if (!id || !STATUSES.includes(st)) return null;
  return {
    id, branchId: num(row.branch_id), year: num(row.req_year), no: num(row.req_no), status: st, items: parseItems(row.items), itemsCount: num(row.items_count), estValue: num(row.est_value),
    notes: String(row.notes ?? ""), createdBy: row.created_by ? String(row.created_by) : null, createdAt: String(row.created_at ?? ""),
    decidedBy: row.decided_by ? String(row.decided_by) : null, decidedAt: row.decided_at ? String(row.decided_at) : null, reason: String(row.decision_reason ?? ""),
  };
}

// ── مسودة الطلب (قبل الإرسال) ──
export type DraftLine = { productId: number; code: string; name: string; onHand: number; cost: number; suggested: number; qty: string };

/** أصناف الفرع التي تحتاج شراءً، كمسودة قابلة للتعديل (الكمية الافتراضية = المقترح) */
export function draftFromSuggestions(sugs: Suggestion[], branchId: number): DraftLine[] {
  return sugs.filter((s) => s.branchId === branchId && s.buyQty > 0)
    .map((s) => ({ productId: s.productId, code: s.code, name: s.name, onHand: s.qty, cost: s.cost, suggested: r3(s.buyQty), qty: String(r3(s.buyQty)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** كمية صالحة: رقم موجب منتهٍ ≤ 10 ملايين (مثل الخادم)، وإلا null */
export function parseQty(v: string): number | null {
  const q = r3(Number(String(v).trim())); if (!String(v).trim() || !Number.isFinite(q) || q <= 0 || q > 10_000_000) return null; return q;
}

export type DraftCheck = { payload: { product_id: number; qty: number; suggested: number }[]; invalid: number; value: number };
export function checkDraft(lines: DraftLine[]): DraftCheck {
  const payload: DraftCheck["payload"] = []; let invalid = 0; let value = 0;
  for (const l of lines) {
    const q = parseQty(l.qty); if (q == null) { invalid++; continue; }
    payload.push({ product_id: l.productId, qty: q, suggested: l.suggested }); value += q * l.cost;
  }
  return { payload, invalid, value: r2(value) };
}

/** رسالة خطأ الدالة بلغة الواجهة: الدوال ترسل «English — عربي» */
export function localizeRpcError(msg: string, lang: "ar" | "en"): string {
  const i = msg.indexOf(" — "); if (i < 0) return msg;
  return lang === "ar" ? msg.slice(i + 3).trim() : msg.slice(0, i).trim();
}

// ── صلاحيات العرض (التطبيق الحقيقي على الخادم) ──
export function canCancelRequest(r: Pick<ReorderRequest, "status" | "createdBy">, uid: string | null, canCreate: boolean, canApprove: boolean): boolean {
  return r.status === "pending" && (canApprove || (canCreate && !!uid && r.createdBy === uid));
}

export type ReqFilter = { status: "all" | ReqStatus; branch: number | null };
export function filterRequests(rows: ReorderRequest[], f: ReqFilter, q: string, branchName: (id: number) => string, match: (q: string, ...f: string[]) => boolean): ReorderRequest[] {
  return rows.filter((r) => (f.status === "all" || r.status === f.status) && (f.branch == null || r.branchId === f.branch)
    && match(q, reqNumber(r), branchName(r.branchId), r.notes, r.reason, ...r.items.flatMap((i) => [i.code, i.name])));
}

export const pendingCount = (rows: ReorderRequest[]): number => rows.filter((r) => r.status === "pending").length;
