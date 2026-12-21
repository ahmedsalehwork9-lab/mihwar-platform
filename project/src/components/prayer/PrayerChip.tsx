// =============================================================
// PrayerChip.tsx — مؤشر الصلاة القادمة في الشريط العلوي + إعداد الدولة/المدينة + إشعار عند دخول الوقت.
// التفضيلات محفوظة في المتصفح فقط (بدون قاعدة بيانات). الحساب محلي.
// =============================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Moon } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { notify } from "../Toaster";
import { COUNTRIES, FARD, PRAYER_AR, PRAYER_EN, cityOf, countryOf, fmtClock, fmtRemaining, nextPrayer, timesFor, type PrayerPrefs } from "./prayerLogic";
import { loadPrefs, markFired, savePrefs, wasFired } from "./prayerPrefs";

const SEL = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100";

export default function PrayerChip(): JSX.Element {
  const { t, lang } = useLang() as unknown as { t: (en: string, ar: string) => string; lang: string };
  const ar = lang === "ar";
  const [prefs, setPrefs] = useState<PrayerPrefs>(() => loadPrefs());
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const place = { country: prefs.country, city: prefs.city };
  const country = countryOf(prefs.country); const city = cityOf(country, prefs.city);
  const name = (n: keyof typeof PRAYER_AR): string => (ar ? PRAYER_AR[n] : PRAYER_EN[n]);

  useEffect(() => { const h = window.setInterval(() => setNow(Date.now()), 20000); return () => window.clearInterval(h); }, []);
  useEffect(() => {
    if (!open) return; const f = (e: MouseEvent): void => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", f); return () => document.removeEventListener("mousedown", f);
  }, [open]);

  const update = useCallback((patch: Partial<PrayerPrefs>): void => {
    setPrefs((p) => { const next = { ...p, ...patch }; if (patch.country && patch.country !== p.country) next.city = countryOf(patch.country).cities[0].id; savePrefs(next); return next; });
  }, []);

  // إشعار عند دخول الوقت (أو قبله بعدد الدقائق المختار) — مرة واحدة لكل صلاة، وبحدّ أقصى 3 دقائق تأخير (لا إشعار متأخر عند فتح التطبيق)
  useEffect(() => {
    if (!prefs.enabled) return;
    const today = timesFor(now, place);
    for (const n of FARD) {
      const trigger = today[n] - prefs.minutesBefore * 60000;
      if (now >= trigger && now - trigger <= 3 * 60000) {
        const key = `${prefs.country}|${prefs.city}|${new Date(today[n]).toISOString().slice(0, 16)}|${prefs.minutesBefore}`;
        if (wasFired(key)) continue; markFired(key);
        const msg = prefs.minutesBefore > 0 ? t(`${name(n)} in ${prefs.minutesBefore} min (${fmtClock(today[n], city.tz, false)})`, `بعد ${prefs.minutesBefore} دقيقة: صلاة ${name(n)} (${fmtClock(today[n], city.tz, true)})`) : t(`It is time for ${name(n)} prayer`, `حان الآن موعد صلاة ${name(n)}`);
        notify.info(msg);
        try { if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(t("Prayer time", "موعد الصلاة"), { body: msg, tag: "mihwar-prayer" }); } catch { /* noop */ }
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, prefs]);

  const toggleNotify = async (on: boolean): Promise<void> => {
    if (on && typeof Notification !== "undefined" && Notification.permission === "default") { try { await Notification.requestPermission(); } catch { /* noop */ } }
    update({ enabled: on });
  };

  const next = nextPrayer(now, place); const today = timesFor(now, place);
  return (
    <div className="relative" ref={box}>
      <button type="button" onClick={() => setOpen((v) => !v)} data-testid="prayer-chip" title={t("Prayer times", "مواقيت الصلاة")}
        className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 hover:border-slate-600 px-2.5 py-1.5 rounded-xl text-xs text-slate-200 transition-colors">
        <Moon size={14} className="text-emerald-400" />
        <span className="font-bold">{name(next.name)}</span>
        <span className="hidden sm:inline [direction:ltr]">{fmtClock(next.at, city.tz, ar)}</span>
        <span className="hidden md:inline text-slate-400">· {fmtRemaining(next.at - now, ar)}</span>
        {prefs.enabled && <BellRing size={12} className="text-amber-300" />}
      </button>
      {open && (
        <div className="absolute end-0 top-full mt-2 z-50 w-72 rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-xl space-y-2.5" data-testid="prayer-pop">
          <div className="text-sm font-black text-slate-100">{t("Prayer times", "مواقيت الصلاة")} — {ar ? city.ar : city.en}</div>
          <ul className="space-y-0.5 text-xs">
            {(["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as const).map((n) => (
              <li key={n} className={`flex justify-between rounded-lg px-2 py-1 ${n === next.name ? "bg-emerald-500/15 text-emerald-200 font-bold" : "text-slate-300"}`}><span>{name(n)}</span><span className="[direction:ltr]">{fmtClock(today[n], city.tz, ar)}</span></li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="block text-[10px] font-bold text-slate-400 mb-0.5">{t("Country", "الدولة")}</label>
              <select className={SEL} value={prefs.country} onChange={(e) => update({ country: e.target.value })} data-testid="prayer-country">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{ar ? c.ar : c.en}</option>)}</select></div>
            <div><label className="block text-[10px] font-bold text-slate-400 mb-0.5">{t("City", "المدينة")}</label>
              <select className={SEL} value={prefs.city} onChange={(e) => update({ city: e.target.value })} data-testid="prayer-city">{country.cities.map((c) => <option key={c.id} value={c.id}>{ar ? c.ar : c.en}</option>)}</select></div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-200"><input type="checkbox" checked={prefs.enabled} onChange={(e) => void toggleNotify(e.target.checked)} data-testid="prayer-enable" />{t("Notify me at prayer time", "نبّهني عند دخول وقت الصلاة")}</label>
          {prefs.enabled && <div><label className="block text-[10px] font-bold text-slate-400 mb-0.5">{t("Notify", "التنبيه")}</label>
            <select className={SEL} value={prefs.minutesBefore} onChange={(e) => update({ minutesBefore: Number(e.target.value) })} data-testid="prayer-before">
              {[0, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m === 0 ? t("At prayer time", "عند دخول الوقت") : t(`${m} min before`, `قبل ${m} دقيقة`)}</option>)}</select></div>}
          <p className="text-[10px] text-slate-400 leading-relaxed">{t("Calculated on this device (approximate ±3 min). Notifications work while the app is open.", "تُحسب على هذا الجهاز (تقريبية ±3 دقائق). التنبيه يعمل ما دام التطبيق مفتوحًا.")}</p>
        </div>
      )}
    </div>
  );
}
