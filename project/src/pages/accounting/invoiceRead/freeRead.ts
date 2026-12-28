// =============================================================
// freeRead.ts — قراءة مجانية على جهاز المستخدم: نص PDF مباشرة (pdf.js) أو OCR (tesseract.js) للصور والمسوحة.
// المكتبات تُحمَّل عند الحاجة من CDN (jsdelivr) ولا تُضاف كاعتماديات؛ تحتاج اتصالًا بالإنترنت أول مرة.
// =============================================================
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
const TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
export const FREE_MAX_BYTES = 12 * 1024 * 1024;
export type FreeError = "TYPE" | "TOO_BIG" | "LOAD" | "OCR";

type TessWord = { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } };
type TessApi = { recognize: (img: unknown, lang: string, opts?: { logger?: (m: { status: string; progress: number }) => void }) => Promise<{ data: { text: string; words?: TessWord[] } }> };
export type PdfViewport = { width: number; height: number; convertToViewportPoint?: (x: number, y: number) => [number, number] };
export type PdfItem = { str?: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number };
export type PdfPage = { getTextContent: () => Promise<{ items: PdfItem[] }>; getViewport: (o: { scale: number; rotation?: number }) => PdfViewport; render: (o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void> } };
export type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage> };
export type PdfApi = { getDocument: (o: { data: ArrayBuffer }) => { promise: Promise<PdfDoc> }; GlobalWorkerOptions: { workerSrc: string } };

const loadScript = (src: string): Promise<void> => new Promise((res, rej) => {
  if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
  const s = document.createElement("script"); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error("LOAD")); document.head.appendChild(s);
});
const getTess = async (): Promise<TessApi> => { await loadScript(TESS); const t = (window as unknown as { Tesseract?: TessApi }).Tesseract; if (!t) throw new Error("LOAD"); return t; };
const ocr = async (img: unknown, onStatus: (s: string) => void): Promise<string> => {
  const T = await getTess(); const r = await T.recognize(img, "ara+eng", { logger: (m) => onStatus(`${m.status} ${Math.round((m.progress || 0) * 100)}%`) }); return r.data.text;
};

export const loadPdfjs = async (): Promise<PdfApi> => { const pdfjs = (await import(/* @vite-ignore */ PDFJS)) as PdfApi; pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return pdfjs; };
/** OCR مع مربعات الكلمات (بوحدات بكسل الصورة)؛ words فارغة إن لم تُرجعها المكتبة. */
export const ocrWords = async (img: unknown, onStatus: (s: string) => void): Promise<{ text: string; words: TessWord[] }> => {
  const T = await getTess(); const r = await T.recognize(img, "ara+eng", { logger: (m) => onStatus(`${m.status} ${Math.round((m.progress || 0) * 100)}%`) }); return { text: r.data.text, words: r.data.words ?? [] };
};

/** نص الفاتورة: PDF رقمي مباشرة، وإلا OCR لأول صفحة. */
export async function extractText(file: File, onStatus: (s: string) => void, opts?: { forceOcr?: boolean }): Promise<{ text: string; error: null } | { text: ""; error: FreeError }> {
  if (file.size > FREE_MAX_BYTES) return { text: "", error: "TOO_BIG" };
  const isPdf = file.type === "application/pdf"; const isImg = /^image\//.test(file.type);
  if (!isPdf && !isImg) return { text: "", error: "TYPE" };
  try {
    if (isImg) return { text: await ocr(file, onStatus), error: null };
    const pdfjs = (await import(/* @vite-ignore */ PDFJS)) as PdfApi; pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const page = await doc.getPage(1); const tc = await page.getTextContent();
    let text = ""; for (const it of tc.items) { text += (it.str ?? "") + (it.hasEOL ? "\n" : " "); }
    if (!opts?.forceOcr && text.replace(/\s/g, "").length >= 30) return { text, error: null };
    onStatus("scan");
    const vp = page.getViewport({ scale: 2 }); const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
    const ctx = cv.getContext("2d"); if (!ctx) return { text: "", error: "OCR" };
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { text: await ocr(cv, onStatus), error: null };
  } catch (e) { return { text: "", error: e instanceof Error && e.message === "LOAD" ? "LOAD" : "OCR" }; }
}

/** نص عدة صفحات (للكشوف البنكية): PDF رقمي بتجميع العناصر في أسطر حسب الإحداثي الرأسي، وإلا OCR لكل صفحة (حتى maxScan). */
export async function extractAllPages(file: File, onStatus: (s: string) => void, maxPages = 40, maxScan = 12): Promise<{ text: string; pages: number; truncated: boolean; error: null } | { text: ""; pages: 0; truncated: false; error: FreeError }> {
  const fail = (error: FreeError) => ({ text: "" as const, pages: 0 as const, truncated: false as const, error });
  if (file.size > FREE_MAX_BYTES) return fail("TOO_BIG");
  const isPdf = file.type === "application/pdf"; const isImg = /^image\//.test(file.type);
  if (!isPdf && !isImg) return fail("TYPE");
  try {
    if (isImg) return { text: await ocr(file, onStatus), pages: 1, truncated: false, error: null };
    const pdfjs = (await import(/* @vite-ignore */ PDFJS)) as PdfApi; pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const n = Math.min(doc.numPages, maxPages); let out = ""; let scanned = 0; let truncated = doc.numPages > maxPages;
    for (let p = 1; p <= n; p++) {
      onStatus(`page ${p}/${n}`);
      const page = await doc.getPage(p); const tc = await page.getTextContent();
      const rows = new Map<number, { x: number; s: string }[]>();
      for (const it of tc.items) { const tr = it.transform; if (!it.str || !tr) continue; const y = Math.round(tr[5] / 3); const a = rows.get(y) ?? []; a.push({ x: tr[4], s: it.str }); rows.set(y, a); }
      const text = [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, a]) => a.sort((u, v) => u.x - v.x).map((c) => c.s).join(" ")).join("\n");
      if (text.replace(/\s/g, "").length >= 30) { out += text + "\n"; continue; }
      if (scanned >= maxScan) { truncated = true; continue; }
      scanned++; onStatus("scan");
      const vp = page.getViewport({ scale: 2 }); const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
      const ctx = cv.getContext("2d"); if (!ctx) return fail("OCR");
      await page.render({ canvasContext: ctx, viewport: vp }).promise; out += (await ocr(cv, onStatus)) + "\n";
    }
    return { text: out, pages: n, truncated, error: null };
  } catch (e) { return fail(e instanceof Error && e.message === "LOAD" ? "LOAD" : "OCR"); }
}
