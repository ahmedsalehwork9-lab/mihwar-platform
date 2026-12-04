// =============================================================
// src/pages/branchSettings/logoUpload.ts
// رفع شعار المنشأة: يُصغَّر في المتصفح ويُحفظ كـ data URL في shops.logo_url (لا ملفات عامة ولا تخزين خارجي).
// الدوال النقية قابلة للاختبار؛ التحويل الفعلي يحتاج المتصفح (canvas).
// =============================================================
export const LOGO_MAX_PX = 480;
export const LOGO_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const LOGO_MAX_DATA_CHARS = 400_000;
const OK_TYPES = ["image/png", "image/jpeg", "image/webp"];

export const isDataImage = (v: string | null | undefined): boolean => /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test((v ?? "").trim());
export const logoDataOk = (v: string): boolean => isDataImage(v) && v.trim().length <= LOGO_MAX_DATA_CHARS;

/** أبعاد الشعار بعد التصغير مع الحفاظ على النسبة؛ لا تكبير أبدًا. */
export function fitSize(w: number, h: number, max = LOGO_MAX_PX): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export type LogoCheck = { ok: true } | { ok: false; ar: string; en: string };
export function checkLogoFile(f: { type: string; size: number }): LogoCheck {
  if (!OK_TYPES.includes(f.type)) return { ok: false, ar: "الصيغة غير مدعومة — استخدم PNG أو JPG أو WEBP", en: "Unsupported format — use PNG, JPG or WEBP" };
  if (f.size > LOGO_MAX_FILE_BYTES) return { ok: false, ar: "حجم الملف أكبر من 5 ميجابايت", en: "File is larger than 5 MB" };
  return { ok: true };
}

/** يقرأ الصورة ويصغّرها ويُرجع data URL (PNG للشفافية، وإن كبر الناتج يُحوَّل JPEG بخلفية بيضاء). */
export async function fileToLogoDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("image")); i.src = url; });
    const { w, h } = fitSize(img.naturalWidth, img.naturalHeight);
    if (!w) throw new Error("size");
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); if (!g) throw new Error("canvas");
    g.drawImage(img, 0, 0, w, h);
    let out = c.toDataURL("image/png");
    if (out.length > LOGO_MAX_DATA_CHARS) { g.globalCompositeOperation = "destination-over"; g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); out = c.toDataURL("image/jpeg", 0.85); }
    if (!logoDataOk(out)) throw new Error("big");
    return out;
  } finally { URL.revokeObjectURL(url); }
}
