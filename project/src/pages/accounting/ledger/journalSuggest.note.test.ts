import { describe, expect, it } from "vitest";
import { lineNoteFor, type SugAccount } from "./journalSuggest";
const A = (type: string, name: string): SugAccount => ({ id: 1, type, name });
describe("lineNoteFor", () => {
  it("مبيعات", () => {
    expect(lineNoteFor("sales", A("asset", "خزنة دلة"), "ar")).toBe("مبيعات نقدًا");
    expect(lineNoteFor("sales", A("asset", "بنك SNB 4906 دلة"), "ar")).toBe("مبيعات بنك");
    expect(lineNoteFor("sales", A("asset", "العملاء"), "ar")).toBe("مبيعات آجل");
    expect(lineNoteFor("sales", A("revenue", "مبيعات دلة"), "ar")).toBe("صافي مبيعات");
    expect(lineNoteFor("sales", A("revenue", "مبيعات دلة"), "en")).toBe("Net sales");
  });
  it("مشتريات وسداد", () => {
    expect(lineNoteFor("purchases", A("asset", "مخزون دلة"), "ar")).toBe("صافي مشتريات");
    expect(lineNoteFor("purchases", A("liability", "الموردون"), "ar")).toBe("مشتريات آجل");
    expect(lineNoteFor("payment", A("liability", "الموردون"), "ar")).toBe("سداد مورد");
  });
  it("عام أو حساب غير معروف → فارغ", () => { expect(lineNoteFor("general", A("asset", "خزنة"), "ar")).toBe(""); expect(lineNoteFor("sales", undefined, "ar")).toBe(""); expect(lineNoteFor("sales", A("expense", "إيجار"), "ar")).toBe(""); });
});
