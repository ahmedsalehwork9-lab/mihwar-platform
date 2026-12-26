import { describe, expect, it } from "vitest";
import { aggregateActuals, buildReport, dirtyCells, dirtyCount, gridFromCells, parseAmount, prefillFromActuals, rowTotal, spreadEven, type BAccount, type BudgetCell } from "./budgetLogic";

const acc = (id: number, code: string, type: string, extra: Partial<BAccount> = {}): BAccount => ({ id, code, name: `acc${id}`, type, ...extra });
const A = [acc(1, "4100", "revenue"), acc(2, "5200", "expense"), acc(3, "5000", "expense", { is_group: true }), acc(4, "1100", "asset")];
const types = new Map(A.map((a) => [a.id, a.type]));

describe("budget logic", () => {
  it("spreadEven: المجموع مطابق ويُلقى الفرق على آخر شهر", () => {
    for (const t of [1200, 100, 0.1, 1000.01, 33333.33]) { const s = spreadEven(t); expect(s).toHaveLength(12); expect(Math.round(s.reduce((a, b) => a + b, 0) * 100) / 100).toBe(t); }
    expect(spreadEven(1200).every((x) => x === 100)).toBe(true);
  });
  it("الفعلي بالاتجاه الطبيعي ويتجاهل غير الإيراد والمصروف ويحترم نطاق الفرع", () => {
    const lines = [
      { account_id: 1, debit: 0, credit: 500, month: 1, branch_id: 72 }, { account_id: 1, debit: 100, credit: 0, month: 1, branch_id: 72 },
      { account_id: 2, debit: 300, credit: 0, month: 1, branch_id: 73 }, { account_id: 2, debit: 0, credit: 50, month: 1, branch_id: null },
      { account_id: 4, debit: 999, credit: 0, month: 1, branch_id: 72 },
    ];
    const all = aggregateActuals(lines, types, "all");
    expect(all.get("1|1")).toBe(400); expect(all.get("2|1")).toBe(250); expect(all.has("4|1")).toBe(false);
    expect(aggregateActuals(lines, types, 72).get("1|1")).toBe(400);
    expect(aggregateActuals(lines, types, 72).has("2|1")).toBe(false);
    expect(aggregateActuals(lines, types, "org").get("2|1")).toBe(-50);
  });
  it("التقرير: انحراف الإيراد = فعلي − مقدّر، والمصروف = مقدّر − فعلي، والصافي", () => {
    const cells: BudgetCell[] = [{ account_id: 1, branch_id: null, month: 1, amount: 1000 }, { account_id: 2, branch_id: null, month: 1, amount: 400 }, { account_id: 2, branch_id: null, month: 5, amount: 999 }];
    const act = new Map([["1|1", 1200], ["2|1", 500]]);
    const r = buildReport(A, cells, act, "all", 1, 3);
    const rev = r.revenue[0], exp = r.expense[0];
    expect(rev).toMatchObject({ budget: 1000, actual: 1200, variance: 200, pct: 20 });
    expect(exp).toMatchObject({ budget: 400, actual: 500, variance: -100, pct: -25 });
    expect(r.totals).toMatchObject({ netBudget: 600, netActual: 700, netVariance: 100 });
  });
  it("التقرير يتجاهل الحسابات المجمِّعة وغير الإيراد/المصروف ويتخطّى الصفوف الصفرية، وينطبق نطاق الفرع على الموازنة", () => {
    const cells: BudgetCell[] = [{ account_id: 3, branch_id: null, month: 1, amount: 10 }, { account_id: 4, branch_id: null, month: 1, amount: 10 }, { account_id: 1, branch_id: 72, month: 2, amount: 50 }, { account_id: 1, branch_id: null, month: 2, amount: 70 }];
    expect(buildReport(A, cells, new Map(), "all", 1, 12).revenue[0].budget).toBe(120);
    expect(buildReport(A, cells, new Map(), 72, 1, 12).revenue[0].budget).toBe(50);
    expect(buildReport(A, cells, new Map(), "org", 1, 12).revenue[0].budget).toBe(70);
    expect(buildReport(A, [], new Map(), "all", 1, 12).revenue).toHaveLength(0);
    expect(buildReport(A, cells, new Map(), "all", 12, 1).revenue[0].budget).toBe(120); // نطاق معكوس
  });
  it("pct = null حين لا موازنة", () => {
    const r = buildReport(A, [], new Map([["1|2", 80]]), "all", 1, 12);
    expect(r.revenue[0]).toMatchObject({ budget: 0, actual: 80, variance: 80, pct: null });
  });
  it("الشبكة: القراءة حسب النطاق، والمتغيّر فقط يُرسل بكل أشهره، والصفر يمسح", () => {
    const cells: BudgetCell[] = [{ account_id: 1, branch_id: 72, month: 2, amount: 50 }, { account_id: 1, branch_id: null, month: 2, amount: 70 }];
    const saved = gridFromCells(cells, 72);
    expect(saved.get(1)![1]).toBe(50); expect(rowTotal(saved.get(1))).toBe(50);
    const cur = new Map(saved); expect(dirtyCount(cur, saved)).toBe(0); expect(dirtyCells(cur, saved, 72)).toHaveLength(0);
    cur.set(1, Array(12).fill(0)); cur.set(2, spreadEven(1200));
    expect(dirtyCount(cur, saved)).toBe(2);
    const d = dirtyCells(cur, saved, 72);
    expect(d).toHaveLength(24); expect(d.every((c) => c.branch_id === 72)).toBe(true);
    expect(d.filter((c) => c.account_id === 1).every((c) => c.amount === 0)).toBe(true);
    expect(dirtyCells(cur, saved, "org").every((c) => c.branch_id === null)).toBe(true);
  });
  it("prefillFromActuals: نسبة الزيادة وتجاهل غير المسموح", () => {
    const g = prefillFromActuals(new Map([["1|1", 100], ["1|2", 200], ["4|1", 5], ["3|1", 9]]), A, 10);
    expect(g.get(1)![0]).toBe(110); expect(g.get(1)![1]).toBe(220); expect(g.has(4)).toBe(false); expect(g.has(3)).toBe(false);
  });
  it("parseAmount: أرقام هندية وفاصلة عربية", () => {
    expect(parseAmount("١٬٢٣٤٫٥")).toBe(1234.5);
    expect(parseAmount("١٢٣٫٤٥")).toBe(123.45); expect(parseAmount("abc")).toBe(0); expect(parseAmount("-50")).toBe(-50); expect(parseAmount("12,5")).toBe(12.5);
  });
});
