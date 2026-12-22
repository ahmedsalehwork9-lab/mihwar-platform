import { describe, expect, it } from "vitest";
import { alternateCounts, alternatesOf, coreNumber, groupByCode, normCodeKey, orderPair, suggestFromCore, type AltItem, type AltLink } from "./altLogic";

const it0 = (id: number, code: string, qty = 0, branchId = 72, name = "n" + id): AltItem => ({ id, branchId, code, name, qty });
describe("normalisation", () => {
  it("matches the server gl__alt_norm", () => { expect(normCodeKey("  TW-894390777-0 ")).toBe("tw-894390777-0"); expect(normCodeKey("A   B")).toBe("a b"); expect(normCodeKey(null)).toBe(""); });
  it("orderPair is symmetric", () => { expect(orderPair("B", "a")).toEqual(["a", "b"]); expect(orderPair("a", "B")).toEqual(["a", "b"]); });
});
describe("coreNumber", () => {
  it.each([["T-894390777-0", "894390777"], ["IS187610276", "187610276"], ["IJ 897201669", "897201669"], ["IT897106758-0", "897106758"], ["CH 898098481", "898098481"]])("%s → %s", (c, n) => expect(coreNumber(c)).toBe(n));
  it.each(["10-7600-04", "4JA1-25", "HY86590-28000", "", "123456789012", "ABC"])("%s → null", (c) => expect(coreNumber(c)).toBeNull());
});
describe("groupByCode", () => {
  it("sums quantities across branches by normalised code", () => {
    const g = groupByCode([it0(1, "T-1", 2, 72), it0(2, "t-1 ", 3, 73), it0(3, "X", 0), it0(4, "  ", 5)]);
    expect([...g.keys()].sort()).toEqual(["t-1", "x"]); expect(g.get("t-1")?.total).toBe(5); expect(g.get("t-1")?.byBranch.get(73)).toBe(3);
  });
});
describe("alternatesOf / counts", () => {
  const links: AltLink[] = [{ id: 1, a: "a", b: "b", note: "x" }, { id: 2, a: "b", b: "c", note: "" }];
  it("is symmetric", () => { expect(alternatesOf("A", links)).toEqual([{ key: "b", linkId: 1, note: "x" }]); expect(alternatesOf("b", links).map((x) => x.key)).toEqual(["a", "c"]); expect(alternatesOf("z", links)).toEqual([]); });
  it("counts per code", () => { const c = alternateCounts(links); expect(c.get("b")).toBe(2); expect(c.get("a")).toBe(1); });
});
describe("suggestFromCore", () => {
  const groups = groupByCode([it0(1, "T-894390777-0", 0), it0(2, "TW-894390777-0", 4), it0(3, "IS-894390777-0", 1), it0(4, "IS-111111111-0", 9), it0(5, "X-1", 1)]);
  it("same core, excluding itself and confirmed, ordered by stock", () => {
    expect(suggestFromCore("T-894390777-0", groups, []).map((s) => s.key)).toEqual(["tw-894390777-0", "is-894390777-0"]);
    expect(suggestFromCore("T-894390777-0", groups, [{ id: 1, a: "t-894390777-0", b: "tw-894390777-0", note: "" }]).map((s) => s.key)).toEqual(["is-894390777-0"]);
  });
  it("no core, no suggestions", () => expect(suggestFromCore("X-1", groups, [])).toEqual([]));
});
