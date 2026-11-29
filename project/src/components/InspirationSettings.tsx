// =============================================================
// src/components/InspirationSettings.tsx
// إعدادات «رسائل الإلهام» للمستخدم: تشغيل/إيقاف · النوع (أذكار/تحفيز/الاثنين) · التكرار (جلسة/ساعة/يوم).
// تُفتح من زر في القائمة الجانبية عبر openInspirationSettings() (حدث window) وتُحفظ فورًا في قاعدة البيانات.
// ثنائي اللغة · RTL · فاتح/داكن.
// =============================================================
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import { loadPrefs, savePrefs, useInspirationState } from "../pages/lib/inspirationStore";
import type { InspirationFreq, InspirationKind } from "../pages/lib/inspiration";
import { clearInspirationDismissal } from "./InspirationBar";
import "./styles/inspiration.css";

const OPEN_EVENT = "mihwar:inspiration-settings";
export const openInspirationSettings = (): void => { window.dispatchEvent(new Event(OPEN_EVENT)); };

/** يُركَّب مرة واحدة داخل Layout: يستمع لحدث الفتح ويعرض النافذة. */
export function InspirationSettingsHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, []);
  return open ? <InspirationSettingsDialog onClose={() => setOpen(false)} /> : null;
}

function Radio<T extends string>({ value, current, label, onPick }: { value: T; current: T; label: string; onPick: (v: T) => void }) {
  return (
    <button type="button" role="radio" aria-checked={current === value} className="opt" onClick={() => onPick(value)}>
      <span className="dot" aria-hidden />{label}
    </button>
  );
}

export function InspirationSettingsDialog({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const { t, isRTL } = useLang();
  const { prefs } = useInspirationState();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { if (user?.id) void loadPrefs(user.id); }, [user?.id]);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const kinds: [InspirationKind, string][] = [["azkar", t("Adhkar", "أذكار")], ["motivation", t("Motivation", "تحفيز")], ["both", t("Both", "الاثنان")]];
  const freqs: [InspirationFreq, string][] = [["session", t("Every session", "كل جلسة")], ["hourly", t("Every hour", "كل ساعة")], ["daily", t("Daily", "يوميًا")]];

  return createPortal(
    <div className="mwin-set-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} className="mwin-set" role="dialog" aria-modal="true" aria-label={t("Inspiration messages", "رسائل الإلهام")} dir={isRTL ? "rtl" : "ltr"} data-testid="inspiration-settings">
        <div className="hd">
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}><Sparkles size={17} />{t("Inspiration messages", "رسائل الإلهام")}</h2>
          <button type="button" className="btn" onClick={onClose} aria-label={t("Close", "إغلاق")}><X size={15} /></button>
        </div>
        <div className="bd">
          <div className="row">
            <span>{t("Show inspiration messages", "إظهار رسائل الإلهام")}</span>
            <button type="button" role="switch" aria-checked={prefs.enabled} aria-label={t("Enable inspiration messages", "تفعيل رسائل الإلهام")} data-testid="inspiration-toggle" className="sw" onClick={() => void savePrefs({ enabled: !prefs.enabled })} />
          </div>
          <div style={{ opacity: prefs.enabled ? 1 : 0.5, pointerEvents: prefs.enabled ? "auto" : "none" }}>
            <div className="lbl">{t("Type", "النوع")}</div>
            <div className="opts" role="radiogroup" aria-label={t("Type", "النوع")}>
              {kinds.map(([v, l]) => <Radio key={v} value={v} current={prefs.kind} label={l} onPick={(k) => void savePrefs({ kind: k })} />)}
            </div>
            <div className="lbl" style={{ marginTop: 14 }}>{t("Change frequency", "تكرار التبديل")}</div>
            <div className="opts" role="radiogroup" aria-label={t("Change frequency", "تكرار التبديل")}>
              {freqs.map(([v, l]) => <Radio key={v} value={v} current={prefs.frequency} label={l} onPick={(f) => void savePrefs({ frequency: f })} />)}
            </div>
            <div style={{ marginTop: 14 }}>
              <button type="button" className="btn" onClick={clearInspirationDismissal}>{t("Show the current message again", "عرض العبارة الحالية من جديد")}</button>
            </div>
          </div>
          <p className="hint">{t("A single quiet line on the home page only. It is never shown on posting, closing, reports or any save/confirm screen.", "سطر هادئ واحد في الصفحة الرئيسية فقط. لا يظهر أبدًا في الترحيل أو الإقفال أو التقارير أو أي شاشة فيها حفظ أو تأكيد.")}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
