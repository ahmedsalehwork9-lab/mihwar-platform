import { describe, expect, it } from "vitest";
import { buildBranchComparison } from "./branchCompare";
import type { GLAccount } from "../../lib/accountingDb";
import type { StmtEntry } from "./statementsLogic";

const A = (id: number, code: string, name: string, type: GLAccount["type"]): GLAccount => ({ id, code, name, type, is_group: false, is_active: true, parent_id: null, organization_id: 1 } as GLAccount);
const accs = [A(1, "4101", "المبيعات دلة", "revenue"), A(2, "4102", "مبيعات الثقبة", "revenue"), A(3, "4106", "مردودات مبيعات الثقبة", "revenue"), A(4, "5103", "تكلفة مبيعات دلة", "expense"), A(5, "5104", "تكلفة مبيعات الثقبة", "expense"), A(6, "5213", "مصروفات بيعية", "expense"), A(7, "1101", "صندوق", "asset")];
const by = new Map(accs.map((a) => [a.id, a] as const));
const E = (id: number, date: string, lines: StmtEntry["lines"], x: Partial<StmtEntry> = {}): StmtEntry => ({ id, date, status: "posted", lines, ...x } as StmtEntry);
const entries: StmtEntry[] = [
  E(1, "2026-12-01", [{ account_id: 7, debit: 115, credit: 0, branch_id: 73 }, { account_id: 1, debit: 0, credit: 100, branch_id: 73 }]),
  E(2, "2026-12-02", [{ account_id: 2, debit: 0, credit: 300, branch_id: 72 }, { account_id: 5, debit: 120, credit: 0, branch_id: 72 }]),
  E(3, "2026-12-03", [{ account_id: 3, debit: 30, credit: 0, branch_id: 72 }]),
  E(4, "2026-12-04", [{ account_id: 6, debit: 50, credit: 0, branch_id: 73 }, { account_id: 6, debit: 10, credit: 0, branch_id: null }]),
  E(5, "2026-12-05", [{ account_id: 1, debit: 0, credit: 999, branch_id: 73 }], { entry_type: "closing" }),
  E(6, "2026-12-06", [{ account_id: 1, debit: 0, credit: 777, branch_id: 73 }], { status: "draft" }),
  E(7, "2025-12-01", [{ account_id: 1, debit: 0, credit: 555, branch_id: 73 }]),
];

describe("قائمة الدخل المقارنة بين الفروع", () => {
  const c = buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, [73, 72, 80]);
  it("أرقام كل فرع", () => {
    expect(c.figures["73"]).toMatchObject({ sales: 100, returns: 0, cogs: 0, opex: 50, net: 50 });
    expect(c.figures["72"]).toMatchObject({ sales: 300, returns: 30, netRevenue: 270, cogs: 120, grossProfit: 150, net: 150 });
    expect(c.figures["80"].net).toBe(0);
  });
  it("القيد بلا فرع يذهب إلى «غير موزّع» ولا يتكرر في الفروع", () => {
    expect(c.hasUnallocated).toBe(true); expect(c.figures["u"].opex).toBe(10);
    expect(c.cols.map((x) => x.key)).toEqual(["73", "72", "80", "u"]);
  });
  it("مجموع الأعمدة = الإجمالي", () => {
    const sum = (k: "sales" | "returns" | "cogs" | "opex" | "net") => Math.round(Object.values(c.figures).reduce((s, f) => s + f[k], 0) * 100) / 100;
    for (const k of ["sales", "returns", "cogs", "opex", "net"] as const) expect(sum(k)).toBe(c.total[k]);
    expect(c.total.net).toBe(190);
  });
  it("قيود الإقفال والمسودات والفترة الأخرى مستبعدة؛ والمسودات تُضمّن عند الطلب", () => {
    expect(c.total.sales).toBe(400);
    const d = buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", true, [73, 72, 80]);
    expect(d.total.sales).toBe(400 + 777);
  });
  it("الهوامش، وبلا إيراد لا هامش", () => {
    expect(c.figures["72"].grossMargin).toBeCloseTo(55.6, 1); expect(c.figures["73"].grossMargin).toBe(100);
    expect(c.figures["80"].grossMargin).toBeNull();
  });
  it("لا «غير موزّع» إن لم يوجد", () => {
    const n = buildBranchComparison(entries.filter((e) => e.id !== 4), by, "2026-12-01", "2026-12-31", false, [73, 72]);
    expect(n.hasUnallocated).toBe(false); expect(n.cols.map((x) => x.key)).toEqual(["73", "72"]);
  });
  it("فرع خارج القائمة يُحسب «غير موزّع»", () => {
    const n = buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, [72]);
    expect(n.figures["u"].sales).toBe(100); expect(n.total.sales).toBe(400);
  });
});

describe("اختيار فروع معينة للعرض", () => {
  const ids = [73, 72, 80];
  it("المختار فقط يظهر، والإجمالي = مجموع المختار، والفرع غير المختار لا يصير «غير موزّع»", () => {
    const c = buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], [72]);
    expect(c.cols.map((x) => x.key)).toEqual(["72", "u"]);   // 72 + القيد بلا فرع
    expect(c.total.sales).toBe(300);                          // دلة (100) مستبعد وليس موزَّعًا
    expect(c.figures["u"].sales).toBe(0); expect(c.figures["u"].opex).toBe(10);
  });
  it("اختيار فرعين، وconst include=null يعني الكل", () => {
    expect(buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], [73, 72]).total.sales).toBe(400);
    expect(buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], null).total.sales).toBe(400);
  });
  it("اختيار فارغ: لا فروع، يبقى غير الموزّع فقط", () => {
    const c = buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], []);
    expect(c.cols.every((x) => x.unallocated)).toBe(true); expect(c.total.sales).toBe(0);
  });
});

describe("اختيار فروع معينة للعرض", () => {
  const ids = [73, 72, 80];
  it("المختار فقط يظهر، والإجمالي = مجموع المختار، والفرع غير المختار لا يصير «غير موزّع»", () => {
    const c = buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], [72]);
    expect(c.cols.map((x) => x.key)).toEqual(["72", "u"]);
    expect(c.total.sales).toBe(300);
    expect(c.figures["u"].sales).toBe(0); expect(c.figures["u"].opex).toBe(10);
  });
  it("اختيار فرعين، و null يعني الكل", () => {
    expect(buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], [73, 72]).total.sales).toBe(400);
    expect(buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], null).total.sales).toBe(400);
  });
  it("اختيار فارغ: لا فروع، يبقى غير الموزّع فقط", () => {
    const c = buildBranchComparison(entries, by, "2026-12-01", "2026-12-31", false, ids, ["closing"], []);
    expect(c.cols.every((x) => x.unallocated)).toBe(true); expect(c.total.sales).toBe(0);
  });
});
