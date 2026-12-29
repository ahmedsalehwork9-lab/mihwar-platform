// نافذة قصّ الإيصال: كشف تلقائي لحواف الورقة + سحب الزوايا يدويًا + تصحيح المنظور. تعالج الملفات بالتتابع؛ PDF يمرّ كما هو.
import { useCallback, useEffect, useRef, useState } from "react";
import { Crop, RotateCw, ScanLine, X } from "lucide-react";
import { notify } from "../Toaster";
import { useLang } from "../../context/LanguageContext";
import { cropToFile, detectOnCanvas, loadScanCanvas, renderPreview, rotateCanvas } from "./scanImage";
import { SCAN_FILTERS, type ScanFilter } from "./scanFilter";
import { fullQuad, type Pt, type Quad } from "./scanGeometry";

// enhance=false: بلا معاينة ولا فلاتر تحسين؛ يُقصّ الأصل بألوانه (مناسب لقراءة الذكاء الاصطناعي)
type Props = { files: File[]; onDone: (out: File[]) => void; enhance?: boolean };
const HANDLE_R = 13, GRAB = 34;

export default function DocScanQueue({ files, onDone, enhance = true }: Props): JSX.Element | null {
  const { t, lang } = useLang(); const ar = lang !== "en";
  const [idx, setIdx] = useState(0); const outRef = useRef<File[]>([]); const doneRef = useRef(false);
  const [base, setBase] = useState<HTMLCanvasElement | null>(null); const [turns, setTurns] = useState(0);
  const [corners, setCorners] = useState<Quad | null>(null); const [det, setDet] = useState<{ found: boolean; confidence: number } | null>(null);
  const [filter, setFilter] = useState<ScanFilter>(enhance ? "enhanced" : "original"); const prev = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(false);
  const view = useRef<HTMLCanvasElement>(null); const drag = useRef<number | null>(null); const scale = useRef(1);

  const finish = useCallback((extra: File[] = []) => { if (doneRef.current) return; doneRef.current = true; onDone([...outRef.current, ...extra]); }, [onDone]);
  const next = useCallback(() => { setBase(null); setCorners(null); setDet(null); setTurns(0); setIdx((i) => i + 1); }, []);
  const file = files[idx];

  // تحميل الملف الحالي: غير الصور تمر كما هي، والصورة تُحمَّل وتُكشف حوافها
  useEffect(() => {
    if (!file) { finish(); return; }
    if (!file.type.startsWith("image/")) { outRef.current.push(file); next(); return; }
    let alive = true; setLoading(true);
    (async () => {
      try { const c = await loadScanCanvas(file); if (!alive) return; const d = detectOnCanvas(c); setBase(c); setCorners(d.corners); setDet({ found: d.found, confidence: d.confidence }); }
      catch { if (!alive) return; notify(t(`Could not open "${file.name}" for cropping; added as is.`, `تعذّر فتح «${file.name}» للقص؛ أُضيف كما هو.`)); outRef.current.push(file); next(); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);

  const cancel = useCallback(() => finish(), [finish]);
  useEffect(() => { const h = (e: KeyboardEvent): void => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } }; window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true); }, [cancel]);

  // رسم الصورة + الزوايا
  useEffect(() => {
    const cv = view.current; if (!cv || !base || !corners) return;
    const maxW = Math.min(window.innerWidth - 56, 640), maxH = Math.max(220, Math.round(window.innerHeight * 0.5));
    const k = Math.min(maxW / base.width, maxH / base.height, 1); scale.current = k;
    cv.width = Math.round(base.width * k); cv.height = Math.round(base.height * k);
    const g = cv.getContext("2d")!, P = (p: Pt): Pt => ({ x: p.x * k, y: p.y * k });
    g.clearRect(0, 0, cv.width, cv.height); g.drawImage(base, 0, 0, cv.width, cv.height);
    g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(0, 0, cv.width, cv.height);
    g.save(); g.beginPath(); corners.forEach((c, i) => { const p = P(c); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }); g.closePath(); g.clip(); g.drawImage(base, 0, 0, cv.width, cv.height); g.restore();
    g.strokeStyle = "#f59e0b"; g.lineWidth = 2; g.beginPath(); corners.forEach((c, i) => { const p = P(c); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }); g.closePath(); g.stroke();
    corners.forEach((c) => { const p = P(c); g.beginPath(); g.arc(p.x, p.y, HANDLE_R, 0, Math.PI * 2); g.fillStyle = "rgba(245,158,11,0.35)"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); });
  }, [base, corners]);

  // معاينة النتيجة النهائية (مؤجلة إطارًا واحدًا أثناء السحب)
  useEffect(() => {
    const pv = prev.current; if (!enhance || !pv || !base || !corners) return;
    const id = requestAnimationFrame(() => { try { renderPreview(base, corners, filter, pv); } catch { /* المعاينة اختيارية */ } });
    return () => cancelAnimationFrame(id);
  }, [base, corners, filter, enhance]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>): Pt => { const r = e.currentTarget.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height }; };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!corners) return; const p = pos(e), k = scale.current; let best = -1, bd = GRAB;
    corners.forEach((c, i) => { const d = Math.hypot(c.x * k - p.x, c.y * k - p.y); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) { drag.current = best; e.currentTarget.setPointerCapture(e.pointerId); }
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const i = drag.current; if (i == null || !corners || !base) return; const p = pos(e), k = scale.current;
    const np: Pt = { x: Math.min(base.width, Math.max(0, p.x / k)), y: Math.min(base.height, Math.max(0, p.y / k)) };
    setCorners(corners.map((c, j) => (j === i ? np : c)) as Quad);
  };
  const onUp = (): void => { drag.current = null; };

  const rotate = (): void => { if (!base) return; const r = rotateCanvas(base, 1); const d = detectOnCanvas(r); setBase(r); setCorners(d.corners); setDet({ found: d.found, confidence: d.confidence }); setTurns((x) => x + 1); };
  const redetect = (): void => { if (!base) return; const d = detectOnCanvas(base); setCorners(d.corners); setDet({ found: d.found, confidence: d.confidence }); };
  const crop = async (): Promise<void> => {
    if (!base || !corners || !file) return; setBusy(true);
    try { outRef.current.push(await cropToFile(base, corners, file.name, filter)); next(); }
    catch { notify(t("Could not crop the image; original added.", "تعذّر قص الصورة؛ أُضيفت الأصلية.")); outRef.current.push(file); next(); }
    finally { setBusy(false); }
  };
  const useOriginal = (): void => { if (file) outRef.current.push(file); next(); };
  const skipRest = (): void => finish(files.slice(idx).map((f) => f));
  void turns;

  if (!file) return null;
  const total = files.length, remaining = total - idx - 1;
  const msg = !det ? "" : det.found && det.confidence >= 0.75 ? t("Paper edges detected automatically — drag the corners if needed.", "تم تحديد حواف الورقة تلقائيًا — اسحب الزوايا إن لزم.")
    : det.found ? t("Detection is uncertain — please check the corners.", "الكشف غير مؤكد — راجع الزوايا.") : t("Could not detect the paper edges — drag the corners, or use the original.", "لم أتمكن من تحديد حواف الورقة — حرّك الزوايا يدويًا أو استخدم الأصل.");
  const B = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50";
  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" dir={ar ? "rtl" : "ltr"} data-testid="scan-dialog">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl space-y-3 max-h-[95vh] overflow-y-auto">
        <div className="flex items-center justify-between"><h3 className="font-bold flex items-center gap-2"><ScanLine size={16} />{t("Crop the receipt", "قصّ الإيصال")}{total > 1 && <span className="text-xs font-normal text-slate-400">({idx + 1}/{total})</span>}</h3>
          <button type="button" onClick={cancel} aria-label={t("Cancel", "إلغاء")} className="text-slate-400 hover:text-white"><X size={16} /></button></div>
        <p className="text-[11px] text-slate-400 truncate" dir="ltr">{file.name}</p>
        <div className="flex justify-center rounded-xl bg-slate-950 p-2 min-h-[160px] items-center">
          {loading || !base ? <span className="text-xs text-slate-400">{t("Loading the image…", "جارٍ تحميل الصورة…")}</span>
            : <canvas ref={view} data-testid="scan-canvas" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={{ touchAction: "none", maxWidth: "100%", cursor: "grab" }} aria-label={t("Receipt preview with draggable corners", "معاينة الإيصال مع زوايا قابلة للسحب")} />}
        </div>
        {enhance && base && corners && <div className="rounded-xl bg-slate-950 p-2 space-y-2">
          <p className="text-[11px] font-bold text-slate-400">{t("Result preview", "معاينة النتيجة")}</p>
          <div className="flex justify-center"><canvas ref={prev} data-testid="scan-preview" style={{ maxWidth: "100%", maxHeight: 220 }} className="rounded bg-white" /></div>
          <div className="flex flex-wrap justify-center gap-1.5" role="radiogroup" aria-label={t("Scan filter", "فلتر المسح")}>
            {SCAN_FILTERS.map((f) => (<button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} data-testid={`scan-filter-${f}`}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold border ${filter === f ? "bg-amber-500 text-slate-950 border-amber-500" : "border-slate-600 text-slate-200"}`}>
              {f === "enhanced" ? t("Enhanced colour", "ملوّن محسّن") : f === "bw" ? t("Black & white", "أبيض وأسود") : t("Original", "أصلي")}</button>))}
          </div></div>}
        {msg && <p className={`text-[11px] ${det?.found && det.confidence >= 0.75 ? "text-emerald-400" : "text-amber-400"}`} data-testid="scan-msg">{msg}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void crop()} disabled={busy || !base} className={`${B} bg-amber-500 text-slate-950`} data-testid="scan-crop"><Crop size={14} />{busy ? t("Cropping…", "جارٍ القص…") : t("Crop & add", "اقتصاص وإضافة")}</button>
          <button type="button" onClick={useOriginal} disabled={busy || loading} className={`${B} border border-slate-600 text-slate-200`} data-testid="scan-original">{t("Use original", "استخدام الأصل")}</button>
          <button type="button" onClick={rotate} disabled={busy || !base} className={`${B} border border-slate-600 text-slate-200`} data-testid="scan-rotate"><RotateCw size={14} />{t("Rotate", "تدوير")}</button>
          <button type="button" onClick={redetect} disabled={busy || !base} className={`${B} border border-slate-600 text-slate-200`} data-testid="scan-auto"><ScanLine size={14} />{t("Auto-detect", "كشف تلقائي")}</button>
          <button type="button" onClick={() => base && setCorners(fullQuad(base.width, base.height))} disabled={busy || !base} className={`${B} border border-slate-600 text-slate-200`}>{t("Whole image", "الصورة كاملة")}</button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          {remaining > 0 ? <button type="button" onClick={skipRest} disabled={busy} className="text-slate-400 underline" data-testid="scan-skip-rest">{t(`Skip cropping for the remaining ${remaining + 1} image(s)`, `تخطي القص لباقي الصور (${remaining + 1})`)}</button> : <span />}
          <button type="button" onClick={cancel} className="text-slate-400 hover:text-white">{t("Cancel (don't add this one)", "إلغاء (دون إضافة هذه الصورة)")}</button>
        </div>
      </div>
    </div>
  );
}
