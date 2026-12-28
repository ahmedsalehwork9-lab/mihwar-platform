import { describe, expect, it } from "vitest";
import { cellsFromPdfItems } from "./positioned";

describe("positioned — تحويل عناصر pdf.js إلى خلايا مُطبَّعة", () => {
  const vp = { width: 600, height: 800, convertToViewportPoint: (x: number, y: number): [number, number] => [x, 800 - y] };
  it("يحوّل الإحداثيات إلى 0..1 مع قلب المحور الرأسي ويتجاهل النص الفارغ", () => {
    const c = cellsFromPdfItems([{ str: "ABC", transform: [1, 0, 0, 10, 60, 700], width: 30, height: 10 }, { str: "  ", transform: [1, 0, 0, 10, 0, 0], width: 5, height: 10 }, { str: "x" }], vp, 2);
    expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ t: "ABC", page: 2 });
    expect(c[0]!.x0).toBeCloseTo(0.1); expect(c[0]!.x1).toBeCloseTo(0.15); expect(c[0]!.y0).toBeCloseTo(90 / 800); expect(c[0]!.y1).toBeCloseTo(100 / 800);
  });
  it("بلا convertToViewportPoint يستخدم قلبًا بسيطًا", () => {
    const c = cellsFromPdfItems([{ str: "Z", transform: [1, 0, 0, 8, 0, 792], width: 6, height: 8 }], { width: 600, height: 800 }, 1);
    expect(c[0]!.y0).toBeCloseTo(0); expect(c[0]!.y1).toBeCloseTo(8 / 800);
  });
  it("convertToViewportPoint تُستدعى على الكائن (تعتمد على this كما في pdf.js)", () => {
    class VP { width = 600; height = 800; k = 800; convertToViewportPoint(x: number, y: number): [number, number] { return [x, this.k - y]; } }
    const c = cellsFromPdfItems([{ str: "Q", transform: [1, 0, 0, 10, 60, 700], width: 30, height: 10 }], new VP(), 1);
    expect(c).toHaveLength(1); expect(c[0]!.y0).toBeCloseTo(90 / 800);
  });
});
