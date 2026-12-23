// =============================================================
// deliveryLogic.ts — منطق مذكرات التسليم (نقيّ بلا واجهة/قاعدة بيانات).
// التسليم يخص أسطر الفاتورة المرتبطة بصنف (product_id)؛ الأسطر الحرة (خدمات) لا تُسلَّم. المذكرة الملغاة لا تُحتسب.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";

/** مفتاح sessionStorage لتحديد الفاتورة عند القفز من قائمة الفواتير إلى صفحة التسليم. */
export const DELIVERY_PREFILL_KEY = "mihwar_delivery_prefill";
/** قفزة من سجل الفواتير: افتح مذكرات هذه الفاتورة (تصفية + معاينة إن كانت لها مذكرة فعّالة واحدة). */
export const DELIVERY_OPEN_KEY = "mihwar_delivery_open_invoice";

export type InvoiceItemRaw = { product_id?: unknown; qty?: unknown; description?: unknown; name?: unknown; product_code?: unknown; unit?: unknown };
export type NoteStatus = "delivered" | "cancelled";
export type NoteItem = { product_id: number; code?: string | null; description?: string | null; unit?: string | null; invoiced_qty?: number; delivered_before?: number; qty: number };
export type DeliveryNote = {
  id: number; organization_id: number; branch_id: number; invoice_id: number; note_year: number; note_no: number; note_date: string; status: NoteStatus;
  receiver_name: string | null; receiver_phone: string | null; driver_name: string | null; vehicle_no: string | null; notes: string | null;
  items: NoteItem[]; items_count: number; total_qty: number; created_by: string | null; created_at: string; cancelled_at: string | null; cancel_reason: string | null;
};
export type RemLine = { productId: number; code: string; description: string; unit: string; invoiced: number; delivered: number; remaining: number };
export type DeliveryState = "none" | "partial" | "full" | "na";

const r3 = (n: number): number => Math.round((Number(n) || 0) * 1000) / 1000;
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));

/** دمج أسطر الفاتورة بحسب الصنف (نفس الصنف في سطرين يُجمع). */
export function aggregateInvoice(items: InvoiceItemRaw[] | null | undefined): Omit<RemLine, "delivered" | "remaining">[] {
  const m = new Map<number, Omit<RemLine, "delivered" | "remaining">>();
  for (const it of items ?? []) {
    const pid = typeof it.product_id === "number" ? it.product_id : NaN; const q = num(it.qty);
    if (!Number.isInteger(pid) || q <= 0) continue;
    const cur = m.get(pid);
    if (cur) cur.invoiced = r3(cur.invoiced + q);
    else m.set(pid, { productId: pid, code: str(it.product_code), description: str(it.description) || str(it.name), unit: str(it.unit), invoiced: r3(q) });
  }
  return [...m.values()];
}
/** مجموع المسلَّم لكل صنف من المذكرات غير الملغاة. */
export function deliveredByProduct(notes: Pick<DeliveryNote, "status" | "items">[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const n of notes) { if (n.status !== "delivered") continue; for (const it of n.items ?? []) m.set(it.product_id, r3((m.get(it.product_id) ?? 0) + num(it.qty))); }
  return m;
}
export function remainingLines(items: InvoiceItemRaw[] | null | undefined, notes: Pick<DeliveryNote, "status" | "items">[]): RemLine[] {
  const done = deliveredByProduct(notes);
  return aggregateInvoice(items).map((l) => { const d = r3(done.get(l.productId) ?? 0); return { ...l, delivered: d, remaining: Math.max(0, r3(l.invoiced - d)) }; });
}
export function deliveryState(lines: RemLine[]): DeliveryState {
  if (!lines.length) return "na";
  const delivered = lines.reduce((s, l) => s + l.delivered, 0); const remaining = lines.reduce((s, l) => s + l.remaining, 0);
  if (delivered <= 0) return "none";
  return remaining <= 0.0005 ? "full" : "partial";
}
export const STATE_LABEL: Record<DeliveryState, { en: string; ar: string; tone: string }> = {
  none: { en: "Not delivered", ar: "غير مسلَّمة", tone: "bg-amber-500/20 text-amber-300" },
  partial: { en: "Partially delivered", ar: "تسليم جزئي", tone: "bg-sky-500/20 text-sky-300" },
  full: { en: "Delivered", ar: "مسلَّمة", tone: "bg-emerald-500/20 text-emerald-300" },
  na: { en: "No stock items", ar: "بلا أصناف مخزنية", tone: "bg-slate-500/20 text-slate-300" },
};

export type DraftLine = { productId: number; qty: string; remaining: number };
export type DraftCheck = { ok: boolean; errors: Record<number, "over" | "invalid">; empty: boolean; payload: { product_id: number; qty: number }[]; total: number };
/** يفحص كميات المذكرة: الصفر/الفارغ يُهمل، والسالب/غير الرقمي/الأكبر من المتبقي خطأ. */
export function checkDraft(lines: DraftLine[]): DraftCheck {
  const errors: Record<number, "over" | "invalid"> = {}; const payload: { product_id: number; qty: number }[] = []; let total = 0;
  for (const l of lines) {
    const raw = String(l.qty ?? "").trim(); if (raw === "") continue;
    const q = Number(raw);
    if (!Number.isFinite(q) || q < 0) { errors[l.productId] = "invalid"; continue; }
    if (q === 0) continue;
    if (q > l.remaining + 0.0005) { errors[l.productId] = "over"; continue; }
    const v = r3(q); payload.push({ product_id: l.productId, qty: v }); total = r3(total + v);
  }
  return { ok: payload.length > 0 && Object.keys(errors).length === 0, errors, empty: payload.length === 0, payload, total };
}
/** تعبئة مبدئية: كل المتبقي. */
export const prefillDraft = (rem: RemLine[]): DraftLine[] => rem.map((l) => ({ productId: l.productId, qty: l.remaining > 0 ? String(l.remaining) : "", remaining: l.remaining }));

export const noteLabel = (n: Pick<DeliveryNote, "note_year" | "note_no">): string => `DN-${n.note_year}-${String(n.note_no).padStart(4, "0")}`;

export type NoteFilter = { q: string; status: "all" | NoteStatus; from: string; to: string; invoiceId?: number | null };
export const EMPTY_NOTE_FILTER: NoteFilter = { q: "", status: "all", from: "", to: "" };
export type NoteView = DeliveryNote & { invoiceLabel: string; customer: string };
export function filterNotes(rows: NoteView[], f: NoteFilter): NoteView[] {
  return rows.filter((r) => {
    if (f.invoiceId != null && r.invoice_id !== f.invoiceId) return false;
    if (f.status !== "all" && r.status !== f.status) return false;
    if (f.from && r.note_date < f.from) return false; if (f.to && r.note_date > f.to) return false;
    if (!f.q.trim()) return true;
    return smartMatch(f.q, noteLabel(r), r.invoiceLabel, r.customer, r.receiver_name, r.receiver_phone, r.driver_name, r.vehicle_no, r.notes, ...(r.items ?? []).flatMap((i) => [i.code, i.description]));
  });
}

/** المذكرة الوحيدة الفعّالة (غير الملغاة) لفاتورة، أو null إن لم تكن واحدة بالضبط — لتُفتح معاينتها مباشرة. */
export function soleActiveNote<T extends Pick<DeliveryNote, "invoice_id" | "status">>(rows: T[], invoiceId: number): T | null {
  const mine = rows.filter((r) => r.invoice_id === invoiceId && r.status === "delivered");
  return mine.length === 1 ? mine[0] : null;
}
