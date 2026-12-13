// =============================================================
// deviceModel.ts — منطق نقي لنظام تتبع الأجهزة (بلا React ولا قاعدة بيانات) ليسهل اختباره.
// Pure device-tracking helpers: UUID/cookie handling, UA parsing, messages, CSV, filters.
// =============================================================
import { smartMatch } from "./smartSearch";

export type CheckinStatus = "ok" | "limit_reached" | "revoked" | "rate_limited";
export type CheckinResult = { status: CheckinStatus; limit?: number; active?: number };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export const DEVICE_LS_KEY = "mihwar_device_id";
export const DEVICE_COOKIE = "mihwar_did";
export const DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 2; // سنتان
export const HEARTBEAT_MS = 60_000;
const NOTICE_KEY = "mihwar_device_notice";

/** مخزن بيئي قابل للاستبدال في الاختبارات. */
export type DeviceEnv = {
  getLS: (k: string) => string | null; setLS: (k: string, v: string) => void;
  getCookie: (k: string) => string | null; setCookie: (k: string, v: string) => void;
  uuid: () => string;
};

export function newUuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** معرّف الجهاز: يُولَّد مرة واحدة ويُحفظ في localStorage وكوكي طويلة الأمد (نسخة احتياطية إن مُسح أحدهما). */
export function resolveDeviceId(env: DeviceEnv): string {
  let id: string | null = null;
  try { const a = env.getLS(DEVICE_LS_KEY); if (isUuid(a)) id = a; } catch { /* التخزين محجوب */ }
  if (!id) { try { const c = env.getCookie(DEVICE_COOKIE); if (isUuid(c)) id = c; } catch { /* */ } }
  if (!id) id = env.uuid();
  try { env.setLS(DEVICE_LS_KEY, id); } catch { /* */ }
  try { env.setCookie(DEVICE_COOKIE, id); } catch { /* */ }
  return id;
}

export const browserEnv = (): DeviceEnv => ({
  getLS: (k) => localStorage.getItem(k), setLS: (k, v) => localStorage.setItem(k, v),
  getCookie: (k) => { const m = document.cookie.split("; ").find((p) => p.startsWith(k + "=")); return m ? decodeURIComponent(m.slice(k.length + 1)) : null; },
  setCookie: (k, v) => { document.cookie = `${k}=${encodeURIComponent(v)}; Max-Age=${DEVICE_COOKIE_MAX_AGE}; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`; },
  uuid: newUuid,
});
export const getDeviceId = (): string => resolveDeviceId(browserEnv());

/** يستخرج اسم المتصفح والنظام من User-Agent (للعرض فقط). */
export function parseUserAgent(ua: string | null | undefined): { browser: string; os: string } {
  const s = ua || "";
  let browser = "Unknown";
  if (/Edg(e|A|iOS)?\//.test(s)) browser = "Edge";
  else if (/OPR\/|Opera/.test(s)) browser = "Opera";
  else if (/SamsungBrowser\//.test(s)) browser = "Samsung Internet";
  else if (/(Firefox|FxiOS)\//.test(s)) browser = "Firefox";
  else if (/(Chrome|CriOS)\//.test(s)) browser = "Chrome";
  else if (/Safari\//.test(s) && /Version\//.test(s)) browser = "Safari";
  let os = "Unknown";
  if (/Windows NT/.test(s)) os = "Windows";
  else if (/Android/.test(s)) os = "Android";
  else if (/(iPhone|iPad|iPod)/.test(s)) os = "iOS";
  else if (/Mac OS X|Macintosh/.test(s)) os = "macOS";
  else if (/CrOS/.test(s)) os = "ChromeOS";
  else if (/Linux/.test(s)) os = "Linux";
  return { browser, os };
}

export const DEVICE_MSG: Record<Exclude<CheckinStatus, "ok">, { ar: string; en: string }> = {
  limit_reached: { ar: "وصل حسابك للحد الأقصى من الأجهزة المسجّل دخولها في وقت واحد. سجّل الخروج من جهاز آخر ثم حاول مرة واحدة، أو اطلب من المسؤول رفع الحد", en: "Your account is already signed in on the maximum number of devices at once. Sign out on another device and try once, or ask your administrator to raise the limit" },
  revoked: { ar: "تم إلغاء هذا الجهاز من حسابك، تواصل مع الدعم", en: "This device has been revoked from your account. Please contact support." },
  rate_limited: { ar: "محاولات دخول كثيرة من أجهزة جديدة. انتظر 10 دقائق دون إعادة المحاولة (كل محاولة تطيل الانتظار) ثم ادخل مرة واحدة، أو تواصل مع الدعم", en: "Too many sign-in attempts from new devices. Wait 10 minutes without retrying (each attempt extends the wait), then sign in once, or contact support." },
};
export const deviceMessage = (s: CheckinStatus, lang: string): string => (s === "ok" ? "" : DEVICE_MSG[s][lang === "en" ? "en" : "ar"]);

/** يتحقق من شكل ردّ الدالة فلا نثق بأي قيمة غير متوقعة. */
export function parseCheckin(data: unknown): CheckinResult | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const st = d.status;
  if (st !== "ok" && st !== "limit_reached" && st !== "revoked" && st !== "rate_limited") return null;
  return { status: st, limit: typeof d.limit === "number" ? d.limit : undefined, active: typeof d.active === "number" ? d.active : undefined };
}

/** هل الدالة غير موجودة بعد على الخادم (الـ SQL لم يُطبَّق)؟ → نكمل بدون حجب (fail-open). */
export function isRpcMissing(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "PGRST202" || err.code === "42883" || /could not find the function|does not exist/i.test(err.message || "");
}
export const isForbidden = (err: { code?: string; status?: number } | null | undefined): boolean => !!err && (err.code === "42501" || err.status === 403);

// إشعار يبقى بعد تسجيل الخروج التلقائي ليظهر في شاشة الدخول
export function setDeviceNotice(s: CheckinStatus): void { try { sessionStorage.setItem(NOTICE_KEY, s); } catch { /* */ } }
export function peekDeviceNotice(): CheckinStatus | null {
  try { const v = sessionStorage.getItem(NOTICE_KEY); return v === "limit_reached" || v === "revoked" || v === "rate_limited" ? v : null; } catch { return null; }
}
export function takeDeviceNotice(): CheckinStatus | null { const v = peekDeviceNotice(); if (v) { try { sessionStorage.removeItem(NOTICE_KEY); } catch { /* */ } } return v; }

// ───────────── صفحة المالك ─────────────
export type CompanyRow = { company_id: number; company_name: string; account_type: "demo" | "paid"; max_devices: number; users_count: number; active_devices: number; last_activity: string | null; users_at_limit: number };
export type CompanyFilter = { type: "all" | "demo" | "paid"; atLimit: boolean; q: string };
export function filterCompanies(rows: CompanyRow[], f: CompanyFilter, extraText?: (r: CompanyRow) => string): CompanyRow[] {
  return rows.filter((r) => (f.type === "all" || r.account_type === f.type) && (!f.atLimit || r.users_at_limit > 0)
    && smartMatch(f.q.trim(), r.company_name, extraText ? extraText(r) : ""));
}

/** CSV آمن: يهرّب علامات الاقتباس ويمنع حقن الصيغ في Excel (=,+,-,@) ويضيف BOM ليظهر العربي صحيحًا. */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined): string => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
