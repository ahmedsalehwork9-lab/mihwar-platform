import { describe, expect, it } from "vitest";
import { buildReturn, classifyEntries, EMPTY_MANUAL, isAdvanceAccount, presetRange, type VEntry, type VLine } from "./vatLogic";
import type { GLAccount } from "../../lib/accountingDb";

const A = (id: number, code: string, type: string, is_group = false): GLAccount => ({ id, organization_id: 1, code, name: code, parent_id: null, type, is_group, is_active: true } as unknown as GLAccount);
const accounts = [A(1, "1101", "asset"), A(2, "110301", "asset"), A(8, "1106", "asset"), A(20, "2103", "liability"), A(30, "4101", "revenue"), A(31, "4104", "revenue"), A(40, "5201", "expense"), A(41, "110401", "asset"), A(50, "210101", "liability"), A(60, "1102", "asset")];
const vat = { out: new Set([20]), inp: new Set([8]) };
const E = (id: number, o: Partial<VEntry> = {}): VEntry => ({ id, entry_no: id, entry_year: 2026, date: "2026-11-10", entry_type: "sales", branch_id: null, ...o });
const L = (entry_id: number, account_id: number, debit: number, credit: number): VLine => ({ entry_id, account_id, debit, credit, branch_id: null });
const cls = (es: VEntry[], ls: VLine[]) => classifyEntries(es, ls, accounts, vat);

describe("classifyEntries", () => {
  it("sale with 15% VAT → base and VAT, no flags", () => {
    const [r] = cls([E(1)], [L(1, 1, 115, 0), L(1, 30, 0, 100), L(1, 20, 0, 15)]);
    expect(r.salesBase).toBe(100); expect(r.outVat).toBe(15); expect(r.flags).toEqual([]);
  });
  it("sales return recorded as general entry → adjustment (negative) and negative VAT", () => {
    const [r] = cls([E(2, { entry_type: "general" })], [L(2, 31, 40, 0), L(2, 20, 6, 0), L(2, 2, 0, 46)]);
    expect(r.salesBase).toBe(0); expect(r.salesAdj).toBe(-40); expect(r.outVat).toBe(-6); expect(r.flags).toEqual([]);
  });
  it("off-rate sale is flagged", () => {
    const [r] = cls([E(3)], [L(3, 1, 110, 0), L(3, 30, 0, 100), L(3, 20, 0, 10)]); expect(r.flags).toContain("rate");
  });
  it("revenue without VAT → no_vat_sale bucket, not in the taxable base", () => {
    const [r] = cls([E(4)], [L(4, 1, 50, 0), L(4, 30, 0, 50)]); expect(r.noVatSales).toBe(50); expect(r.salesBase).toBe(0); expect(r.flags).toContain("no_vat_sale");
  });
  it("VAT settlement payment (Dr 2103 / Cr bank) has no base → excluded from the return", () => {
    const [r] = cls([E(5, { entry_type: "settlement" })], [L(5, 20, 500, 0), L(5, 60, 0, 500)]);
    expect(r.vatOnly).toBe(true); expect(r.vatOnlyAmount).toBe(-500); expect(r.outVat).toBe(0);
  });
  it("purchase with input VAT → base is expense/asset only, not bank/supplier", () => {
    const [r] = cls([E(6, { entry_type: "purchases" })], [L(6, 40, 200, 0), L(6, 8, 30, 0), L(6, 50, 0, 230)]);
    expect(r.purchBase).toBe(200); expect(r.inVat).toBe(30); expect(r.flags).toEqual([]);
  });
  it("inventory purchase counts as base; purchase return is an adjustment", () => {
    const [p, q] = cls([E(7, { entry_type: "purchases" }), E(8, { entry_type: "purchases" })], [L(7, 41, 100, 0), L(7, 8, 15, 0), L(7, 60, 0, 115), L(8, 41, 0, 20), L(8, 8, 0, 3), L(8, 60, 23, 0)]);
    expect(p.purchBase).toBe(100); expect(q.purchAdj).toBe(-20); expect(q.inVat).toBe(-3);
  });
  it("opening entries are ignored", () => {
    expect(cls([E(9, { entry_type: "opening" })], [L(9, 30, 0, 10), L(9, 1, 10, 0)])).toEqual([]);
  });
});

