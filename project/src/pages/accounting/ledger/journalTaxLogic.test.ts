import { describe, it, expect } from "vitest";
import { applyTaxToLine, builtinTaxes, splitTax, suggestVatAccounts, type TaxDef } from "./journalTaxLogic";
import type { GLAccount } from "../../lib/accountingDb";
import { totals, type JLine } from "./journalFormLogic";

const acc = (id: number, code: string, name: string, type: string, is_group = false): GLAccount => ({ id, code, name, type, is_group, is_active: true } as unknown as GLAccount);
const CHART = [acc(11, "1105", "ضريبة القيمة المضافة - مدخلات", "asset"), acc(12, "2103", "ضريبة القيمة المضافة - مخرجات", "liability"), acc(13, "2100", "ضريبة (تجميعي) مدخلات", "asset", true)];
const T = (id: string, kind: "sales" | "purchases", rate: number, inc: boolean, vat: number | null = kind === "sales" ? 301 : 201): TaxDef => ({ id, name: id, rate, price_included: inc, kind, vat_account_id: vat });
const S15 = T("s15", "sales", 15, false), S15I = T("s15i", "sales", 15, true), P15 = T("p15", "purchases", 15, false), P15I = T("p15i", "purchases", 15, true);
const S5 = T("s5", "sales", 5, false), S0 = T("s0", "sales", 0, false);

const L = (account_id: number | "", debit: string, credit: string): JLine => ({ account_id, debit, credit, branch_id: "", note: "", party_id: null });

describe("splitTax", () => {
  it("غير شاملة: المدخل = الأساس والضريبة = الأساس × النسبة", () => {
    expect(splitTax(10000, 15, false)).toEqual({ baseCents: 10000, taxCents: 1500, totalCents: 11500 });
  });
  it("شاملة: المدخل = الإجمالي، الأساس = ÷1.15، الضريبة = الفرق", () => {
    expect(splitTax(11500, 15, true)).toEqual({ baseCents: 10000, taxCents: 1500, totalCents: 11500 });
  });
  it("تقريب لخانتين، والفرق على الأساس (الإجمالي ثابت)", () => {
    const s = splitTax(10000, 15, true); // 100 ÷ 1.15 = 86.9565…
    expect(s.baseCents).toBe(8696); expect(s.taxCents).toBe(1304); expect(s.baseCents + s.taxCents).toBe(10000);
    const n = splitTax(3333, 15, false); // 33.33 × 15% = 4.9995 → 5.00
    expect(n.taxCents).toBe(500);
    expect(splitTax(1005, 15, false).taxCents).toBe(151); // 150.75 → 151 (نصف لأعلى)
  });
  it("نسبة صفرية أو سالبة لا تولّد ضريبة", () => {
    expect(splitTax(10000, 0, false).taxCents).toBe(0);
    expect(splitTax(10000, -5, true).taxCents).toBe(0);
  });
});

describe("الخيارات الجاهزة", () => {
  it("أربعة خيارات: مبيعات/مشتريات × شاملة/غير شاملة، مربوطة بحساب المخرجات/المدخلات", () => {
    const b = builtinTaxes(15, CHART);
    expect(b.map((x) => [x.kind, x.price_included])).toEqual([["sales", true], ["sales", false], ["purchases", true], ["purchases", false]]);
    expect(b.filter((x) => x.kind === "sales").every((x) => x.vat_account_id === 12)).toBe(true);
    expect(b.filter((x) => x.kind === "purchases").every((x) => x.vat_account_id === 11)).toBe(true);
    expect(b.every((x) => x.rate === 15)).toBe(true);
  });
  it("لا يقترح حسابًا تجميعيًا، ويعيد null عند غياب الحساب", () => {
    expect(suggestVatAccounts(CHART)).toEqual({ output: 12, input: 11 });
    expect(suggestVatAccounts([acc(13, "2100", "ضريبة مدخلات", "asset", true)])).toEqual({ output: null, input: null });
  });
});

