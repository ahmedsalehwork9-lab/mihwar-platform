import { describe, expect, it } from "vitest";
import { checkEntered, fillAmount, outstandingOf, sumBy, type InvoiceRow } from "./allocLogic";

const inv = (id: number, outstanding: number): InvoiceRow => ({ id, no: `${id}/2026`, date: "2026-12-01", dueDate: null, total: outstanding, paid: 0, allocated: 0, outstanding });
describe("outstandingOf", () => {
  it("الإجمالي − المدفوع − التخصيصات ولا يقل عن صفر", () => { expect(outstandingOf(800, 100, 600)).toBe(100); expect(outstandingOf(100, 0, 150)).toBe(0); });
  it("تقريب لخانتين", () => { expect(outstandingOf(10.005, 0, 0.001)).toBeCloseTo(10, 1); });
});
describe("sumBy", () => { it("يجمع حسب السند أو الفاتورة", () => {
  const a = [{ id: 1, entryId: 5, invoiceId: 7, amount: 10 }, { id: 2, entryId: 5, invoiceId: 8, amount: 5.5 }];
  expect(sumBy(a, "entryId").get(5)).toBe(15.5); expect(sumBy(a, "invoiceId").get(8)).toBe(5.5);
}); });
describe("checkEntered", () => {
  const invs = [inv(1, 100), inv(2, 50)];
  it("صحيح ضمن الحدود", () => { const c = checkEntered(120, invs, new Map([[1, "100"], [2, "20"]])); expect(c.canSave).toBe(true); expect(c.total).toBe(120); expect(c.left).toBe(0); });
  it("يرفض تجاوز متبقي الفاتورة", () => { const c = checkEntered(500, invs, new Map([[2, "60"]])); expect(c.errors.get(2)).toBe("over_invoice"); expect(c.canSave).toBe(false); });
  it("يرفض تجاوز رصيد السند", () => { const c = checkEntered(100, invs, new Map([[1, "100"], [2, "10"]])); expect(c.overReceipt).toBe(true); expect(c.canSave).toBe(false); });
  it("يرفض غير الرقمي والصفر والسالب", () => { for (const v of ["abc", "0", "-5"]) expect(checkEntered(100, invs, new Map([[1, v]])).errors.get(1)).toBe("invalid"); });
  it("لا شيء مُدخل → لا حفظ", () => { expect(checkEntered(100, invs, new Map()).canSave).toBe(false); });
});
describe("fillAmount", () => { it("الأقل من المتبقيين", () => { expect(fillAmount(80, 0, 100)).toBe(80); expect(fillAmount(80, 30, 100)).toBe(50); expect(fillAmount(80, 80, 100)).toBe(0); expect(fillAmount(500, 0, 40)).toBe(40); }); });
