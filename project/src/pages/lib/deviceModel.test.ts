import { describe, expect, it } from "vitest";
import {
  DEVICE_COOKIE, DEVICE_LS_KEY, deviceMessage, filterCompanies, isForbidden, isRpcMissing, isUuid, parseCheckin, parseUserAgent,
  resolveDeviceId, toCsv, type CompanyRow, type DeviceEnv,
} from "./deviceModel";

const mkEnv = (ls: Record<string, string> = {}, ck: Record<string, string> = {}): DeviceEnv & { ls: Record<string, string>; ck: Record<string, string>; made: number } => {
  const e = { ls, ck, made: 0,
    getLS: (k: string) => ls[k] ?? null, setLS: (k: string, v: string) => { ls[k] = v; },
    getCookie: (k: string) => ck[k] ?? null, setCookie: (k: string, v: string) => { ck[k] = v; },
    uuid: () => { e.made++; return `00000000-0000-4000-8000-${String(e.made).padStart(12, "0")}`; } };
  return e;
};

describe("device id", () => {
  it("generates once and stores in localStorage + cookie", () => {
    const env = mkEnv(); const a = resolveDeviceId(env); const b = resolveDeviceId(env);
    expect(isUuid(a)).toBe(true); expect(a).toBe(b); expect(env.made).toBe(1);
    expect(env.ls[DEVICE_LS_KEY]).toBe(a); expect(env.ck[DEVICE_COOKIE]).toBe(a);
  });
  it("restores from cookie when localStorage was cleared", () => {
    const id = "11111111-1111-4111-8111-111111111111"; const env = mkEnv({}, { [DEVICE_COOKIE]: id });
    expect(resolveDeviceId(env)).toBe(id); expect(env.ls[DEVICE_LS_KEY]).toBe(id); expect(env.made).toBe(0);
  });
  it("ignores garbage values and replaces them", () => {
    const env = mkEnv({ [DEVICE_LS_KEY]: "not-a-uuid" }, { [DEVICE_COOKIE]: "<script>" });
    const id = resolveDeviceId(env); expect(isUuid(id)).toBe(true); expect(env.ls[DEVICE_LS_KEY]).toBe(id);
  });
  it("survives blocked storage (throws) without crashing", () => {
    const env: DeviceEnv = { getLS: () => { throw new Error("blocked"); }, setLS: () => { throw new Error("blocked"); }, getCookie: () => { throw new Error("x"); }, setCookie: () => { throw new Error("x"); }, uuid: () => "22222222-2222-4222-8222-222222222222" };
    expect(resolveDeviceId(env)).toBe("22222222-2222-4222-8222-222222222222");
  });
});

describe("parseUserAgent", () => {
  it("detects common browsers and systems", () => {
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toEqual({ browser: "Chrome", os: "Windows" });
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0")).toEqual({ browser: "Edge", os: "Windows" });
    expect(parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")).toEqual({ browser: "Safari", os: "iOS" });
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36")).toEqual({ browser: "Chrome", os: "Android" });
    expect(parseUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0")).toEqual({ browser: "Firefox", os: "Linux" });
    expect(parseUserAgent("")).toEqual({ browser: "Unknown", os: "Unknown" });
  });
});

describe("messages & responses", () => {
  it("uses the exact Arabic limit message", () => {
    expect(deviceMessage("limit_reached", "ar")).toMatch(/^وصل حسابك للحد الأقصى من الأجهزة/);
    expect(deviceMessage("limit_reached", "ar")).toMatch(/سجّل الخروج من جهاز آخر/);
    expect(deviceMessage("rate_limited", "ar")).toMatch(/انتظر 10 دقائق/);
    expect(deviceMessage("rate_limited", "en")).toMatch(/Wait 10 minutes/);
    expect(deviceMessage("limit_reached", "en")).toMatch(/maximum number of devices at once/);
    expect(deviceMessage("ok", "ar")).toBe("");
  });
  it("parseCheckin validates the server reply shape", () => {
    expect(parseCheckin({ status: "limit_reached", limit: 2, active: 2 })).toEqual({ status: "limit_reached", limit: 2, active: 2 });
    expect(parseCheckin({ status: "hacked" })).toBeNull(); expect(parseCheckin(null)).toBeNull(); expect(parseCheckin("ok")).toBeNull();
  });
  it("detects a missing RPC (SQL not applied) and forbidden (403)", () => {
    expect(isRpcMissing({ code: "PGRST202" })).toBe(true);
    expect(isRpcMissing({ message: "Could not find the function public.device_checkin" })).toBe(true);
    expect(isRpcMissing({ code: "500", message: "boom" })).toBe(false);
    expect(isForbidden({ code: "42501" })).toBe(true); expect(isForbidden({ status: 403 })).toBe(true); expect(isForbidden({ code: "23505" })).toBe(false);
  });
});

const row = (o: Partial<CompanyRow>): CompanyRow => ({ company_id: 1, company_name: "X", account_type: "paid", max_devices: 3, users_count: 1, active_devices: 1, last_activity: null, users_at_limit: 0, ...o });
describe("owner filters", () => {
  const rows = [row({ company_id: 1, company_name: "شركة النور", account_type: "demo", users_at_limit: 2 }), row({ company_id: 2, company_name: "Alpha Trading" }), row({ company_id: 3, company_name: "مؤسسة الأمل", account_type: "demo" })];
  it("filters by type, at-limit, and Arabic-normalised search", () => {
    expect(filterCompanies(rows, { type: "demo", atLimit: false, q: "" }).map((r) => r.company_id)).toEqual([1, 3]);
    expect(filterCompanies(rows, { type: "all", atLimit: true, q: "" }).map((r) => r.company_id)).toEqual([1]);
    expect(filterCompanies(rows, { type: "all", atLimit: false, q: "الامل" }).map((r) => r.company_id)).toEqual([3]);
    expect(filterCompanies(rows, { type: "all", atLimit: false, q: "alpha" }).map((r) => r.company_id)).toEqual([2]);
  });
});

describe("toCsv", () => {
  it("escapes quotes/commas/newlines, adds BOM, and neutralises formula injection", () => {
    const c = toCsv(["a", "b"], [['he said "hi", ok', "=HYPERLINK(1)"], ["line1\nline2", 5], [null, "-12.5"]]);
    expect(c.startsWith("﻿")).toBe(true);
    expect(c).toContain('"he said ""hi"", ok"'); expect(c).toContain("'=HYPERLINK(1)"); expect(c).toContain('"line1\nline2"');
    expect(c).toContain(",-12.5"); // الأرقام السالبة الحقيقية لا تُعدَّل
  });
});
