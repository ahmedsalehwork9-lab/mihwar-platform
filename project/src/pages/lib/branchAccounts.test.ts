import { describe, expect, it } from "vitest";
import { defaultRevenueAccountId, posRevenueAccountId, salesReturnsCandidates } from "./branchAccounts";
import type { GLAccount } from "./accountingDb";

const A = (id: number, code: string, name: string, branch_id: number | null = null, extra: Partial<GLAccount> = {}): GLAccount =>
  ({ id, code, name, type: "revenue", is_group: false, is_active: true, parent_id: null, organization_id: 1, branch_id, ...extra } as GLAccount);

const accs = [
  A(1, "4101", "المبيعات دلة", 73), A(2, "4102", "مبيعات الثقبة", 72), A(3, "4103", "مبيعات الخضرية", 80),
  A(4, "4104", "مردودات المبيعات"),
  A(5, "4105", "مردودات مبيعات دلة", 73), A(6, "4106", "مردودات مبيعات الثقبة", 72), A(7, "4107", "مردودات مبيعات الخضرية", 80),
];
const map = [{ branch_id: null, role: "revenue", account_id: 1 }, { branch_id: 72, role: "revenue", account_id: 2 }, { branch_id: 80, role: "revenue", account_id: 3 }];

describe("مردودات المبيعات لكل فرع", () => {
  it("حساب الفرع وحده", () => { expect(salesReturnsCandidates(accs, 72).map((a) => a.id)).toEqual([6]); expect(salesReturnsCandidates(accs, 80).map((a) => a.id)).toEqual([7]); });
  it("فرع بلا حساب مخصص: المشترك فقط (لا حسابات فروع أخرى)", () => { expect(salesReturnsCandidates(accs, 99).map((a) => a.id)).toEqual([4]); expect(salesReturnsCandidates(accs, null).map((a) => a.id)).toEqual([4]); });
  it("حساب غير نشط أو تجميعي لا يظهر", () => {
    const l = [A(6, "4106", "مردودات مبيعات الثقبة", 72, { is_active: false }), A(4, "4104", "مردودات المبيعات")];
    expect(salesReturnsCandidates(l, 72).map((a) => a.id)).toEqual([4]);
  });
});

describe("إيراد الفرع الافتراضي", () => {
  it("من الربط ثم من الحساب المخصص", () => {
    expect(defaultRevenueAccountId(accs, map, 72)).toBe(2);
    expect(defaultRevenueAccountId(accs, [], 80)).toBe(3);   // بلا ربط: حساب الفرع (ليس المردودات)
  });
  it("فرع بلا ربط ولا حساب: ربط المنشأة", () => { expect(defaultRevenueAccountId(accs, map, 99)).toBe(1); });
  it("بلا ربط ولا حساب فرع: لا شيء (لا تخمين)", () => { expect(defaultRevenueAccountId(accs, [], 99)).toBeNull(); });
  it("نقطة البيع: ربط الفرع، وإلا حساب الفرع، وإلا أول إيراد غير مردودات", () => {
    expect(posRevenueAccountId(accs, map, 72)).toBe(2);
    expect(posRevenueAccountId(accs, [], 80)).toBe(3);
    expect(posRevenueAccountId([A(9, "4100", "مبيعات"), A(4, "4104", "مردودات المبيعات")], [], 5)).toBe(9);
  });
  it("ربط يشير لحساب غير موجود/غير نشط يسقط للاحتياطي", () => {
    expect(posRevenueAccountId(accs, [{ branch_id: 72, role: "revenue", account_id: 999 }], 72)).toBe(2);
  });
});

import { revenueOptionsForUser } from "./branchAccounts";
describe("قائمة الإيراد لمستخدم الفرع", () => {
  it("مقفل: إيراد فرعه فقط بلا مردودات ولا فروع أخرى", () => {
    expect(revenueOptionsForUser(accs, 72, true).map((a) => a.id)).toEqual([2]);
    expect(revenueOptionsForUser(accs, 80, true).map((a) => a.id)).toEqual([3]);
  });
  it("مقفل وفرعه بلا حساب مخصص: المشتركة غير المردودات فقط", () => {
    const l = [...accs, A(10, "4100", "مبيعات عامة")];
    expect(revenueOptionsForUser(l, 99, true).map((a) => a.id)).toEqual([10]);
    expect(revenueOptionsForUser(accs, null, true)).toEqual([]);
  });
  it("غير مقفل (محاسب/مالك): القائمة كاملة", () => { expect(revenueOptionsForUser(accs, 72, false)).toHaveLength(7); });
});
