// فلاتر «مظهر الماسح الضوئي»: تسوية إضاءة الخلفية (إزالة الظلال) ثم تبييض الورقة أو تحويلها لأبيض وأسود. دوال نقية.
import type { RGBA } from "./scanGeometry";

export type ScanFilter = "original" | "enhanced" | "bw";
export const SCAN_FILTERS: ScanFilter[] = ["enhanced", "bw", "original"];

const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
const smooth = (e0: number, e1: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function maxFilter(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = -r; k <= r; k++) { const v = src[y * w + Math.min(w - 1, Math.max(0, x + k))] as number; if (v > m) m = v; } tmp[y * w + x] = m; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = -r; k <= r; k++) { const v = tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x] as number; if (v > m) m = v; } out[y * w + x] = m; }
  return out;
}
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) s += src[y * w + Math.min(w - 1, Math.max(0, x + k))] as number; tmp[y * w + x] = s / n; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x] as number; out[y * w + x] = s / n; }
  return out;
}

/** تقدير إضاءة الخلفية (لون الورقة تحت النص والظل) على نسخة صغيرة ثم تكبيرها ثنائيًا */
export function estimateBackground(img: RGBA, small = 160): { sample: (x: number, y: number) => number } {
  const k = Math.min(1, small / Math.max(img.width, img.height)), w = Math.max(2, Math.round(img.width * k)), h = Math.max(2, Math.round(img.height * k));
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(img.width - 1, Math.floor(x / k)), sy = Math.min(img.height - 1, Math.floor(y / k)), i = (sy * img.width + sx) * 4;
    g[y * w + x] = 0.299 * (img.data[i] as number) + 0.587 * (img.data[i + 1] as number) + 0.114 * (img.data[i + 2] as number);
  }
  // التمدد يمحو النص الداكن، والتمويه يسلّس الانتقال بين مناطق الإضاءة
  const bg = boxBlur(boxBlur(maxFilter(g, w, h, Math.max(2, Math.round(Math.max(w, h) / 40))), w, h, Math.max(2, Math.round(Math.max(w, h) / 25))), w, h, 2);
  return {
    sample: (x, y) => {
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * k - 0.5)), fy = Math.min(h - 1, Math.max(0, (y + 0.5) * k - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
      const a = (bg[y0 * w + x0] as number) * (1 - ax) + (bg[y0 * w + x1] as number) * ax, b = (bg[y1 * w + x0] as number) * (1 - ax) + (bg[y1 * w + x1] as number) * ax;
      return a * (1 - ay) + b * ay;
    },
  };
}

/** يطبّق الفلتر على نسخة جديدة؛ original يعيد الصورة نفسها دون تعديل */
export function applyScanFilter(img: RGBA, mode: ScanFilter): RGBA {
  if (mode === "original") return img;
  const bg = estimateBackground(img), out = new Uint8ClampedArray(img.data.length), d = img.data;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const i = (y * img.width + x) * 4, b = Math.max(40, bg.sample(x, y)), r = d[i] as number, g = d[i + 1] as number, bl = d[i + 2] as number;
    if (mode === "enhanced") {
      // قسمة على الخلفية = ورقة بيضاء متساوية؛ ثم منحنى تباين خفيف يُغمّق النص ويحافظ على الألوان
      const f = 255 / b, curve = (v: number): number => { const t = clamp(v * f) / 255; return 255 * (t * t * (3 - 2 * t) * 0.6 + t * 0.4); };
      out[i] = curve(r); out[i + 1] = curve(g); out[i + 2] = curve(bl);
    } else {
      const ratio = (0.299 * r + 0.587 * g + 0.114 * bl) / b, v = 255 * smooth(0.5, 0.88, ratio);
      out[i] = out[i + 1] = out[i + 2] = v;
    }
    out[i + 3] = 255;
  }
  return { data: out, width: img.width, height: img.height };
}
