import { describe, expect, it, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { errorOfStatus, giveConsent, hasConsent, usageLeft, usageLevel } from "./invoiceReadApi";

describe("invoiceReadApi", () => {
  it("يحوّل حالات الدالة إلى أخطاء مفهومة (503 = مفتاح الخادم غير مضبوط)", () => {
    expect(errorOfStatus(503)).toBe("NO_SERVER_KEY"); expect(errorOfStatus(500, "ai_not_configured")).toBe("NO_SERVER_KEY");
    expect(errorOfStatus(413)).toBe("TOO_BIG"); expect(errorOfStatus(415)).toBe("TYPE"); expect(errorOfStatus(403)).toBe("AUTH");
    expect(errorOfStatus(429)).toBe("RATE"); expect(errorOfStatus(502)).toBe("API"); expect(errorOfStatus(undefined)).toBe("NETWORK");
  });
  it("الموافقة لكل منشأة على حدة", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    expect(hasConsent(1)).toBe(false); giveConsent(1); expect(hasConsent(1)).toBe(true); expect(hasConsent(2)).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("رصيد القراءة", () => {
  it("errorOfStatus: 402 أو quota_exceeded = QUOTA", () => { expect(errorOfStatus(402)).toBe("QUOTA"); expect(errorOfStatus(500, "quota_exceeded")).toBe("QUOTA"); });
  it("usageLevel: تحذير عند 80% ومنع عند 100%", () => {
    expect(usageLevel(null)).toBe("ok"); expect(usageLevel({ quota: 200, used: 159 })).toBe("ok"); expect(usageLevel({ quota: 200, used: 160 })).toBe("warn");
    expect(usageLevel({ quota: 200, used: 200 })).toBe("full"); expect(usageLevel({ quota: 0, used: 0 })).toBe("ok");
    expect(usageLeft({ quota: 200, used: 190 })).toBe(10); expect(usageLeft({ quota: 5, used: 9 })).toBe(0);
  });
});
