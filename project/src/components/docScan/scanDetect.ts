// كشف حواف المستند (إيصال/فاتورة) في صورة: عتبة Otsu على نسخة مصغّرة مموّهة، أكبر منطقة متصلة، ثم أقصى 4 نقاط.
// يجرّب الورقة الأفتح من الخلفية والأغمق منها. لا يعتمد على DOM فيُختبر في Node.
import { fullQuad, polygonArea, type Pt, type Quad, type RGBA } from "./scanGeometry";

/** أدنى فرق في متوسط السطوع (0–255) بين الورقة والخلفية لاعتبار الكشف موثوقًا */
const MIN_SEPARATION = 28;
export type Detection = { corners: Quad; found: boolean; confidence: number };

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(Math.max(x, 0), w - 1)] as number;
    for (let x = 0; x < w; x++) { tmp[y * w + x] = s / n; s += (src[y * w + Math.min(x + r + 1, w - 1)] as number) - (src[y * w + Math.max(x - r, 0)] as number); } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(Math.max(y, 0), h - 1) * w + x] as number;
    for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += (tmp[Math.min(y + r + 1, h - 1) * w + x] as number) - (tmp[Math.max(y - r, 0) * w + x] as number); } }
  return out;
}
function otsu(g: Float32Array): { thr: number; sep: number } {
  const hist = new Array<number>(256).fill(0); for (const v of g) hist[Math.min(255, Math.max(0, Math.round(v)))]! += 1;
  const total = g.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * (hist[i] as number);
  let wB = 0, sB = 0, best = 0, thr = 128, sep = 0;
  for (let t = 0; t < 256; t++) { wB += hist[t] as number; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += t * (hist[t] as number);
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; thr = t; sep = Math.abs(mF - mB); } }
  return { thr, sep };
}
type Comp = { area: number; tl: Pt; tr: Pt; br: Pt; bl: Pt; touches: number };
function largestComponent(mask: Uint8Array, w: number, h: number): Comp | null {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h); let best: Comp | null = null;
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!mask[s0] || seen[s0]) continue;
    let sp = 0; stack[sp++] = s0; seen[s0] = 1; let area = 0; const side = [0, 0, 0, 0];
    let tl = { x: 0, y: 0, v: Infinity }, br = { x: 0, y: 0, v: -Infinity }, tr = { x: 0, y: 0, v: -Infinity }, bl = { x: 0, y: 0, v: Infinity };
    while (sp) {
      const p = stack[--sp] as number, x = p % w, y = (p - x) / w; area++;
      if (y === 0) side[0]!++; if (y === h - 1) side[1]!++; if (x === 0) side[2]!++; if (x === w - 1) side[3]!++;
      const a = x + y, d = x - y;
      if (a < tl.v) tl = { x, y, v: a }; if (a > br.v) br = { x, y, v: a }; if (d > tr.v) tr = { x, y, v: d }; if (d < bl.v) bl = { x, y, v: d };
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
    }
    if (!best || area > best.area) {
      const touches = (side[0]! > 0.08 * w ? 1 : 0) + (side[1]! > 0.08 * w ? 1 : 0) + (side[2]! > 0.08 * h ? 1 : 0) + (side[3]! > 0.08 * h ? 1 : 0);
      best = { area, tl, tr, br, bl, touches };
    }
  }
  return best;
}

/** يكشف زوايا المستند. لو فشل الكشف يعيد كامل الصورة (found=false) ليضبطها المستخدم يدويًا. */
export function detectDocumentCorners(img: RGBA, maxDim = 320): Detection {
  const k = Math.min(1, maxDim / Math.max(img.width, img.height)), w = Math.max(8, Math.round(img.width * k)), h = Math.max(8, Math.round(img.height * k));
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(img.width - 1, Math.floor(x / k)), sy = Math.min(img.height - 1, Math.floor(y / k)), i = (sy * img.width + sx) * 4;
    g[y * w + x] = 0.299 * (img.data[i] as number) + 0.587 * (img.data[i + 1] as number) + 0.114 * (img.data[i + 2] as number);
  }
  const blurred = boxBlur(boxBlur(g, w, h, Math.max(2, Math.round(Math.max(w, h) / 70))), w, h, 2);
  const { thr, sep } = otsu(blurred), fallback: Detection = { corners: fullQuad(img.width, img.height), found: false, confidence: 0 };
  // لا فرق سطوع حقيقي بين ورقة وخلفية (صورة موحدة/ضجيج/إضاءة متدرجة): لا نخمّن
  if (sep < MIN_SEPARATION) return fallback;
  let pick: Comp | null = null;
  for (const bright of [true, false]) {
    const mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = (bright ? (blurred[i] as number) > thr : (blurred[i] as number) <= thr) ? 1 : 0;
    const c = largestComponent(mask, w, h), frac = c ? c.area / (w * h) : 0;
    if (c && frac >= 0.1 && frac <= 0.97 && c.touches <= 2 && (!pick || c.area > pick.area)) pick = c;
  }
  if (!pick) return fallback;
  const q: Quad = [pick.tl, pick.tr, pick.br, pick.bl].map((p) => ({ x: Math.min(img.width, Math.max(0, (p.x + 0.5) / k)), y: Math.min(img.height, Math.max(0, (p.y + 0.5) / k)) })) as Quad;
  const qa = polygonArea(q) * k * k, fill = qa > 0 ? Math.min(1, pick.area / qa) : 0;
  if (qa / (w * h) < 0.1) return fallback;
  return { corners: q, found: true, confidence: Math.round(fill * 100) / 100 };
}
