import { describe, expect, it } from "vitest";
import { autoFillPatch, type JLine } from "./journalFormLogic";

const L = (debit: string, credit: string, account_id: number | "" = 1): JLine => ({ account_id, debit, credit } as unknown as JLine);

describe("autoFillPatch", () => {
  it("يضع الفرق دائنًا عند زيادة المدين (مثال الفاتورة: 1900 + 285)", () => {
    expect(autoFillPatch([L("1900", ""), L("285", ""), L("", "", 3)], 2)).toEqual({ debit: "", credit: "2185" });
  });
  it("يضع الفرق مدينًا عند زيادة الدائن", () => { expect(autoFillPatch([L("", "50.5"), L("", "", 2)], 1)).toEqual({ debit: "50.50", credit: "" }); });
  it("لا يلمس سطرًا فيه مبلغ", () => { expect(autoFillPatch([L("100", ""), L("", "30")], 1)).toBeNull(); });
  it("لا شيء إن كان القيد متوازنًا", () => { expect(autoFillPatch([L("100", ""), L("", "100"), L("", "", 4)], 2)).toBeNull(); });
  it("سطر غير موجود", () => { expect(autoFillPatch([L("1", "")], 5)).toBeNull(); });
});
