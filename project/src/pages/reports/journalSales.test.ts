import { describe, expect, it } from "vitest";
import { descendantsOf, journalSales, ledgerSalesReturns, revenueFamily, type JEntry } from "./journalSales";

const L = (account_id: number, debit: number, credit: number, branch_id: number | null = 1) => ({ account_id, debit, credit, branch_id });
const E = (id: number, date: string, status: string, lines: JEntry["lines"], extra: Partial<JEntry> = {}): JEntry => ({ id, date, status, entry_no: id, entry_year: 2026, branch_id: 1, lines, ...extra });
const REV = new Set([40]), VAT = new Set([21]);

describe("journalSales — مبيعات القيود اليومية", () => {
  it("قيد مبيعات نقدية: صافي + ضريبة = إجمالي", () => {
    const r = journalSales([E(1, "2026-12-03", "posted", [L(10, 1150, 0), L(40, 0, 1000), L(21, 0, 150)])], REV, VAT, new Set(), "2026-12-01", "2026-12-31", null);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ subtotal: 1000, tax_amount: 150, total: 1150, date: "2026-12-03" });
  });
  it("المسودة لا تُحسب", () => {
    expect(journalSales([E(1, "2026-12-03", "draft", [L(10, 100, 0), L(40, 0, 100)])], REV, VAT, new Set(), "2026-12-01", "2026-12-31", null)).toEqual([]);
  });
  it("قيد الفاتورة (مرتبط) لا يتكرر", () => {
    expect(journalSales([E(7, "2026-12-03", "posted", [L(10, 100, 0), L(40, 0, 100)])], REV, VAT, new Set([7]), "2026-12-01", "2026-12-31", null)).toEqual([]);
  });
  it("عكس قيد يدوي يخصم، وعكس قيد فاتورة مستبعد لا يُخصم", () => {
    const manual = E(1, "2026-12-03", "posted", [L(10, 100, 0), L(40, 0, 100)]);
    const revManual = E(2, "2026-12-04", "posted", [L(10, 0, 100), L(40, 100, 0)], { description: "عكس قيد JV-2026-0001" });
    const inv = E(3, "2026-12-03", "posted", [L(10, 50, 0), L(40, 0, 50)]);
    const revInv = E(4, "2026-12-05", "posted", [L(10, 0, 50), L(40, 50, 0)], { description: "عكس قيد JV-2026-0003" });
    const r = journalSales([manual, revManual, inv, revInv], REV, VAT, new Set([3]), "2026-12-01", "2026-12-31", null);
    expect(r.map((x) => x.total)).toEqual([100, -100]);
  });
  it("حدود الفترة والفرع", () => {
    const es = [E(1, "2026-11-30", "posted", [L(40, 0, 10)]), E(2, "2026-12-02", "posted", [L(40, 0, 20, 2)], { branch_id: 2 }), E(3, "2026-12-02", "posted", [L(40, 0, 30, 1)])];
    expect(journalSales(es, REV, VAT, new Set(), "2026-12-01", "2026-12-31", 1).map((x) => x.total)).toEqual([30]);
  });
  it("قيد بلا حساب إيراد يتجاهل", () => {
    expect(journalSales([E(1, "2026-12-03", "posted", [L(10, 100, 0), L(50, 0, 100)])], REV, VAT, new Set(), "2026-12-01", "2026-12-31", null)).toEqual([]);
  });
  it("descendantsOf يضم الأبناء بأي عمق", () => {
    const s = descendantsOf([40], [{ id: 41, parent_id: 40 }, { id: 42, parent_id: 41 }, { id: 99, parent_id: null }]);
    expect([...s].sort()).toEqual([40, 41, 42]);
  });
  it("revenueFamily يضم إخوة الحساب المربوط (مبيعات الفروع والمردودات)", () => {
    const accs = [{ id: 30, parent_id: null }, { id: 31, parent_id: 30 }, { id: 32, parent_id: 30 }, { id: 824, parent_id: 30 }, { id: 50, parent_id: null }];
    expect([...revenueFamily([31], accs)].sort((a, b) => a - b)).toEqual([30, 31, 32, 824]);
  });
  it("ledgerSalesReturns: مدين حسابات المردودات فقط، مُرحّل، ضمن الفترة والفرع", () => {
    const accs = [{ id: 30, parent_id: null, name: "الإيرادات" }, { id: 31, parent_id: 30, name: "مبيعات" }, { id: 824, parent_id: 30, name: "مردودات المبيعات" }];
    const fam = revenueFamily([31], accs);
    const es = [E(1, "2026-12-03", "posted", [L(824, 52.17, 0), L(10, 0, 52.17)]), E(2, "2026-12-04", "draft", [L(824, 999, 0)]), E(3, "2026-11-30", "posted", [L(824, 5, 0)]), E(4, "2026-12-05", "posted", [L(824, 10, 0, 2)], { branch_id: 2 }), E(5, "2026-12-06", "posted", [L(31, 0, 100)])];
    expect(ledgerSalesReturns(es, accs, fam, "2026-12-01", "2026-12-31", null)).toEqual({ amount: 62.17, count: 2 });
    expect(ledgerSalesReturns(es, accs, fam, "2026-12-01", "2026-12-31", 1)).toEqual({ amount: 52.17, count: 1 });
  });
});
