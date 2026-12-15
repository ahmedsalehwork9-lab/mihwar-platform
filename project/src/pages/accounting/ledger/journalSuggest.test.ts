import { describe, expect, it } from "vitest";
import { distinctiveTokens, lineNoteFor, roleOf, suggestBranch, suggestEntryType, type SugAccount, type SugLine } from "./journalSuggest";

const A = (id: number, type: string, name: string): SugAccount => ({ id, type, name });
const accs = new Map<number, SugAccount>([
  [1, A(1, "asset", "مخزون دلة")], [2, A(2, "asset", "ضريبة القيمة المضافة - مدخلات")], [3, A(3, "asset", "بنك SNB 4906 دلة")],
  [4, A(4, "revenue", "مبيعات دلة")], [5, A(5, "asset", "خزنة دلة")], [6, A(6, "liability", "الموردون")], [7, A(7, "asset", "العملاء")],
  [8, A(8, "revenue", "مرتجعات المبيعات")], [9, A(9, "asset", "مخزون الرياض")], [10, A(10, "expense", "مصروف إيجار")],
]);
const L = (account_id: number, debit = "", credit = ""): SugLine => ({ account_id, debit, credit });
const BR = [{ id: 1, name: "سماء السابعة دلة" }, { id: 2, name: "سماء السابعة الرياض" }];

describe("suggestBranch", () => {
  it("كلمة مميِّزة فقط", () => { expect([...(distinctiveTokens(BR).get(1) ?? [])]).toEqual(["دله"]); });
  it("يقترح فرع دلة من اسم الحساب", () => { expect(suggestBranch([L(4, "", "100"), L(5, "100")], accs, BR)?.id).toBe(1); });
  it("تعارض فرعين → لا اقتراح", () => { expect(suggestBranch([L(1, "50"), L(9, "", "50")], accs, BR)).toBeNull(); });
  it("لا تطابق → لا اقتراح، وفرع واحد → لا اقتراح", () => { expect(suggestBranch([L(10, "5"), L(7, "", "5")], accs, BR)).toBeNull(); expect(suggestBranch([L(1, "5")], accs, [BR[0]])).toBeNull(); });
});

describe("suggestEntryType", () => {
  it("مبيعات: خزنة مدين + إيراد مبيعات دائن", () => { expect(suggestEntryType([L(5, "115"), L(4, "", "100"), L(2, "", "15")], accs)).toBe("sales"); });
  it("مشتريات (مثال الفاتورة): مخزون + ضريبة مدين / بنك دائن", () => { expect(suggestEntryType([L(1, "1900"), L(2, "285"), L(3, "", "2185")], accs)).toBe("purchases"); });
  it("مشتريات آجلة: مورد دائن", () => { expect(suggestEntryType([L(1, "100"), L(6, "", "100")], accs)).toBe("purchases"); });
  it("مرتجع مبيعات", () => { expect(suggestEntryType([L(8, "100"), L(5, "", "100")], accs)).toBe("sales_return"); });
  it("مرتجع مشتريات", () => { expect(suggestEntryType([L(6, "100"), L(1, "", "100")], accs)).toBe("purchase_return"); });
  it("سداد مورد وسند قبض", () => { expect(suggestEntryType([L(6, "100"), L(3, "", "100")], accs)).toBe("payment"); expect(suggestEntryType([L(3, "100"), L(7, "", "100")], accs)).toBe("receipt"); });
  it("غير واضح → null", () => { expect(suggestEntryType([L(10, "100"), L(3, "", "100")], accs)).toBeNull(); expect(suggestEntryType([L(1, "100")], accs)).toBeNull(); });
});

