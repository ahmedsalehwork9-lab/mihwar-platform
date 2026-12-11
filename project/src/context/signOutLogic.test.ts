import { describe, expect, it } from "vitest";
import { signOutAndClear } from "./signOutLogic";

const mkStore = (init: Record<string, string>) => {
  const data = { ...init };
  return { data, store: { get length() { return Object.keys(data).length; }, key: (i: number) => Object.keys(data)[i] ?? null, removeItem: (k: string) => { delete data[k]; } } };
};
const base = { "sb-x-auth-token": "{}", mihwar_auth_cache_v1: "{}", mihwar_active_branch: "3", draft: "1" };

describe("signOutAndClear", () => {
  it("فشل الخادم بخطأ شبكة (يعيد error): الجلسة المحلية تُمسح رغم ذلك", async () => {
    const { data, store } = mkStore(base);
    const r = await signOutAndClear({ signOut: async () => ({ error: new Error("network") }), storageKey: "sb-x-auth-token" }, store);
    expect(r.serverOk).toBe(false);
    expect(data["sb-x-auth-token"]).toBeUndefined();
    expect(data["mihwar_auth_cache_v1"]).toBeUndefined();
    expect(data["draft"]).toBe("1"); expect(data["mihwar_active_branch"]).toBe("3");
  });
  it("لو رمى signOut استثناءً: تُمسح الجلسة أيضًا", async () => {
    const { data, store } = mkStore(base);
    const r = await signOutAndClear({ signOut: async () => { throw new Error("boom"); }, storageKey: "sb-x-auth-token" }, store);
    expect(r.serverOk).toBe(false); expect(data["sb-x-auth-token"]).toBeUndefined();
  });
  it("نجاح الخادم: serverOk=true والمسح يتم أيضًا", async () => {
    const { data, store } = mkStore(base);
    const r = await signOutAndClear({ signOut: async () => ({ error: null }), storageKey: "sb-x-auth-token" }, store);
    expect(r.serverOk).toBe(true); expect(data["sb-x-auth-token"]).toBeUndefined();
  });
});
