import { describe, expect, it } from "vitest";
import { detectDocumentCorners } from "./scanDetect";
import type { Pt, RGBA } from "./scanGeometry";

// صورة اصطناعية: ورقة (رباعي) بلون paper على خلفية bg، مع «نص» داخلي وضجيج خفيف
function synth(W: number, H: number, quad: Pt[] | null, paper: number, bg: number, seed = 1): RGBA {
  const data = new Uint8ClampedArray(W * H * 4); let s = seed; const rnd = (): number => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const inside = (x: number, y: number): boolean => { if (!quad) return true; let sg = 0; for (let i = 0; i < 4; i++) { const a = quad[i]!, b = quad[(i + 1) % 4]!; const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); if (c === 0) continue; if (sg === 0) sg = Math.sign(c); else if (Math.sign(c) !== sg) return false; } return true; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = inside(x + 0.5, y + 0.5) ? paper : bg; if (inside(x + 0.5, y + 0.5) && (x % 9 < 2) && (y % 7 < 3)) v = paper - 90; // نص
    v += (rnd() - 0.5) * 12; const o = (y * W + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255;
  }
  return { data, width: W, height: H };
}
const near = (a: Pt, b: Pt, tol: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

describe("detectDocumentCorners", () => {
  const quad = [{ x: 300, y: 200 }, { x: 1500, y: 260 }, { x: 1430, y: 1100 }, { x: 240, y: 1010 }];
  it("ورقة فاتحة مائلة على خلفية داكنة: يجد الزوايا الأربع بدقة", () => {
    const d = detectDocumentCorners(synth(1800, 1300, quad, 225, 70));
    expect(d.found).toBe(true); expect(d.confidence).toBeGreaterThan(0.85);
    quad.forEach((q, i) => expect(near(d.corners[i]!, q, 45)).toBe(true));
  });
  it("ورقة داكنة على خلفية فاتحة (القطبية المعاكسة)", () => {
    const d = detectDocumentCorners(synth(1800, 1300, quad, 60, 215, 7));
    expect(d.found).toBe(true); quad.forEach((q, i) => expect(near(d.corners[i]!, q, 45)).toBe(true));
  });
  it("ورقة تملأ الإطار كله: لا قص (found=false والزوايا = كامل الصورة)", () => {
    const d = detectDocumentCorners(synth(800, 600, null, 220, 80));
    expect(d.found).toBe(false); expect(d.corners[2]).toEqual({ x: 800, y: 600 });
  });
  it("صورة بلا مستند واضح (ضجيج/لون واحد): يفشل بأمان", () => {
    const d = detectDocumentCorners(synth(640, 480, null, 128, 128, 3)); expect(d.found).toBe(false);
  });
});