describe("buildReturn", () => {
  const rows = cls([E(1), E(2, { entry_type: "general" }), E(4), E(5, { entry_type: "settlement" }), E(6, { entry_type: "purchases" })],
    [L(1, 1, 115, 0), L(1, 30, 0, 100), L(1, 20, 0, 15), L(2, 31, 40, 0), L(2, 20, 6, 0), L(2, 2, 0, 46), L(4, 1, 50, 0), L(4, 30, 0, 50), L(5, 20, 500, 0), L(5, 60, 0, 500), L(6, 40, 200, 0), L(6, 8, 30, 0), L(6, 50, 0, 230)]);
  it("box 1 shows amount, adjustment and net VAT; totals and net due", () => {
    const r = buildReturn(rows, EMPTY_MANUAL, 0);
    expect(r.b1).toEqual({ amount: 100, adj: -40, vat: 9 }); expect(r.b7).toEqual({ amount: 200, adj: 0, vat: 30 });
    expect(r.totalOutput).toBe(9); expect(r.totalInput).toBe(30); expect(r.netThisPeriod).toBe(-21); expect(r.netDue).toBe(-21);
  });
  it("settlement is excluded and reported; unclassified no-VAT sales are surfaced", () => {
    const r = buildReturn(rows, EMPTY_MANUAL, 0);
    expect(r.excludedCount).toBe(1); expect(r.excludedVat).toBe(-500); expect(r.noVatSales).toBe(50); expect(r.unallocated).toBe(50);
  });
  it("manual allocation clears the unallocated amount and feeds the totals", () => {
    const r = buildReturn(rows, { ...EMPTY_MANUAL, b3Amount: 30, b5Amount: 20 }, 0);
    expect(r.unallocated).toBe(0); expect(r.b6.amount).toBe(150); expect(r.b3.amount).toBe(30);
  });
  it("reverse charge adds to output and to input; corrections and prior balance flow into net due", () => {
    const r = buildReturn(rows, { ...EMPTY_MANUAL, b9Amount: 100, b9Vat: 15, corrections: 2 }, 40);
    expect(r.totalOutput).toBe(24); expect(r.totalInput).toBe(45); expect(r.netThisPeriod).toBe(-19); expect(r.netDue).toBe(21);
  });
  it("counts rate-flagged entries", () => {
    const r = buildReturn(cls([E(3)], [L(3, 1, 110, 0), L(3, 30, 0, 100), L(3, 20, 0, 10)]), EMPTY_MANUAL, 0); expect(r.flagged).toBe(1);
  });
});

