// اختبارات «رسائل الإلهام»: الإعدادات، التكرار، المحتوى، وإخفاء الشريط في الشاشات الحساسة.
import { beforeEach, describe, expect, it, vi } from "vitest";
import raw from "../../data/inspiration.json";
import {
  ALLOWED_PAGES, DEFAULT_PREFS, isDue, isInspirationAllowed, isSensitiveScreen, normalizePrefs, parseItems, pickNext, poolFor,
} from "./inspiration";

// ── تجهيز بيئة التخزين والقاعدة لاختبار المخزن ──
const mem = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
const upsert = vi.fn(async () => ({ error: null }));
let remoteRow: unknown = null;
vi.mock("./supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: remoteRow, error: null }) }) }),
      upsert,
    }),
  },
}));

describe("التفضيلات والقيم الافتراضية", () => {
  it("الميزة مفعّلة افتراضيًا (النوع: الاثنان، التكرار: يوميًا)", () => {
    expect(DEFAULT_PREFS).toMatchObject({ enabled: true, kind: "both", frequency: "daily" });
    expect(normalizePrefs(undefined)).toEqual(DEFAULT_PREFS);
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS);
  });
  it("تُرفض القيم غير الصالحة وتُحفظ الصالحة", () => {
    expect(normalizePrefs({ enabled: "yes", kind: "x", frequency: "weekly", last_shown_at: "bad" })).toEqual(DEFAULT_PREFS);
    const p = normalizePrefs({ enabled: false, kind: "azkar", frequency: "hourly", last_shown_id: "dhikr-03", last_shown_at: "2026-11-29T08:00:00.000Z" });
    expect(p).toEqual({ enabled: false, kind: "azkar", frequency: "hourly", last_shown_id: "dhikr-03", last_shown_at: "2026-11-29T08:00:00.000Z" });
  });
});

describe("المحتوى (inspiration.json)", () => {
  const items = parseItems(raw);
  it("30 ذكرًا و30 عبارة تحفيزية عامة + 32 حسب الدولة، معرّفات فريدة، وكل ذكر له مصدر", () => {
    expect(items.filter((i) => i.type === "dhikr")).toHaveLength(30);
    expect(items.filter((i) => i.type === "motivation" && !i.country)).toHaveLength(30);
    expect(items.filter((i) => i.type === "motivation" && i.country)).toHaveLength(32);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(items.filter((i) => i.type === "dhikr").every((i) => !!i.source)).toBe(true);
    expect(items.every((i) => !!i.text_en)).toBe(true);
  });
  it("لا تشكيل ولا أسطر فارغة في النصوص العربية", () => {
    expect(items.every((i) => !/[ً-ْـ]/.test(i.text_ar) && i.text_ar.trim().length > 3)).toBe(true);
  });
  it("parseItems يُسقط العناصر الناقصة والمكرّرة", () => {
    expect(parseItems([{ id: "a", type: "dhikr", text_ar: "x" }, { id: "a", type: "dhikr", text_ar: "y" }, { id: "", type: "dhikr", text_ar: "z" }, { id: "b", type: "bad", text_ar: "z" }, { id: "c", type: "motivation", text_ar: " " }, null, 5])).toHaveLength(1);
    expect(parseItems("nope")).toEqual([]);
  });
  it("poolFor يفلتر حسب النوع", () => {
    expect(poolFor(items, "azkar").every((i) => i.type === "dhikr")).toBe(true);
    expect(poolFor(items, "motivation").every((i) => i.type === "motivation")).toBe(true);
    expect(poolFor(items, "both")).toHaveLength(60);
  });
});

describe("منطق التكرار", () => {
  const now = new Date(2026, 10, 29, 12, 0, 0);
  it("كل جلسة: مرة واحدة فقط لكل جلسة", () => {
    expect(isDue("session", null, now, false)).toBe(true);
    expect(isDue("session", now.toISOString(), now, true)).toBe(false);
  });
  it("كل ساعة", () => {
    expect(isDue("hourly", null, now, true)).toBe(true);
    expect(isDue("hourly", new Date(2026, 10, 29, 11, 30).toISOString(), now, true)).toBe(false);
    expect(isDue("hourly", new Date(2026, 10, 29, 10, 59).toISOString(), now, true)).toBe(true);
  });
  it("يوميًا: بتغيّر اليوم المحلي", () => {
    expect(isDue("daily", new Date(2026, 10, 29, 0, 5).toISOString(), now, true)).toBe(false);
    expect(isDue("daily", new Date(2026, 10, 28, 23, 59).toISOString(), now, true)).toBe(true);
  });
  it("pickNext يتجنّب العبارة السابقة", () => {
    const pool = parseItems(raw).slice(0, 5);
    for (let i = 0; i < 40; i++) expect(pickNext(pool, pool[2].id)?.id).not.toBe(pool[2].id);
    expect(pickNext([], null)).toBeNull();
    expect(pickNext([pool[0]], pool[0].id)?.id).toBe(pool[0].id);
  });
});

