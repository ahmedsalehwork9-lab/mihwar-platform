import { describe, expect, it } from "vitest";
import { journalPurchases, netPurchaseRows, purchaseScope, sumTotal, type PAcc } from "./journalPurchases";
import type { JEntry } from "./journalSales";

// شجرة مطابقة لحسابات المنشأة الفعلية
const accs: PAcc[] = [
  { id: 2, parent_id: 1, code: "11", name: "الأصول المتداولة" }, { id: 3, parent_id: 2, code: "1101", name: "الصندوق" }, { id: 4, parent_id: 2, code: "1102", name: "البنك" },
  { id: 5, parent_id: 2, code: "1103", name: "العملاء" }, { id: 6, parent_id: 2, code: "1104", name: "المخزون" },
  { id: 101, parent_id: 3, code: "110101", name: "خزنة دلة" }, { id: 103, parent_id: 3, code: "110103", name: "خزنة الخضرية" },
  { id: 201, parent_id: 4, code: "110201", name: "بنك دلة" }, { id: 203, parent_id: 4, code: "110203", name: "بنك الاهلي" },
  { id: 401, parent_id: 6, code: "110401", name: "مخزون دلة" }, { id: 402, parent_id: 6, code: "110402", name: "مخزون الخضرية" },
  { id: 106, parent_id: 2, code: "1106", name: "ضريبة المدخلات" }, { id: 17, parent_id: 16, code: "21", name: "الخصوم" }, { id: 18, parent_id: 17, code: "2101", name: "الموردون" },
  { id: 2103, parent_id: 17, code: "2103", name: "ضريبة المخرجات" }, { id: 210103, parent_id: 18, code: "210103", name: "حمي الشمال" }, { id: 210102, parent_id: 18, code: "210102", name: "نور الغربية" },
  { id: 5101, parent_id: null, code: "5101", name: "تكلفة المبيعات" }, { id: 1103001, parent_id: 5, code: "110301", name: "عميل" },
];
const scope = purchaseScope(accs, [{ role: "output_vat", account_id: 2103 }]);
let n = 0;
const E = (description: string, date: string, branch: number | null, lines: [number, number, number, (number | null)?][], extra: Partial<JEntry> = {}): JEntry =>
  ({ id: ++n, entry_no: n, entry_year: 2026, date, status: "posted", description, branch_id: branch, lines: lines.map(([a, d, c, b]) => ({ account_id: a, debit: d, credit: c, branch_id: b ?? null })), ...extra } as JEntry);
const run = (es: JEntry[], linked = new Set<number>(), branch: number | null = null) => journalPurchases(es, accs, scope, linked, "2026-12-01", "2026-12-31", branch);

