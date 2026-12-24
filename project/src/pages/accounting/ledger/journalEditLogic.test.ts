import { describe, expect, it } from "vitest";
import { applyAmountEdit, type FLine, type FollowCtx } from "./journalEditLogic";

const ctx: FollowCtx = { vatAccountIds: [1106], rates: [15] };
let n = 0; const uid = (): string => `u${++n}`;
const L = (account_id: number | "", debit: string, credit: string, extra: Partial<FLine> = {}): FLine => ({ account_id, debit, credit, branch_id: "", note: "", party_id: null, ...extra } as FLine);
// مثال الشاشة: مخزون 147.83 + ضريبة مدخلات 22.17 / بنك 170
const base = (): FLine[] => [L(110401, "147.83", ""), L(1106, "22.17", ""), L(110201, "", "170")];
const tot = (ls: FLine[]): { d: number; c: number } => ({ d: Math.round(ls.reduce((s, l) => s + Number(l.debit || 0), 0) * 100) / 100, c: Math.round(ls.reduce((s, l) => s + Number(l.credit || 0), 0) * 100) / 100 });

describe("متابعة الضريبة عند تعديل الصافي", () => {
  it("مثال الشاشة: تعديل صافي المخزون يحدّث الضريبة 15% والبنك ويبقى القيد متوازنًا", () => {
    const out = applyAmountEdit(base(), 0, { debit: "200", credit: "" }, ctx, true, uid);
    expect(out[0].debit).toBe("200"); expect(out[1].debit).toBe("30"); expect(out[2].credit).toBe("230"); expect(tot(out).d).toBe(tot(out).c);
  });
  it("تعديلات متتالية (كتابة رقم رقمًا رقمًا) تبقى متسقة", () => {
    let ls = base();
    for (const v of ["1", "10", "100", "1000"]) ls = applyAmountEdit(ls, 0, { debit: v, credit: "" }, ctx, true, uid);
    expect(ls[1].debit).toBe("150"); expect(ls[2].credit).toBe("1150");
  });
  it("مسح الصافي ثم كتابته من جديد: الربط يبقى فتتبعه الضريبة", () => {
    let ls = applyAmountEdit(base(), 0, { debit: "", credit: "" }, ctx, true, uid);
    expect(ls[1].debit).toBe(""); expect(ls[2].credit).toBe("");
    ls = applyAmountEdit(ls, 0, { debit: "100", credit: "" }, ctx, true, uid);
    expect(ls[1].debit).toBe("15"); expect(ls[2].credit).toBe("115");
  });
  it("سطر الضريبة ليس مجاورًا ولا سطر الموازنة أخيرًا: يتبع الصافي ولا يُكتب فوق سطر الضريبة", () => {
    const ls0 = [L(110401, "147.83", ""), L(110201, "", "170"), L(1106, "22.17", "")];
    const out = applyAmountEdit(ls0, 0, { debit: "200", credit: "" }, ctx, true, uid);
    expect(out[2].debit).toBe("30"); expect(out[1].credit).toBe("230"); expect(tot(out).d).toBe(tot(out).c);
  });
  it("الضريبة المبيعات (دائنة): تتبع الصافي الدائن", () => {
    const ls0 = [L(110201, "115", ""), L(4101, "", "100"), L(1106, "", "15")];
    const out = applyAmountEdit(ls0, 1, { credit: "200", debit: "" }, ctx, true, uid);
    expect(out[2].credit).toBe("30"); expect(out[0].debit).toBe("230");
  });
  it("تعديل سطر الضريبة يدويًا يفكّ الربط: لا تُكتب فوقه الضريبة لاحقًا", () => {
    let ls = applyAmountEdit(base(), 0, { debit: "200", credit: "" }, ctx, true, uid);       // ربط
    ls = applyAmountEdit(ls, 1, { debit: "31", credit: "" }, ctx, true, uid);                  // تعديل يدوي للضريبة
    expect(ls[2].credit).toBe("231");
    ls = applyAmountEdit(ls, 0, { debit: "300", credit: "" }, ctx, true, uid);
    expect(ls[1].debit).toBe("31");                                                            // بقيت يدوية
  });
  it("الربط الصريح من زر الضريبة (uid ↔ taxOf) يعمل ولو لم يطابق المبلغ النسبة", () => {
    const ls0 = [L(110401, "100", "", { uid: "b" }), L(1106, "14", "", { taxOf: "b", taxRate: 15 }), L(110201, "", "114")];
    const out = applyAmountEdit(ls0, 0, { debit: "200", credit: "" }, ctx, true, uid);
    expect(out[1].debit).toBe("30"); expect(out[2].credit).toBe("230");
  });
  it("لا استنتاج عند عدم تطابق المبلغ مع أي نسبة: لا تغيير في سطر الضريبة", () => {
    const ls0 = [L(110401, "100", ""), L(1106, "9", ""), L(110201, "", "109")];
    const out = applyAmountEdit(ls0, 0, { debit: "200", credit: "" }, ctx, true, uid);
    expect(out[1].debit).toBe("9"); expect(out[2].credit).toBe("209");     // الموازنة وحدها كالسابق
  });
  it("التباس: سطرا صافي بنفس المبلغ وسطر ضريبة غير مجاور ⇒ لا استنتاج", () => {
    const ls0 = [L(5001, "100", ""), L(5002, "100", ""), L(110201, "", "215"), L(1106, "15", "")];
    const out = applyAmountEdit(ls0, 0, { debit: "200", credit: "" }, ctx, true, uid);
    expect(out[3].debit).toBe("15");
  });
  it("ضريبة لسطرين متجاورين بنفس المبلغ: يُربط الأقرب (المجاور)", () => {
    const ls0 = [L(5001, "100", ""), L(1106, "15", ""), L(5002, "100", ""), L(110201, "", "230")];
    const out = applyAmountEdit(ls0, 0, { debit: "200", credit: "" }, ctx, true, uid);
    expect(out[1].debit).toBe("30");
  });
  it("تعديل سطر حساب الضريبة نفسه أو سطر دون حساب: لا متابعة", () => {
    const out = applyAmountEdit(base(), 1, { debit: "25", credit: "" }, ctx, true, uid);
    expect(out[0].debit).toBe("147.83"); expect(out[2].credit).toBe("172.83");
    const out2 = applyAmountEdit([L("", "10", ""), L(1106, "1.5", ""), L(110201, "", "11.5")], 0, { debit: "20", credit: "" }, ctx, true, uid);
    expect(out2[1].debit).toBe("1.5");
  });
  it("follow=false (قيد محفوظ/ملء تلقائي مُعطَّل): تعديل بسيط كالسابق", () => {
    const out = applyAmountEdit(base(), 0, { debit: "200", credit: "" }, ctx, false, uid);
    expect(out[1].debit).toBe("22.17"); expect(out[2].credit).toBe("170");
  });
  it("لا يلمس غير سطر الضريبة والموازنة (سطر ثالث مستقل يبقى)", () => {
    const ls0 = [L(110401, "147.83", ""), L(1106, "22.17", ""), L(5003, "10", ""), L(110201, "", "180")];
    const out = applyAmountEdit(ls0, 0, { debit: "200", credit: "" }, ctx, true, uid);
    expect(out[2].debit).toBe("10"); expect(out[1].debit).toBe("30"); expect(out[3].credit).toBe("240");
  });
});
