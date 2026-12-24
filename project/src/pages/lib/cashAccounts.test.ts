import { describe, expect, it } from "vitest";
import { branchCashOptions, cashBankOptions } from "./cashAccounts";
import type { GLAccount, GLTreasury } from "./accountingDb";

const acc = (id: number, code: string, name: string, extra: Partial<GLAccount> = {}): GLAccount => ({ id, code, name, type: "asset", is_group: false, is_active: true, ...extra } as unknown as GLAccount);
const tre = (id: number, account_id: number, name: string, branch_id: number | null, kind = "cash"): GLTreasury => ({ id, account_id, name, branch_id, kind, is_active: true } as unknown as GLTreasury);

// حسابات منشأة بثلاثة فروع: كل فرع خزنة وبنك
const accounts = [
  acc(51, "110101", "خزنة دلة"), acc(56, "110102", "خزنة الثقبة"), acc(57, "110103", "خزنة الخضرية"),
  acc(484, "110201", "بنك دلة SNB"), acc(490, "110202", "بنك الثقبة"), acc(803, "110203", "بنك الاهلي"),
];
const all = [tre(1, 51, "خزنة دلة", 73), tre(2, 56, "خزنة الثقبة", 72), tre(3, 57, "خزنة الخضرية", 80),
  tre(6, 484, "بنك دلة", 73, "bank"), tre(7, 490, "بنك الثقبة", 72, "bank"), tre(10, 803, "بنك الاهلي", 80, "bank")];
const forBranch = (b: number, ts = all) => ts.filter((t) => t.branch_id == null || t.branch_id === b);
const ids = (o: { id: number }[]) => o.map((x) => x.id).sort((a, b) => a - b);

describe("قائمة الخزنة/البنك للفرع", () => {
  it("السلوك القديم: خزن الفروع الأخرى تظهر كحسابات غير مسجَّلة", () => {
    const o = cashBankOptions(accounts, forBranch(72));
    expect(ids(o)).toEqual([51, 56, 57, 484, 490, 803]);
    expect(o.filter((x) => !x.backed)).toHaveLength(4);
  });
  it("branchOnly: خزن الفرع وبنوكه فقط", () => {
    expect(ids(cashBankOptions(accounts, forBranch(72), "all", { branchOnly: true }))).toEqual([56, 490]);
    expect(ids(cashBankOptions(accounts, forBranch(73), "all", { branchOnly: true }))).toEqual([51, 484]);
  });
  it("موظف الفرع (لا يرى خزن غيره أصلًا): النتيجة نفسها", () => {
    const seen = all.filter((t) => t.branch_id === 72); // RLS تُخفي البقية
    expect(ids(cashBankOptions(accounts, seen, "all", { branchOnly: true }))).toEqual([56, 490]);
  });
  it("خزنة مشتركة بلا فرع تظهر لكل الفروع", () => {
    const shared = [...all, tre(20, 57, "خزنة المنشأة", null)];
    expect(ids(cashBankOptions(accounts, forBranch(72, shared), "all", { branchOnly: true }))).toEqual([56, 57, 490]);
  });
  it("فرع بلا أي خزنة مرتبطة: لا تُفرَّغ قائمته (يبقى السلوك القديم)", () => {
    const o = cashBankOptions(accounts, forBranch(99), "all", { branchOnly: true });
    expect(ids(o)).toEqual([51, 56, 57, 484, 490, 803]);
  });
  it("خزنة غير نشطة أو على حساب تجميعي لا تظهر", () => {
    const ts = [{ ...tre(2, 56, "خزنة الثقبة", 72), is_active: false } as GLTreasury, tre(7, 490, "بنك الثقبة", 72, "bank")];
    expect(ids(cashBankOptions(accounts, ts, "all", { branchOnly: true }))).toEqual([490]);
  });
  it("want=bank مع branchOnly: بنوك الفرع فقط", () => {
    expect(ids(cashBankOptions(accounts, forBranch(72), "bank", { branchOnly: true }))).toEqual([490]);
  });
  it("بدون branchOnly لا يتغير شيء لبقية الصفحات", () => {
    expect(cashBankOptions(accounts, forBranch(72), "bank").length).toBe(3);
  });
});

describe("branchCashOptions (المشتريات ومدفوعات الموردين)", () => {
  it("فرع محدد: خزنته وبنكه فقط", () => {
    expect(ids(branchCashOptions(accounts, all, 72))).toEqual([56, 490]);
    expect(ids(branchCashOptions(accounts, all, 73, "bank"))).toEqual([484]);
  });
  it("خزنة عامة (بلا فرع) تظهر لكل فرع", () => {
    const ts = [...all, tre(20, 803, "بنك مركزي", null, "bank")];
    expect(ids(branchCashOptions(accounts, ts, 72))).toEqual([56, 490, 803]);
  });
  it("بلا فرع (null): القائمة كاملة كما كانت", () => {
    expect(ids(branchCashOptions(accounts, all, null))).toEqual(ids(cashBankOptions(accounts, all)));
  });
  it("فرع بلا خزنة مرتبطة: لا تُفرَّغ قائمته", () => {
    expect(ids(branchCashOptions(accounts, all, 99))).toEqual([51, 56, 57, 484, 490, 803]);
  });
});
