import { describe, expect, it } from "vitest";
import { looksLikeTransfer, parseTransferText } from "./transferParse";

const SAMPLE = `تحويل داخلي صادر
تفاصيل العملية
رقم الحساب 32100001450702
التاريخ 12/12/2026
تفاصيل تحويل داخلي صادر شراء بضاعة BEN ID:1010619419 23100000304008
المبلغ ⃀ -3,000.00
تاريخ التنفيذ 12/12/2026
الفرع 00824
إسم الحساب مؤسسة سما السابعة التجارية
نوع الحساب حساب جارى بدون ع-ريال سعودي
وصف العملية تحويل داخلي صادر مؤسسة أسطورة الحاضر التجارية Ref.119453411
اسم المستفيد مؤسسة أسطورة الحاضر التجارية`;
describe("parseTransferText", () => {
  it("إيصال تحويل صادر", () => {
    expect(looksLikeTransfer(SAMPLE)).toBe(true);
    const r = parseTransferText(SAMPLE);
    expect(r).toMatchObject({ amount: 3000, direction: "out", date: "2026-12-12", ref: "119453411", bankAccountNo: "32100001450702" });
    expect(r?.counterparty).toBe("مؤسسة أسطورة الحاضر التجارية");
  });
  it("القيمة قبل التسمية (ترتيب معكوس) وتحويل وارد", () => {
    const t = `تحويل وارد\nالمبلغ\n1,250.50\nاسم المرسل شركة الشبكة للتقنية\n2026-12-03 تاريخ التنفيذ\nاسم المستفيد مؤسسة سما السابعة`;
    const r = parseTransferText(t); expect(r).toMatchObject({ amount: 1250.5, direction: "in", date: "2026-12-03" }); expect(r?.counterparty).toBe("شركة الشبكة للتقنية");
  });
  it("فاتورة ضريبية ليست تحويلًا", () => { expect(parseTransferText("فاتورة ضريبية\nضريبة القيمة المضافة\nالمبلغ 100\nالمستفيد x تحويل")).toBeNull(); });
  it("بلا مبلغ → null", () => { expect(parseTransferText("تحويل\nالمستفيد فلان\nالمبلغ")).toBeNull(); });
});
