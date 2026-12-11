import { afterEach, describe, expect, it, vi } from "vitest";
import { raceTimeout, TIMED_OUT } from "./authTimeout";

afterEach(() => { vi.useRealTimers(); });
describe("raceTimeout", () => {
  it("يعيد القيمة لو وصلت قبل المهلة", async () => { expect(await raceTimeout(Promise.resolve(5), 1000)).toBe(5); });
  it("يعيد TIMED_OUT لو تعلّق الطلب", async () => {
    vi.useFakeTimers();
    const r = raceTimeout(new Promise<number>(() => { /* لا ينتهي */ }), 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await r).toBe(TIMED_OUT);
  });
  it("يمرّر الخطأ كما هو", async () => { await expect(raceTimeout(Promise.reject(new Error("x")), 1000)).rejects.toThrow("x"); });
});
