import { describe, expect, it } from "vitest";
import { vatAccountProblems, vatSetsOf } from "./vatAccountCheck";
import type { GLAccount } from "../../lib/accountingDb";
import type { JLine } from "./journalFormLogic";

const A = (id: number, code: string, name: string, type: string, is_group = false): GLAccount => ({ id, organization_id: 1, code, name, type, is_group, parent_id: null, is_active: true } as unknown as GLAccount);
const accs = [A(1, "110402", "مخزون الخضرية", "asset"), A(2, "2103", "ضريبة القيمة المضافة - مخرجات", "liability"), A(3, "1106", "ضريبة القيمة المضافة - مدخلات", "asset"), A(4, "110103", "خزنة الخضرية", "asset"), A(5, "4101", "مبيعات", "revenue"), A(6, "2100", "ضريبة المخرجات (مجموعة)", "liability", true)];
const L = (account_id: number | "", debit: string, credit: string): JLine => ({ account_id, debit, credit, branch_id: "", note: "", party_id: null });

describe("تنبيه حساب الضريبة الخاطئ", () => {
  it("حسابات الضريبة من الاسم/الكود، والتجميعي مستبعد", () => {
    const s = vatSetsOf(accs); expect([...s.out]).toEqual([2]); expect([...s.inp]).toEqual([3]);
  });
  it("قيد مشتريات يُدين ضريبة المخرجات → تنبيه مع اقتراح حساب المدخلات (حالة الشاشة)", () => {
    const p = vatAccountProblems("purchases", [L(1, "100", ""), L(2, "15", ""), L(4, "", "115")], accs);
    expect(p).toEqual([{ code: "output_debit_in_purchase", line: 2, accountId: 2, suggestId: 3 }]);
  });
  it("مشتريات على حساب المدخلات (الصحيح) → لا تنبيه", () => {
    expect(vatAccountProblems("purchases", [L(1, "100", ""), L(3, "15", ""), L(4, "", "115")], accs)).toEqual([]);
  });
  it("نوع المصروف يُفحص كالمشتريات", () => {
    expect(vatAccountProblems("expense", [L(1, "100", ""), L(2, "15", "")], accs)).toHaveLength(1);
  });
  it("قيد مبيعات يُدائن ضريبة المدخلات → تنبيه مع اقتراح المخرجات؛ ومخرجات المبيعات سليمة", () => {
    expect(vatAccountProblems("sales", [L(4, "115", ""), L(5, "", "100"), L(3, "", "15")], accs)).toEqual([{ code: "input_credit_in_sales", line: 3, accountId: 3, suggestId: 2 }]);
    expect(vatAccountProblems("sales", [L(4, "115", ""), L(5, "", "100"), L(2, "", "15")], accs)).toEqual([]);
  });
  it("المرتجعات والقيد العام لا تُفحص، ومدخلات مدينة / مخرجات دائنة في المشتريات مقبولة", () => {
    expect(vatAccountProblems("purchase_return", [L(2, "15", ""), L(3, "", "15")], accs)).toEqual([]);
    expect(vatAccountProblems("general", [L(2, "15", "")], accs)).toEqual([]);
    expect(vatAccountProblems("purchases", [L(2, "", "15")], accs)).toEqual([]);
  });
  it("أسطر فارغة أو بلا حساب لا تكسر الفحص", () => {
    expect(vatAccountProblems("purchases", [L("", "", ""), L(2, "", "")], accs)).toEqual([]);
  });
});
