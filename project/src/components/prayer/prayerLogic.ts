// =============================================================
// prayerLogic.ts — حساب مواقيت الصلاة محليًا (بلا إنترنت ولا مكتبة خارجية) وجدول الدول/المدن/طرق الحساب.
// الخوارزمية: موضع الشمس الفلكي كما في PrayTimes.org. النتائج تقريبية (±1–3 دقائق عن التقويم الرسمي).
// =============================================================
export type PrayerName = "fajr" | "sunrise" | "dhuhr" | "asr" | "maghrib" | "isha";
export type PrayerTimes = Record<PrayerName, number>; // epoch ms (UTC)
export type Method = { fajr: number; isha: number | { minutes: number } };
export const METHODS: Record<string, Method> = {
  makkah: { fajr: 18.5, isha: { minutes: 90 } }, mwl: { fajr: 18, isha: 17 }, egypt: { fajr: 19.5, isha: 17.5 }, karachi: { fajr: 18, isha: 18 },
  kuwait: { fajr: 18, isha: 17.5 }, qatar: { fajr: 18, isha: { minutes: 90 } }, uae: { fajr: 18.2, isha: 18.2 }, morocco: { fajr: 19, isha: 17 }, algeria: { fajr: 18, isha: 17 }, tunisia: { fajr: 18, isha: 18 }, turkey: { fajr: 18, isha: 17 },
};
export type City = { id: string; ar: string; en: string; lat: number; lng: number; tz: string };
export type Country = { code: string; ar: string; en: string; method: string; hanafi?: boolean; cities: City[] };
const C = (id: string, ar: string, en: string, lat: number, lng: number, tz: string): City => ({ id, ar, en, lat, lng, tz });
export const COUNTRIES: Country[] = [
  { code: "SA", ar: "السعودية", en: "Saudi Arabia", method: "makkah", cities: [C("riyadh", "الرياض", "Riyadh", 24.7136, 46.6753, "Asia/Riyadh"), C("makkah", "مكة المكرمة", "Makkah", 21.3891, 39.8579, "Asia/Riyadh"), C("madinah", "المدينة المنورة", "Madinah", 24.5247, 39.5692, "Asia/Riyadh"), C("jeddah", "جدة", "Jeddah", 21.4858, 39.1925, "Asia/Riyadh"), C("dammam", "الدمام", "Dammam", 26.4207, 50.0888, "Asia/Riyadh"), C("khobar", "الخبر / الثقبة", "Khobar", 26.2172, 50.1971, "Asia/Riyadh"), C("buraydah", "بريدة", "Buraydah", 26.326, 43.975, "Asia/Riyadh"), C("abha", "أبها", "Abha", 18.2164, 42.5053, "Asia/Riyadh"), C("tabuk", "تبوك", "Tabuk", 28.3835, 36.5662, "Asia/Riyadh")] },
  { code: "EG", ar: "مصر", en: "Egypt", method: "egypt", cities: [C("cairo", "القاهرة", "Cairo", 30.0444, 31.2357, "Africa/Cairo"), C("alex", "الإسكندرية", "Alexandria", 31.2001, 29.9187, "Africa/Cairo"), C("aswan", "أسوان", "Aswan", 24.0889, 32.8998, "Africa/Cairo"), C("tanta", "طنطا", "Tanta", 30.7865, 31.0004, "Africa/Cairo")] },
  { code: "AE", ar: "الإمارات", en: "UAE", method: "uae", cities: [C("dubai", "دبي", "Dubai", 25.2048, 55.2708, "Asia/Dubai"), C("abudhabi", "أبوظبي", "Abu Dhabi", 24.4539, 54.3773, "Asia/Dubai")] },
  { code: "KW", ar: "الكويت", en: "Kuwait", method: "kuwait", cities: [C("kuwait", "الكويت", "Kuwait City", 29.3759, 47.9774, "Asia/Kuwait")] },
  { code: "QA", ar: "قطر", en: "Qatar", method: "qatar", cities: [C("doha", "الدوحة", "Doha", 25.2854, 51.531, "Asia/Qatar")] },
  { code: "BH", ar: "البحرين", en: "Bahrain", method: "makkah", cities: [C("manama", "المنامة", "Manama", 26.2285, 50.586, "Asia/Bahrain")] },
  { code: "OM", ar: "عُمان", en: "Oman", method: "mwl", cities: [C("muscat", "مسقط", "Muscat", 23.588, 58.3829, "Asia/Muscat")] },
  { code: "JO", ar: "الأردن", en: "Jordan", method: "mwl", cities: [C("amman", "عمّان", "Amman", 31.9454, 35.9284, "Asia/Amman")] },
  { code: "IQ", ar: "العراق", en: "Iraq", method: "mwl", cities: [C("baghdad", "بغداد", "Baghdad", 33.3152, 44.3661, "Asia/Baghdad")] },
  { code: "YE", ar: "اليمن", en: "Yemen", method: "makkah", cities: [C("sanaa", "صنعاء", "Sanaa", 15.3694, 44.191, "Asia/Aden")] },
  { code: "SD", ar: "السودان", en: "Sudan", method: "mwl", cities: [C("khartoum", "الخرطوم", "Khartoum", 15.5007, 32.5599, "Africa/Khartoum")] },
  { code: "LY", ar: "ليبيا", en: "Libya", method: "mwl", cities: [C("tripoli", "طرابلس", "Tripoli", 32.8872, 13.1913, "Africa/Tripoli")] },
  { code: "TN", ar: "تونس", en: "Tunisia", method: "tunisia", cities: [C("tunis", "تونس", "Tunis", 36.8065, 10.1815, "Africa/Tunis")] },
  { code: "DZ", ar: "الجزائر", en: "Algeria", method: "algeria", cities: [C("algiers", "الجزائر", "Algiers", 36.7538, 3.0588, "Africa/Algiers")] },
  { code: "MA", ar: "المغرب", en: "Morocco", method: "morocco", cities: [C("casablanca", "الدار البيضاء", "Casablanca", 33.5731, -7.5898, "Africa/Casablanca")] },
  { code: "TR", ar: "تركيا", en: "Türkiye", method: "turkey", cities: [C("istanbul", "إسطنبول", "Istanbul", 41.0082, 28.9784, "Europe/Istanbul")] },
  { code: "PK", ar: "باكستان", en: "Pakistan", method: "karachi", hanafi: true, cities: [C("karachi", "كراتشي", "Karachi", 24.8607, 67.0011, "Asia/Karachi")] },
];
export const TZ_COUNTRY: Record<string, string> = { "Asia/Riyadh": "SA", "Africa/Cairo": "EG", "Asia/Dubai": "AE", "Asia/Kuwait": "KW", "Asia/Qatar": "QA", "Asia/Bahrain": "BH", "Asia/Muscat": "OM", "Asia/Amman": "JO", "Asia/Baghdad": "IQ", "Asia/Aden": "YE", "Africa/Khartoum": "SD", "Africa/Tripoli": "LY", "Africa/Tunis": "TN", "Africa/Algiers": "DZ", "Africa/Casablanca": "MA", "Europe/Istanbul": "TR", "Asia/Karachi": "PK" };
export const countryOf = (code: string): Country => COUNTRIES.find((c) => c.code === code) ?? COUNTRIES[0];
export const cityOf = (c: Country, id: string): City => c.cities.find((x) => x.id === id) ?? c.cities[0];

