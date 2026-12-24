// =============================================================
// src/pages/accounting/ledger/journalFormLogic.ts
// منطق نقي لنموذج إدخال القيد (بدون React/DB) — قابل للاختبار.
// كل الحسابات بالهللات (أعداد صحيحة) لتفادي أخطاء الفاصلة العائمة.
// هذه الطبقة للواجهة فقط؛ التحقق النهائي يكون في الخادم (RPC) عند تفعيله.
// =============================================================
import { toCents, fromCents, hasValidScale } from "../journal/money";

export type JLine = { account_id: number | ""; debit: string; credit: string; branch_id: number | ""; note: string; party_id: number | null };

export const n2 = (v: unknown): number => fromCents(toCents(v));
export const r2 = (x: number): number => Math.round(x * 100) / 100;

export type JTotals = { debit: number; credit: number; diff: number; balanced: boolean };
export function totals(lines: JLine[]): JTotals {
  let d = 0, c = 0; for (const l of lines) { d += toCents(l.debit); c += toCents(l.credit); }
  return { debit: fromCents(d), credit: fromCents(c), diff: fromCents(d - c), balanced: d === c && d > 0 };
}

export type JIssueCode = "need_lines" | "no_account" | "both_sides" | "unbalanced" | "no_amount" | "bad_amount" | "parent_account";
export type JIssue = { line: number | null; code: JIssueCode };
/** كل ما يمنع الترحيل. isPostable اختياري: يمنع الحسابات الأب (is_group). */
export function validate(lines: JLine[], isPostable?: (id: number) => boolean): JIssue[] {
  const out: JIssue[] = []; let used = 0;
  lines.forEach((l, i) => {
    const d = toCents(l.debit), c = toCents(l.credit);
    if (!hasValidScale(l.debit) || !hasValidScale(l.credit)) out.push({ line: i + 1, code: "bad_amount" });
    if (d > 0 && c > 0) out.push({ line: i + 1, code: "both_sides" });
    if ((d > 0 || c > 0) && !l.account_id) out.push({ line: i + 1, code: "no_account" });
    if (l.account_id && isPostable && !isPostable(Number(l.account_id))) out.push({ line: i + 1, code: "parent_account" });
    if (l.account_id && d === 0 && c === 0) out.push({ line: i + 1, code: "no_amount" });
    if (l.account_id && (d > 0 || c > 0)) used++;
  });
  if (used < 2) out.push({ line: null, code: "need_lines" });
  if (!totals(lines).balanced) out.push({ line: null, code: "unbalanced" });
  return out;
}

/** ملء الفرق في السطر i في الجهة المعاكسة (أو null إن كان متوازنًا). */
export function balancePatch(lines: JLine[], i: number): { debit: string; credit: string } | null {
  let d = 0, c = 0; lines.forEach((l, k) => { if (k !== i) { d += toCents(l.debit); c += toCents(l.credit); } });
  const diff = d - c; if (diff === 0) return null;
  return diff > 0 ? { debit: "", credit: fromCents(diff).toFixed(2).replace(/\.00$/, "") } : { debit: fromCents(-diff).toFixed(2).replace(/\.00$/, ""), credit: "" };
}
/** ملء تلقائي عند اختيار حساب في سطر فارغ المبلغ: يضع الفرق المتبقي في الجهة المقابلة؛ null إن كان السطر فيه مبلغ أو لا فرق. */
export function autoFillPatch(lines: JLine[], i: number): { debit: string; credit: string } | null {
  const l = lines[i]; if (!l || toCents(l.debit) || toCents(l.credit)) return null;
  return balancePatch(lines, i);
}
/** سطر الموازنة التلقائية يتبع الفرق: بعد تعديل مبلغ سطر آخر يُعاد حساب السطر المعلَّم auto؛ وتعديله يدويًا يفكّ عنه التبعية. */
export function rebalanceAuto<T extends JLine & { auto?: boolean }>(lines: T[], changed: number): T[] {
  const j = lines.findIndex((l, k) => k !== changed && l.auto === true); if (j < 0) return lines;
  const bp = balancePatch(lines, j) ?? { debit: "", credit: "" };
  return lines.map((l, k) => (k === j ? { ...l, ...bp } : l));
}
/**
 * تعديل مبلغ سطر: إن وُجد سطر موازنة تلقائية (auto) يتبع الفرق. وإن لم يوجد (قيد منسوخ/مُدخل يدويًا كان متوازنًا قبل التعديل)
 * فآخر سطر آخر ذي مبلغ يصبح سطر الموازنة، فيبقى القيد متوازنًا دون حذف حساب البنك وإعادة اختياره.
 * لا يُفعَّل عند تعديل آخر سطر نفسه (المستخدم يحدد الموازنة بنفسه).
 */
export function rebalanceAfterEdit<T extends JLine & { auto?: boolean }>(prev: T[], next: T[], changed: number, skip: number[] = [], anyPosition = false): T[] {
  if (next.some((l, k) => k !== changed && l.auto === true)) return rebalanceAuto(next, changed);
  if (!totals(prev).balanced) return next;
  let j = -1; for (let k = next.length - 1; k >= 0; k--) { if (k !== changed && !skip.includes(k) && next[k].account_id !== "" && (toCents(next[k].debit) || toCents(next[k].credit))) { j = k; break; } }
  if (j < 0 || (!anyPosition && (changed === next.length - 1 || j < changed))) return next;
  return rebalanceAuto(next.map((l, k) => (k === j ? { ...l, auto: true } : l)), changed);
}
export function duplicateLine(lines: JLine[], i: number): JLine[] { const copy: JLine & { files?: unknown; atts?: unknown; auto?: unknown; uid?: unknown; taxOf?: unknown; taxRate?: unknown } = { ...lines[i], debit: "", credit: "" }; delete copy.files; delete copy.atts; delete copy.auto; delete copy.uid; delete copy.taxOf; delete copy.taxRate; /* المرفقات لا تُنسخ مع السطر */ return [...lines.slice(0, i + 1), copy, ...lines.slice(i + 1)]; }
export function moveLine(lines: JLine[], i: number, dir: -1 | 1): JLine[] {
  const j = i + dir; if (j < 0 || j >= lines.length) return lines; const a = [...lines]; [a[i], a[j]] = [a[j], a[i]]; return a;
}
/** نقل السطر from إلى موضع to (سحب بالماوس)؛ يُرجَع المصفوفة نفسها إن لم يتغير شيء. */
export function moveLineTo<T>(lines: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= lines.length || to >= lines.length) return lines;
  const a = [...lines]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a;
}
export function shiftDate(iso: string, days: number): string { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
