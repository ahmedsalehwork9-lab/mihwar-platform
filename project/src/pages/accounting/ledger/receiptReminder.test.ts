import { describe, expect, it } from "vitest";
import { receiptKind, shouldRemindReceipt, type RcAccount, type RcLine } from "./receiptReminder";

const accs: RcAccount[] = [
  { id: 1, type: "liability", name: "الموردين", parent_id: null },
  { id: 2, type: "liability", name: "مؤسسة عز القطع التجارية", parent_id: 1 },
  { id: 3, type: "asset", name: "العملاء", parent_id: null },
  { id: 4, type: "asset", name: "شركة المسعد", parent_id: 3 },
  { id: 5, type: "asset", name: "بنك الاهلي 800", parent_id: null },
  { id: 6, type: "asset", name: "خزنة دلة", parent_id: null },
  { id: 7, type: "expense", name: "إيجار", parent_id: null },
  { id: 8, type: "liability", name: "رواتب مستحقة", parent_id: null },
];
const by = new Map(accs.map((a) => [a.id, a]));
const L = (account_id: number, debit: string, credit: string): RcLine => ({ account_id, debit, credit });

describe("receiptKind", () => {
  it("سداد مورد: مدين مورد (حساب فرعي) + دائن خزنة", () => { expect(receiptKind([L(2, "500", ""), L(6, "", "500")], by)).toBe("supplier_payment"); });
  it("سداد مورد من البنك", () => { expect(receiptKind([L(2, "500", ""), L(5, "", "500")], by)).toBe("supplier_payment"); });
  it("تحصيل عميل: دائن عميل + مدين بنك", () => { expect(receiptKind([L(5, "300", ""), L(4, "", "300")], by)).toBe("customer_receipt"); });
  it("فاتورة شراء بالأجل (دائن مورد) ليست سدادًا", () => { expect(receiptKind([L(7, "100", ""), L(2, "", "100")], by)).toBeNull(); });
  it("بيع بالأجل (مدين عميل) ليس تحصيلًا", () => { expect(receiptKind([L(4, "100", ""), L(7, "", "100")], by)).toBeNull(); });
  it("خصوم أخرى (رواتب مستحقة) لا تُعدّ مورّدًا", () => { expect(receiptKind([L(8, "100", ""), L(6, "", "100")], by)).toBeNull(); });
  it("لا تنبيه إن وُجد مرفق", () => {
    expect(shouldRemindReceipt([L(2, "500", ""), L(6, "", "500")], by, 1)).toBeNull();
    expect(shouldRemindReceipt([L(2, "500", ""), L(6, "", "500")], by, 0)).toBe("supplier_payment");
  });
});