const rad = (d: number): number => (d * Math.PI) / 180; const deg = (r: number): number => (r * 180) / Math.PI;
const fix = (x: number, a: number): number => { const r = x - a * Math.floor(x / a); return r < 0 ? r + a : r; };

/** فرق التوقيت (بالساعات) لمنطقة IANA في يوم معيّن. */
export function tzOffsetHours(tz: string, y: number, m: number, d: number): number {
  const probe = new Date(Date.UTC(y, m - 1, d, 12));
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(probe);
  const g = (t: string): number => Number(p.find((x) => x.type === t)?.value ?? 0);
  return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - probe.getTime()) / 3600000;
}
/** تاريخ اليوم في منطقة معيّنة. */
export function ymdInTz(ms: number, tz: string): { y: number; m: number; d: number } {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(ms));
  const g = (t: string): number => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { y: g("year"), m: g("month"), d: g("day") };
}

function sun(jd: number): { decl: number; eqt: number } {
  const D = jd - 2451545.0; const g = fix(357.529 + 0.98560028 * D, 360); const q = fix(280.459 + 0.98564736 * D, 360);
  const L = fix(q + 1.915 * Math.sin(rad(g)) + 0.02 * Math.sin(rad(2 * g)), 360); const e = 23.439 - 0.00000036 * D;
  const RA = fix(deg(Math.atan2(Math.cos(rad(e)) * Math.sin(rad(L)), Math.cos(rad(L)))) / 15, 24);
  return { decl: deg(Math.asin(Math.sin(rad(e)) * Math.sin(rad(L)))), eqt: q / 15 - RA };
}
/** المواقيت لتاريخ محلي. hanafi: العصر بمثلين. */
export function computeTimes(y: number, m: number, d: number, city: City, methodKey: string, hanafi = false): PrayerTimes {
  const method = METHODS[methodKey] ?? METHODS.mwl; const off = tzOffsetHours(city.tz, y, m, d);
  const jd0 = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 - city.lng / 360;
  const atHour = (h: number) => sun(jd0 + h / 24);
  const noon = 12 + off - city.lng / 15 - atHour(12).eqt;
  const T = (angle: number, h: number): number => {
    const s = atHour(h); const v = (-Math.sin(rad(angle)) - Math.sin(rad(s.decl)) * Math.sin(rad(city.lat))) / (Math.cos(rad(s.decl)) * Math.cos(rad(city.lat)));
    return deg(Math.acos(Math.max(-1, Math.min(1, v)))) / 15;
  };
  const dhuhr = noon;
  const fajr = dhuhr - T(method.fajr, 5); const sunrise = dhuhr - T(0.833, 6); const maghrib = dhuhr + T(0.833, 18);
  const s13 = atHour(13); const asrAngle = -deg(Math.atan(1 / ((hanafi ? 2 : 1) + Math.tan(rad(Math.abs(city.lat - s13.decl))))));
  const aT = deg(Math.acos((-Math.sin(rad(asrAngle)) - Math.sin(rad(s13.decl)) * Math.sin(rad(city.lat))) / (Math.cos(rad(s13.decl)) * Math.cos(rad(city.lat))))) / 15;
  const asr = dhuhr + aT;
  const isha = typeof method.isha === "number" ? dhuhr + T(method.isha, 18) : maghrib + method.isha.minutes / 60;
  const base = Date.UTC(y, m - 1, d) - off * 3600000; // منتصف الليل المحلي بتوقيت UTC
  const ms = (h: number): number => Math.round((base + h * 3600000) / 60000) * 60000; // تقريب لأقرب دقيقة
  return { fajr: ms(fajr), sunrise: ms(sunrise), dhuhr: ms(dhuhr), asr: ms(asr), maghrib: ms(maghrib), isha: ms(isha) };
}
export const FARD: PrayerName[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
export const PRAYER_AR: Record<PrayerName, string> = { fajr: "الفجر", sunrise: "الشروق", dhuhr: "الظهر", asr: "العصر", maghrib: "المغرب", isha: "العشاء" };
export const PRAYER_EN: Record<PrayerName, string> = { fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" };

export type Place = { country: string; city: string };
/** مواقيت يوم الآن لمكان محدد. */
export function timesFor(nowMs: number, place: Place, dayShift = 0): PrayerTimes {
  const c = countryOf(place.country); const city = cityOf(c, place.city); const { y, m, d } = ymdInTz(nowMs + dayShift * 86400000, city.tz);
  return computeTimes(y, m, d, city, c.method, !!c.hanafi);
}
/** الصلاة القادمة (من الخمس فرائض). */
export function nextPrayer(nowMs: number, place: Place): { name: PrayerName; at: number } {
  const today = timesFor(nowMs, place);
  for (const n of FARD) if (today[n] > nowMs) return { name: n, at: today[n] };
  return { name: "fajr", at: timesFor(nowMs, place, 1).fajr };
}
export function fmtClock(ms: number, tz: string, ar: boolean): string {
  return new Intl.DateTimeFormat(ar ? "ar-SA-u-nu-latn" : "en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(ms));
}
export function fmtRemaining(ms: number, ar: boolean): string {
  const mins = Math.max(0, Math.round(ms / 60000)); const h = Math.floor(mins / 60); const m = mins % 60;
  return ar ? (h ? `${h} س ${m} د` : `${m} د`) : (h ? `${h}h ${m}m` : `${m}m`);
}
export type PrayerPrefs = { enabled: boolean; country: string; city: string; minutesBefore: number };
export function defaultPrefs(browserTz: string): PrayerPrefs {
  const code = TZ_COUNTRY[browserTz] ?? "SA"; return { enabled: false, country: code, city: countryOf(code).cities[0].id, minutesBefore: 0 };
}
export function normalizePrefs(raw: unknown, browserTz: string): PrayerPrefs {
  const d = defaultPrefs(browserTz); if (!raw || typeof raw !== "object") return d; const r = raw as Partial<PrayerPrefs>;
  const country = COUNTRIES.some((c) => c.code === r.country) ? (r.country as string) : d.country; const c = countryOf(country);
  return { enabled: r.enabled === true, country, city: c.cities.some((x) => x.id === r.city) ? (r.city as string) : c.cities[0].id, minutesBefore: [0, 5, 10, 15, 30].includes(Number(r.minutesBefore)) ? Number(r.minutesBefore) : 0 };
}
