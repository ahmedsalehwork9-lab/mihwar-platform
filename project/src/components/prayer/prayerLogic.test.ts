import { describe, expect, it } from "vitest";
import { COUNTRIES, computeTimes, countryOf, defaultPrefs, fmtClock, fmtRemaining, nextPrayer, normalizePrefs, timesFor, tzOffsetHours, ymdInTz } from "./prayerLogic";

const city = (code: string, id: string) => { const c = COUNTRIES.find((x) => x.code === code)!; return { c, city: c.cities.find((x) => x.id === id)! }; };
const hm = (ms: number, tz: string): string => fmtClock(ms, tz, false);
describe("computeTimes", () => {
  it("القاهرة 21 ديسمبر 2026 قريبة من التقويم المعتاد (±3 د)", () => {
    const { c, city: k } = city("EG", "cairo"); const t = computeTimes(2026, 12, 21, k, c.method);
    const mins = (ms: number): number => { const [h, m] = hm(ms, k.tz).split(/[: ]/); return (Number(h) % 12) * 60 + Number(m); };
    expect(Math.abs(mins(t.fajr) - (5 * 60 + 14))).toBeLessThanOrEqual(3); expect(Math.abs(mins(t.dhuhr) - (11 * 60 + 53))).toBeLessThanOrEqual(3); expect(Math.abs(mins(t.maghrib) - (4 * 60 + 59))).toBeLessThanOrEqual(3);
  });
  it("الترتيب صحيح وعشاء أم القرى = المغرب + 90 دقيقة", () => {
    const { c, city: k } = city("SA", "riyadh"); const t = computeTimes(2026, 12, 21, k, c.method);
    expect(t.fajr < t.sunrise && t.sunrise < t.dhuhr && t.dhuhr < t.asr && t.asr < t.maghrib && t.maghrib < t.isha).toBe(true);
    expect(t.isha - t.maghrib).toBe(90 * 60000);
  });
  it("العصر الحنفي أبعد من الشافعي", () => {
    const { city: k } = city("PK", "karachi"); expect(computeTimes(2026, 6, 1, k, "karachi", true).asr).toBeGreaterThan(computeTimes(2026, 6, 1, k, "karachi", false).asr);
  });
  it("الصيف أطول نهارًا من الشتاء في القاهرة", () => {
    const { c, city: k } = city("EG", "cairo"); const s = computeTimes(2026, 6, 21, k, c.method); const w = computeTimes(2026, 12, 21, k, c.method);
    expect(s.maghrib - s.sunrise).toBeGreaterThan(w.maghrib - w.sunrise);
  });
  it("فرق التوقيت", () => { expect(tzOffsetHours("Asia/Riyadh", 2026, 12, 21)).toBe(3); expect(tzOffsetHours("Africa/Cairo", 2026, 12, 21)).toBe(2); });
});
describe("nextPrayer", () => {
  const place = { country: "SA", city: "riyadh" };
  it("قبل الفجر → الفجر، بعد العشاء → فجر الغد", () => {
    const t = timesFor(Date.UTC(2026, 11, 21, 12), place);
    expect(nextPrayer(t.fajr - 60000, place).name).toBe("fajr"); expect(nextPrayer(t.dhuhr + 60000, place).name).toBe("asr");
    const n = nextPrayer(t.isha + 60000, place); expect(n.name).toBe("fajr"); expect(n.at).toBeGreaterThan(t.isha);
  });
  it("تاريخ اليوم بحسب منطقة المدينة", () => { expect(ymdInTz(Date.UTC(2026, 11, 21, 22, 0), "Asia/Riyadh")).toEqual({ y: 2026, m: 12, d: 22 }); });
});
describe("prefs/تنسيق", () => {
  it("الدولة الافتراضية من منطقة المتصفح", () => { expect(defaultPrefs("Africa/Cairo").country).toBe("EG"); expect(defaultPrefs("Pacific/Fiji").country).toBe("SA"); });
  it("تنظيف قيم تالفة", () => { const p = normalizePrefs({ enabled: 1, country: "XX", city: "zzz", minutesBefore: 7 }, "Asia/Riyadh"); expect(p).toEqual({ enabled: false, country: "SA", city: "riyadh", minutesBefore: 0 }); expect(countryOf("EG").cities.length).toBeGreaterThan(0); });
  it("المتبقي", () => { expect(fmtRemaining(80 * 60000, true)).toBe("1 س 20 د"); expect(fmtRemaining(5 * 60000, false)).toBe("5m"); });
});
