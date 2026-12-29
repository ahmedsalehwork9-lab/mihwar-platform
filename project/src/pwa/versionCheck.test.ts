import { describe, expect, it, vi } from "vitest";
vi.mock("./pwaStore", () => ({ setNeedRefresh: () => {} }));
import { buildLabel, shouldPrompt } from "./versionCheck";

describe("versionCheck", () => {
  it("يعرض الشريط فقط عند اختلاف المعرّف وأول مرة", () => {
    expect(shouldPrompt("A", "A", null)).toBe(false);
    expect(shouldPrompt("A", "B", null)).toBe(true);
    expect(shouldPrompt("A", "B", "B")).toBe(false);
    expect(shouldPrompt("A", "C", "B")).toBe(true);
    expect(shouldPrompt("A", undefined, null)).toBe(false); expect(shouldPrompt("A", "", null)).toBe(false);
  });
  it("ختم الإصدار", () => {
    expect(buildLabel("202612291925-ab12cd3")).toMatch(/^\d{2}\/\d{2} \d{2}:\d{2} · ab12cd3$/);
    expect(buildLabel("202612291925")).toMatch(/^\d{2}\/\d{2} \d{2}:\d{2}$/); expect(buildLabel("dev")).toBe("dev");
  });
});
