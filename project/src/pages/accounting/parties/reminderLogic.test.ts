import { describe, expect, it } from "vitest";
import { canRemind, reminderLink, reminderText } from "./reminderLogic";

const base = { name: "أحمد", balance: 1500, overdue: 500, asOf: "2026-12-05", orgName: "محور", lang: "ar" as const, phone: "0540464294" };

describe("reminderLogic", () => {
  it("يصلح عند رصيد موجب ورقم صالح فقط", () => {
    expect(canRemind(100, "0540464294")).toBe(true);
    expect(canRemind(0, "0540464294")).toBe(false);
    expect(canRemind(-50, "0540464294")).toBe(false);
    expect(canRemind(100, "")).toBe(false);
    expect(canRemind(100, null)).toBe(false);
  });
  it("النص العربي يذكر الرصيد والمتأخر", () => {
    const t = reminderText(base);
    expect(t).toContain("1,500.00"); expect(t).toContain("500.00"); expect(t).toContain("متأخر"); expect(t).toContain("أحمد");
  });
  it("بلا متأخر لا تُذكر عبارة التأخر", () => {
    expect(reminderText({ ...base, overdue: 0 })).not.toContain("متأخر");
  });
  it("النص الإنجليزي", () => {
    const t = reminderText({ ...base, lang: "en", name: "Ali" });
    expect(t).toContain("Hello Ali"); expect(t).toContain("1,500.00"); expect(t).toContain("overdue");
  });
  it("الرابط يحوّل الرقم المحلي بمفتاح 966 ويرمّز النص", () => {
    const l = reminderLink(base)!;
    expect(l.startsWith("https://wa.me/966540464294?text=")).toBe(true);
    expect(decodeURIComponent(l.split("?text=")[1])).toBe(reminderText(base));
  });
  it("لا رابط لرصيد صفر أو رقم ناقص", () => {
    expect(reminderLink({ ...base, balance: 0 })).toBeNull();
    expect(reminderLink({ ...base, phone: "12" })).toBeNull();
  });
});
