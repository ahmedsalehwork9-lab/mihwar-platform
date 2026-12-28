import { describe, expect, it } from "vitest";
import { distinctTags, similarTag } from "./tagLogic";

describe("tagLogic", () => {
  it("distinct by normalized form, most used first", () => {
    expect(distinctTags(["مشروع أ", "مشروع ا", " ", null, "مشروع ب", "مشروع ب", "مشروع ب"])).toEqual(["مشروع ب", "مشروع أ"]);
  });
  it("suggests the existing spelling", () => {
    expect(similarTag("مشروع ا", ["مشروع أ"])).toBe("مشروع أ");
    expect(similarTag("Site  A", ["site a"])).toBe("site a");
    expect(similarTag("مشروع أ", ["مشروع أ"])).toBeNull();
    expect(similarTag("جديد", ["مشروع أ"])).toBeNull();
    expect(similarTag("", ["x"])).toBeNull();
  });
});
