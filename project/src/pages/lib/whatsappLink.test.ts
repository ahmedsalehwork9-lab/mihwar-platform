import { describe, expect, it } from "vitest";
import { whatsappLink } from "./whatsappLink";

describe("whatsappLink", () => {
  it("رقم دولي بـ + يُستخدم كما هو", () => {
    expect(whatsappLink("+201121968141")).toBe("https://wa.me/201121968141");
    expect(whatsappLink("+966 54 046 4294", "20")).toBe("https://wa.me/966540464294");
  });
  it("بادئة 00 تُحذف", () => { expect(whatsappLink("00966540464294")).toBe("https://wa.me/966540464294"); });
  it("رقم محلي بصفر يأخذ مفتاح الدولة", () => {
    expect(whatsappLink("0540464294", "966")).toBe("https://wa.me/966540464294");
    expect(whatsappLink("01121968141", "20")).toBe("https://wa.me/201121968141");
  });
  it("رقم محلي بصفر بدون دولة معروفة = null (لا نخمّن)", () => { expect(whatsappLink("0540464294")).toBeNull(); });
  it("رقم بلا صفر ولا + : دولي إن كان طويلًا وإلا نضيف المفتاح", () => {
    expect(whatsappLink("201121968141", "20")).toBe("https://wa.me/201121968141");
    expect(whatsappLink("540464294", "966")).toBe("https://wa.me/966540464294");
  });
  it("مسافات وشرطات وأقواس وأرقام هندية غير مدعومة تُنظَّف/ترفض بأمان", () => {
    expect(whatsappLink("(+20) 112-196-8141")).toBe("https://wa.me/201121968141");
    expect(whatsappLink("")).toBeNull(); expect(whatsappLink(null)).toBeNull(); expect(whatsappLink("abc")).toBeNull(); expect(whatsappLink("+12")).toBeNull();
  });
});
