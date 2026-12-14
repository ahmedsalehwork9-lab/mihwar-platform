import { describe, expect, it } from "vitest";
import type { GLAccount } from "../../lib/accountingDb";
import {
  DEFAULT_CREDIT_DAYS, accountPayload, isValidIban, parentCandidates, partyPayload, resolveParent, sameName, suggestCode, treasuryPayload, validateLinked,
  type LinkedInput, EMPTY_USAGE, blockedMessage, decideParent, usageSummary, usageTotal,
} from "./linkedAccountLogic";

const A = (id: number, code: string, name: string, type: GLAccount["type"], extra: Partial<GLAccount> = {}): GLAccount =>
  ({ id, organization_id: 1, code, name, name_en: null, parent_id: null, type, is_group: false, is_active: true, ...extra } as GLAccount);
const chart: GLAccount[] = [
  A(1, "1101", "الصندوق (النقدية)", "asset"), A(2, "1102", "البنك", "asset"), A(3, "1103", "العملاء (مدينون)", "asset"), A(4, "1106", "ضريبة القيمة المضافة - المدخلات", "asset"),
  A(5, "2101", "الموردون (دائنون)", "liability"), A(6, "2103", "ضريبة القيمة المضافة - المخرجات", "liability"),
  A(7, "210101", "مورد قطع غيار", "liability", { parent_id: 5 }),
];
const base: LinkedInput = { kind: "supplier", name: "شركة النور", nameEn: "", parent: chart[4], code: "210102", phone: "", tax: "", creditDays: "", branchId: null, openingBalance: "", bankName: "", accountNumber: "", iban: "" };
const none = { parties: [] as string[], treasuries: [] as string[] };

describe("resolveParent", () => {
  it("بالكود القياسي أولًا", () => {
    expect(resolveParent("supplier", chart)?.code).toBe("2101"); expect(resolveParent("customer", chart)?.code).toBe("1103");
    expect(resolveParent("cash", chart)?.code).toBe("1101"); expect(resolveParent("bank", chart)?.code).toBe("1102");
  });
  it("بالاسم عند غياب الكود، ويتجاهل الضرائب والحسابات الموقوفة", () => {
    const custom = [A(10, "3001", "حسابات الموردين", "liability"), A(11, "3002", "ضريبة مستحقة", "liability"), A(12, "4001", "صندوق الفرع", "asset"), A(13, "4002", "بنك الراجحي", "asset", { is_active: false })];
    expect(resolveParent("supplier", custom)?.id).toBe(10); expect(resolveParent("cash", custom)?.id).toBe(12); expect(resolveParent("bank", custom)).toBeNull();
  });
  it("لا يخلط الأنواع: مورد لا يُربط بحساب أصول", () => { expect(resolveParent("supplier", [A(1, "1103", "موردون", "asset")])).toBeNull(); });
  it("دليل فارغ = null", () => { expect(resolveParent("customer", [])).toBeNull(); });
});

describe("parentCandidates / suggestCode", () => {
  it("المرشحون: النوع المناسب والنشط فقط", () => {
    expect(parentCandidates("supplier", chart).map((a) => a.code)).toEqual(["2101", "2103", "210101"]);
    expect(parentCandidates("bank", [...chart, A(20, "1109", "موقوف", "asset", { is_active: false })]).every((a) => a.is_active)).toBe(true);
  });
  it("الكود التالي تحت الأب", () => { expect(suggestCode(chart, chart[4])).toBe("210102"); expect(suggestCode(chart, chart[0])).toBe("110101"); expect(suggestCode(chart, null)).toBe(""); });
});

describe("sameName / IBAN", () => {
  it("تطبيع عربي", () => { expect(sameName("أحمد  للتجارة", "احمد للتجارة")).toBe(true); expect(sameName("مؤسسة", "مؤسّسة")).toBe(true); expect(sameName("", "")).toBe(false); expect(sameName("أ", "ب")).toBe(false); });
  it("آيبان صحيح وخاطئ", () => {
    expect(isValidIban("SA03 8000 0000 6080 1016 7519")).toBe(true); expect(isValidIban("sa0380000000608010167519")).toBe(true);
    expect(isValidIban("SA03 8000 0000 6080 1016 7518")).toBe(false); expect(isValidIban("12345")).toBe(false); expect(isValidIban("")).toBe(false);
  });
});

