// =============================================================
// src/components/InspirationBar.tsx
// شريط «رسائل الإلهام»: سطر واحد هادئ يتبدّل بين أذكار وعبارات تحفيزية مهنية.
// - لا نوافذ منبثقة ولا إشعارات. زر ✕ صغير لإغلاق العبارة الحالية (تعود الجديدة عند استحقاقها).
// - يُعرض في الشاشات المسموحة فقط (الرئيسية) عبر isInspirationAllowed، ومفعّل افتراضيًا حتى يوقفه المستخدم.
// - ثنائي اللغة · RTL · فاتح/داكن.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { Moon, Sparkles, X } from "lucide-react";
import raw from "../data/inspiration.json";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import { useOrgConfig } from "../context/OrgConfigContext";
import { isDue, isInspirationAllowed, parseItems, pickNext, poolFor } from "../pages/lib/inspiration";
import { loadPrefs, savePrefs, useInspirationState } from "../pages/lib/inspirationStore";
import "./styles/inspiration.css";

const ITEMS = parseItems(raw);
const SESSION_KEY = "mihwar-inspiration-session";
const DISMISS_KEY = "mihwar-inspiration-dismissed";

const sessionPicked = (): boolean => { try { return sessionStorage.getItem(SESSION_KEY) === "1"; } catch { return false; } };
const markSession = (): void => { try { sessionStorage.setItem(SESSION_KEY, "1"); } catch { /* ignore */ } };
const readDismissed = (): string | null => { try { return localStorage.getItem(DISMISS_KEY); } catch { return null; } };
const writeDismissed = (id: string | null): void => { try { if (id) localStorage.setItem(DISMISS_KEY, id); else localStorage.removeItem(DISMISS_KEY); } catch { /* ignore */ } };

/** يمسح إغلاق العبارة الحالية (يُستعمل من نافذة الإعدادات: «عرض العبارة من جديد»). */
export const clearInspirationDismissal = (): void => { writeDismissed(null); window.dispatchEvent(new Event("mihwar:inspiration-dismiss-cleared")); };

export default function InspirationBar({ page, section }: { page: string; section?: string | null }) {
  const { user } = useAuth();
  const { t, lang, isRTL } = useLang();
  const { cfg } = useOrgConfig();
  const { prefs, loaded } = useInspirationState();
  const [dismissed, setDismissed] = useState<string | null>(readDismissed);
  const [tick, setTick] = useState(0);
  const allowed = isInspirationAllowed(page, section);

  useEffect(() => { if (user?.id) void loadPrefs(user.id); }, [user?.id]);
  useEffect(() => {
    const onClear = () => setDismissed(null);
    window.addEventListener("mihwar:inspiration-dismiss-cleared", onClear);
    const id = window.setInterval(() => setTick((n) => n + 1), 60_000); // لإعادة تقييم «كل ساعة» دون إعادة تحميل
    return () => { window.removeEventListener("mihwar:inspiration-dismiss-cleared", onClear); window.clearInterval(id); };
  }, []);

  const pool = useMemo(() => poolFor(ITEMS, prefs.kind, cfg.country), [prefs.kind, cfg.country]);
  const current = useMemo(() => pool.find((i) => i.id === prefs.last_shown_id) ?? null, [pool, prefs.last_shown_id]);

  useEffect(() => {
    if (!allowed || !prefs.enabled || !loaded || !pool.length) return;
    const due = !current || isDue(prefs.frequency, prefs.last_shown_at, new Date(), sessionPicked());
    if (!due) return;
    const next = pickNext(pool, prefs.last_shown_id);
    if (!next) return;
    markSession();
    void savePrefs({ last_shown_id: next.id, last_shown_at: new Date().toISOString() });
  }, [allowed, prefs.enabled, prefs.frequency, prefs.last_shown_id, prefs.last_shown_at, loaded, pool, current, tick]);

  if (!allowed || !prefs.enabled || !current || dismissed === current.id) return null;

  const isDhikr = current.type === "dhikr";
  const main = lang === "ar" || isDhikr ? current.text_ar : (current.text_en ?? current.text_ar);
  const sub = lang === "en" && isDhikr ? current.text_en : undefined;
  const Icon = isDhikr ? Moon : Sparkles;

  return (
    <div className="mwin" role="note" dir={isRTL ? "rtl" : "ltr"} data-testid="inspiration-bar" data-kind={current.type} title={current.source}>
      <span className="mwin-ic" aria-hidden><Icon size={15} /></span>
      <div className="mwin-tx" key={current.id}>
        <span lang={lang === "ar" || isDhikr ? "ar" : "en"} dir={lang === "ar" || isDhikr ? "rtl" : "ltr"}>{main}</span>
        {sub && <span className="mwin-sub" dir="ltr">{sub}</span>}
      </div>
      <button type="button" className="mwin-x" data-testid="inspiration-dismiss" aria-label={t("Dismiss this message", "إغلاق هذه العبارة")} title={t("Dismiss", "إغلاق")}
        onClick={() => { writeDismissed(current.id); setDismissed(current.id); }}>
        <X size={14} />
      </button>
    </div>
  );
}
