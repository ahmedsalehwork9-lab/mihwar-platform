// =============================================================
// src/pages/accounting/prepaid/prepaidLogic.ts
// المصروفات المقدمة: جدولة التوزيع الشهري (قسط في آخر يوم من كل شهر)، المستحق، التجميع للترحيل.
// منطق نقي بالهللات (أعداد صحيحة)، بلا React ولا قاعدة بيانات — قابل للاختبار.
// =============================================================
export const EPS = 0.005;
const toC = (n: number): number => Math.round((Number(n) || 0) * 100);
const fromC = (c: number): number => c / 100;
export const r2 = (n: number): number => fromC(toC(n));

export type PrepaidPeriod = { id?: number; period_no: number; due_date: string; amount: number; entry_id: number | null; posted_at?: string | null };
export type PrepaidLike = {
  id: number; name: string; total_amount: number; start_date: string; months: number;
  prepaid_account_id: number; expense_account_id: number; branch_id: number | null;
  is_active: boolean; notes?: string | null; initial_entry_id?: number | null; stop_reason?: string | null;
  /** أشهر مستثناة: "YYYY-MM" لشهر بعينه أو "*-MM" لكل سنة */
  excluded_months?: string[];
};

const dim = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12
const pad = (n: number): string => String(n).padStart(2, "0");
/** آخر يوم في الشهر الذي يقع فيه `iso` بعد إضافة k شهرًا. */
export function endOfMonthPlus(iso: string, k: number): string {
  const [y0, m0] = iso.split("-").map(Number);
  const idx = (y0 * 12 + (m0 - 1)) + k; const y = Math.floor(idx / 12); const m = (idx % 12) + 1;
  return `${y}-${pad(m)}-${pad(dim(y, m))}`;
}

/** صيغ الاستثناء: "YYYY-MM" شهر بعينه، أو "*-MM" نفس الشهر من كل سنة. */
export const EXCL_RE = /^(\d{4}|\*)-(0[1-9]|1[0-2])$/;
const monthKeyOf = (iso: string): string => iso.slice(0, 7);
export function isExcludedMonth(key: string, excluded: string[]): boolean {
  if (!excluded.length) return false;
  const mm = key.slice(5, 7);
  return excluded.includes(key) || excluded.includes(`*-${mm}`);
}
const SCAN_LIMIT = 240;

/** آخر يوم في الشهر الفعّال رقم k (يتخطى الأشهر المستثناة). يعيد null إن تجاوز الحد. */
function nthActiveMonthEnd(startIso: string, n: number, excluded: string[]): string | null {
  let found = -1;
  for (let k = 0; k < SCAN_LIMIT; k++) {
    const d = endOfMonthPlus(startIso, k);
    if (!isExcludedMonth(monthKeyOf(d), excluded)) { found++; if (found === n) return d; }
  }
  return null;
}

/**
 * القسط = المبلغ ÷ عدد الأقساط مقرّبًا لخانتين، وآخر قسط يأخذ الباقي فيتطابق المجموع مع المبلغ تمامًا.
 * الأشهر المستثناة لا يُولَّد لها قسط، فيتحرك تاريخ النهاية للأمام (عدد الأقساط ثابت).
 */