describe("الإخفاء في الشاشات الحساسة", () => {
  it("تظهر في الرئيسية فقط", () => {
    expect(ALLOWED_PAGES).toEqual(["dashboard"]);
    expect(isInspirationAllowed("dashboard")).toBe(true);
    expect(isInspirationAllowed("dashboard", "dashboard")).toBe(true);
  });
  it.each([
    "accounting", "sales-invoice", "sales-reconciliation", "pos", "quotation", "purchases", "purchase-invoices", "purchase-returns", "supplier-payments",
    "stock-adjustments", "inventory", "item-movement", "reports", "reports-center", "financial-report", "monthly-financial", "business-analytics",
    "report-builder", "fixed-expenses", "orders", "shop-settings", "users", "alerts", "search",
  ])("مخفية في %s", (page) => { expect(isInspirationAllowed(page)).toBe(false); });
  it.each(["journal", "posting", "monthly-closing", "closing", "trial", "treasury", "ledger", "statements", "opening", "sales-returns", "pos-ledger"])(
    "مخفية في قسم الحسابات %s", (sec) => { expect(isInspirationAllowed("accounting", sec)).toBe(false); expect(isInspirationAllowed("dashboard", sec)).toBe(false); expect(isSensitiveScreen("x", sec)).toBe(true); });
  it("الرئيسية ليست حسّاسة", () => { expect(isSensitiveScreen("dashboard")).toBe(false); });
});

describe("مخزن التفضيلات (حفظ وتحميل لكل مستخدم)", () => {
  beforeEach(async () => { mem.clear(); upsert.mockClear(); remoteRow = null; const s = await import("./inspirationStore"); s.__resetStore(); });
  it("يبدأ بالافتراضي ثم يحفظ التعديل محليًا وفي القاعدة (upsert بمفتاح user_id)", async () => {
    const s = await import("./inspirationStore");
    await s.loadPrefs("u1");
    expect(s.getState().prefs).toEqual(DEFAULT_PREFS);
    await s.savePrefs({ enabled: false, kind: "azkar", frequency: "hourly" });
    expect(s.getState().prefs).toMatchObject({ enabled: false, kind: "azkar", frequency: "hourly" });
    expect(upsert).toHaveBeenCalledTimes(1);
    const call = upsert.mock.calls[0] as unknown as [Record<string, unknown>, { onConflict: string }];
    expect(call[0]).toMatchObject({ user_id: "u1", enabled: false, kind: "azkar", frequency: "hourly" });
    expect(call[1]).toEqual({ onConflict: "user_id" });
    expect(JSON.parse(mem.get("mihwar-inspiration-prefs:u1")!)).toMatchObject({ enabled: false, kind: "azkar" });
  });
  it("تُقرأ تفضيلات القاعدة عند التحميل، وتُعزل بين المستخدمين", async () => {
    const s = await import("./inspirationStore");
    remoteRow = { enabled: false, kind: "motivation", frequency: "session", last_shown_id: null, last_shown_at: null };
    await s.loadPrefs("u2");
    expect(s.getState().prefs).toMatchObject({ enabled: false, kind: "motivation", frequency: "session" });
    s.__resetStore(); remoteRow = null;
    await s.loadPrefs("u3");
    expect(s.getState().prefs).toEqual(DEFAULT_PREFS);
  });
  it("قيمة تالفة من القاعدة تعود للافتراضي دون خطأ", async () => {
    const s = await import("./inspirationStore");
    remoteRow = { enabled: "maybe", kind: 7, frequency: null };
    await s.loadPrefs("u4");
    expect(s.getState().prefs).toEqual(DEFAULT_PREFS);
  });
});

describe("country-specific phrases", () => {
  const items = parseItems([
    { id: "d1", type: "dhikr", text_ar: "ذكر" },
    { id: "m1", type: "motivation", text_ar: "عامة" },
    { id: "m-sa", type: "motivation", text_ar: "سعودية", country: "SA" },
    { id: "m-eg", type: "motivation", text_ar: "مصرية", country: "EG" },
    { id: "bad", type: "motivation", text_ar: "رمز خاطئ", country: "sau" },
  ]);
  it("parseItems keeps only valid two-letter uppercase country codes", () => {
    expect(items.find((i) => i.id === "m-sa")?.country).toBe("SA");
    expect(items.find((i) => i.id === "bad")?.country).toBeUndefined();
  });
  it("shows general + own country only", () => {
    const ids = (c?: string | null) => poolFor(items, "motivation", c).map((i) => i.id).sort();
    expect(ids("SA")).toEqual(["bad", "m-sa", "m1"]);
    expect(ids("eg")).toEqual(["bad", "m-eg", "m1"]);
    expect(ids("JO")).toEqual(["bad", "m1"]);
    expect(ids(undefined)).toEqual(["bad", "m1"]);
  });
  it("azkar are unaffected by country", () => {
    expect(poolFor(items, "azkar", "SA").map((i) => i.id)).toEqual(["d1"]);
  });
  it("the shipped file: every country has phrases and pools never empty", async () => {
    const raw = (await import("../../data/inspiration.json")).default;
    const all = parseItems(raw);
    for (const c of ["SA", "EG", "AE", "KW", "QA", "BH", "OM", "JO"]) {
      expect(all.filter((i) => i.country === c).length).toBeGreaterThanOrEqual(4);
      expect(poolFor(all, "motivation", c).length).toBeGreaterThan(30);
    }
    expect(poolFor(all, "both", "XX").length).toBe(60);
    for (const i of all) expect(i.text_en, i.id).toBeTruthy();
  });
});
