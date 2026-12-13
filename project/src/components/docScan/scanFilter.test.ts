import { describe, expect, it } from "vitest";
import { applyScanFilter } from "./scanFilter";
import type { RGBA } from "./scanGeometry";

// ورقة بيضاء بتدرّج ظل (يسار مظلل 120 → يمين 230) مع «نص» داكن نسبيًا
function shaded(W = 200, H = 150): RGBA {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const light = 120 + (110 * x) / W, text = x % 20 < 3 && y % 15 < 6, v = text ? light * 0.35 : light, o = (y * W + x) * 4;
    data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255;
  }
  return { data, width: W, height: H };
}
const px = (im: RGBA, x: number, y: number): number => im.data[(y * im.width + x) * 4] as number;

describe("applyScanFilter", () => {
  it("original يعيد الصورة نفسها", () => { const s = shaded(); expect(applyScanFilter(s, "original")).toBe(s); });
  it("enhanced: الخلفية بيضاء متساوية حتى في المنطقة المظللة، والنص يبقى أغمق بوضوح", () => {
    const o = applyScanFilter(shaded(), "enhanced");
    expect(px(o, 25, 100)).toBeGreaterThan(225); expect(px(o, 185, 100)).toBeGreaterThan(225); // خلفية يسار (مظللة) ويمين
    expect(px(o, 41, 2)).toBeLessThan(110); // حرف «نص» في المنطقة اليسرى
  });
  it("bw: قيم ثنائية تقريبًا، والخلفية بيضاء والنص أسود", () => {
    const o = applyScanFilter(shaded(), "bw");
    expect(px(o, 25, 100)).toBe(255); expect(px(o, 185, 100)).toBe(255); expect(px(o, 41, 2)).toBeLessThan(40);
  });
  it("لا يغيّر الأبعاد ويُبقي الشفافية 255", () => { const o = applyScanFilter(shaded(64, 48), "bw"); expect([o.width, o.height, o.data[3]]).toEqual([64, 48, 255]); });
});