describe("validateLinked", () => {
  it("حالة صحيحة", () => { expect(validateLinked(base, chart, none)).toBeNull(); });
  it("الاسم والأب والكود", () => {
    expect(validateLinked({ ...base, name: "  " }, chart, none)).toBe("name"); expect(validateLinked({ ...base, parent: null }, chart, none)).toBe("parent");
    expect(validateLinked({ ...base, code: "" }, chart, none)).toBe("code"); expect(validateLinked({ ...base, code: "210101" }, chart, none)).toBe("codeDup");
  });
  it("تكرار اسم الحساب تحت نفس الأب فقط", () => {
    expect(validateLinked({ ...base, name: "مورد قطع غيار" }, chart, none)).toBe("accDup");
    expect(validateLinked({ ...base, name: "مورد قطع غيار", parent: chart[2], code: "110301" }, chart, none)).toBeNull();
  });
  it("تكرار الطرف والخزنة", () => {
    expect(validateLinked(base, chart, { parties: ["شركة النور"], treasuries: [] })).toBe("partyDup");
    expect(validateLinked({ ...base, kind: "cash", parent: chart[0], code: "110101", name: "خزنة الفرع" }, chart, { parties: [], treasuries: ["خزنة  الفرع"] })).toBe("treasuryDup");
  });
  it("أيام الائتمان والرصيد والآيبان", () => {
    expect(validateLinked({ ...base, creditDays: "-1" }, chart, none)).toBe("credit"); expect(validateLinked({ ...base, creditDays: "1.5" }, chart, none)).toBe("credit");
    expect(validateLinked({ ...base, creditDays: "30" }, chart, none)).toBeNull();
    const cash: LinkedInput = { ...base, kind: "cash", parent: chart[0], code: "110101", name: "خزنة" };
    expect(validateLinked({ ...cash, openingBalance: "abc" }, chart, none)).toBe("opening"); expect(validateLinked({ ...cash, openingBalance: "150.5" }, chart, none)).toBeNull();
    const bank: LinkedInput = { ...cash, kind: "bank", parent: chart[1], code: "110201", name: "الراجحي" };
    expect(validateLinked({ ...bank, iban: "SA00" }, chart, none)).toBe("iban"); expect(validateLinked({ ...bank, iban: "SA03 8000 0000 6080 1016 7519" }, chart, none)).toBeNull();
  });
});

describe("payloads", () => {
  it("الحساب يرث نوع الأب ويكون غير تجميعي ونشطًا", () => {
    expect(accountPayload({ ...base, nameEn: "  An Nour " }, 9)).toEqual({ organization_id: 9, code: "210102", name: "شركة النور", name_en: "An Nour", type: "liability", parent_id: 5, is_group: false, is_active: true });
  });
  it("الطرف: أيام الائتمان الافتراضية 0 والحقول الفارغة null", () => {
    expect(partyPayload(base, 9, 77)).toEqual({ organization_id: 9, branch_id: null, type: "supplier", name: "شركة النور", account_id: 77, phone: null, tax_number: null, credit_days: 0 });
    expect(partyPayload({ ...base, kind: "customer", phone: " 0500 ", tax: "3000", creditDays: "45", branchId: 4 }, 9, 78)).toMatchObject({ type: "customer", phone: "0500", tax_number: "3000", credit_days: 45, branch_id: 4 });
  });
  it("الخزنة بلا حقول بنك، والبنك بآيبان منظّف", () => {
    const cash = treasuryPayload({ ...base, kind: "cash", parent: chart[0], openingBalance: "100" }, 9, 80);
    expect(cash).toEqual({ organization_id: 9, branch_id: null, name: "شركة النور", kind: "cash", account_id: 80, opening_balance: 100, is_active: true });
    const bank = treasuryPayload({ ...base, kind: "bank", parent: chart[1], iban: "sa03 8000 0000 6080 1016 7519", bankName: "الراجحي", accountNumber: " 123 " }, 9, 81);
    expect(bank).toMatchObject({ kind: "bank", opening_balance: 0, bank_name: "الراجحي", account_number: "123", iban: "SA0380000000608010167519" });
  });
});

