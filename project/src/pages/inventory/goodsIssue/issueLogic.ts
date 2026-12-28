// =============================================================
// src/pages/inventory/goodsIssue/issueLogic.ts
// سند إخراج بضاعة (صرف/تالف/عينات/استخدام داخلي): دوال نقية بلا React/قاعدة بيانات.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";
import { mergeLines, r2, r3, type Line } from "../branchTransfer/transferLogic";

export { mergeLines, parseQty, r2, r3, lineCost, totalCost, matchStockItem } from "../branchTransfer/transferLogic";
export type { Line, StockItem } from "../branchTransfer/transferLogic";

export type IssueReason = "maintenance" | "sample" | "internal" | "damaged" | "other";
export type IssueStatus = "posted" | "cancelled";
export type IssueRow = {
  id: number; no: number; year: number; branchId: number; branchName: string; date: string; reason: IssueReason; recipient: string;
  debitAccountId: number; notes: string; status: IssueStatus; total: number; createdAt: string; cancelReason: string;
};
export type IssueError = "no-branch" | "no-reason" | "no-account" | "no-lines" | "bad-qty" | "over-stock" | "no-date";

export const REASONS: { id: IssueReason; en: string; ar: string; hint: RegExp }[] = [
  { id: "maintenance", en: "Maintenance / workshop use", ar: "صيانة / استخدام الورشة", hint: /صيان|ورش|maint|repair/i },
  { id: "sample", en: "Samples / promotion", ar: "عينات / ترويج", hint: /عين|ترويج|دعاي|sample|promo|market/i },
  { id: "internal", en: "Internal use", ar: "استخدام داخلي", hint: /داخل|تشغيل|مستهلك|internal|operat/i },
  { id: "damaged", en: "Damaged / expired", ar: "تالف / منتهي", hint: /تالف|هالك|إتلاف|اتلاف|damag|scrap|waste/i },
  { id: "other", en: "Other", ar: "أخرى", hint: /^$/ },
];
export const reasonText = (r: IssueReason, lang: "ar" | "en"): string => { const x = REASONS.find((y) => y.id === r); return x ? (lang === "en" ? x.en : x.ar) : r; };

export const issueLabel = (no: number, year: number): string => `GI-${year}-${String(no).padStart(4, "0")}`;
export const newIssueKey = (): string => `gi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const ISSUE_ERROR_TXT: Record<IssueError, { en: string; ar: string }> = {
  "no-branch": { en: "Choose the branch.", ar: "اختر الفرع." },
  "no-reason": { en: "Choose the issue reason.", ar: "اختر سبب الإخراج." },
  "no-account": { en: "Choose the account to charge.", ar: "اختر حساب التحميل." },
  "no-lines": { en: "Add at least one item.", ar: "أضف صنفًا واحدًا على الأقل." },
  "bad-qty": { en: "Every quantity must be greater than zero.", ar: "يجب أن تكون كل كمية أكبر من صفر." },
  "over-stock": { en: "A quantity exceeds the available stock.", ar: "كمية تتجاوز الرصيد المتاح." },
  "no-date": { en: "Choose the date.", ar: "اختر التاريخ." },
};

export type IssueDraft = { branch: number | null; reason: IssueReason | ""; account: number | null; date: string; lines: Line[] };
export function validateIssue(d: IssueDraft): IssueError | null {
  if (d.branch == null) return "no-branch";
  if (!d.reason) return "no-reason";
  if (d.account == null) return "no-account";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return "no-date";
  if (!d.lines.length) return "no-lines";
  if (d.lines.some((l) => !(l.qty > 0))) return "bad-qty";
  if (d.lines.some((l) => l.qty > l.item.qty)) return "over-stock";
  return null;
}

export function buildIssuePayload(d: IssueDraft & { branch: number; reason: IssueReason; account: number }, recipient: string, notes: string, key: string) {
  return {
    branch_id: d.branch, date: d.date, reason: d.reason, recipient: recipient.trim() || null, debit_account_id: d.account, notes: notes.trim() || null,
    idempotency_key: key, items: mergeLines(d.lines).map((l) => ({ product_id: l.item.id, qty: l.qty })),
  };
}

export const ISSUE_STATUS_TXT: Record<IssueStatus, { en: string; ar: string; tone: string }> = {
  posted: { en: "Posted", ar: "مرحّل", tone: "bg-emerald-500/15 text-emerald-300" },
  cancelled: { en: "Cancelled", ar: "ملغي", tone: "bg-slate-700 text-slate-300" },
};

export function matchIssue(i: IssueRow, q: string): boolean {
  return smartMatch(q, issueLabel(i.no, i.year), i.branchName, i.recipient, i.notes, reasonText(i.reason, "ar"), reasonText(i.reason, "en"), ISSUE_STATUS_TXT[i.status].ar, ISSUE_STATUS_TXT[i.status].en);
}

/** يقترح حساب التحميل لسبب معيّن من حسابات المصروفات بمطابقة الاسم؛ null إن لم يوجد تطابق واضح. */
export function suggestAccount(reason: IssueReason | "", accounts: { id: number; name: string; name_en?: string | null }[]): number | null {
  const r = REASONS.find((x) => x.id === reason);
  if (!r || r.id === "other") return null;
  const hit = accounts.filter((a) => r.hint.test(a.name) || (a.name_en ? r.hint.test(a.name_en) : false));
  return hit.length === 1 ? hit[0].id : hit.length > 1 ? hit.slice().sort((a, b) => a.name.length - b.name.length)[0].id : null;
}

export type IssueTotals = { count: number; cancelled: number; value: number };
export function issueTotals(rows: IssueRow[]): IssueTotals {
  let value = 0, cancelled = 0;
  for (const r of rows) { if (r.status === "cancelled") cancelled++; else value += r.total; }
  return { count: rows.length, cancelled, value: r2(value) };
}
export { r3 as roundQty };
