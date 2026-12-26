// =============================================================
// src/pages/accounting/budget/budgetLogic.ts — الموازنات مقابل الفعلي (منطق صرف قابل للاختبار).
// الفعلي بالاتجاه الطبيعي للحساب: إيراد = دائن − مدين، مصروف = مدين − دائن. الانحراف موجب = لصالحك.
// =============================================================
export type BAccount = { id: number; code: string; name: string; name_en?: string | null; type: string; is_group?: boolean | null; is_active?: boolean | null };
export type BudgetCell = { account_id: number; branch_id: number | null; month: number; amount: number };
export type ActualLine = { account_id: number; debit: number; credit: number; month: number; branch_id: number | null };
/** "all" = كل الفروع مجمّعة (الموحّد + كل فرع)، "org" = الموحّد فقط (بلا فرع)، أو رقم الفرع. */
export type BranchScope = "all" | "org" | number;

export const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
export const isBudgetable = (a: BAccount): boolean => (a.type === "revenue" || a.type === "expense") && !a.is_group && a.is_active !== false;
export const monthOf = (date: string): number => Number(date.slice(5, 7));

/** توزيع إجمالي على 12 شهرًا بالتساوي؛ يذهب فرق التقريب إلى آخر شهر ليبقى المجموع مطابقًا. */
export function spreadEven(total: number): number[] {
  const t = r2(total); const base = Math.floor((t / 12) * 100) / 100;
  const out = Array<number>(12).fill(base); out[11] = r2(t - base * 11);
  return out;
}

const inScope = (branch: number | null, scope: BranchScope): boolean => scope === "all" ? true : scope === "org" ? branch == null : branch === scope;

/** الفعلي لكل (حساب، شهر) ضمن نطاق الفرع. الفعلي للفرع: سطر الفرع، أما الموحّد فالأسطر بلا فرع. */
export function aggregateActuals(lines: ActualLine[], accType: Map<number, string>, scope: BranchScope): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lines) {
    const type = accType.get(l.account_id); if (type !== "revenue" && type !== "expense") continue;
    if (!inScope(l.branch_id, scope)) continue;
    const v = type === "revenue" ? (Number(l.credit) || 0) - (Number(l.debit) || 0) : (Number(l.debit) || 0) - (Number(l.credit) || 0);
    const k = `${l.account_id}|${l.month}`; m.set(k, r2((m.get(k) || 0) + v));
  }
  return m;
}

export type ReportRow = { id: number; code: string; name: string; type: "revenue" | "expense"; budget: number; actual: number; variance: number; pct: number | null };
export type Report = { revenue: ReportRow[]; expense: ReportRow[]; totals: { revBudget: number; revActual: number; expBudget: number; expActual: number; netBudget: number; netActual: number; netVariance: number } };

export function buildReport(accounts: BAccount[], cells: BudgetCell[], actuals: Map<string, number>, scope: BranchScope, fromM: number, toM: number): Report {
  const lo = Math.min(fromM, toM), hi = Math.max(fromM, toM);
  const bud = new Map<number, number>();
  for (const c of cells) if (c.month >= lo && c.month <= hi && inScope(c.branch_id, scope)) bud.set(c.account_id, r2((bud.get(c.account_id) || 0) + c.amount));
  const rows: ReportRow[] = [];
  for (const a of accounts) {
    if (!isBudgetable(a)) continue;
    let actual = 0; for (let m = lo; m <= hi; m++) actual += actuals.get(`${a.id}|${m}`) || 0; actual = r2(actual);
    const budget = bud.get(a.id) || 0;
    if (!budget && !actual) continue;
    const variance = a.type === "revenue" ? r2(actual - budget) : r2(budget - actual);
    rows.push({ id: a.id, code: a.code, name: a.name, type: a.type as "revenue" | "expense", budget, actual, variance, pct: budget ? r2((variance / Math.abs(budget)) * 100) : null });
  }
  rows.sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true }));
  const revenue = rows.filter((r) => r.type === "revenue"), expense = rows.filter((r) => r.type === "expense");
  const sum = (xs: ReportRow[], k: "budget" | "actual") => r2(xs.reduce((s, r) => s + r[k], 0));
  const revBudget = sum(revenue, "budget"), revActual = sum(revenue, "actual"), expBudget = sum(expense, "budget"), expActual = sum(expense, "actual");
  const netBudget = r2(revBudget - expBudget), netActual = r2(revActual - expActual);
  return { revenue, expense, totals: { revBudget, revActual, expBudget, expActual, netBudget, netActual, netVariance: r2(netActual - netBudget) } };
}

// ---- شبكة الإدخال: حساب → 12 قيمة ----
export type Grid = Map<number, number[]>;
export function gridFromCells(cells: BudgetCell[], scope: "org" | number): Grid {
  const g: Grid = new Map();
  for (const c of cells) {
    if (!(scope === "org" ? c.branch_id == null : c.branch_id === scope) || c.month < 1 || c.month > 12) continue;
    const row = g.get(c.account_id) ?? Array<number>(12).fill(0); row[c.month - 1] = r2(c.amount); g.set(c.account_id, row);
  }
  return g;
}
export const rowTotal = (v: number[] | undefined): number => r2((v ?? []).reduce((s, x) => s + (Number(x) || 0), 0));
const same = (a: number[] | undefined, b: number[] | undefined): boolean => { const x = a ?? Array<number>(12).fill(0), y = b ?? Array<number>(12).fill(0); return x.every((v, i) => r2(v) === r2(y[i])); };
/** الخلايا الواجب إرسالها: كل أشهر الحسابات المتغيّرة فقط (القيمة 0 تحذف الخلية في الخادم). */
export function dirtyCells(current: Grid, saved: Grid, scope: "org" | number): BudgetCell[] {
  const out: BudgetCell[] = []; const ids = new Set<number>([...current.keys(), ...saved.keys()]);
  for (const id of ids) {
    if (same(current.get(id), saved.get(id))) continue;
    const row = current.get(id) ?? Array<number>(12).fill(0);
    for (let m = 1; m <= 12; m++) out.push({ account_id: id, branch_id: scope === "org" ? null : scope, month: m, amount: r2(row[m - 1] || 0) });
  }
  return out;
}
export const dirtyCount = (current: Grid, saved: Grid): number => { let n = 0; for (const id of new Set<number>([...current.keys(), ...saved.keys()])) if (!same(current.get(id), saved.get(id))) n++; return n; };

/** تعبئة من فعلي سنة سابقة مع نسبة زيادة/نقص. تتجاهل الحسابات بلا حركة. */
export function prefillFromActuals(prevActuals: Map<string, number>, accounts: BAccount[], pct: number): Grid {
  const g: Grid = new Map(); const f = 1 + (Number(pct) || 0) / 100;
  for (const a of accounts) {
    if (!isBudgetable(a)) continue;
    const row = Array.from({ length: 12 }, (_, i) => r2((prevActuals.get(`${a.id}|${i + 1}`) || 0) * f));
    if (row.some((x) => x !== 0)) g.set(a.id, row);
  }
  return g;
}

/** أرقام مُدخَلة بأي أرقام (هندية/إنجليزية) وبفاصلة عشرية أو عربية. غير الصالح ⇒ 0. */
export function parseAmount(s: string): number {
  const t = String(s ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,]/g, ".").replace(/[^\d.-]/g, "");
  const n = Number(t); return Number.isFinite(n) ? r2(n) : 0;
}
