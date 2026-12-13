import { describe, expect, it } from "vitest";
import { signOutAndClear, signOutLocalSafely } from "./signOutLogic";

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

describe("signOutLocalSafely (بعد رفض الجهاز)", () => {
  it("يطلب scope=local فقط (لا يلغي جلسات الأجهزة الأخرى) ويمسح محليًا", async () => {
    const { data, store } = mkStore(base); let scope: unknown;
    await signOutLocalSafely({ signOut: async (o) => { scope = o?.scope; return { error: null }; }, storageKey: "sb-x-auth-token" }, store);
    expect(scope).toBe("local"); expect(data["sb-x-auth-token"]).toBeUndefined(); expect(data["draft"]).toBe("1");
  });
  it("خادم معلّق: لا ننتظره أكثر من المهلة والجلسة المحلية تُمسح", async () => {
    const { data, store } = mkStore(base); const t0 = Date.now();
    await signOutLocalSafely({ signOut: () => new Promise(() => { /* لا يردّ أبدًا */ }), storageKey: "sb-x-auth-token" }, store, 60);
    expect(Date.now() - t0).toBeLessThan(1000); expect(data["sb-x-auth-token"]).toBeUndefined();
  });
  it("استثناء من الخادم: يمسح محليًا ولا يرمي", async () => {
    const { data, store } = mkStore(base);
    await expect(signOutLocalSafely({ signOut: async () => { throw new Error("x"); }, storageKey: "sb-x-auth-token" }, store)).resolves.toBeTruthy();
    expect(data["sb-x-auth-token"]).toBeUndefined();
  });
});
