import { describe, expect, it } from "vitest";
import { checkLogoFile, fitSize, isDataImage, logoDataOk } from "./logoUpload";
import { validateBasic, toForm, type Shop } from "./branchLogic";

describe("logo upload helpers", () => {
  it("fitSize shrinks keeping ratio and never enlarges", () => {
    expect(fitSize(960, 480)).toEqual({ w: 480, h: 240 });
    expect(fitSize(100, 50)).toEqual({ w: 100, h: 50 });
    expect(fitSize(0, 10)).toEqual({ w: 0, h: 0 });
  });
  it("accepts only image data URLs under the cap", () => {
    expect(isDataImage("data:image/png;base64,AAAA")).toBe(true);
    expect(isDataImage("data:text/html;base64,AAAA")).toBe(false);
    expect(isDataImage("data:image/svg+xml;base64,AAAA")).toBe(false);
    expect(logoDataOk("data:image/png;base64," + "A".repeat(500_000))).toBe(false);
  });
  it("rejects bad types and oversize files", () => {
    expect(checkLogoFile({ type: "image/gif", size: 10 }).ok).toBe(false);
    expect(checkLogoFile({ type: "image/png", size: 6 * 1024 * 1024 }).ok).toBe(false);
    expect(checkLogoFile({ type: "image/png", size: 1000 }).ok).toBe(true);
  });
  it("validateBasic allows a data-URL logo but still rejects junk", () => {
    const base = toForm({ id: 1, shop_name: "x" } as unknown as Shop);
    expect(validateBasic({ ...base, shop_name: "x", logo_url: "data:image/png;base64,AAAA" }).logo_url).toBeUndefined();
    expect(validateBasic({ ...base, shop_name: "x", logo_url: "javascript:alert(1)" }).logo_url).toBe("url");
    expect(validateBasic({ ...base, shop_name: "x", logo_url: "https://a.com/l.png" }).logo_url).toBeUndefined();
  });
});
