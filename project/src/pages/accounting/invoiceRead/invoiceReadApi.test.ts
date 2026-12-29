import { describe, expect, it, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { errorOfStatus, giveConsent, hasConsent } from "./invoiceReadApi";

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
