import { describe, expect, it } from "vitest";
import { customerAccountNames, journalSales, type JEntry } from "./journalSales";
import { aggregateAnalytics, withTotalRow } from "./reportsLogic";

const accounts = [{ id: 1, code: "1103", name: "العملاء", is_group: true }, { id: 2, code: "110301", name: "شركة سراكو" }, { id: 3, code: "110302", name: "مركز", is_group: true }, { id: 4, code: "11030201", name: "ورشة" }, { id: 9, code: "1101", name: "صندوق" }];
const entry = (id: number, lines: JEntry["lines"], branch: number | null = null): JEntry => ({ id, date: "2026-12-05", status: "posted", branch_id: branch, lines });
describe("عملاء من القيود", () => {
  it("يستخرج الحسابات الفرعية فقط", () => { expect([...customerAccountNames(accounts).values()]).toEqual(["شركة سراكو", "ورشة"]); });
  it("بيع آجل مختلط: العميل ومبلغه = مدينه فقط، وفرع الإيراد عند غياب فرع الرأس", () => {
    const e = entry(10, [{ account_id: 9, debit: 100, credit: 0 }, { account_id: 2, debit: 50, credit: 0 }, { account_id: 50, debit: 0, credit: 130.43, branch_id: 72 }, { account_id: 60, debit: 0, credit: 19.57 }]);
    const [s] = journalSales([e], new Set([50]), new Set([60]), new Set(), "2026-12-01", "2026-12-31", null, customerAccountNames(accounts));
    expect(s.customer_name).toBe("شركة سراكو"); expect(s.customer_amount).toBe(50); expect(s.branch_id).toBe(72); expect(s.total).toBe(150);
    const agg = aggregateAnalytics([s], [], "2026-12-01", "2026-12-31");
    expect(agg.customers).toEqual([{ name: "شركة سراكو", total: 50 }]); expect(agg.branchRows[0].branch_id).toBe(72);
  });
  it("بيع نقدي بلا عميل", () => {
    const e = entry(11, [{ account_id: 9, debit: 100, credit: 0 }, { account_id: 50, debit: 0, credit: 100 }]);
    const [s] = journalSales([e], new Set([50]), new Set(), new Set(), "2026-12-01", "2026-12-31", null, customerAccountNames(accounts));
    expect(s.customer_name).toBeNull();
  });
  it("فرع الرأس يتقدّم على فرع السطر", () => {
    const e = entry(12, [{ account_id: 9, debit: 10, credit: 0 }, { account_id: 50, debit: 0, credit: 10, branch_id: 72 }], 73);
    expect(journalSales([e], new Set([50]), new Set(), new Set(), "2026-12-01", "2026-12-31", null)[0].branch_id).toBe(73);
  });
});
describe("withTotalRow", () => {
  it("يجمع الأعمدة ويضيف الصف في الآخر", () => {
    const r = withTotalRow([{ name: "أ", a: 1.1, b: 2 }, { name: "ب", a: 2.2, b: 3 }], "الإجمالي", ["a", "b"]);
    expect(r).toHaveLength(3); expect(r[2]).toMatchObject({ name: "الإجمالي", a: 3.3, b: 5 });
  });
  it("صف واحد أو فارغ: بلا إجمالي", () => { expect(withTotalRow([{ name: "أ", a: 1 }], "T", ["a"])).toHaveLength(1); expect(withTotalRow([], "T", ["a"])).toHaveLength(0); });
});
