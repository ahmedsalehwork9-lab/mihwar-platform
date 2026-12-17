import { describe, it, expect } from "vitest";
import { checkIssue, decideInvoiceType, hasArabic, isValidVat, issueMessage, type IssueInput } from "./issueReadiness";

const ok: IssueInput = { channel: "pos", seller: { name: "منشأة الاختبار", taxNumber: "300000000000003", country: "SA", address: "الرياض" }, buyer: null, lines: [{ description: "زيت", qty: 1, line_total: 10 }], total: 11.5 };
const codes = (i: IssueInput) => checkIssue(i).errors.map((e) => e.code);

describe("issueReadiness", () => {
  it("VAT صحيح/خاطئ", () => {
    expect(isValidVat("300000000000003")).toBe(true);
    for (const v of ["", "3000000000000", "400000000000003", "300000000000004", "30000000000000a", null]) expect(isValidVat(v as string)).toBe(false);
  });
  it("مبسّطة صالحة بلا أخطاء", () => { const c = checkIssue(ok); expect(c.type).toBe("simplified"); expect(c.errors).toEqual([]); });
  it("بائع سعودي بلا رقم ضريبي → منع", () => expect(codes({ ...ok, seller: { ...ok.seller, taxNumber: null } })).toEqual(["seller_vat"]));
  it("رقم بائع بصيغة خاطئة → منع", () => expect(codes({ ...ok, seller: { ...ok.seller, taxNumber: "123" } })).toEqual(["seller_vat_fmt"]));
  it("اسم بائع بلا عربية → منع", () => expect(codes({ ...ok, seller: { ...ok.seller, name: "madina_loco" } })).toEqual(["seller_ar"]));
  it("منشأة خارج السعودية: لا قواعد زكاة", () => expect(codes({ ...ok, seller: { name: "x", taxNumber: null, country: "EG" } })).toEqual([]));
  it("الرقم الضريبي للمشتري وحده لا يكفي: قياسية ناقصة تُمنع (لا تُخفَّض لمبسّطة)", () => {
    const i = { ...ok, buyer: { taxNumber: "300000000000003", name: "", address: "" } };
    expect(decideInvoiceType(i.buyer)).toBe("standard");
    expect(codes(i)).toEqual(["buyer_name", "buyer_addr"]);
  });
  it("قياسية كاملة صالحة", () => expect(checkIssue({ ...ok, buyer: { taxNumber: "300000000000003", name: "شركة", address: "جدة" } })).toEqual({ type: "standard", errors: [] }));
  it("قياسية: رقم مشتري غير صالح وعنوان بائع ناقص", () => {
    const i = { ...ok, seller: { ...ok.seller, address: "" }, buyer: { taxNumber: "999", name: "ش", address: "ج" } };
    expect(codes(i)).toEqual(["seller_addr", "buyer_vat_fmt"]);
  });
  it("مشتري باسم وعنوان بلا رقم ضريبي → مبسّطة", () => expect(decideInvoiceType({ name: "فرد", address: "x" })).toBe("simplified"));
  it("أسطر: فارغة/وصف/كمية/إجمالي", () => {
    expect(codes({ ...ok, lines: [], total: 0 })).toEqual(["no_lines", "total"]);
    expect(codes({ ...ok, lines: [{ description: "", qty: 1, line_total: 5 }] })).toEqual(["line_desc"]);
    expect(codes({ ...ok, lines: [{ description: "a", qty: 0, line_total: 5 }] })).toEqual(["line_qty"]);
  });
  it("hasArabic + الرسالة", () => {
    expect(hasArabic("abc محور")).toBe(true); expect(hasArabic("abc")).toBe(false);
    expect(issueMessage(checkIssue({ ...ok, seller: { ...ok.seller, taxNumber: null } }), true)).toContain("الرقم الضريبي للبائع");
  });
});
