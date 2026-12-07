import { describe, it, expect } from "vitest";
import { inDateRange, matchesBranch, matchesDateBranch } from "./orderDateBranch";

const o = (created_at: string, from_shop_id = 1, to_shop_id = 2) => ({ created_at, from_shop_id, to_shop_id });

describe("orderDateBranch", () => {
  it("no bounds keeps everything", () => {
    expect(inDateRange("2026-01-05T10:00:00", "", "")).toBe(true);
  });
  it("bounds are inclusive of whole days", () => {
    expect(inDateRange("2026-12-05T23:30:00", "2026-12-01", "2026-12-05")).toBe(true);
    expect(inDateRange("2026-12-01T00:00:00", "2026-12-01", "2026-12-05")).toBe(true);
    expect(inDateRange("2026-12-06T00:00:00", "2026-12-01", "2026-12-05")).toBe(false);
    expect(inDateRange("2026-11-30T23:59:59", "2026-12-01", "2026-12-05")).toBe(false);
  });
  it("open ended ranges", () => {
    expect(inDateRange("2026-12-10T00:00:00", "2026-12-01", "")).toBe(true);
    expect(inDateRange("2026-11-10T00:00:00", "2026-12-01", "")).toBe(false);
    expect(inDateRange("2026-11-10T00:00:00", "", "2026-12-01")).toBe(true);
  });
  it("invalid date is excluded when a range is set", () => {
    expect(inDateRange("garbage", "2026-12-01", "")).toBe(false);
  });
  it("branch matches requester or supplier", () => {
    expect(matchesBranch(o("2026-12-01T00:00:00"), "all")).toBe(true);
    expect(matchesBranch(o("2026-12-01T00:00:00"), "1")).toBe(true);
    expect(matchesBranch(o("2026-12-01T00:00:00"), "2")).toBe(true);
    expect(matchesBranch(o("2026-12-01T00:00:00"), "3")).toBe(false);
  });
  it("combined", () => {
    expect(matchesDateBranch(o("2026-12-03T10:00:00"), "2026-12-01", "2026-12-05", "2")).toBe(true);
    expect(matchesDateBranch(o("2026-12-03T10:00:00"), "2026-12-04", "", "2")).toBe(false);
  });
});
