// =============================================================
// ReaderViewer.tsx — عارض مستند المورد بجانب النموذج: صفحات PDF (pdf.js) أو صورة، تكبير/تصغير وملاءمة العرض،
// ومربعات تمييز للبنود والحقول المقروءة (انقر مربعًا لتحديد سطره، وسطر النموذج المحدّد يُبرَز هنا ويُمرَّر إليه).
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minus, Plus, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { loadPdfjs, type PdfDoc, type PdfPage } from "../../accounting/invoiceRead/freeRead";
import type { Box } from "../../accounting/invoiceRead/tableParse";

export type DocBox = { id: string; box: Box; kind: "line" | "field"; label: string; tone: "ok" | "warn" | "info" };
type Props = { file: File; boxes: DocBox[]; activeId: string | null; onPick: (id: string) => void; onClose?: () => void };

const TONE: Record<DocBox["tone"], string> = { ok: "rgba(16,185,129,.9)", warn: "rgba(245,158,11,.95)", info: "rgba(56,189,248,.8)" };
const FILL: Record<DocBox["tone"], string> = { ok: "rgba(16,185,129,.10)", warn: "rgba(245,158,11,.14)", info: "rgba(56,189,248,.08)" };

function Overlay({ boxes, page, activeId, onPick, refs }: { boxes: DocBox[]; page: number; activeId: string | null; onPick: (id: string) => void; refs: React.MutableRefObject<Map<string, HTMLElement>> }): JSX.Element {
  return <>{boxes.filter((b) => b.box.page === page).map((b) => {
    const on = b.id === activeId; const pad = b.kind === "line" ? 0.004 : 0.002;
    return <button key={b.id} type="button" ref={(el) => { if (el) refs.current.set(b.id, el); else refs.current.delete(b.id); }} title={b.label} aria-label={b.label} onClick={() => onPick(b.id)} data-testid="rv-box" data-active={on ? "1" : undefined}
      style={{ position: "absolute", left: `${Math.max(0, b.box.x0 - pad) * 100}%`, top: `${Math.max(0, b.box.y0 - pad) * 100}%`, width: `${(b.box.x1 - b.box.x0 + pad * 2) * 100}%`, height: `${(b.box.y1 - b.box.y0 + pad * 2) * 100}%`,
        border: `${on ? 3 : 1.5}px ${b.kind === "field" ? "dashed" : "solid"} ${TONE[b.tone]}`, background: on ? "rgba(250,204,21,.25)" : FILL[b.tone], borderRadius: 4, cursor: "pointer", padding: 0, boxShadow: on ? "0 0 0 3px rgba(250,204,21,.35)" : undefined }} />;
  })}</>;
}

function PdfPageView({ doc, n, cssW, boxes, activeId, onPick, refs }: { doc: PdfDoc; n: number; cssW: number; boxes: DocBox[]; activeId: string | null; onPick: (id: string) => void; refs: React.MutableRefObject<Map<string, HTMLElement>> }): JSX.Element {
  const cv = useRef<HTMLCanvasElement>(null); const [ratio, setRatio] = useState(1.414);
  useEffect(() => {
    let dead = false; const h = window.setTimeout(async () => {
      try {
        const page: PdfPage = await doc.getPage(n); const v1 = page.getViewport({ scale: 1 }); if (dead) return; setRatio(v1.height / v1.width);
        const dpr = Math.min(2, window.devicePixelRatio || 1); const vp = page.getViewport({ scale: (cssW * dpr) / v1.width });
        const off = document.createElement("canvas"); off.width = Math.floor(vp.width); off.height = Math.floor(vp.height); const octx = off.getContext("2d"); if (!octx) return;
        await page.render({ canvasContext: octx, viewport: vp }).promise; if (dead || !cv.current) return;
        cv.current.width = off.width; cv.current.height = off.height; cv.current.getContext("2d")?.drawImage(off, 0, 0);
      } catch { /* تجاهل: إعادة رسم لاحقة */ }
    }, 120);
    return () => { dead = true; window.clearTimeout(h); };
  }, [doc, n, cssW]);
  return <div className="relative bg-white shadow-lg mx-auto" style={{ width: cssW, height: cssW * ratio }} data-testid="rv-page"><canvas ref={cv} style={{ width: "100%", height: "100%", display: "block" }} /><Overlay boxes={boxes} page={n} activeId={activeId} onPick={onPick} refs={refs} /></div>;
}

