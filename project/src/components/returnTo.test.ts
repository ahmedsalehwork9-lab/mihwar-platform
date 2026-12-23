import { describe, expect, it } from "vitest";
import { parseResume, parseReturn, shouldShowReturn } from "./returnTo";

const NOW = 1_800_000_000_000;
const ok = { page: "sales-invoice", labelEn: "Back", labelAr: "رجوع", at: NOW - 1000, draftId: 5 };
describe("returnTo", () => {
  it("يقرأ معلومات رجوع صالحة", () => { expect(parseReturn(JSON.stringify(ok), NOW)).toMatchObject({ page: "sales-invoice", draftId: 5 }); });
  it("يرفض غير الصالح والمنتهي والمستقبلي", () => {
    for (const raw of [null, "", "not json", "{}", JSON.stringify({ ...ok, page: "" }), JSON.stringify({ ...ok, at: "x" }), JSON.stringify({ ...ok, at: NOW - 7 * 3600 * 1000 }), JSON.stringify({ ...ok, at: NOW + 3600 * 1000 })]) expect(parseReturn(raw, NOW), String(raw)).toBeNull();
  });
  it("معرّف مسودة غير رقمي يُهمل ولا يُفسد الباقي", () => { expect(parseReturn(JSON.stringify({ ...ok, draftId: "9" }), NOW)?.draftId).toBeNull(); });
  it("الشريط يختفي في صفحة المنشأ ويظهر في غيرها", () => {
    const i = parseReturn(JSON.stringify(ok), NOW); expect(shouldShowReturn(i, "accounting")).toBe(true); expect(shouldShowReturn(i, "sales-invoice")).toBe(false); expect(shouldShowReturn(null, "accounting")).toBe(false);
  });
  it("معرّف المسودة المراد استئنافه: عدد صحيح موجب فقط", () => {
    expect(parseResume("12")).toBe(12); for (const bad of [null, "", "0", "-3", "1.5", "abc"]) expect(parseResume(bad), String(bad)).toBeNull();
  });
});
