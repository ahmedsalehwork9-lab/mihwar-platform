import { describe, expect, it } from "vitest";
import { buildCenterMap } from "./centerMap";

const P = [{ id: 1, name: "مركز الصيانة", parent_id: null }, { id: 2, name: "أحمد", parent_id: 1 }, { id: 3, name: "خالد", parent_id: null }];
describe("buildCenterMap", () => {
  const f = buildCenterMap(P, "ar");
  it("sub-customer → its center", () => { expect(f(2)).toBe("مركز الصيانة"); });
  it("center itself → its own name", () => { expect(f(1)).toBe("مركز الصيانة"); });
  it("plain customer / unknown / null → no center", () => { expect(f(3)).toBe("بدون مركز"); expect(f(99)).toBe("بدون مركز"); expect(f(null)).toBe("بدون مركز"); expect(buildCenterMap(P, "en")(3)).toBe("No center"); });
});
