// هندسة قصّ المستندات: ترتيب الزوايا + حساب الأبعاد + تصحيح المنظور (كمسح ضوئي). دوال نقية بلا DOM.
export type Pt = { x: number; y: number };
export type Quad = [Pt, Pt, Pt, Pt]; // tl, tr, br, bl
export type RGBA = { data: Uint8ClampedArray; width: number; height: number };

/** يرتّب 4 نقاط: أعلى-يسار، أعلى-يمين، أسفل-يمين، أسفل-يسار */
export function orderCorners(p: Pt[]): Quad {
  const s = (q: Pt): number => q.x + q.y, d = (q: Pt): number => q.x - q.y;
  const by = (f: (q: Pt) => number, max: boolean): Pt => p.reduce((a, b) => ((max ? f(b) > f(a) : f(b) < f(a)) ? b : a));
  return [by(s, false), by(d, true), by(s, true), by(d, false)];
}
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export function polygonArea(p: Pt[]): number {
  let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i] as Pt, r = p[(i + 1) % p.length] as Pt; a += q.x * r.y - r.x * q.y; } return Math.abs(a) / 2;
}
/** أبعاد الناتج المستطيل من الزوايا (أكبر ضلعين متقابلين) مع حد أقصى للضلع الأطول */
export function outputSize(c: Quad, maxSide = 2400): { w: number; h: number } {
  let w = Math.max(dist(c[0], c[1]), dist(c[3], c[2])), h = Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
  const k = Math.max(w, h) > maxSide ? maxSide / Math.max(w, h) : 1; w *= k; h *= k;
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}
/** يحلّ مصفوفة التحويل (8 معاملات) التي تحوّل نقاط src إلى dst؛ null لو المسألة منحلّة */
export function solveHomography(src: Pt[], dst: Pt[]): number[] | null {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i] as Pt, { x: u, y: v } = dst[i] as Pt;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]); A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let m = c; for (let r = c + 1; r < 8; r++) if (Math.abs((A[r] as number[])[c] as number) > Math.abs((A[m] as number[])[c] as number)) m = r;
    if (Math.abs((A[m] as number[])[c] as number) < 1e-10) return null;
    const tmp = A[c] as number[]; A[c] = A[m] as number[]; A[m] = tmp;
    const pr = A[c] as number[], pv = pr[c] as number;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue; const row = A[r] as number[], f = (row[c] as number) / pv;
      if (f !== 0) for (let k = c; k < 9; k++) row[k] = (row[k] as number) - f * (pr[k] as number);
    }
  }
  return A.map((row, i) => (row[8] as number) / ((row as number[])[i] as number));
}
/** تصحيح المنظور: يقصّ الرباعي corners من src إلى مستطيل outW×outH (عيّنة ثنائية الخطية) */
export function warpPerspective(src: RGBA, corners: Quad, outW: number, outH: number): RGBA {
  const H = solveHomography([{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }], corners);
  const out = new Uint8ClampedArray(outW * outH * 4);
  if (!H) return { data: out, width: outW, height: outH };
  const [h0, h1, h2, h3, h4, h5, h6, h7] = H as [number, number, number, number, number, number, number, number];
  const sw = src.width, sh = src.height, sd = src.data;
  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    const px = x + 0.5, py = y + 0.5, den = h6 * px + h7 * py + 1;
    let sx = (h0 * px + h1 * py + h2) / den - 0.5, sy = (h3 * px + h4 * py + h5) / den - 0.5;
    sx = Math.min(Math.max(sx, 0), sw - 1); sy = Math.min(Math.max(sy, 0), sh - 1);
    const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, sh - 1), fx = sx - x0, fy = sy - y0;
    const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4, o = (y * outW + x) * 4;
    for (let c = 0; c < 4; c++) {
      const top = (sd[i00 + c] as number) * (1 - fx) + (sd[i10 + c] as number) * fx, bot = (sd[i01 + c] as number) * (1 - fx) + (sd[i11 + c] as number) * fx;
      out[o + c] = top * (1 - fy) + bot * fy;
    }
  }
  return { data: out, width: outW, height: outH };
}
export const fullQuad = (w: number, h: number): Quad => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
