import { describe, expect, it } from "vitest";
import { branchReadiness, worstLevel } from "./branchReadiness";
import type { GLAccount, GLTreasury } from "../lib/accountingDb";
import type { MapRow, Wh } from "./branchLogic";

const A = (id: number, code: string, name: string, type: GLAccount["type"], branch_id: number | null = null, x: Partial<GLAccount> = {}): GLAccount =>
  ({ id, code, name, type, is_group: false, is_active: true, parent_id: null, organization_id: 1, branch_id, ...x } as GLAccount);
const T = (id: number, branch_id: number, kind: string): GLTreasury => ({ id, organization_id: 1, branch_id, name: "t" + id, kind, account_id: null, opening_balance: 0, is_active: true } as GLTreasury);
const W = (id: number, branch_id: number, inv: number | null = null): Wh => ({ id, branch_id, name: "المستودع الرئيسي", code: null, is_default: true, is_active: true, inventory_account_id: inv });

const accounts = [
  A(1, "4101", "المبيعات دلة", "revenue", 73), A(2, "4102", "مبيعات الثقبة", "revenue", 72), A(3, "4103", "مبيعات الخضرية", "revenue", 80),
  A(4, "4104", "مردودات المبيعات", "revenue"), A(6, "4106", "مردودات مبيعات الثقبة", "revenue", 72),
  A(10, "2103", "ضريبة المخرجات", "liability"),
  A(20, "110403", "مخزون الثقبة", "asset", 72), A(21, "110401", "مخزون دلة", "asset", 73),
  A(30, "5104", "تكلفة مبيعات الثقبة", "expense", 72), A(31, "5103", "تكلفة مبيعات دلة", "expense", 73),
];
const full: MapRow[] = [
  { branch_id: null, role: "revenue", account_id: 1 }, { branch_id: null, role: "output_vat", account_id: 10 },
  { branch_id: 72, role: "revenue", account_id: 2 }, { branch_id: 72, role: "inventory", account_id: 20 }, { branch_id: 72, role: "cogs", account_id: 30 },
];
const by = (r: ReturnType<typeof branchReadiness>, k: string) => r.find((x) => x.key === k)!;

describe("جاهزية الفرع المحاسبية", () => {
  it("فرع مكتمل: كل شيء سليم", () => {
    const r = branchReadiness({ branchId: 72, accounts, map: full, whs: [W(1, 72, 20)], treasuries: [T(1, 72, "cash"), T(2, 72, "bank")] });
    expect(worstLevel(r)).toBe("ok");
  });
  it("فرع بلا ربط يسقط على إيراد دلة: خطأ (حساب فرع آخر)", () => {
    const r = branchReadiness({ branchId: 80, accounts, map: [{ branch_id: null, role: "revenue", account_id: 1 }, { branch_id: null, role: "output_vat", account_id: 10 }], whs: [W(2, 80)], treasuries: [] });
    expect(by(r, "revenue").level).toBe("error");
    expect(by(r, "inventory").level).toBe("error");
    expect(by(r, "cogs").level).toBe("error");
    expect(worstLevel(r)).toBe("error");
  });
  it("حساب مخصص للفرع غير مربوط والفرع يستخدم حساب المنشأة العام: تحذير", () => {
    const acc = [...accounts, A(40, "4100", "مبيعات عامة", "revenue")];
    const r = branchReadiness({ branchId: 72, accounts: acc, map: [{ branch_id: null, role: "revenue", account_id: 40 }, { branch_id: null, role: "output_vat", account_id: 10 }], whs: [W(1, 72, 20)], treasuries: [] });
    expect(by(r, "revenue").level).toBe("warn");
  });
  it("المردودات: صفر خطأ، واحد مشترك تحذير، حساب الفرع سليم، متعدد خطأ", () => {
    const base = { branchId: 72, map: full, whs: [W(1, 72, 20)], treasuries: [] as GLTreasury[] };
    expect(by(branchReadiness({ ...base, accounts: accounts.filter((a) => !/مردود/.test(a.name)) }), "returns").level).toBe("error");
    expect(by(branchReadiness({ ...base, accounts: accounts.filter((a) => a.id !== 6) }), "returns").level).toBe("warn");
    expect(by(branchReadiness({ ...base, accounts }), "returns").level).toBe("ok");
    expect(by(branchReadiness({ ...base, accounts: [...accounts, A(7, "4108", "مرتجعات مبيعات الثقبة 2", "revenue", 72)] }), "returns").level).toBe("error");
  });
  it("المخزون: يكفي حساب المستودع الافتراضي إن لم يكن هناك ربط", () => {
    const m = full.filter((r) => r.role !== "inventory");
    expect(by(branchReadiness({ branchId: 72, accounts, map: m, whs: [W(1, 72, 20)], treasuries: [] }), "inventory").level).toBe("ok");
    expect(by(branchReadiness({ branchId: 72, accounts, map: m, whs: [W(1, 72, null)], treasuries: [] }), "inventory").level).toBe("error");
  });
  it("لا مستودع نشط: خطأ؛ خزنة/بنك غير مسجلين: تحذير", () => {
    const r = branchReadiness({ branchId: 72, accounts, map: full, whs: [], treasuries: [T(9, 73, "cash")] });
    expect(by(r, "warehouse").level).toBe("error");
    expect(by(r, "cash").level).toBe("warn"); expect(by(r, "bank").level).toBe("warn");
  });
  it("لا تُحسب خزن فروع أخرى لهذا الفرع", () => {
    const r = branchReadiness({ branchId: 72, accounts, map: full, whs: [W(1, 72, 20)], treasuries: [T(1, 73, "cash"), T(2, 73, "bank")] });
    expect(by(r, "cash").level).toBe("warn");
  });
});

import { setupTargets, setupSummary } from "./branchReadiness";
describe("تجهيز الحسابات بضغطة واحدة", () => {
  const it0 = (key: string, level: "ok" | "warn" | "error") => ({ key, level, ar: key, en: key });
  it("الأهداف: ما ليس سليمًا من الدور/المردودات/المستودع/الخزنة فقط (لا البنك ولا الضريبة)", () => {
    const t = setupTargets([it0("revenue", "ok"), it0("cogs", "error"), it0("output_vat", "error"), it0("bank", "warn"), it0("cash", "warn"), it0("returns", "error")]);
    expect(t).toEqual(["cogs", "cash", "returns"]);
  });
  it("لا أهداف عند سلامة كل شيء", () => { expect(setupTargets([it0("revenue", "ok"), it0("bank", "warn")])).toEqual([]); });
  it("ملخص النتيجة عربي/إنجليزي ويذكر الأكواد وإعادة الربط", () => {
    const r = { created: [{ role: "revenue", code: "4108" }, { role: "warehouse" }], kept: [], relinked: ["inventory"] };
    expect(setupSummary(r, "ar")).toBe("تم إنشاء: حساب المبيعات 4108، المستودع — أُعيد ربط: حساب المخزون");
    expect(setupSummary(r, "en")).toContain("Created: Sales account 4108");
    expect(setupSummary({ created: [], kept: ["revenue"], relinked: [] }, "ar")).toContain("لا شيء يلزم");
  });
});
