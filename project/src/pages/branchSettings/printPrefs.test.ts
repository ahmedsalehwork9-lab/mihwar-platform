import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, saudiDocPrefs } from "./printPrefs";
describe("saudiDocPrefs: السعودية = العربية حاضرة", () => {
  const base = { ...DEFAULT_PREFS };
  it("السعودية + واجهة إنجليزية + «تتبع الواجهة» → ثنائي", () => { expect(saudiDocPrefs(base, "SA", "en").docLang).toBe("bi"); expect(saudiDocPrefs(base, "sa", "en").docLang).toBe("bi"); });
  it("السعودية + واجهة عربية → كما هي", () => { expect(saudiDocPrefs(base, "SA", "ar")).toBe(base); });
  it("السعودية + فرع مثبّت على الإنجليزية → ثنائي", () => { expect(saudiDocPrefs({ ...base, docLang: "en" }, "SA", "ar").docLang).toBe("bi"); });
  it("السعودية + فرع مثبّت على العربية أو الثنائي → كما هي", () => { const a = { ...base, docLang: "ar" as const }; expect(saudiDocPrefs(a, "SA", "en")).toBe(a); const b = { ...base, docLang: "bi" as const }; expect(saudiDocPrefs(b, "SA", "en")).toBe(b); });
  it("خارج السعودية لا تغيير", () => { expect(saudiDocPrefs(base, "EG", "en")).toBe(base); expect(saudiDocPrefs(base, null, "en")).toBe(base); });
});
