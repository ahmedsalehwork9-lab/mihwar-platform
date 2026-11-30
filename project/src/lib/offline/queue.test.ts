import { describe, it, expect, beforeEach } from "vitest";
import { memoryKV, type KV } from "./storage";
import { enqueue, listOps, syncQueue, registerOfflineHandler, clearHandlers, retryOp, isNetworkError } from "./queue";
import { saveCache, loadCache, cacheKey } from "./cache";

let kv: KV;
beforeEach(() => { kv = memoryKV(); clearHandlers(); });

describe("offline queue", () => {
  it("لا يكرّر العملية بنفس المفتاح", async () => {
    await enqueue("t", { a: 1 }, "x", { id: "k1", kv });
    await enqueue("t", { a: 2 }, "x", { id: "k1", kv });
    const l = await listOps(kv);
    expect(l).toHaveLength(1);
    expect((l[0].payload as { a: number }).a).toBe(1);
  });

  it("يرفع بالترتيب الأقدم أولًا ويحذف الناجح فقط", async () => {
    const seen: string[] = [];
    registerOfflineHandler("t", async (op) => { seen.push(op.id); return { ok: true }; });
    await enqueue("t", 1, "b", { id: "b", kv, now: 200 });
    await enqueue("t", 1, "a", { id: "a", kv, now: 100 });
    const r = await syncQueue(kv);
    expect(seen).toEqual(["a", "b"]);
    expect(r.sent).toBe(2);
    expect(await listOps(kv)).toHaveLength(0);
  });

  it("يتوقف عند خطأ شبكة ويُبقي الباقي كما هو", async () => {
    let n = 0;
    registerOfflineHandler("t", async () => (++n === 1 ? { ok: true } : { ok: false, error: "Failed to fetch", retry: true }));
    for (const [i, id] of ["a", "b", "c"].entries()) await enqueue("t", i, id, { id, kv, now: i });
    const r = await syncQueue(kv);
    expect(r.sent).toBe(1);
    expect(r.stoppedOffline).toBe(true);
    const left = await listOps(kv);
    expect(left.map((o) => o.id)).toEqual(["b", "c"]);
    expect(left.every((o) => o.status === "pending")).toBe(true);
    expect(n).toBe(2); // لم يحاول "c"
  });

  it("الرفض النهائي يُعلَّم failed ولا يوقف بقية الطابور ولا يُحذف", async () => {
    registerOfflineHandler("t", async (op) => (op.id === "a" ? { ok: false, error: "rejected", retry: false } : { ok: true }));
    await enqueue("t", 0, "a", { id: "a", kv, now: 1 });
    await enqueue("t", 0, "b", { id: "b", kv, now: 2 });
    const r = await syncQueue(kv);
    expect(r.failed).toBe(1); expect(r.sent).toBe(1);
    const l = await listOps(kv);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ id: "a", status: "failed", error: "rejected", attempts: 1 });
    // إعادة المحاولة تعيدها للانتظار
    await retryOp("a", kv);
    expect((await listOps(kv))[0].status).toBe("pending");
  });

  it("استثناء داخل المعالج يُعامَل كخطأ اتصال (لا يفقد العملية)", async () => {
    registerOfflineHandler("t", async () => { throw new Error("boom"); });
    await enqueue("t", 0, "a", { id: "a", kv });
    const r = await syncQueue(kv);
    expect(r.stoppedOffline).toBe(true);
    expect(await listOps(kv)).toHaveLength(1);
  });

  it("نوع بلا معالج يبقى منتظرًا", async () => {
    await enqueue("unknown", 0, "a", { id: "a", kv });
    const r = await syncQueue(kv);
    expect(r.sent).toBe(0);
    expect(await listOps(kv)).toHaveLength(1);
  });

  it("تجمع تحذيرات المراجعة", async () => {
    registerOfflineHandler("t", async () => ({ ok: true, warnings: ["رصيد سالب"] }));
    await enqueue("t", 0, "فاتورة 1", { id: "a", kv });
    const r = await syncQueue(kv);
    expect(r.warnings).toEqual([{ id: "a", label: "فاتورة 1", warnings: ["رصيد سالب"] }]);
  });

  it("isNetworkError", () => {
    expect(isNetworkError(new Error("TypeError: Failed to fetch"))).toBe(true);
    expect(isNetworkError({ message: "NetworkError when attempting to fetch resource." })).toBe(true);
    expect(isNetworkError({ message: "Insufficient stock" })).toBe(false);
  });
});

describe("offline cache", () => {
  it("يحفظ ويقرأ ويفصل المفاتيح", async () => {
    await saveCache(cacheKey("inventory", 5), [1, 2], kv, 123);
    expect(await loadCache<number[]>(cacheKey("inventory", 5), kv)).toEqual({ data: [1, 2], savedAt: 123 });
    expect(await loadCache(cacheKey("inventory", 6), kv)).toBeNull();
    expect(cacheKey("a", null, 3)).toBe("a:_:3");
  });
});
