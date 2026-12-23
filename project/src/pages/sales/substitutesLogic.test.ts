import { describe, it, expect } from "vitest";
import { normCode, nameTokens, rankSubstitutes, refNumbers, scoreSubstitute, type SubProduct } from "./substitutesLogic";

const P = (id: number, code: string, name: string, o: Partial<SubProduct> = {}): SubProduct => ({ id, code, name, brand: "", model: "", category: "", qty: 5, price: 10, attributes: null, ...o });
describe("normCode/refNumbers", () => {
  it("يوحّد صيغة الرقم", () => { expect(normCode("8-97023.123 A")).toBe("897023123a"); });
  it("أرقام مرجعية من الخصائص المناسبة فقط", () => {
    const s = refNumbers(P(1, "AB-1234", "x", { attributes: { OEM: "111-222, 333444", unit: "قطعة", color: "red", "رقم بديل": "9988776" } }));
    expect([...s].sort()).toEqual(["111222", "333444", "9988776", "ab1234"].sort());
  });
});
describe("scoreSubstitute", () => {
  it("نفس الرقم بصيغة مختلفة = 100، ونفس الكود حرفيًا = ليس بديلًا", () => {
    expect(scoreSubstitute(P(1, "897-023", "فلتر"), P(2, "897023", "فلتر آخر"))?.score).toBe(100);
    expect(scoreSubstitute(P(1, "897023", "فلتر"), P(2, "897023", "فلتر"))).toBeNull();
  });
  it("تقاطع OEM", () => {
    const r = scoreSubstitute(P(1, "A-1000", "فلتر زيت", { attributes: { oem: "55667788" } }), P(2, "B-2000", "فلتر زيت بديل", { attributes: { "OEM Ref": "55667788, 1" } }));
    expect(r?.reason).toBe("oem"); expect(r?.score).toBe(90);
  });
  it("تشابه الاسم يحتاج فئة أو موديل مشترك وكلمتين مشتركتين", () => {
    const base = P(1, "X1", "فلتر زيت ايسوزو ديماكس", { category: "فلاتر" });
    expect(scoreSubstitute(base, P(2, "Y1", "فلتر زيت ايسوزو ديماكس تجاري", { category: "فلاتر" }))?.reason).toBe("similar");
    expect(scoreSubstitute(base, P(3, "Y2", "فلتر زيت ايسوزو ديماكس", { category: "كهرباء" }))).toBeNull();
    expect(scoreSubstitute(base, P(4, "Y3", "فلتر هواء", { category: "فلاتر" }))).toBeNull();
    expect(nameTokens("قطعة جديد الفلتر")).toEqual(["الفلتر"].map((x) => x));
  });
});
describe("rankSubstitutes", () => {
  it("المتوفر فقط، الأعلى درجة ثم الأكثر كمية، وبحد", () => {
    const base = P(1, "A-1000", "فلتر زيت ايسوزو", { category: "فلاتر", attributes: { oem: "55667788" } });
    const c = [P(2, "A1000", "فلتر", { qty: 0 }), P(3, "A1000", "x", { qty: 3 }), P(4, "Z", "y", { attributes: { oem: "55667788" }, qty: 1 }), P(5, "S", "فلتر زيت ايسوزو جديد", { category: "فلاتر", qty: 9 })];
    const r = rankSubstitutes(base, c, { limit: 2 }); expect(r.map((x) => x.product.id)).toEqual([3, 4]);
    expect(rankSubstitutes(base, c).map((x) => x.product.id)).toEqual([3, 4, 5]);
    expect(rankSubstitutes(base, c, { availableOnly: false }).some((x) => x.product.id === 2)).toBe(true);
  });
});

import { groupElsewhere } from "./substitutesLogic";
describe("groupElsewhere", () => {
  const names = new Map([[73, "سماء السابعة دلة"], [80, "الخضرية"]]);
  it("يجمّع بالكود ويستبعد الصفر ويرتّب الفروع بالكمية", () => {
    const r = groupElsewhere([
      { shop_id: 73, product_code: "HY86590-28000", product_name: "CLIP", quantity: 9 },
      { shop_id: 80, product_code: "hy86590-28000", product_name: "CLIP", quantity: 2 },
      { shop_id: 80, product_code: "X1", product_name: "x", quantity: 0 },
    ], names);
    expect(r).toHaveLength(1); expect(r[0].total).toBe(11); expect(r[0].branches.map((b) => b.name)).toEqual(["سماء السابعة دلة", "الخضرية"]);
  });
  it("فارغ", () => expect(groupElsewhere([], names)).toEqual([]));
});
