import { describe, it, expect } from "vitest";
import { planChartImport, type PlanRow } from "./chartImportPlan";
import type { GLAccount } from "../../lib/accountingDb";

const acc = (id: number, code: string, name: string, type: GLAccount["type"], is_group: boolean, parent_id: number | null = null): GLAccount =>
  ({ id, organization_id: 10, code, name, type, is_group, parent_id, is_active: true } as GLAccount);

const tpl = [
  acc(1, "1", "الأصول", "asset", true),
  acc(2, "11", "الأصول المتداولة", "asset", true, 1),
  acc(3, "1101", "الصندوق", "asset", false, 2),
  acc(4, "1103", "العملاء", "asset", true, 2),
];
const row = (code: string, name: string, parent: string | null, is_group = false, type: PlanRow["type"] = "asset"): PlanRow => ({ code, name, type, parent, is_group });

describe("planChartImport", () => {
  it("يقبل حسابًا جديدًا تحت مجموعة موجودة", () => {
    const p = planChartImport(tpl, [row("110301", "عملاء شده", "1103")]);
    expect(p.ok).toBe(true); expect(p.toAdd).toHaveLength(1);
  });
  it("يتخطى الموجود بنفس الكود والاسم", () => {
    const p = planChartImport(tpl, [row("1101", "الصندوق", "11")]);
    expect(p.ok).toBe(true); expect(p.same).toHaveLength(1); expect(p.toAdd).toHaveLength(0);
  });
  it("يمنع تعارض الكود: نفس الكود باسم مختلف", () => {
    const p = planChartImport(tpl, [row("1101", "عملاء شده", "11")]);
    expect(p.ok).toBe(false); expect(p.errors[0].kind).toBe("code_conflict");
  });
  it("يمنع التعليق تحت حساب ورقي في القاعدة (السبب الجذري)", () => {
    const p = planChartImport(tpl, [row("110101", "الصندوق مع حمد", "1101")]);
    expect(p.ok).toBe(false); expect(p.errors.map((e) => e.kind)).toContain("parent_not_group");
  });
  it("يمنع أبًا مجموعة عليه قيود", () => {
    const p = planChartImport(tpl, [row("110301", "عملاء شده", "1103")], new Set([4]));
    expect(p.errors.map((e) => e.kind)).toContain("parent_has_postings");
  });
  it("يمنع أبًا غير موجود وأبًا ورقيًا داخل الملف", () => {
    const p = planChartImport(tpl, [row("12", "س", "99"), row("1201", "ص", "1202"), row("1202", "ع", "11", false)]);
    const k = p.errors.map((e) => e.kind);
    expect(k).toContain("parent_missing"); expect(k).toContain("parent_not_group");
  });
  it("يمنع الدورات وتكرار الكود داخل الملف واختلاف النوع", () => {
    const p = planChartImport(tpl, [row("A", "أ", "B", true), row("B", "ب", "A", true), row("A", "أ2", null), row("110302", "ج", "1103", false, "expense")]);
    const k = p.errors.map((e) => e.kind);
    expect(k).toContain("cycle"); expect(k).toContain("dup_code_in_file"); expect(k).toContain("type_mismatch");
  });
  it("الاسم المكرر بكود آخر تحذير لا خطأ", () => {
    const p = planChartImport(tpl, [row("110302", "العملاء", "1103")]);
    expect(p.ok).toBe(true); expect(p.warnings[0].kind).toBe("dup_name");
  });
});
