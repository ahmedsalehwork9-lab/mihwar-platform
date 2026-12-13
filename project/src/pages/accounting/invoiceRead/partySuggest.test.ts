import { describe, expect, it } from "vitest";
import { suggestParty } from "./partySuggest";

const parties = [
  { id: 1, name: "مؤسسة محمود حمدان راضي للمقاولات العامة" },
  { id: 2, name: "شركة الشبكة للتقنية" },
  { id: 3, name: "محمود علي" },
  { id: 4, name: "مؤسسة حمدان للتجارة" },
];
// نص إيصال تحويل الراجحي كما يُتوقع من استخراج PDF (الترتيب قد يختلف)
const RECEIPT = `إيصال التحويل
Transfer Receipt
Date 2026/12/13 - 01:24 PM
Total Amount 595.58
From
مؤسسة محمود حمدان راضي للمقاولات العامة
46000001006080957648
To
مؤسسة السابعة سما التجارية
SA9410000032100001450702
Payment Reference Number 91131226`;

describe("suggestParty", () => {
  it("إيصال تحويل: يقترح المرسِل (From) من بين العملاء", () => {
    const r = suggestParty(RECEIPT, parties); expect(r.party?.id).toBe(1); expect(r.rawName).toContain("محمود حمدان");
  });
  it("لا يلتبس بطرف يشترك في كلمة واحدة فقط (محمود / حمدان)", () => {
    expect(suggestParty("From\nمحمود علي\nTo\nغيره", parties).party?.id).toBe(3);
    expect(suggestParty("From\nمؤسسة حمدان للتجارة\n", parties).party?.id).toBe(4);
  });
  it("ترتيب الكلمات مختلف أو بدون «مؤسسة» ما زال يطابق", () => {
    expect(suggestParty("From\nحمدان راضي محمود للمقاولات العامه مؤسسه\n", parties).party?.id).toBe(1);
    expect(suggestParty("From\nمحمود حمدان راضي\n", parties).party?.id).toBe(1);
  });
  it("يفضّل اسم المرسِل لو ظهر طرفان معروفان في النص", () => {
    const t = "من\nشركة الشبكة للتقنية\nإلى\nمؤسسة محمود حمدان راضي للمقاولات العامة";
    expect(suggestParty(t, parties).party?.id).toBe(2);
  });
  it("فاتورة بلا تسمية «من»: يجد المورد بالاسم في أي مكان", () => {
    expect(suggestParty("فاتورة ضريبية\nشركة الشبكة للتقنية\nالإجمالي 100", parties).party?.id).toBe(2);
  });
  it("لا يخمّن: اسم غير موجود يُرجَع كنص خام بلا طرف", () => {
    const r = suggestParty("From\nمؤسسة النور للمقاولات الحديثة\n4600000100\nTo\nxx", parties); expect(r.party).toBeNull(); expect(r.rawName).toBe("مؤسسة النور للمقاولات الحديثة");
  });
  it("التباس حقيقي بين طرفين متطابقين: لا اقتراح", () => {
    const dup = [{ id: 10, name: "مؤسسة الأمل التجارية" }, { id: 11, name: "شركة الأمل التجارية" }];
    expect(suggestParty("الأمل", dup).party).toBeNull();
  });
  it("نص فارغ", () => { expect(suggestParty("", parties)).toEqual({ party: null, rawName: "" }); });
});