describe("presetRange", () => {
  it("month / last month / quarter / last quarter (incl. year boundary)", () => {
    expect(presetRange("month", "2026-12-22")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("lastMonth", "2026-01-10")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(presetRange("quarter", "2026-12-22")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(presetRange("lastQuarter", "2026-02-01")).toEqual({ from: "2025-10-01", to: "2025-12-31" });
    expect(presetRange("lastQuarter", "2026-12-22")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  });
});

import { splitCorrected } from "./vatLogic";
describe("splitCorrected (entry + reversal pairs)", () => {
  const sale = [L(1, 1, 115, 0), L(1, 30, 0, 100), L(1, 20, 0, 15)];
  const mirror = [L(2, 1, 0, 115), L(2, 30, 100, 0), L(2, 20, 15, 0)];
  const pair = [E(1, { reversed_by: 2 }), E(2, { entry_type: "general", reversed_of: 1 })];
  it("a mirrored pair in the period is dropped from the return and the flags", () => {
    const rows = cls(pair, [...sale, ...mirror]); expect(rows).toHaveLength(2);
    const s = splitCorrected(rows, pair); expect(s.kept).toEqual([]); expect(s.excluded).toHaveLength(2); expect(s.pairs).toBe(1);
    expect(buildReturn(s.kept, EMPTY_MANUAL, 0).b1).toEqual({ amount: 0, adj: 0, vat: 0 });
  });
  it("a reversal that is not an exact mirror keeps both legs", () => {
    const off = [L(2, 1, 0, 100), L(2, 30, 100, 0), L(2, 20, 0, 0)]; const rows = cls(pair, [...sale, ...off]);
    expect(splitCorrected(rows, pair).kept.length).toBe(rows.length);
  });
  it("partner outside the loaded period keeps the entry (a real adjustment of that period)", () => {
    const only = [E(2, { entry_type: "general", reversed_of: 1 })]; const rows = cls(only, mirror);
    const s = splitCorrected(rows, only); expect(s.kept).toHaveLength(1); expect(s.pairs).toBe(0);
  });
  it("totals are unchanged by the exclusion (pairs net to zero)", () => {
    const extra = [E(3), ...pair]; const ls = [...sale, ...mirror, L(3, 1, 230, 0), L(3, 30, 0, 200), L(3, 20, 0, 30)];
    const rows = cls(extra, ls); const a = buildReturn(rows, EMPTY_MANUAL, 0); const b = buildReturn(splitCorrected(rows, extra).kept, EMPTY_MANUAL, 0);
    expect(b.netThisPeriod).toBe(a.netThisPeriod); expect(b.b1.amount + b.b1.adj).toBe(a.b1.amount + a.b1.adj); expect(b.b1.amount).toBe(200); expect(a.b1.amount).toBe(300);
  });
});
describe("wrong VAT account detection", () => {
  it("sales return whose VAT was debited to input VAT", () => {
    const [r] = cls([E(10, { entry_type: "general" })], [L(10, 31, 100, 0), L(10, 8, 15, 0), L(10, 2, 0, 115)]); expect(r.flags).toContain("wrong_acct"); expect(r.vatOnly).toBe(true);
  });
  it("purchase return whose VAT was credited to output VAT", () => {
    const [r] = cls([E(11, { entry_type: "purchases" })], [L(11, 60, 23, 0), L(11, 41, 0, 20), L(11, 20, 0, 3)]); expect(r.flags).toContain("wrong_acct");
  });
  it("purchase with VAT debited to output VAT", () => {
    const [r] = cls([E(12, { entry_type: "purchases" })], [L(12, 40, 200, 0), L(12, 20, 30, 0), L(12, 60, 0, 230)]); expect(r.flags).toContain("wrong_acct");
  });
  it("normal sale with COGS (expense debit, inventory credit) is NOT flagged", () => {
    const [r] = cls([E(13)], [L(13, 1, 115, 0), L(13, 30, 0, 100), L(13, 20, 0, 15), L(13, 40, 60, 0), L(13, 41, 0, 60)]); expect(r.flags).not.toContain("wrong_acct");
  });
  it("correct sales return and purchase are not flagged; refs reach buildReturn", () => {
    const rows = cls([E(14, { entry_type: "general" }), E(15), E(16, { entry_type: "purchases" })], [L(14, 31, 40, 0), L(14, 20, 6, 0), L(14, 2, 0, 46), L(15, 1, 115, 0), L(15, 30, 0, 100), L(15, 20, 0, 15), L(16, 60, 100, 0), L(16, 8, 5, 0), L(16, 50, 0, 105)]);
    expect(rows.every((x) => !x.flags.includes("wrong_acct"))).toBe(true);
    const bad = cls([E(10, { entry_type: "general" })], [L(10, 31, 100, 0), L(10, 8, 15, 0), L(10, 2, 0, 115)]);
    expect(buildReturn(bad, EMPTY_MANUAL, 0).wrongAcctRefs).toEqual(["JV-2026-0010"]);
  });
});

describe("خصم/تحصيل على سلف الموظفين — خارج نطاق الضريبة", () => {
  const N = (id: number, name: string, type: string, parent_id: number | null = null, is_group = false): GLAccount => ({ id, organization_id: 1, code: String(id), name, parent_id, type, is_group, is_active: true } as unknown as GLAccount);
  const accs = [N(1, "الصندوق", "asset"), N(20, "ضريبة المخرجات", "liability"), N(8, "ضريبة المدخلات", "asset"), N(70, "ايرادات اخري", "revenue"), N(71, "مبيعات", "revenue"),
    N(80, "سلف - محمد الجندي", "asset"), N(81, "عُهد وسلف", "asset", null, true), N(82, "عهدة محمود", "asset", 81), N(83, "السلف", "asset", null, true), N(84, "أحمد", "asset", 83)];
  const vt = { out: new Set([20]), inp: new Set([8]) };
  const E2 = (id: number, o: Partial<VEntry> = {}): VEntry => ({ id, entry_no: id, entry_year: 2026, date: "2026-12-29", entry_type: "general", branch_id: null, ...o });
  const L2 = (entry_id: number, account_id: number, debit: number, credit: number): VLine => ({ entry_id, account_id, debit, credit, branch_id: null });
  const c2 = (es: VEntry[], ls: VLine[]) => classifyEntries(es, ls, accs, vt);

  it("خصم جزاء: مدين سلفة موظف / دائن إيرادات أخرى → خارج النطاق وليس «مبيعات بلا ضريبة»", () => {
    const [r] = c2([E2(509)], [L2(509, 80, 50, 0), L2(509, 70, 0, 50)]);
    expect(r.outOfScope).toBe(50); expect(r.noVatSales).toBe(0); expect(r.flags).toContain("out_of_scope"); expect(r.flags).not.toContain("no_vat_sale");
  });
  it("الإقرار: لا يضاف إلى غير المصنَّف، ويُعدّ ويُجمَع منفصلًا", () => {
    const rows = c2([E2(509), E2(510)], [L2(509, 80, 50, 0), L2(509, 70, 0, 50), L2(510, 80, 50, 0), L2(510, 70, 0, 50)]);
    const r = buildReturn(rows, EMPTY_MANUAL, 0);
    expect(r.noVatSales).toBe(0); expect(r.unallocated).toBe(0); expect(r.outOfScope).toBe(100); expect(r.outOfScopeCount).toBe(2);
  });
  it("عكس الخصم (مدين إيراد / دائن سلفة) خارج النطاق أيضًا، ويُلغى مع أصله", () => {
    const es = [E2(1, { reversed_by: 2 }), E2(2, { reversed_of: 1 })];
    const rows = c2(es, [L2(1, 80, 50, 0), L2(1, 70, 0, 50), L2(2, 70, 50, 0), L2(2, 80, 0, 50)]);
    expect(rows.map((x) => x.outOfScope)).toEqual([50, -50]);
    expect(splitCorrected(rows, es).pairs).toBe(1);
  });
  it("إيراد مقابل النقدية يبقى «مبيعات بلا ضريبة»", () => {
    const [r] = c2([E2(3)], [L2(3, 1, 50, 0), L2(3, 70, 0, 50)]); expect(r.noVatSales).toBe(50); expect(r.outOfScope).toBeUndefined();
  });
  it("سلفة + نقدية في المدين معًا ليس خصمًا صرفًا → يبقى بلا ضريبة", () => {
    const [r] = c2([E2(4)], [L2(4, 80, 30, 0), L2(4, 1, 20, 0), L2(4, 70, 0, 50)]); expect(r.noVatSales).toBe(50); expect(r.outOfScope).toBeUndefined();
  });
  it("العهدة ليست سلفة (حتى لو اسم أبيها «عُهد وسلف»)", () => {
    expect(isAdvanceAccount(accs[6], new Map(accs.map((a) => [a.id, a])))).toBe(false);
    const [r] = c2([E2(5)], [L2(5, 82, 50, 0), L2(5, 70, 0, 50)]); expect(r.noVatSales).toBe(50);
  });
  it("حساب فرعي تحت أب اسمه «السلف» يُعدّ سلفة", () => {
    const [r] = c2([E2(6)], [L2(6, 84, 50, 0), L2(6, 70, 0, 50)]); expect(r.outOfScope).toBe(50);
  });
  it("القيد غير اليدوي (مبيعات) على سلفة يبقى مبيعات بلا ضريبة", () => {
    const [r] = c2([E2(7, { entry_type: "sales" })], [L2(7, 80, 50, 0), L2(7, 71, 0, 50)]); expect(r.noVatSales).toBe(50); expect(r.outOfScope).toBeUndefined();
  });
  it("قيد بضريبة مخرجات لا يُستبعد", () => {
    const [r] = c2([E2(8)], [L2(8, 80, 57.5, 0), L2(8, 71, 0, 50), L2(8, 20, 0, 7.5)]); expect(r.outOfScope).toBeUndefined(); expect(r.salesBase).toBe(50);
  });
});
