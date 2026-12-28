// =============================================================
// positioned.ts — نص الفاتورة مع إحداثيات كل خلية (PDF رقمي مباشرة، وإلا OCR بمربعات الكلمات) لقراءة الجدول وتمييزه في المستند.
// الإحداثيات مُطبَّعة 0..1 (y لأسفل) لكل صفحة. المكتبات تُحمَّل عند الحاجة (راجع freeRead.ts).
// =============================================================
import type { Cell } from "./tableParse";
import { FREE_MAX_BYTES, loadPdfjs, ocrWords, type FreeError, type PdfItem, type PdfViewport } from "./freeRead";

export type Positioned = { text: string; cells: Cell[]; pages: number; scanned: boolean; error: null } | { text: ""; cells: []; pages: 0; scanned: false; error: FreeError };

/** عناصر نص pdf.js ← خلايا مُطبَّعة (يراعي تدوير الصفحة عبر نقطة العرض). */
export function cellsFromPdfItems(items: PdfItem[], vp: PdfViewport, page: number): Cell[] {
  const out: Cell[] = [];
  for (const it of items) {
    const tr = it.transform; const s = it.str ?? ""; if (!s.trim() || !tr) continue;
    const w = it.width ?? 0; const hgt = it.height || Math.abs(tr[3] ?? 0) || 8;
    // لا نفصل الدالة عن الكائن: convertToViewportPoint في pdf.js تعتمد على this
    const conv = (x: number, y: number): [number, number] => (vp.convertToViewportPoint ? vp.convertToViewportPoint(x, y) : [x, vp.height - y]);
    const [ax, ay] = conv(tr[4]!, tr[5]!); const [bx, by] = conv(tr[4]! + w, tr[5]! + hgt);
    const x0 = Math.min(ax, bx) / vp.width, x1 = Math.max(ax, bx) / vp.width, y0 = Math.min(ay, by) / vp.height, y1 = Math.max(ay, by) / vp.height;
    out.push({ t: s.normalize("NFKC"), x0, x1, y0, y1, page });
  }
  return out;
}

export async function extractPositioned(file: File, onStatus: (s: string) => void, maxPages = 8): Promise<Positioned> {
  const fail = (error: FreeError): Positioned => ({ text: "", cells: [], pages: 0, scanned: false, error });
  if (file.size > FREE_MAX_BYTES) return fail("TOO_BIG");
  const isPdf = file.type === "application/pdf", isImg = /^image\//.test(file.type); if (!isPdf && !isImg) return fail("TYPE");
  try {
    if (isImg) {
      const bmp = await createImageBitmap(file); const W = bmp.width, H = bmp.height; bmp.close();
      const r = await ocrWords(file, onStatus);
      const cells = r.words.filter((w) => w.text.trim()).map<Cell>((w) => ({ t: w.text, x0: w.bbox.x0 / W, x1: w.bbox.x1 / W, y0: w.bbox.y0 / H, y1: w.bbox.y1 / H, page: 1 }));
      return { text: r.text, cells, pages: 1, scanned: true, error: null };
    }
    const pdfjs = await loadPdfjs(); const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const n = Math.min(doc.numPages, maxPages); const cells: Cell[] = []; let text = ""; let scanned = false;
    for (let p = 1; p <= n; p++) {
      onStatus(`page ${p}/${n}`);
      const page = await doc.getPage(p); const vp = page.getViewport({ scale: 1 }); const tc = await page.getTextContent();
      const cs = cellsFromPdfItems(tc.items, vp, p);
      if (p === 1) { let t = ""; for (const it of tc.items) t += (it.str ?? "") + (it.hasEOL ? "\n" : " "); text = t; }
      if (cs.length >= 8) { cells.push(...cs); continue; }
      // صفحة ممسوحة: OCR بمربعات الكلمات
      scanned = true; onStatus("scan");
      const v2 = page.getViewport({ scale: 2 }); const cv = document.createElement("canvas"); cv.width = v2.width; cv.height = v2.height;
      const ctx = cv.getContext("2d"); if (!ctx) return fail("OCR");
      await page.render({ canvasContext: ctx, viewport: v2 }).promise;
      const r = await ocrWords(cv, onStatus); if (p === 1) text = r.text;
      cells.push(...r.words.filter((w) => w.text.trim()).map<Cell>((w) => ({ t: w.text, x0: w.bbox.x0 / v2.width, x1: w.bbox.x1 / v2.width, y0: w.bbox.y0 / v2.height, y1: w.bbox.y1 / v2.height, page: p })));
    }
    return { text, cells, pages: n, scanned, error: null };
  } catch (e) { return fail(e instanceof Error && e.message === "LOAD" ? "LOAD" : "OCR"); }
}
