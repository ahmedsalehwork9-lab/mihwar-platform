// =============================================================
// src/pages/inventory/branchTransfer/transferLogic.ts
// التحويل المخزني بين الفروع (إرسال ← استلام): دوال نقية بلا React/قاعدة بيانات.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";

export type TransferStatus = "sent" | "received" | "cancelled";
export type StockItem = { id: number; code: string; name: string; qty: number; cost: number };
export type Line = { item: StockItem; qty: number };
export type TransferRow = {
  id: number; no: number; year: number; fromBranch: number; toBranch: number; fromName: string; toName: string;
  status: TransferStatus; total: number; notes: string; sentAt: string; receivedAt: string | null;
};
export type SendError = "same-branch" | "no-branch" | "no-lines" | "bad-qty" | "over-stock";

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** يقرأ كمية مكتوبة (يقبل الأرقام الهندية والفاصلة العربية). null = غير صالحة. */
export function parseQty(raw: string): number | null {
  const s = String(raw ?? "").trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[٫,]/g, ".");
  if (!s || !/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? r3(n) : null;
}

export function lineCost(l: Line): number { return r2(l.qty * l.item.cost); }
export function totalCost(lines: Line[]): number { return r2(lines.reduce((s, l) => s + lineCost(l), 0)); }

export function validateSend(from: number | null, to: number | null, lines: Line[]): SendError | null {
  if (from == null || to == null) return "no-branch";
  if (from === to) return "same-branch";
  if (!lines.length) return "no-lines";
  if (lines.some((l) => !(l.qty > 0))) return "bad-qty";
  if (lines.some((l) => l.qty > l.item.qty)) return "over-stock";
  return null;
}

export const SEND_ERROR_TXT: Record<SendError, { en: string; ar: string }> = {
  "no-branch": { en: "Choose the sending and receiving branches.", ar: "اختر الفرع المرسِل والفرع المستلِم." },
  "same-branch": { en: "Sending and receiving branches must differ.", ar: "يجب أن يختلف الفرع المرسِل عن المستلِم." },
  "no-lines": { en: "Add at least one item.", ar: "أضف صنفًا واحدًا على الأقل." },
  "bad-qty": { en: "Every quantity must be greater than zero.", ar: "يجب أن تكون كل كمية أكبر من صفر." },
  "over-stock": { en: "A quantity exceeds the available stock.", ar: "كمية تتجاوز الرصيد المتاح." },
};

/** يدمج السطور المكررة لنفس الصنف (يجمع الكميات). */
export function mergeLines(lines: Line[]): Line[] {
  const m = new Map<number, Line>();
  for (const l of lines) { const c = m.get(l.item.id); m.set(l.item.id, c ? { item: c.item, qty: r3(c.qty + l.qty) } : { ...l }); }
  return [...m.values()];
}

export function buildSendPayload(from: number, to: number, lines: Line[], notes: string, key: string) {
  return { from_branch: from, to_branch: to, notes: notes.trim() || null, idempotency_key: key,
    items: mergeLines(lines).map((l) => ({ product_id: l.item.id, qty: l.qty })) };
}

export const newKey = (): string => `bst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const transferLabel = (no: number, year: number): string => `TR-${year}-${String(no).padStart(4, "0")}`;

export const STATUS_TXT: Record<TransferStatus, { en: string; ar: string; tone: string }> = {
  sent: { en: "In transit", ar: "في الطريق", tone: "bg-amber-500/15 text-amber-300" },
  received: { en: "Received", ar: "مستلم", tone: "bg-emerald-500/15 text-emerald-300" },
  cancelled: { en: "Cancelled", ar: "ملغي", tone: "bg-slate-700 text-slate-300" },
};

export function matchTransfer(t: TransferRow, q: string): boolean {
  return smartMatch(q, transferLabel(t.no, t.year), t.fromName, t.toName, t.notes, STATUS_TXT[t.status].ar, STATUS_TXT[t.status].en);
}
export function matchStockItem(i: StockItem, q: string): boolean { return smartMatch(q, i.code, i.name); }

/** هل يستطيع المستخدم الاستلام/الإلغاء؟ الاستلام لفرع المستلم، والإلغاء لفرع المرسِل، وكلاهما قبل الاستلام فقط. */
export function canReceive(t: TransferRow, myBranches: number[]): boolean { return t.status === "sent" && myBranches.includes(t.toBranch); }
export function canCancel(t: TransferRow, myBranches: number[]): boolean { return t.status === "sent" && myBranches.includes(t.fromBranch); }

// ── تأكيد الكمية المستلمة فعليًا ──
export type RecvItem = { id: number; name: string; code: string; sent: number; cost: number };
export type RecvResult = { error: "bad-qty" | "over-sent" | null; entries: { item_id: number; qty: number }[]; shortages: { id: number; name: string; short: number }[]; receivedValue: number; hasShortage: boolean };

/** يقرأ الكميات المكتوبة (نص فارغ = كامل المرسل). النقص يعود للفرع المرسِل. */
export function evalReceived(items: RecvItem[], raw: Record<number, string>): RecvResult {
  const entries: { item_id: number; qty: number }[] = []; const shortages: { id: number; name: string; short: number }[] = []; let value = 0; let error: RecvResult["error"] = null;
  for (const it of items) {
    const txt = (raw[it.id] ?? "").trim();
    const q = txt === "" ? it.sent : parseQty(txt === "0" ? "0.0" : txt);
    if (q == null || q < 0) { error = "bad-qty"; continue; }
    if (q > it.sent) { error = error ?? "over-sent"; continue; }
    entries.push({ item_id: it.id, qty: q }); value += q * it.cost;
    if (q < it.sent) shortages.push({ id: it.id, name: it.name, short: r3(it.sent - q) });
  }
  return { error, entries, shortages, receivedValue: r2(value), hasShortage: shortages.length > 0 };
}
