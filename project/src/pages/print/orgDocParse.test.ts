import { describe, it, expect } from "vitest";
import { parseOrgDoc, mergeOrgDocs, detectKind } from "./orgDocParse";
const VAT = `كمكلف مسجل في ضريبة القيمة المضافة
100251131737684
3021738165 100251131737684
شهادة تسجيل في ضريبة القيمة المضافة
VAT Registration Certificate
اسم المكلف مؤسسة سما السابعة التجارية Name Taxpayer
رقم التسجيل الضريبي 302173816500003 Number Registration VAT
تاريخ نفاذ التسجيل 2019/02/01 Date Registration Effective
عنوان المكلف الدمام،صناعية دلة،عمر بن الخطاب32442، Address Taxpayer
رقم السجل التجاري 
/ الرخصة / العقد / الهوية
CR / License
Contact / ID No 2050206279`;
const CR = `شهادة السجل التجاري
البيانات الأساسية للسجل التجاري
مؤسسة سما السابعة التجارية

ل الرقم الوطني الموحد: 7007095305
‎i‏ تاريخ الإصدار: 29/03/2015
لا نوع الكيان: مؤسسة
1 حالة السجل: نشط
7007095305`;
const ADDR = `Address Proof
Reg. Date 19/5/2025
Short Address Te I M [ ala [ ela I 7 [ 2
Building Ne 8 3 7 2
Street Ameer Al Muminin Omar Ibn Al Khattab St
District An Nur Dist.
Postal Code 32444
DAMMAM
Kingdom of Saudi Arabia`;
describe("orgDocParse weak OCR", () => {
  const BAD = "Ae\n| “es\nوزارة التجارة\nMinistry of Commerce\nP4\nشهاده السحل التحاري\nمؤسسة سما السا\nالرقم الوطني الموجد: 7007095305\n08 & 1900\nmc.gov.sa";
  it("CR with garbled title is still recognized from weaker markers", () => { const f = parseOrgDoc(BAD); expect(f.kind).toBe("cr"); expect(f.crNumber).toBe("7007095305"); });
  it("falls back to the file name when text is useless", () => {
    const f = parseOrgDoc("xx yy zz", "السجل_التجاري_مؤسسة_سما_السابعة_التجارية_عربي_7007095305-1.pdf");
    expect(f.kind).toBe("cr"); expect(f.crNumber).toBe("7007095305"); expect(f.legalName).toContain("مؤسسة سما السابعة التجارية");
  });
  it("unrelated text and name stay unknown", () => { expect(parseOrgDoc("hello world", "photo.pdf").kind).toBe("unknown"); });
});
describe("orgDocParse hardening", () => {
  it("postal code only next to its label; footer 19992 ignored", () => {
    const f = parseOrgDoc("Address Proof\nPostal Code ala 3 2 4 4 4\n19992 https://splonline.com.sa"); expect(f.postal).toBe("32444");
    expect(parseOrgDoc("Address Proof\nPostal Code ??? \n19992").postal).toBeUndefined();
  });
  it("garbled Arabic street line is rejected", () => { expect(parseOrgDoc("Address Proof\nلمهم [] شارع امير المؤمنين عمر بن 19992").street).toBeUndefined(); });
  it("city has no digits; CR taken from VAT cert is flagged", () => {
    const m = mergeOrgDocs([parseOrgDoc(VAT.replace("الدمام،صناعية","الدمام32442،صناعية"))]); expect(m.city).toBe("الدمام"); expect(m.notes).toContain("cr_from_vat");
  });
});
describe("orgDocParse", () => {
  it("detects kinds", () => { expect(detectKind(VAT)).toBe("vat"); expect(detectKind(CR)).toBe("cr"); expect(detectKind(ADDR)).toBe("address"); expect(detectKind("hello")).toBe("unknown"); });
  it("VAT certificate: name, number (not the 10/15-digit reference numbers), effective date", () => {
    const f = parseOrgDoc(VAT); expect(f.vatNumber).toBe("302173816500003"); expect(f.legalName).toBe("مؤسسة سما السابعة التجارية");
    expect(f.vatEffective).toBe("2019/02/01"); expect(f.taxAddress).toContain("الدمام");
  });
  it("VAT certificate in presentation-form Arabic (pdftotext style)", () => {
    const f = parseOrgDoc("\u202bﺷﻬﺎدة ﺗﺴﺠﻴﻞ ﻓﻲ ﺿﺮﻳﺒﺔ اﻟﻘﻴﻤﺔ اﻟﻤﻀﺎﻓﺔ\u202c\nVAT Registration Certificate\nTaxpayer Name   ﻣﺆﺳﺴﺔ ﺳﻤﺎ اﻟﺴﺎﺑﻌﺔ اﻟﺘﺠﺎرﻳﺔ   ﺍﺳﻢ ﺍﻟﻤﻜﻠﻒ\nVAT Registration Number  302173816500003  ﺭﻗﻢ ﺍﻟﺘﺴﺠﻴﻞ ﺍﻟﻀﺮﻳﺒﻲ");
    expect(f.kind).toBe("vat"); expect(f.vatNumber).toBe("302173816500003"); expect(f.legalName).toBe("مؤسسة سما السابعة التجارية");
  });
  it("commercial registration", () => { const f = parseOrgDoc(CR); expect(f.crNumber).toBe("7007095305"); expect(f.legalName).toBe("مؤسسة سما السابعة التجارية"); expect(f.crIssued).toBe("29/03/2015"); expect(f.crStatus).toBe("active"); });
  it("national address (OCR text) + flags for review", () => { const f = parseOrgDoc(ADDR); expect(f.building).toBe("8372"); expect(f.postal).toBe("32444"); expect(f.city).toBe("DAMMAM"); expect(f.district).toContain("An Nur"); expect(f.review).toContain("postal"); });
  it("merge: VAT is the reference; name mismatch noted", () => {
    const m = mergeOrgDocs([parseOrgDoc(VAT), parseOrgDoc(CR.replace("سما", "سماء")), parseOrgDoc(ADDR)]);
    expect(m.vatNumber).toBe("302173816500003"); expect(m.crNumber).toBe("7007095305"); expect(m.legalName).toBe("مؤسسة سما السابعة التجارية"); expect(m.notes).toContain("name_mismatch");
  });
  it("a non-VAT number is never taken as VAT", () => { expect(parseOrgDoc("VAT Registration Certificate 100251131737684 3021738165").vatNumber).toBeUndefined(); });
});
