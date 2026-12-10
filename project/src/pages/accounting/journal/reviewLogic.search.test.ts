import { describe, expect, it } from "vitest";
import { filterEntries, type EntryFilters, type JEntry } from "./reviewLogic";

const accs: Record<number, string> = { 1: "110101 الصندوق", 2: "4101 المبيعات دلة", 3: "2101 مورد قطع الغيار" };
const accName = (id: number): string => accs[id] ?? String(id);
const E = (id: number, description: string, lines: JEntry["lines"]): JEntry => ({ id, entry_no: id, entry_year: 2026, date: "2026-12-01", description, branch_id: 1, status: "posted", lines } as JEntry);
const es = [
  E(1, "مبيعات يوم 3 ديسمبر", [{ account_id: 1, debit: 100, credit: 0, note: "تحصيل نقدي ورشة نور الديم" }, { account_id: 2, debit: 0, credit: 100, note: null }]),
  E(2, "سداد مورد", [{ account_id: 3, debit: 50, credit: 0, note: "دفعة فاتورة 55" }, { account_id: 1, debit: 0, credit: 50, note: null }]),
];
const F = (text: string): EntryFilters => ({ text, type: "", status: "", account: "", user: "", amountFromC: null, amountToC: null, accountText: "" });
const ids = (t: string): number[] => filterEntries(es, F(t), accName, (e) => `JV-${e.entry_year}-${e.entry_no}`).map((e) => e.id);

describe("بحث القيود: بيان السطر واسم الحساب", () => {
  it("يجد بنص بيان السطر", () => { expect(ids("نور الديم")).toEqual([1]); expect(ids("فاتورة 55")).toEqual([2]); });
  it("يجد باسم الحساب أو كوده", () => { expect(ids("المبيعات دلة")).toEqual([1]); expect(ids("مورد قطع")).toEqual([2]); expect(ids("4101")).toEqual([1]); });
  it("يجمع كلمات من حقول مختلفة (بيان القيد + اسم حساب)", () => { expect(ids("سداد الصندوق")).toEqual([2]); });
  it("البحث القديم يعمل: بيان القيد والرقم، وغير الموجود يُخفي", () => { expect(ids("سداد")).toEqual([2]); expect(ids("غير موجود")).toEqual([]); expect(ids("")).toEqual([1, 2]); });
});