export function buildSchedule(total: number, startDate: string, months: number, excluded: string[] = []): PrepaidPeriod[] {
  const n = Math.trunc(months); const totalC = toC(total);
  if (!(n >= 1) || !(totalC > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return [];
  const ex = excluded.filter((e) => EXCL_RE.test(e));
  const per = Math.round(totalC / n); const out: PrepaidPeriod[] = []; let used = 0;
  for (let i = 0; i < n; i++) {
    const due = nthActiveMonthEnd(startDate, i, ex); if (!due) return [];
    const c = i === n - 1 ? totalC - used : per; used += c;
    out.push({ period_no: i + 1, due_date: due, amount: fromC(c), entry_id: null });
  }
  return out;
}

/** تخطي شهر: يزيح كل قسط غير مُرحَّل من رقم معيّن فصاعدًا إلى الشهر الفعّال التالي (المبالغ كما هي). المُرحَّل لا يُمس. */
export function shiftAfterSkip(periods: PrepaidPeriod[], fromPeriodNo: number, excluded: string[] = []): { id?: number; period_no: number; due_date: string }[] | null {
  const ex = excluded.filter((e) => EXCL_RE.test(e));
  const target = periods.find((p) => p.period_no === fromPeriodNo);
  if (!target || target.entry_id != null) return null;
  const out: { id?: number; period_no: number; due_date: string }[] = [];
  let prev: string | null = null; // آخر تاريخ جديد، حتى لا يلتقي قسطان في شهر واحد عند تجاوز شهر مستثنى
  for (const p of [...periods].sort((a, b) => a.period_no - b.period_no)) {
    if (p.period_no < fromPeriodNo || p.entry_id != null) continue;
    let k = 1; let d = endOfMonthPlus(p.due_date, k);
    while ((isExcludedMonth(monthKeyOf(d), ex) || (prev != null && d <= prev)) && k < SCAN_LIMIT) { k++; d = endOfMonthPlus(p.due_date, k); }
    if (k >= SCAN_LIMIT) return null;
    out.push({ id: p.id, period_no: p.period_no, due_date: d }); prev = d;
  }
  return out.length ? out : null;
}

export type PrepaidInput = { name: string; total: number; start_date: string; months: number; prepaid_account_id: number | null; expense_account_id: number | null; excluded_months?: string[] };
export type PrepaidIssue = "name" | "total" | "date" | "months" | "prepaid_acc" | "expense_acc" | "same_acc" | "too_small" | "excluded_bad" | "excluded_range";
export function validatePrepaid(i: PrepaidInput): PrepaidIssue | null {
  if (i.name.trim().length < 2) return "name";
  if (!(toC(i.total) > 0)) return "total";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.start_date)) return "date";
  if (!Number.isInteger(i.months) || i.months < 1 || i.months > 120) return "months";
  if (!i.prepaid_account_id) return "prepaid_acc";
  if (!i.expense_account_id) return "expense_acc";
  if (i.prepaid_account_id === i.expense_account_id) return "same_acc";
  if (toC(i.total) < i.months) return "too_small"; // أقل من هللة للقسط
  const ex = i.excluded_months || [];
  if (ex.some((e) => !EXCL_RE.test(e))) return "excluded_bad";
  if (ex.some((e) => !e.startsWith("*") && e < monthKeyOf(i.start_date))) return "excluded_range"; // شهر قبل البداية
  if (!buildSchedule(i.total, i.start_date, i.months, ex).length) return "excluded_range"; // الاستثناء يمنع اكتمال الأقساط
  return null;
}

export type PrepaidSummary = { posted: number; remaining: number; due: number; dueCount: number; nextDue: string | null; progressPct: number; done: boolean };
const isPosted = (p: PrepaidPeriod): boolean => p.entry_id != null;
export function summarize(periods: PrepaidPeriod[], asOf: string): PrepaidSummary {
  let posted = 0, remaining = 0, due = 0, dueCount = 0, next: string | null = null; let total = 0;
  for (const p of periods) {
    const c = toC(p.amount); total += c;
    if (isPosted(p)) { posted += c; continue; }
    remaining += c;
    if (p.due_date <= asOf) { due += c; dueCount++; } else if (!next || p.due_date < next) next = p.due_date;
  }
  return { posted: fromC(posted), remaining: fromC(remaining), due: fromC(due), dueCount, nextDue: next, progressPct: total > 0 ? Math.min(100, (posted / total) * 100) : 0, done: periods.length > 0 && remaining === 0 };
}

export type DueItem = { prepaid: PrepaidLike; period: PrepaidPeriod };
/** الأقساط المستحقة وغير المُرحَّلة للسجلات النشطة حتى التاريخ. */
export function dueItems(list: { prepaid: PrepaidLike; periods: PrepaidPeriod[] }[], asOf: string): DueItem[] {
  const out: DueItem[] = [];
  for (const { prepaid, periods } of list) {
    if (!prepaid.is_active) continue;
    for (const period of periods) if (!isPosted(period) && period.due_date <= asOf && period.amount > 0) out.push({ prepaid, period });
  }
  return out.sort((a, b) => a.period.due_date.localeCompare(b.period.due_date) || a.prepaid.id - b.prepaid.id);
}
/** قيد واحد لكل تاريخ استحقاق (أسطر عدة سجلات في نفس الشهر تُجمع معًا). */
export function groupByDate(items: DueItem[]): { date: string; items: DueItem[]; total: number }[] {
  const m = new Map<string, DueItem[]>();
  for (const it of items) { const k = it.period.due_date; m.set(k, [...(m.get(k) || []), it]); }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, its]) => ({ date, items: its, total: fromC(its.reduce((s, x) => s + toC(x.period.amount), 0)) }));
}
export const totalOf = (items: DueItem[]): number => fromC(items.reduce((s, x) => s + toC(x.period.amount), 0));