describe("applyTaxToLine", () => {
  it("مشتريات غير شاملة على سطر مدين: ضريبة المدخلات مدينة في سطر منفصل والقيد يتوازن", () => {
    const lines = [L(501, "100", ""), L(101, "", "115")];
    const r = applyTaxToLine(lines, 0, P15);
    expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.lines).toHaveLength(3);
    expect(r.lines[0].debit).toBe("100");
    expect(r.lines[1]).toMatchObject({ account_id: 201, debit: "15", credit: "" });
    expect(totals(r.lines).balanced).toBe(true);
  });
  it("مبيعات شاملة على سطر دائن: الأساس يُنقص والضريبة على حساب المخرجات دائنة", () => {
    const lines = [L(101, "115", ""), L(401, "", "115")];
    const r = applyTaxToLine(lines, 1, S15I);
    expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.lines[1]).toMatchObject({ account_id: 401, credit: "100" });
    expect(r.lines[2]).toMatchObject({ account_id: 301, credit: "15", debit: "" });
    expect(totals(r.lines).balanced).toBe(true); expect(totals(r.lines).credit).toBe(115);
  });
  it("مشتريات شاملة على سطر مدين: الأساس مدين والضريبة على المدخلات", () => {
    const r = applyTaxToLine([L(501, "115", ""), L(101, "", "115")], 0, P15I);
    expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.lines[0].debit).toBe("100"); expect(r.lines[1]).toMatchObject({ account_id: 201, debit: "15" });
    expect(totals(r.lines).balanced).toBe(true);
  });
  it("مبيعات غير شاملة: الأساس كما أُدخل والضريبة تُضاف على المخرجات", () => {
    const r = applyTaxToLine([L(101, "115", ""), L(401, "", "100")], 1, S15);
    expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.lines[1].credit).toBe("100"); expect(r.lines[2]).toMatchObject({ account_id: 301, credit: "15" });
    expect(totals(r.lines).balanced).toBe(true);
  });
  it("تقريب الشاملة: الفرق يبقى على سطر الأساس فيظل القيد متوازنًا", () => {
    const r = applyTaxToLine([L(101, "100", ""), L(401, "", "100")], 1, S15I);
    expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.lines[1].credit).toBe("86.96"); expect(r.lines[2].credit).toBe("13.04");
    expect(totals(r.lines)).toMatchObject({ debit: 100, credit: 100, balanced: true });
  });
  it("قيد بعدة أسطر بضرائب مختلفة", () => {
    // مدين: مصروف أ 200 (مشتريات 15%) = 30، مصروف ب 80 (مشتريات 5%) = 4، مصروف ج إجمالي 115 (مشتريات شاملة) = 100+15، مصروف د 50 بنسبة صفر → لا ضريبة
    const P5 = T("p5", "purchases", 5, false);
    let lines: JLine[] = [L(501, "200", ""), L(502, "80", ""), L(503, "115", ""), L(504, "50", ""), L(101, "", "479")];
    const steps: [number, TaxDef][] = [[0, P15], [2, P5], [4, P15I]];
    for (const [i, tax] of steps) { const r = applyTaxToLine(lines, i, tax); expect(r.ok).toBe(true); if (!r.ok) return; lines = r.lines; }
    expect(applyTaxToLine(lines, lines.findIndex((x) => x.account_id === 504), S0)).toEqual({ ok: false, reason: "zero_tax" });
    expect(totals(lines)).toMatchObject({ debit: 479, credit: 479, balanced: true });
    expect(lines.filter((x) => Number(x.account_id) === 201)).toHaveLength(3);
  });
  it("مبيعات ومشتريات معًا في قيد واحد: كل نوع على حسابه", () => {
    let lines: JLine[] = [L(501, "100", ""), L(401, "", "200"), L(101, "70", "")];
    // مشتريات 15% على السطر الأول (+15 مدين)، مبيعات 5% على الثاني (+10 دائن)، والباقي نقدية
    let r = applyTaxToLine(lines, 0, P15); expect(r.ok).toBe(true); if (!r.ok) return; lines = r.lines;
    r = applyTaxToLine(lines, 2, S5); expect(r.ok).toBe(true); if (!r.ok) return; lines = r.lines;
    expect(lines.find((x) => x.account_id === 201)?.debit).toBe("15"); expect(lines.find((x) => x.account_id === 301)?.credit).toBe("10");
    expect(totals(lines)).toMatchObject({ debit: 185, credit: 210 }); // سطر النقدية الطرف المقابل يُدخل يدويًا (+25)
  });
  it("رفض الحالات غير الصالحة دون تعديل الأسطر", () => {
    const base = [L(501, "100", ""), L("", "", "50"), L(502, "", ""), L(503, "10", "5"), L(301, "10", "")];
    expect(applyTaxToLine(base, 1, S15)).toEqual({ ok: false, reason: "no_account" });
    expect(applyTaxToLine(base, 2, S15)).toEqual({ ok: false, reason: "no_amount" });
    expect(applyTaxToLine(base, 3, S15)).toEqual({ ok: false, reason: "both_sides" });
    expect(applyTaxToLine(base, 0, T("x", "sales", 15, false, null))).toEqual({ ok: false, reason: "no_tax_account" });
    expect(applyTaxToLine(base, 4, S15)).toEqual({ ok: false, reason: "same_account" });
  });
});
