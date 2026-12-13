import { describe, expect, it } from "vitest";
import { fullQuad, orderCorners, outputSize, polygonArea, solveHomography, warpPerspective, type RGBA } from "./scanGeometry";

describe("scanGeometry", () => {
  it("يرتّب الزوايا أيًّا كان ترتيب الإدخال", () => {
    const pts = [{ x: 90, y: 80 }, { x: 10, y: 12 }, { x: 8, y: 85 }, { x: 95, y: 9 }];
    expect(orderCorners(pts)).toEqual([{ x: 10, y: 12 }, { x: 95, y: 9 }, { x: 90, y: 80 }, { x: 8, y: 85 }]);
  });
  it("أبعاد الناتج من أطول الضلعين المتقابلين، وبحد أقصى", () => {
    expect(outputSize([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }])).toEqual({ w: 100, h: 50 });
    expect(outputSize([{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 2500 }, { x: 0, y: 2500 }], 2400)).toEqual({ w: 2400, h: 1200 });
  });
  it("مساحة المضلع", () => { expect(polygonArea([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }])).toBe(12); });
  it("التحويل الهوية يعيد المعاملات المتوقعة", () => {
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const H = solveHomography(sq, sq) as number[]; expect(H[0]).toBeCloseTo(1); expect(H[4]).toBeCloseTo(1); expect(H[1]).toBeCloseTo(0); expect(H[6]).toBeCloseTo(0);
  });
  it("نقاط منحلّة (على خط) تعيد null", () => {
    const line = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }];
    expect(solveHomography(line, line)).toBeNull();
  });
  it("تصحيح المنظور يحوّل رباعيًا مائلًا إلى مستطيل بلا فراغات", () => {
    // صورة 120×100: خلفية سوداء ومستطيل أبيض مائل بزوايا معلومة
    const W = 120, H = 100, quad = [{ x: 20, y: 15 }, { x: 100, y: 25 }, { x: 95, y: 85 }, { x: 15, y: 75 }];
    const data = new Uint8ClampedArray(W * H * 4); const inside = (x: number, y: number): boolean => {
      let s = 0; for (let i = 0; i < 4; i++) { const a = quad[i]!, b = quad[(i + 1) % 4]!; const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); if (c === 0) continue; if (s === 0) s = Math.sign(c); else if (Math.sign(c) !== s) return false; } return true; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = inside(x + 0.5, y + 0.5) ? 255 : 0, o = (y * W + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255; }
    const src: RGBA = { data, width: W, height: H };
    const corners = orderCorners(quad), { w, h } = outputSize(corners);
    const out = warpPerspective(src, corners, w, h);
    // الحواف الداخلية للناتج (بعد هامش بكسل واحد) كلها بيضاء = لا خلفية سوداء متبقية
    let dark = 0, total = 0; for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { total++; if ((out.data[(y * w + x) * 4] as number) < 200) dark++; }
    expect(dark / total).toBeLessThan(0.01);
    expect(Math.abs(w - 81)).toBeLessThan(4); expect(Math.abs(h - 60)).toBeLessThan(4);
  });
  it("fullQuad يغطي الصورة كلها", () => { expect(fullQuad(10, 5)).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }]); });
});
