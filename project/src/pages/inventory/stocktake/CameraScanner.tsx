// =============================================================
// src/pages/inventory/stocktake/CameraScanner.tsx — مسح الباركود بكاميرا الجهاز (BarcodeDetector).
// لا مكتبات خارجية ولا رفع صور: الفيديو يبقى على الجهاز. يعمل على Chrome/Edge (أندرويد وسطح المكتب)؛
// غير مدعوم في Safari/iOS حاليًا فتظهر رسالة بديلة (استخدم ماسحًا خارجيًا أو اكتب الكود).
// =============================================================
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { INITIAL_GATE, accept } from "./scanGate";

type Detected = { rawValue: string };
type DetectorLike = { detect(src: CanvasImageSource): Promise<Detected[]> };
type DetectorCtor = { new (o?: { formats?: string[] }): DetectorLike; getSupportedFormats?: () => Promise<string[]> };
const getCtor = (): DetectorCtor | null => ((window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector ?? null);
export const cameraScanSupported = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && !!getCtor();

export default function CameraScanner({ onDetect, onClose }: { onDetect: (code: string) => void; onClose: () => void }) {
  const { t } = useLang();
  const video = useRef<HTMLVideoElement>(null);
  const cb = useRef(onDetect); cb.current = onDetect;
  const [err, setErr] = useState<string | null>(null);
  const [last, setLast] = useState("");

  useEffect(() => {
    const Ctor = getCtor();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) { setErr(t("This browser cannot scan with the camera (use Chrome on Android/desktop), or use a barcode scanner / type the code.", "هذا المتصفح لا يدعم المسح بالكاميرا (استخدم Chrome على أندرويد/الكمبيوتر)، أو استخدم ماسح باركود/اكتب الكود.")); return; }
    let stream: MediaStream | null = null; let stop = false; let timer = 0; let gate = INITIAL_GATE;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stop) { stream.getTracks().forEach((x) => x.stop()); return; }
        const v = video.current; if (!v) return; v.srcObject = stream; await v.play();
        const det = new Ctor();
        const tick = async () => {
          if (stop) return;
          try {
            const found = await det.detect(v);
            for (const f of found) {
              const r = accept(gate, f.rawValue, Date.now());
              if (r.ok && r.code) { gate = r.next; setLast(r.code); cb.current(r.code); try { navigator.vibrate?.(60); } catch { /* ignore */ } }
            }
          } catch { /* إطار غير جاهز */ }
          timer = window.setTimeout(() => void tick(), 220);
        };
        void tick();
      } catch (e) {
        const n = (e as { name?: string })?.name;
        setErr(n === "NotAllowedError" ? t("Camera permission was denied. Allow it in the browser settings.", "تم رفض إذن الكاميرا. اسمح به من إعدادات المتصفح.") : t("Could not start the camera.", "تعذّر تشغيل الكاميرا."));
      }
    })();
    return () => { stop = true; window.clearTimeout(timer); stream?.getTracks().forEach((x) => x.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="rounded-2xl border border-slate-700 bg-slate-950 p-3 space-y-2" data-testid="camera-scanner">
      <div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-200">{t("Camera scan — each new code adds 1", "مسح بالكاميرا — كل كود جديد يضيف 1")}</span>
        <button type="button" className="text-slate-300 hover:text-white" aria-label={t("Close camera", "إغلاق الكاميرا")} onClick={onClose} data-testid="camera-close"><X size={16} /></button></div>
      {err ? <div className="text-xs text-amber-300" data-testid="camera-error">{err}</div> : <video ref={video} muted playsInline className="w-full max-h-64 rounded-xl bg-black object-cover" />}
      {last && <div className="text-[11px] text-emerald-300 font-mono" dir="ltr" data-testid="camera-last">{last}</div>}
    </div>
  );
}