describe("decideParent — الأب يتحوّل تجميعيًا أو يرفض", () => {
  const u = (o: Partial<typeof EMPTY_USAGE> = {}) => ({ ...EMPTY_USAGE, ...o });
  it("تجميعي: مسموح بلا تحويل حتى لو عليه استخدام", () => {
    expect(decideParent({ is_group: true }, u({ lines: 5 }))).toEqual({ ok: true, convert: false });
  });
  it("حساب نظيف بلا حركة: مسموح ويتحوّل تجميعيًا", () => {
    expect(decideParent({ is_group: false }, u())).toEqual({ ok: true, convert: true });
  });
  it("حساب عليه حركة (مثل سيارات): مرفوض", () => {
    expect(decideParent({ is_group: false }, u({ lines: 1 }))).toEqual({ ok: false, reason: "inUse" });
  });
  it("كل أنواع الربط تمنع: طرف/خزنة/ربط/أصل/مخزن/مصروف", () => {
    for (const k of ["parties", "treasuries", "accountMap", "assets", "warehouses", "posExpenses"] as const)
      expect(decideParent({ is_group: false }, u({ [k]: 1 }))).toEqual({ ok: false, reason: "inUse" });
  });
  it("حالة موروثة: غير تجميعي له أبناء وعليه حركة ← مسموح بلا تحويل", () => {
    expect(decideParent({ is_group: false }, u({ lines: 2, children: 2 }))).toEqual({ ok: true, convert: false, legacy: true });
  });
  it("له أبناء فقط بلا حركة ← يتحوّل تجميعيًا", () => {
    expect(decideParent({ is_group: false }, u({ children: 3 }))).toEqual({ ok: true, convert: true });
  });
  it("غير نشط: مرفوض", () => {
    expect(decideParent({ is_group: true, is_active: false }, u())).toEqual({ ok: false, reason: "inactive" });
  });
  it("المجموع لا يحسب الأبناء، والرسائل تذكر العدد", () => {
    expect(usageTotal(u({ lines: 2, children: 9 }))).toBe(2);
    expect(usageSummary(u({ lines: 2, parties: 1 }), true)).toBe("2 سطر قيد، 1 عميل/مورد");
    expect(blockedMessage("inUse", u({ lines: 2 }), true)).toContain("2 سطر قيد");
    expect(blockedMessage("inUse", u({ lines: 2 }), false)).toContain("2 journal lines");
  });
});

describe("القيود الافتتاحية لا تمنع الإضافة", () => {
  const u = (o: Partial<typeof EMPTY_USAGE> = {}) => ({ ...EMPTY_USAGE, ...o });
  it("كل السطور افتتاحية ← مسموح ويتحوّل تجميعيًا", () => {
    expect(decideParent({ is_group: false }, u({ lines: 3, openingLines: 3, openingNet: 0 }))).toEqual({ ok: true, convert: true });
    expect(usageTotal(u({ lines: 3, openingLines: 3 }))).toBe(0);
  });
  it("سطر حقيقي واحد مع الافتتاحي ← مرفوض ولا يعدّ الافتتاحي", () => {
    const x = u({ lines: 4, openingLines: 3 });
    expect(decideParent({ is_group: false }, x)).toEqual({ ok: false, reason: "inUse" });
    expect(usageSummary(x, true)).toBe("1 سطر قيد");
  });
  it("ربط خزنة مع قيود افتتاحية ← مرفوض", () => {
    expect(decideParent({ is_group: false }, u({ lines: 2, openingLines: 2, treasuries: 1 }))).toEqual({ ok: false, reason: "inUse" });
  });
});

import { partyKindOfParent } from "./linkedAccountLogic";
describe("partyKindOfParent", () => {
  const A = (id: number, code: string, name: string, type: "asset" | "liability", parent_id: number | null = null) => ({ id, organization_id: 1, code, name, type, is_group: true, is_active: true, parent_id } as never);
  const accs = [A(1, "1103", "العملاء (مدينون)", "asset"), A(2, "110301", "عملاء الجملة", "asset", 1), A(3, "2101", "الموردون", "liability"), A(4, "1101", "الصندوق", "asset")];
  it("يتعرف على أب العملاء والموردين وفروعهما", () => {
    expect(partyKindOfParent(accs[0], accs)).toBe("customer"); expect(partyKindOfParent(accs[1], accs)).toBe("customer"); expect(partyKindOfParent(accs[2], accs)).toBe("supplier");
  });
  it("غير ذلك = null", () => { expect(partyKindOfParent(accs[3], accs)).toBeNull(); expect(partyKindOfParent(null, accs)).toBeNull(); });
});

describe("مدة الائتمان الافتراضية", () => {
  const b = { kind: "customer" as const, name: "عميل", nameEn: "", parent: null, code: "1", phone: "", tax: "", creditDays: "", branchId: null, openingBalance: "", bankName: "", accountNumber: "", iban: "" };
  it("الافتراضي 30 يومًا ويُنتج credit_days=30", () => {
    expect(DEFAULT_CREDIT_DAYS).toBe(30);
    expect(partyPayload({ ...b, creditDays: String(DEFAULT_CREDIT_DAYS) }, 1, 2).credit_days).toBe(30);
  });
  it("المستخدم يغيّرها: قيمة أخرى أو 0 للاستحقاق الفوري، والفراغ = 0", () => {
    expect(partyPayload({ ...b, creditDays: "45" }, 1, 2).credit_days).toBe(45);
    expect(partyPayload({ ...b, creditDays: "0" }, 1, 2).credit_days).toBe(0);
    expect(partyPayload({ ...b, creditDays: "" }, 1, 2).credit_days).toBe(0);
  });
});
