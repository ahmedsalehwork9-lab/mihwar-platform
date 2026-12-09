import { describe, expect, it } from "vitest";
import { autoFillPatch, rebalanceAfterEdit, type JLine } from "./journalFormLogic";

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

import { rebalanceAuto } from "./journalFormLogic";
type AL = JLine & { auto?: boolean };
const AL1 = (debit: string, credit: string, auto = false): AL => ({ ...L(debit, credit), auto } as AL);
describe("rebalanceAuto", () => {
  it("بعد تعديل مدين يتبعه سطر الموازنة", () => {
    const out = rebalanceAuto([AL1("206", ""), AL1("30.90", ""), AL1("", "2185", true)], 0);
    expect(out[2].credit).toBe("236.90");
  });
  it("لا سطر تلقائي → لا تغيير", () => { const a = [AL1("10", ""), AL1("", "5")]; expect(rebalanceAuto(a, 0)).toBe(a); });
  it("لا يعيد حساب السطر المعدَّل نفسه", () => { const a = [AL1("", "5", true), AL1("10", "")]; expect(rebalanceAuto(a, 0)).toBe(a); });
  it("عند التوازن يفرغ سطر الموازنة", () => {
    const out = rebalanceAuto([AL1("100", ""), AL1("", "", true)], 0); expect(out[1].credit).toBe("100");
    const out2 = rebalanceAuto([AL1("0", ""), AL1("", "55", true)], 0); expect(out2[1].credit).toBe("");
  });
});

import { moveLineTo } from "./journalFormLogic";
describe("moveLineTo", () => {
  it("ينقل لأسفل ولأعلى", () => { expect(moveLineTo(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]); expect(moveLineTo(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]); });
  it("بلا تغيير عند نفس الموضع أو خارج النطاق", () => { const a = ["a", "b"]; expect(moveLineTo(a, 1, 1)).toBe(a); expect(moveLineTo(a, 0, 5)).toBe(a); expect(moveLineTo(a, -1, 0)).toBe(a); });
});

describe("rebalanceAfterEdit — قيد منسوخ/متوازن بلا سطر auto", () => {
  const A = (l: JLine, auto?: boolean) => ({ ...l, auto });
  it("تعديل المشتريات يحرّك آخر سطر (البنك) ليبقى القيد متوازنًا", () => {
    const prev = [A(L("100", "")), A(L("15", "")), A(L("", "115"))];
    const next = [A(L("117.42", "")), prev[1], prev[2]];
    const r = rebalanceAfterEdit(prev, next, 0);
    expect(r[2].credit).toBe("132.42"); expect(r[2].auto).toBe(true);
  });
  it("ثم تعديل الضريبة يتبعه البنك أيضًا", () => {
    const s1 = rebalanceAfterEdit([A(L("100", "")), A(L("15", "")), A(L("", "115"))], [A(L("117.42", "")), A(L("15", "")), A(L("", "115"))], 0);
    const s2 = rebalanceAfterEdit(s1, [s1[0], A(L("17.61", "")), s1[2]], 1);
    expect(s2[2].credit).toBe("135.03");
  });
  it("قيد غير متوازن قبل التعديل: لا تدخّل", () => {
    const prev = [A(L("100", "")), A(L("", "50"))]; const next = [A(L("120", "")), prev[1]];
    expect(rebalanceAfterEdit(prev, next, 0)[1].credit).toBe("50");
  });
  it("تعديل آخر سطر يدويًا لا يفعّل موازنة", () => {
    const prev = [A(L("100", "")), A(L("", "100"))]; const next = [prev[0], A(L("", "90"))];
    expect(rebalanceAfterEdit(prev, next, 1)[0].debit).toBe("100");
  });
});
