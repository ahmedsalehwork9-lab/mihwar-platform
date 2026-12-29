import { describe, expect, it } from "vitest";
import { AUTO_CONF, codeLike, decide, descKey, queryTokens, rankCandidates, scoreMatch, type Cand } from "./itemMatch";

const P = (id: number, name: string, code: string | null = null): Cand => ({ id, product_code: code, product_name: name, price: 1, quantity: 1 });

describe("itemMatch", () => {
  it("مفتاح الوصف يوحّد الهمزات والأرقام والرموز", () => {
    expect(descKey("  علب دائرية، ورقية — 350 ML ")).toBe(descKey("علب دائريه ورقيه 350 ml"));
    expect(descKey("x".repeat(300)).length).toBe(120);
  });
  it("كلمات الاستعلام: الأرقام والأطول أولًا وبحد 3", () => {
    const q = queryTokens("علب دائرية ورقية مع غطاء بلاستيك 350 ملي"); expect(q.length).toBeLessThanOrEqual(3); expect(q[0]).toBe("350");
    expect(queryTokens("a b")).toEqual([]);
  });
  it("أكواد محتملة داخل الوصف", () => { expect(codeLike("Oil filter 8-97376-1 OEM")).toEqual(["8-97376-1"]); expect(codeLike("كليشه")).toEqual([]); });
  it("الدرجة: تطابق قوي أعلى من الضعيف وكود الصنف حرفيًا يرفعها", () => {
    const a = P(1, "علب دائرية ورقية مع غطاء بلاستيك 350 ملي"), b = P(2, "كليشه طباعة");
    expect(scoreMatch("علب دائرية ورقية مع غطاء بلاستيك 350 ملي", a)).toBeGreaterThan(0.9); expect(scoreMatch("علب دائرية ورقية", b)).toBe(0);
    expect(scoreMatch("فلتر زيت 8-97376-1", P(3, "فلتر", "8-97376-1"))).toBeGreaterThanOrEqual(0.85);
  });
  it("الترتيب والقرار التلقائي: ثقة عالية وفارق كافٍ فقط", () => {
    const r = rankCandidates("Round can lid plastic 350", [P(1, "Round can with lid plastic 350 ml"), P(2, "Round can"), P(3, "Brake pad")]);
    expect(r[0]!.cand.id).toBe(1); expect(r.find((x) => x.cand.id === 3)).toBeUndefined();
    expect(decide([{ cand: P(1, "a"), conf: 0.95, common: 3, codeHit: false }, { cand: P(2, "b"), conf: 0.5, common: 1, codeHit: false }]).state).toBe("auto");
    expect(decide([{ cand: P(1, "a"), conf: 0.95, common: 3, codeHit: false }, { cand: P(2, "b"), conf: 0.9, common: 3, codeHit: false }]).state).toBe("none");
    expect(decide([{ cand: P(1, "a"), conf: 0.95, common: 1, codeHit: false }]).state).toBe("none");
    expect(decide([{ cand: P(1, "a"), conf: AUTO_CONF - 0.01, common: 3, codeHit: true }]).state).toBe("none"); expect(decide([]).pick).toBeNull();
  });
});

import { codeDigits, codeLevel, codeNorm, coreQuery, decideByCode } from "./itemMatch";
describe("مطابقة بكود الصنف المطبوع", () => {
  const P = (id: number, code: string | null) => ({ id, product_code: code });
  it("يطبّع الكود ويستخرج الأرقام ونص البحث", () => {
    expect(codeNorm("8-98095588-CH")).toBe("898095588CH"); expect(codeDigits("8-98095588-CH")).toBe("898095588");
    expect(coreQuery("8-98095588-CH")).toBe("98095588"); expect(coreQuery("C-898095588-0")).toBe("898095588"); expect(coreQuery("AB1")).toBe("AB1");
  });
  it("كود الفاتورة 8-98095588-CH يطابق كود المخزون C-898095588-0 (بادئة النوع ولاحقة الرقم)", () => {
    expect(codeLevel("8-98095588-CH", P(1, "C-898095588-0"))).toBe("core");
    expect(codeLevel("8-98095588-CH", P(2, "IR-898095588"))).toBe("core");
    expect(codeLevel("8-98095588-CH", P(3, "J-897606943-0"))).toBe("none");
    expect(codeLevel("8-98095588-CH", P(4, null))).toBe("none");
    expect(codeLevel("8-98095588-CH", P(5, "8-98095588-CH"))).toBe("exact");
  });
  it("عند تعدد الأصناف بنفس الأرقام يُفضَّل من تطابقت بادئته مع CH", () => {
    const r = decideByCode("8-98095588-CH", [P(5539, "C-898095588-0"), P(5940, "IR-898095588-0"), P(1, "x")]);
    expect(r.pick?.id).toBe(5539);
    const amb = decideByCode("8-98095588-XX", [P(5539, "C-898095588-0"), P(5940, "IR-898095588-0")]); expect(amb.pick).toBeNull(); expect(amb.matches).toHaveLength(2);
    expect(decideByCode("8-98095588-CH", [P(9, "zzz")]).matches).toEqual([]);
  });
});