describe("suggestBranch — ربط الحساب بالفرع", () => {
  const BR2 = [{ id: 1, name: "محور دلة" }, { id: 2, name: "محور القاهرة" }];
  const mk = (id: number, name: string, branch_id?: number | null) => [id, { id, type: "asset", name, branch_id }] as const;
  const L2 = (id: number, d = "", c = "") => ({ account_id: id, debit: d, credit: c });
  it("الربط الصريح يقترح الفرع بلا كلمة مميِّزة في الاسم", () => {
    const accs = new Map<number, SugAccount>([mk(1, "الصندوق", 2), mk(2, "حساب عام")]);
    expect(suggestBranch([L2(1, "10"), L2(2, "", "10")], accs, BR2)?.id).toBe(2);
  });
  it("ربطان بفرعين مختلفين → لا اقتراح", () => {
    const accs = new Map<number, SugAccount>([mk(1, "الصندوق", 1), mk(2, "البنك", 2)]);
    expect(suggestBranch([L2(1, "10"), L2(2, "", "10")], accs, BR2)).toBeNull();
  });
  it("الربط الصريح يتقدّم على اسم الحساب ولا يتعارض معه إن اتفقا", () => {
    const accs = new Map<number, SugAccount>([mk(1, "مبيعات دلة", 1), mk(2, "صندوق دلة")]);
    expect(suggestBranch([L2(1, "10"), L2(2, "", "10")], accs, BR2)?.id).toBe(1);
  });
  it("فرع غير موجود في القائمة يُتجاهل", () => {
    const accs = new Map<number, SugAccount>([mk(1, "الصندوق", 99), mk(2, "حساب")]);
    expect(suggestBranch([L2(1, "10"), L2(2, "", "10")], accs, BR2)).toBeNull();
  });
});

describe("الدور من الحساب الأب (حساب باسم شركة تحت العملاء/الموردين)", () => {
  const P = (id: number, type: string, name: string, parent_id: number | null): SugAccount => ({ id, type, name, parent_id });
  const tree = new Map<number, SugAccount>([
    [100, P(100, "asset", "الأصول المتداولة", null)], [101, P(101, "asset", "العملاء (مدينون)", 100)], [102, P(102, "asset", "الصناديق", 100)],
    [110, P(110, "asset", "بنك الأهلي 800", 102)], [111, P(111, "asset", "شركة شجان الربيع للسيارات", 101)],
    [120, P(120, "revenue", "مبيعات الثقبة", null)], [121, P(121, "liability", "ضريبة القيمة المضافة - المخرجات", null)],
    [130, P(130, "liability", "الموردون", null)], [131, P(131, "liability", "مؤسسة الفرسان للتجارة", 130)], [132, P(132, "asset", "مخزون الثقبة", 100)],
    [140, P(140, "asset", "شركة بلا أب", null)], [141, P(141, "asset", "شركة تحت أصول فقط", 100)],
  ]);
  it("شركة تحت «العملاء (مدينون)» عميل بالوراثة، وبدون الخريطة تبقى other", () => {
    expect(roleOf(tree.get(111)!, tree)).toBe("customer"); expect(roleOf(tree.get(111)!)).toBe("other");
  });
  it("لا وراثة من أب غير واضح الدور أو بلا أب", () => { expect(roleOf(tree.get(140)!, tree)).toBe("other"); expect(roleOf(tree.get(141)!, tree)).toBe("other"); });
  it("اسم الحساب نفسه يتقدّم على أبيه", () => { expect(roleOf(tree.get(110)!, tree)).toBe("cash"); });
  it("قيد المستخدم الفعلي (بنك + عميل بالوراثة / مبيعات + ضريبة) ⇒ مبيعات", () => {
    expect(suggestEntryType([L(110, "510"), L(111, "490"), L(120, "", "869.57"), L(121, "", "130.43")], tree)).toBe("sales");
  });
  it("بدون الوراثة لم يكن يُقترح شيء (الخلل السابق)", () => {
    const flat = new Map([...tree].map(([k, v]) => [k, { ...v, parent_id: null }] as const));
    expect(suggestEntryType([L(110, "510"), L(111, "490"), L(120, "", "869.57"), L(121, "", "130.43")], flat)).toBeNull();
  });
  it("مورد بالوراثة: سداد مورد ⇒ payment، وشراء آجل ⇒ purchases", () => {
    expect(suggestEntryType([L(131, "500"), L(110, "", "500")], tree)).toBe("payment");
    expect(suggestEntryType([L(132, "500"), L(131, "", "500")], tree)).toBe("purchases");
  });
  it("البيان التلقائي للسطر يستفيد من الوراثة (مبيعات آجل)", () => { expect(lineNoteFor("sales", tree.get(111), "ar", tree)).toBe("مبيعات آجل"); });
});
