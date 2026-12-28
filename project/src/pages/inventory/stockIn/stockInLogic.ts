// =============================================================
// stockInLogic.ts — سند إدخال مخزون (مرتجع داخلي / زيادة جرد / عينة أو هدية / أخرى): دوال نقية بلا React/قاعدة بيانات.
// يضيف الكمية (عدد صحيح) ويحدّث متوسط التكلفة بنفس معادلة فاتورة المشتريات، والقيد: مدين مخزون الفرع، دائن حساب يختاره المستخدم.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";
import { r2, type StockItem } from "../branchTransfer/transferLogic";

export { r2, parseQty } from "../branchTransfer/transferLogic";
export type { StockItem } from "../branchTransfer/transferLogic";

export type InReason = "returned" | "found" | "gift" | "other";
export type InStatus = "posted" | "cancelled";
export type InLine = { item: StockItem; qty: number; unitCost: number };
export type InRow = {
  id: number; no: number; year: number; branchId: number; branchName: string; date: string; reason: InReason; source: string;
  creditAccountId: number; notes: string; status: InStatus; total: number; createdAt: string; cancelReason: string;
};
export type InError = "no-branch" | "no-reason" | "no-account" | "no-lines" | "bad-qty" | "bad-cost" | "no-date";

export const REASONS: { id: InReason; en: string; ar: string; hint: RegExp }[] = [
  { id: "returned", en: "Returned from workshop / internal use", ar: "مرتجع من صيانة / استخدام داخلي", hint: /صيان|ورش|تحميل|maint|repair|workshop/i },
  { id: "found", en: "Stock count surplus / adjustment", ar: "زيادة جرد / تسوية", hint: /جرد|تسوي|فروق|زياد|adjust|surplus|variance/i },
  { id: "gift", en: "Sample / gift from supplier", ar: "عينة / هدية من مورد", hint: /هدا|عين|إيراد آخر|ايراد اخر|خصم مكتسب|other income|gift|sample/i },
  { id: "other", en: "Other", ar: "أخرى", hint: /^$/ },
];
export const reasonText = (r: InReason, lang: "ar" | "en"): string => { const x = REASONS.find((y) => y.id === r); return x ? (lang === "en" ? x.en : x.ar) : r; };
export const inLabel = (no: number, year: number): string => `IN-${year}-${String(no).padStart(4, "0")}`;
export const newInKey = (): string => `sti-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const IN_ERROR_TXT: Record<InError, { en: string; ar: string }> = {
  "no-branch": { en: "Choose the branch.", ar: "اختر الفرع." },
  "no-reason": { en: "Choose the reason.", ar: "اختر سبب الإدخال." },
  "no-account": { en: "Choose the credit account.", ar: "اختر الحساب الدائن." },
  "no-lines": { en: "Add at least one item.", ar: "أضف صنفًا واحدًا على الأقل." },
  "bad-qty": { en: "Every quantity must be a whole number above zero.", ar: "يجب أن تكون كل كمية عددًا صحيحًا أكبر من صفر." },
  "bad-cost": { en: "Unit cost cannot be negative.", ar: "لا يجوز أن تكون تكلفة الوحدة سالبة." },
  "no-date": { en: "Choose the date.", ar: "اختر التاريخ." },
};

/** كمية صحيحة موجبة (يقبل الأرقام الهندية)؛ null = غير صالحة. */
export function parseWhole(raw: string): number | null {
  const s = String(raw ?? "").trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  return /^\d+$/.test(s) && Number(s) > 0 ? Number(s) : null;
}
/** تكلفة وحدة (>= 0، حتى 4 خانات)؛ null = غير صالحة. */
export function parseCost(raw: string): number | null {
  const s = String(raw ?? "").trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[٫,]/g, ".");
  if (!/^\d*\.?\d+$/.test(s)) return null; const n = Number(s); return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
}

export type InDraft = { branch: number | null; reason: InReason | ""; account: number | null; date: string; lines: InLine[] };
export function validateStockIn(d: InDraft): InError | null {
  if (d.branch == null) return "no-branch";
  if (!d.reason) return "no-reason";
  if (d.account == null) return "no-account";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return "no-date";
  if (!d.lines.length) return "no-lines";
  if (d.lines.some((l) => !Number.isInteger(l.qty) || l.qty <= 0)) return "bad-qty";
  if (d.lines.some((l) => !Number.isFinite(l.unitCost) || l.unitCost < 0)) return "bad-cost";
  return null;
}

export const lineValue = (l: InLine): number => r2(l.qty * l.unitCost);
export const totalValue = (lines: InLine[]): number => r2(lines.reduce((s, l) => s + lineValue(l), 0));
/** يدمج الأسطر المكررة لنفس الصنف والتكلفة؛ وإن اختلفت التكلفة تبقى سطورًا منفصلة (يطبّقها الخادم بالتتابع). */
export function mergeInLines(lines: InLine[]): InLine[] {
  const m = new Map<string, InLine>();
  for (const l of lines) { const k = `${l.item.id}|${l.unitCost}`; const c = m.get(k); m.set(k, c ? { ...c, qty: c.qty + l.qty } : { ...l }); }
  return [...m.values()];
}
/** متوسط التكلفة الجديد كما في الخادم (post_purchase_invoice): مرجّح إن كان الرصيد موجبًا، وإلا تكلفة الوحدة الداخلة. */
export function newAvgCost(oldQty: number, oldCost: number, qty: number, unitCost: number): number {
  const q = Number(oldQty) || 0; if (q > 0 && q + qty > 0) return r2((q * oldCost + qty * unitCost) / (q + qty));
  return r2(unitCost);
}

export function buildStockInPayload(d: InDraft & { branch: number; reason: InReason; account: number }, source: string, notes: string, key: string) {
  return {
    branch_id: d.branch, date: d.date, reason: d.reason, source: source.trim() || null, credit_account_id: d.account, notes: notes.trim() || null,
    idempotency_key: key, items: mergeInLines(d.lines).map((l) => ({ product_id: l.item.id, qty: l.qty, unit_cost: l.unitCost })),
  };
}

export const IN_STATUS_TXT: Record<InStatus, { en: string; ar: string; tone: string }> = {
  posted: { en: "Posted", ar: "مرحّل", tone: "bg-emerald-500/15 text-emerald-300" },
  cancelled: { en: "Cancelled", ar: "ملغي", tone: "bg-slate-700 text-slate-300" },
};
export function matchStockIn(i: InRow, q: string): boolean {
  return smartMatch(q, inLabel(i.no, i.year), i.branchName, i.source, i.notes, reasonText(i.reason, "ar"), reasonText(i.reason, "en"), IN_STATUS_TXT[i.status].ar, IN_STATUS_TXT[i.status].en);
}
/** يقترح الحساب الدائن من اسمه بحسب السبب؛ null إن لم يوجد تطابق واضح. */
export function suggestCredit(reason: InReason | "", accounts: { id: number; name: string; name_en?: string | null }[]): number | null {
  const r = REASONS.find((x) => x.id === reason); if (!r || r.id === "other") return null;
  const hit = accounts.filter((a) => r.hint.test(a.name) || (a.name_en ? r.hint.test(a.name_en) : false));
  return hit.length ? hit.slice().sort((a, b) => a.name.length - b.name.length)[0].id : null;
}
export type InTotals = { count: number; cancelled: number; value: number };
export function inTotals(rows: InRow[]): InTotals {
  let value = 0, cancelled = 0; for (const r of rows) { if (r.status === "cancelled") cancelled++; else value += r.total; }
  return { count: rows.length, cancelled, value: r2(value) };
}
