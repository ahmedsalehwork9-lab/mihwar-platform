import { describe, expect, it } from "vitest";
import { deltaLines, desiredNet, formAmount, groupHolders, isBalanced, moveAmount, netByAccount, postableDescendants, toForm, type Nature } from "./openingLogic";

const nat = (m: Record<number, Nature>) => (id: number): Nature => m[id] ?? "debit";
const E = (lines: [number, number, number][], extra: object = {}) => ({ status: "posted", lines: lines.map(([a, d, c]) => ({ account_id: a, debit: d, credit: c })), ...extra });

describe("netByAccount — مجموع كل القيود الافتتاحية (حالتك: قيدان على 2101)", () => {
  it("يجمع القيدين بدل أخذ الأخير", () => {
    const n = netByAccount([E([[2101, 0, 10000], [3000, 10000, 0]]), E([[2101, 0, 10172.21], [3000, 10172.21, 0]])]);
    expect(n.get(2101)).toBe(-20172.21); expect(n.get(3000)).toBe(20172.21);
  });
  it("يتجاهل المسودة والمعكوس وقيد العكس", () => {
    const n = netByAccount([E([[1, 100, 0]], { status: "draft" }), E([[1, 50, 0]], { reversed_by: 9 }), E([[1, 0, 50]], { reversed_of: 8 }), E([[1, 7, 0]])]);
    expect(n.get(1)).toBe(7);
  });
  it("يحذف الصفر ويقرّب لهللة", () => {
    const n = netByAccount([E([[1, 0.1, 0], [2, 0.2, 0]]), E([[1, 0, 0.1], [2, 0, 0.2]])]);
    expect(n.size).toBe(0);
  });
});

describe("حقول الإدخال", () => {
  const nature = nat({ 2101: "credit" });
  it("الاتجاه الطبيعي موجب وعكسه سالب", () => {
    expect(formAmount(-100, "credit")).toBe(100); expect(formAmount(100, "credit")).toBe(-100); expect(formAmount(100, "debit")).toBe(100);
    expect(toForm(new Map([[2101, -20172.21], [1101, 5]]), nature)).toEqual({ 2101: "20172.21", 1101: "5" });
  });
  it("desiredNet يسدّ الفرق في الموازنة", () => {
    const { net, plug } = desiredNet({ 1101: "1000", 2101: "400" }, nature, 3000);
    expect(plug).toBe(600); expect(net.get(3000)).toBe(-600);
  });
  it("قيم غير صالحة أو صفر تُتجاهل", () => {
    expect(desiredNet({ 1: "abc", 2: "0", 3: "" }, nat({}), 9).net.size).toBe(0);
  });
});

describe("deltaLines — تعديل بلا حذف", () => {
  const nature = nat({ 2101: "credit", 3000: "credit" });
  const current = netByAccount([E([[2101, 0, 10000], [3000, 10000, 0]]), E([[2101, 0, 10172.21], [3000, 10172.21, 0]])]);
  it("تصحيح 20172.21 إلى 10172.21 = سطران بفرق 10000 ومتوازن", () => {
    const { net } = desiredNet({ 2101: "10172.21", 3000: "-10172.21" }, nature, null);
    const d = deltaLines(current, net);
    expect(d).toEqual([{ account_id: 2101, debit: 10000, credit: 0 }, { account_id: 3000, debit: 0, credit: 10000 }]);
    expect(isBalanced(d)).toBe(true);
  });
  it("لا تغيير = لا سطور", () => { expect(deltaLines(current, new Map(current))).toEqual([]); });
  it("إعادة الحفظ مرتين لا تُكرّر (idempotent)", () => {
    const { net } = desiredNet({ 2101: "10172.21", 3000: "-10172.21" }, nature, null);
    const after = netByAccount([E([[2101, 0, 10000], [3000, 10000, 0]]), E([[2101, 0, 10172.21], [3000, 10172.21, 0]]), E(deltaLines(current, net).map((l) => [l.account_id, l.debit, l.credit] as [number, number, number]))]);
    expect(deltaLines(after, net)).toEqual([]);
  });
  it("حساب جديد وحساب مُصفَّر", () => {
    const d = deltaLines(new Map([[1, 100], [2, -100]]), new Map([[1, 0], [3, 50], [2, -50]]));
    expect(d.find((l) => l.account_id === 1)).toEqual({ account_id: 1, debit: 0, credit: 100 });
    expect(d.find((l) => l.account_id === 3)).toEqual({ account_id: 3, debit: 50, credit: 0 });
    expect(d.find((l) => l.account_id === 2)).toEqual({ account_id: 2, debit: 50, credit: 0 });
  });
});

describe("نقل الرصيد من تجميعي إلى فرعي", () => {
  const accs = [{ id: 1, type: "liability", is_group: true }, { id: 2, type: "liability", is_group: false, parent_id: 1, is_active: true }, { id: 3, type: "liability", is_group: true, parent_id: 1 }, { id: 4, type: "liability", is_group: false, parent_id: 3, is_active: true }, { id: 5, type: "liability", is_group: false, parent_id: 1, is_active: false }, { id: 6, type: "asset", is_group: false }];
  it("groupHolders + postableDescendants", () => {
    expect(groupHolders(accs, new Map([[1, -5], [6, 3]])).map((a) => a.id)).toEqual([1]);
    expect(postableDescendants(accs, 1).map((a) => a.id).sort()).toEqual([2, 4]);
  });
  it("moveAmount يصفّر المصدر ويجمع في الهدف", () => {
    expect(moveAmount({ 1: "20172.21", 2: "100" }, 1, 2)).toEqual({ 2: "20272.21" });
    expect(moveAmount({ 1: "5" }, 1, 1)).toEqual({ 1: "5" });
  });
});
