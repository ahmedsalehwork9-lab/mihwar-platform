import { describe, expect, it } from "vitest";
import { SUPPORT_WHATSAPP_DIGITS, supportWaLink, isLocked, lockReason, todayIn, trialDaysLeft, validateChange } from "./accountLock";

const NOON = new Date("2026-12-27T09:00:00Z"); // 12:00 الرياض
describe("accountLock", () => {
  it("today uses the org timezone", () => {
    expect(todayIn("Asia/Riyadh", new Date("2026-12-27T21:30:00Z"))).toBe("2026-12-28");
    expect(todayIn("UTC", new Date("2026-12-27T21:30:00Z"))).toBe("2026-12-27");
  });
  it("days left", () => {
    expect(trialDaysLeft("2026-12-27", "2026-12-27")).toBe(0);
    expect(trialDaysLeft("2026-12-22", "2026-12-27")).toBe(-5);
    expect(trialDaysLeft(null, "2026-12-27")).toBeNull();
  });
  it("trial: last day works, next day locks", () => {
    expect(lockReason({ subscription_status: "trial", trial_ends_at: "2026-12-27" }, NOON)).toBeNull();
    expect(lockReason({ subscription_status: "trial", trial_ends_at: "2026-12-26" }, NOON)).toBe("trial_expired");
  });
  it("trial without date never locks", () => {
    expect(lockReason({ subscription_status: "trial", trial_ends_at: null }, NOON)).toBeNull();
  });
  it("suspended/expired lock; active ignores old dates", () => {
    expect(lockReason({ subscription_status: "suspended" }, NOON)).toBe("suspended");
    expect(lockReason({ subscription_status: "expired" }, NOON)).toBe("expired");
    expect(lockReason({ subscription_status: "active", trial_ends_at: "2020-01-01" }, NOON)).toBeNull();
  });
  it("internal orgs and platform admin are never locked", () => {
    expect(lockReason({ subscription_status: "suspended", is_internal: true }, NOON)).toBeNull();
    expect(isLocked({ subscription_status: "suspended" }, true, NOON)).toBe(false);
    expect(isLocked({ subscription_status: "suspended" }, false, NOON)).toBe(true);
  });
  it("validateChange", () => {
    expect(validateChange("trial", "")).toBe("trial_needs_date");
    expect(validateChange("trial", "2027-01-01")).toBeNull();
    expect(validateChange("active", "")).toBeNull();
    expect(validateChange("zzz", "")).toBe("bad_status");
  });
  it("support WhatsApp link", () => {
    expect(SUPPORT_WHATSAPP_DIGITS).toBe("966559301659");
    const l = supportWaLink("trial_expired", true);
    expect(l.startsWith("https://wa.me/966559301659?text=")).toBe(true);
    expect(decodeURIComponent(l.split("text=")[1])).toContain("الفترة التجريبية");
    expect(decodeURIComponent(supportWaLink("suspended", false).split("text=")[1])).toContain("suspended");
  });
});