export default function ReaderViewer({ file, boxes, activeId, onPick, onClose }: Props): JSX.Element {
  const { t } = useLang();
  const wrap = useRef<HTMLDivElement>(null); const refs = useRef<Map<string, HTMLElement>>(new Map());
  const [w, setW] = useState(480); const [zoom, setZoom] = useState(1);
  const [doc, setDoc] = useState<PdfDoc | null>(null); const [pdfErr, setPdfErr] = useState(false);
  const isPdf = file.type === "application/pdf";
  const url = useMemo(() => (isPdf ? null : URL.createObjectURL(file)), [file, isPdf]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => {
    const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth - 24))); ro.observe(el); setW(Math.max(260, el.clientWidth - 24)); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!isPdf) return; let dead = false; setDoc(null); setPdfErr(false);
    void (async () => { try { const pdfjs = await loadPdfjs(); const d = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; if (!dead) setDoc(d); } catch { if (!dead) setPdfErr(true); } })();
    return () => { dead = true; };
  }, [file, isPdf]);
  useEffect(() => { if (activeId) refs.current.get(activeId)?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [activeId]);
  const cssW = Math.round(w * zoom); const z = useCallback((d: number) => setZoom((v) => Math.min(3, Math.max(0.5, Math.round((v + d) * 100) / 100))), []);
  const pages = doc ? Array.from({ length: doc.numPages }, (_, i) => i + 1) : [];
  return (
    <div className="flex flex-col h-full rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden" data-testid="reader-viewer">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-800 text-xs text-slate-300" dir="ltr">
        <b className="truncate flex-1" dir="ltr" title={file.name}>{file.name}</b>
        <button type="button" onClick={() => z(-0.15)} aria-label={t("Zoom out", "تصغير")} className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700" data-testid="rv-zoom-out"><Minus size={14} /></button>
        <span className="w-10 text-center tabular-nums" dir="ltr">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => z(0.15)} aria-label={t("Zoom in", "تكبير")} className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700" data-testid="rv-zoom-in"><Plus size={14} /></button>
        <button type="button" onClick={() => setZoom(1)} aria-label={t("Fit width", "ملاءمة العرض")} className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700" data-testid="rv-fit"><Maximize2 size={14} /></button>
        {onClose && <button type="button" onClick={onClose} aria-label={t("Hide document", "إخفاء المستند")} className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700" data-testid="rv-close"><X size={14} /></button>}
      </div>
      <div ref={wrap} className="flex-1 overflow-auto p-3 space-y-3 bg-slate-950/60" dir="ltr">
        {isPdf && !doc && !pdfErr && <div className="text-center text-sm text-slate-400 py-10">{t("Loading the document…", "جارٍ تحميل المستند…")}</div>}
        {pdfErr && <div className="text-center text-sm text-red-300 py-10" role="alert">{t("Could not display the PDF here (the viewer loads from the internet). The read values are still in the form.", "تعذّر عرض الـPDF هنا (العارض يُحمَّل من الإنترنت). القيم المقروءة ما زالت في النموذج.")}</div>}
        {doc && pages.map((n) => <PdfPageView key={n} doc={doc} n={n} cssW={cssW} boxes={boxes} activeId={activeId} onPick={onPick} refs={refs} />)}
        {url && <div className="relative mx-auto bg-white shadow-lg" style={{ width: cssW }}><img src={url} alt={file.name} style={{ width: "100%", display: "block" }} /><Overlay boxes={boxes} page={1} activeId={activeId} onPick={onPick} refs={refs} /></div>}
      </div>
    </div>
  );
}