describe("مشتريات القيود", () => {
  it("شراء نقدًا / بنكي / آجل: مخزون + ضريبة مقابل خزنة أو بنك أو مورد", () => {
    const r = run([
      E("فاتورة مشتريات نقدا", "2026-12-03", 73, [[401, 331, 0], [106, 49.65, 0], [101, 0, 380.65]]),
      E("فاتورة مشتريات بنكي", "2026-12-03", null, [[401, 346.97, 0], [106, 52.05, 0], [201, 0, 399.02]]),
      E("فاتورة مشتريات اجل", "2026-12-02", null, [[401, 300, 0], [106, 90, 0], [210103, 0, 390]]),
    ]);
    expect(r.purchases).toHaveLength(3); expect(r.returns).toHaveLength(0);
    expect(sumTotal(r.purchases)).toBe(1169.67); // 380.65 + 399.02 + 390
    expect(r.purchases.find((x) => x.supplier_name)?.supplier_name).toBe("حمي الشمال");
    expect(r.purchases[0].subtotal).toBe(331); expect(r.purchases[0].tax_amount).toBe(49.65);
  });
  it("المشتريات المسجلة كقيد «عام» تُحسب أيضًا (التصنيف بالتركيب)", () => {
    const r = run([E("فاتورة مشتريات بنكي زد اوتو", "2026-12-02", null, [[401, 1018, 0], [106, 152.7, 0], [201, 0, 1170.7]], { })]);
    expect(sumTotal(r.purchases)).toBe(1170.7);
  });
  it("ضريبة المشتريات المسجلة في حساب المخرجات 2103 تُقرأ كضريبة مشتريات", () => {
    const r = run([E("مشتريات فرع الخضرية شبكة", "2026-12-06", 80, [[402, 229.57, 0, 80], [2103, 34.43, 0, 80], [203, 0, 264, 80]])]);
    expect(r.purchases[0].tax_amount).toBe(34.43); expect(r.purchases[0].total).toBe(264);
  });
  it("مردود مشتريات حقيقي: مخزون دائن + ضريبة دائنة (في 2103) مقابل مورد مدين", () => {
    const r = run([E("مرتجع مشتريات اجل", "2026-12-02", null, [[210103, 161, 0], [2103, 0, 21], [401, 0, 140]])]);
    expect(r.purchases).toHaveLength(0); expect(r.returns).toHaveLength(1);
    expect(r.returns[0].subtotal).toBe(140); expect(r.returns[0].tax_amount).toBe(21); expect(r.returns[0].total).toBe(161);
  });
  it("«عكس قيد» ليس مردودًا: يخصم من المشتريات فيصير الصافي صفرًا", () => {
    const orig = E("فاتورة مشتريات اجل نور الغربية", "2026-12-02", null, [[401, 14955.97, 0], [106, 2243.39, 0], [210102, 0, 17199.36]]);
    const rev = E(`عكس قيد JV-2026-${String(orig.entry_no).padStart(4, "0")} — فاتورة مشتريات`, "2026-12-03", null, [[401, 0, 14955.97], [106, 0, 2243.39], [210102, 17199.36, 0]]);
    const r = run([orig, rev]);
    expect(r.returns).toHaveLength(0); expect(r.purchases).toHaveLength(2);
    expect(sumTotal(r.purchases)).toBe(0); expect(r.purchases[1].kind).toBe("reversal");
  });
  it("عكس مردود يخصم من المردودات لا من المشتريات", () => {
    const r = run([E("عكس قيد JV-2026-0002 — مرتجع مشتريات", "2026-12-04", null, [[210103, 0, 161], [2103, 21, 0], [401, 140, 0]])]);
    expect(r.purchases).toHaveLength(0); expect(r.returns[0].total).toBe(-161);
  });
  it("تحويل مخزون من فرع إلى فرع (مخزون مقابل مخزون) يُستبعد تمامًا", () => {
    const r = run([E("تحويل مخزون دلة إلى الخضرية", "2026-12-05", 73, [[402, 500, 0, 80], [401, 0, 500, 73]])]);
    expect(r.purchases).toHaveLength(0); expect(r.returns).toHaveLength(0);
    expect(run([E("تحويل", "2026-12-05", 73, [[402, 500, 0, 80], [401, 0, 500, 73]])], new Set(), 80).purchases).toHaveLength(0);
  });
  it("تكلفة المبيعات (مخزون دائن مقابل تكلفة 5101) ليست مردودًا", () => {
    const r = run([E("تكلفة بضاعة مباعة", "2026-12-05", 73, [[5101, 200, 0], [401, 0, 200]])]);
    expect(r.purchases).toHaveLength(0); expect(r.returns).toHaveLength(0);
  });
  it("قيد المخزون مع عميل (ليس مورد/بنك/خزنة) لا يُحسب", () => {
    expect(run([E("x", "2026-12-05", 73, [[401, 100, 0], [1103001, 0, 100]])]).purchases).toHaveLength(0);
  });
  it("الاتجاه غير المتطابق يُستبعد (مخزون مدين وبنك مدين مقابل حساب آخر)", () => {
    expect(run([E("x", "2026-12-05", 73, [[401, 100, 0], [201, 100, 0], [5101, 0, 200]])]).purchases).toHaveLength(0);
  });
  it("تكلفة شحن بضاعة واردة (مخزون مدين / خزنة دائنة) تُحسب ضمن المشتريات بلا ضريبة", () => {
    const r = run([E("تكلفة شحن بضاعة واردة", "2026-12-03", 73, [[401, 190, 0, 73], [101, 0, 190, 73]])]);
    expect(r.purchases[0].total).toBe(190); expect(r.purchases[0].tax_amount).toBe(0);
  });
  it("المسودات وخارج الفترة والمرتبطة بفاتورة شراء تُستبعد، وعكس المرتبط يُستبعد أيضًا", () => {
    const linked = E("فاتورة مشتريات", "2026-12-03", null, [[401, 100, 0], [201, 0, 100]]);
    const revLinked = E(`عكس قيد JV-2026-${String(linked.entry_no).padStart(4, "0")} — فاتورة`, "2026-12-04", null, [[401, 0, 100], [201, 100, 0]]);
    const draft = E("مسودة", "2026-12-03", null, [[401, 100, 0], [201, 0, 100]], { status: "draft" });
    const old = E("قديم", "2026-11-30", null, [[401, 100, 0], [201, 0, 100]]);
    const r = run([linked, revLinked, draft, old], new Set([linked.id]));
    expect(r.purchases).toHaveLength(0); expect(r.returns).toHaveLength(0);
  });
  it("فلتر الفرع: يحسب أسطر الفرع فقط ولا يحسب قيود فرع آخر", () => {
    const es = [E("شراء دلة", "2026-12-03", 73, [[401, 100, 0, 73], [201, 0, 100, 73]]), E("شراء خضرية", "2026-12-03", 80, [[402, 50, 0, 80], [203, 0, 50, 80]])];
    expect(sumTotal(run(es, new Set(), 80).purchases)).toBe(50); expect(sumTotal(run(es, new Set(), 73).purchases)).toBe(100); expect(sumTotal(run(es).purchases)).toBe(150);
  });
  it("صافي المشتريات للتحليل = المشتريات − المردودات", () => {
    const r = run([E("شراء", "2026-12-02", null, [[401, 300, 0], [106, 90, 0], [210103, 0, 390]]), E("مرتجع مشتريات", "2026-12-02", null, [[210103, 161, 0], [2103, 0, 21], [401, 0, 140]])]);
    expect(sumTotal(netPurchaseRows(r))).toBe(229); // 390 − 161
  });
});
