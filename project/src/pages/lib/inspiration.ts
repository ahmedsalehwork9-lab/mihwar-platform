// =============================================================
// src/pages/lib/inspiration.ts
// منطق «رسائل الإلهام» — دوال نقية بلا React/Supabase (قابلة للاختبار).
// - أنواع المحتوى والتفضيلات والقيم الافتراضية (الميزة مفعّلة افتراضيًا إلى أن يوقفها المستخدم).
// - التحقق من ملف المحتوى والتفضيلات القادمة من القاعدة.
// - منطق التكرار (كل جلسة / كل ساعة / يوميًا) واختيار العبارة التالية.
// - الإخفاء في الشاشات الحساسة: قائمة سماح (الرئيسية فقط) + شبكة أمان بالكلمات المفتاحية.
// =============================================================

export type InspirationType = "dhikr" | "motivation";
export type InspirationKind = "azkar" | "motivation" | "both";
export type InspirationFreq = "session" | "hourly" | "daily";

export interface InspirationItem {
  id: string;
  type: InspirationType;
  text_ar: string;
  text_en?: string;
  source?: string;
  /** رمز الدولة (SA|EG|AE…) — إن وُجد تُعرض العبارة لمنشآت تلك الدولة فقط؛ غيابه = عامة للجميع. */
  country?: string;
}

export interface InspirationPrefs {
  enabled: boolean;
  kind: InspirationKind;
  frequency: InspirationFreq;
  last_shown_id: string | null;
  last_shown_at: string | null;
}

export const KINDS: readonly InspirationKind[] = ["azkar", "motivation", "both"];
export const FREQS: readonly InspirationFreq[] = ["session", "hourly", "daily"];

/** الميزة مفعّلة افتراضيًا (قرار المالك) إلى أن يوقفها المستخدم من الإعدادات. */
export const DEFAULT_PREFS: InspirationPrefs = {
  enabled: true,
  kind: "both",
  frequency: "daily",
  last_shown_id: null,
  last_shown_at: null,
};

const isStr = (v: unknown): v is string => typeof v === "string";

/** يطبّع أي قيمة (من القاعدة/التخزين المحلي) إلى تفضيلات صالحة؛ أي حقل غير صالح يعود لقيمته الافتراضية. */
export function normalizePrefs(raw: unknown): InspirationPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const at = isStr(r.last_shown_at) && !Number.isNaN(Date.parse(r.last_shown_at)) ? r.last_shown_at : null;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULT_PREFS.enabled,
    kind: KINDS.includes(r.kind as InspirationKind) ? (r.kind as InspirationKind) : DEFAULT_PREFS.kind,
    frequency: FREQS.includes(r.frequency as InspirationFreq) ? (r.frequency as InspirationFreq) : DEFAULT_PREFS.frequency,
    last_shown_id: isStr(r.last_shown_id) && r.last_shown_id ? r.last_shown_id : null,
    last_shown_at: at,
  };
}

/** يتحقق من محتوى JSON ويُسقط أي عنصر ناقص؛ المعرّفات المكرّرة تُهمل. */
export function parseItems(raw: unknown): InspirationItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: InspirationItem[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (!isStr(o.id) || !o.id || seen.has(o.id)) continue;
    if (o.type !== "dhikr" && o.type !== "motivation") continue;
    if (!isStr(o.text_ar) || !o.text_ar.trim()) continue;
    seen.add(o.id);
    out.push({
      id: o.id,
      type: o.type,
      text_ar: o.text_ar.trim(),
      text_en: isStr(o.text_en) && o.text_en.trim() ? o.text_en.trim() : undefined,
      source: isStr(o.source) && o.source.trim() ? o.source.trim() : undefined,
      country: isStr(o.country) && /^[A-Z]{2}$/.test(o.country) ? o.country : undefined,
    });
  }
  return out;
}

/** المجموعة المتاحة: النوع المطلوب + العبارات العامة + عبارات دولة المنشأة فقط (country غير معرّف = العامة فقط). */
export function poolFor(items: InspirationItem[], kind: InspirationKind, country?: string | null): InspirationItem[] {
  const c = country ? country.toUpperCase() : null;
  const byCountry = items.filter((i) => !i.country || i.country === c);
  if (kind === "azkar") return byCountry.filter((i) => i.type === "dhikr");
  if (kind === "motivation") return byCountry.filter((i) => i.type === "motivation");
  return byCountry;
}

const localDay = (d: Date): string => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * هل حان وقت عبارة جديدة؟
 * - session: مرة واحدة لكل جلسة (sessionPicked = تم اختيار عبارة في هذه الجلسة).
 * - hourly: مرّت ساعة على آخر عرض. - daily: تغيّر اليوم (بتوقيت المستخدم).
 */
export function isDue(freq: InspirationFreq, lastShownAt: string | null, now: Date, sessionPicked: boolean): boolean {
  if (freq === "session") return !sessionPicked;
  if (!lastShownAt) return true;
  const last = new Date(lastShownAt);
  if (Number.isNaN(last.getTime())) return true;
  if (freq === "hourly") return now.getTime() - last.getTime() >= 3_600_000;
  return localDay(now) !== localDay(last);
}

/** يختار عبارة عشوائية من المجموعة مع تجنّب العبارة السابقة متى أمكن. */
export function pickNext(pool: InspirationItem[], lastId: string | null, rng: () => number = Math.random): InspirationItem | null {
  if (!pool.length) return null;
  const cands = pool.length > 1 ? pool.filter((i) => i.id !== lastId) : pool;
  return cands[Math.min(cands.length - 1, Math.floor(rng() * cands.length))] ?? null;
}

// ───────────── الشاشات الحساسة ─────────────
/** الصفحات المسموح بعرض الشريط فيها (قائمة سماح): الرئيسية فقط. */
export const ALLOWED_PAGES: readonly string[] = ["dashboard"];

/** شبكة أمان: أي معرّف صفحة/قسم يحوي إحدى هذه الكلمات يُعدّ حسّاسًا (ترحيل، إقفال، تقارير، حفظ/تأكيد…). */
const SENSITIVE_RE = /(post|clos|journal|report|reconcil|invoice|payment|voucher|return|adjust|stocktake|treasury|ledger|trial|statement|opening|settings|create|edit|new|confirm|save|checkout|pos|order|transfer|users|admin)/i;

export function isSensitiveScreen(page: string, section?: string | null): boolean {
  return SENSITIVE_RE.test(page) || (!!section && SENSITIVE_RE.test(section));
}

/** هل يُسمح بعرض شريط الإلهام في هذه الشاشة؟ (قائمة سماح + منع الحساس). */
export function isInspirationAllowed(page: string, section?: string | null): boolean {
  return ALLOWED_PAGES.includes(page) && !isSensitiveScreen(page, section);
}
