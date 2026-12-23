import { describe, expect, it } from "vitest";
import { availableTabs } from "./insightsLogic";

describe("insightsLogic", () => {
  it("حركة الصنف بالصلاحية والتكلفة بعرض الهامش فقط", () => {
    expect(availableTabs({ movement: true, cost: true })).toEqual(["movement", "prices", "branches", "alternatives", "cost"]);
    expect(availableTabs({ movement: false, cost: false })).toEqual(["prices", "branches", "alternatives"]);
    expect(availableTabs({ movement: true, cost: false })).not.toContain("cost");
  });
});
