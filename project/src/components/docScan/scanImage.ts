// جسر المتصفح: تحميل الصورة (مع اتجاه EXIF) إلى Canvas، تدوير، كشف، وتوليد ملف JPEG مقصوص مُصحَّح المنظور.
import { detectDocumentCorners, type Detection } from "./scanDetect";
import { applyScanFilter, type ScanFilter } from "./scanFilter";
import { outputSize, warpPerspective, type Quad, type RGBA } from "./scanGeometry";

export const SCAN_MAX_SIDE = 2400;
export const JPEG_QUALITY = 0.85;

export async function loadScanCanvas(file: File, maxSide = SCAN_MAX_SIDE): Promise<HTMLCanvasElement> {
  let src: CanvasImageSource, w = 0, h = 0, release: (() => void) | null = null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    src = bmp; w = bmp.width; h = bmp.height; release = () => bmp.close();
  } catch {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("decode")); i.src = url; });
    src = img; w = img.naturalWidth; h = img.naturalHeight; release = () => URL.revokeObjectURL(url);
  }
  if (!w || !h) throw new Error("empty image");
  const k = Math.min(1, maxSide / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height); release?.();
  return c;
}
export function rotateCanvas(c: HTMLCanvasElement, quarterTurns: number): HTMLCanvasElement {
  const q = ((quarterTurns % 4) + 4) % 4; if (!q) return c;
  const o = document.createElement("canvas"), swap = q % 2 === 1; o.width = swap ? c.height : c.width; o.height = swap ? c.width : c.height;
  const x = o.getContext("2d")!; x.translate(o.width / 2, o.height / 2); x.rotate((q * Math.PI) / 2); x.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}
export const canvasRGBA = (c: HTMLCanvasElement): RGBA => { const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height); return { data: d.data, width: d.width, height: d.height }; };
export const detectOnCanvas = (c: HTMLCanvasElement): Detection => detectDocumentCorners(canvasRGBA(c));

/** يقصّ الرباعي ويصحّح المنظور ويحفظه JPEG؛ الاسم الأصلي + «-scan.jpg» */
export async function cropToFile(c: HTMLCanvasElement, corners: Quad, originalName: string, filter: ScanFilter = "original"): Promise<File> {
  const { w, h } = outputSize(corners), out = applyScanFilter(warpPerspective(canvasRGBA(c), corners, w, h), filter);
  const o = document.createElement("canvas"); o.width = w; o.height = h;
  o.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(out.data), w, h), 0, 0);
  const blob = await new Promise<Blob | null>((r) => o.toBlob(r, "image/jpeg", JPEG_QUALITY));
  if (!blob) throw new Error("encode");
  return new File([blob], `${originalName.replace(/\.[^.]+$/, "") || "scan"}-scan.jpg`, { type: "image/jpeg", lastModified: Date.now() });
}

/** معاينة سريعة للنتيجة (مصغّرة) بعد القص والفلتر */
export function renderPreview(c: HTMLCanvasElement, corners: Quad, filter: ScanFilter, target: HTMLCanvasElement, maxSide = 420): void {
  const { w, h } = outputSize(corners, maxSide), out = applyScanFilter(warpPerspective(canvasRGBA(c), corners, w, h), filter);
  target.width = w; target.height = h; target.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(out.data), w, h), 0, 0);
}
