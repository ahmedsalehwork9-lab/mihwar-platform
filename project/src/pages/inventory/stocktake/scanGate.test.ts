import { describe, it, expect } from "vitest";
import { INITIAL_GATE, accept, cleanCode } from "./scanGate";

describe("scanGate", () => {
  it("ينظّف ويرفض الفارغ والطويل", () => { expect(cleanCode(" 123\n")).toBe("123"); expect(cleanCode("")).toBeNull(); expect(cleanCode("x".repeat(65))).toBeNull(); expect(cleanCode("a\u0000b")).toBe("ab"); });
  it("أول مسح يُقبل", () => { const r = accept(INITIAL_GATE, "A1", 1000); expect(r.ok).toBe(true); expect(r.next).toEqual({ code: "A1", at: 1000 }); });
  it("نفس الكود خلال المهلة يُرفض، وبعدها يُقبل", () => {
    let g = accept(INITIAL_GATE, "A1", 1000).next;
    const dup = accept(g, "a1", 1500); expect(dup.ok).toBe(false); expect(dup.next).toBe(g);
    const later = accept(g, "A1", 3000); expect(later.ok).toBe(true);
  });
  it("كود مختلف يُقبل فورًا", () => { const g = accept(INITIAL_GATE, "A1", 1000).next; expect(accept(g, "B2", 1100).ok).toBe(true); });
});
