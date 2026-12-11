import { describe, expect, it, vi } from 'vitest';
import { clearLocalSession, resetAppCache, SLOW_LOAD_MS } from './resetApp';

describe('resetAppCache', () => {
  it('يلغي كل الـ service workers ويمسح كل الكاشات ثم يعيد التحميل', async () => {
    const un = vi.fn(async () => true); const reload = vi.fn(); const del = vi.fn(async () => true);
    const r = await resetAppCache({
      serviceWorker: { getRegistrations: async () => [{ unregister: un }, { unregister: un }] },
      caches: { keys: async () => ['workbox-precache-v2', 'x'], delete: del },
      reload,
    });
    expect(r).toEqual({ unregistered: 2, cachesDeleted: 2 });
    expect(del).toHaveBeenCalledWith('workbox-precache-v2'); expect(reload).toHaveBeenCalledTimes(1);
  });
  it('يعيد التحميل حتى لو الواجهات غير مدعومة أو فشل بعضها', async () => {
    const reload = vi.fn();
    expect(await resetAppCache({ reload })).toEqual({ unregistered: 0, cachesDeleted: 0 });
    const bad = vi.fn(async () => { throw new Error('x'); });
    const r = await resetAppCache({ serviceWorker: { getRegistrations: async () => [{ unregister: bad }] }, caches: { keys: async () => { throw new Error('y'); }, delete: bad }, reload });
    expect(r).toEqual({ unregistered: 0, cachesDeleted: 0 }); expect(reload).toHaveBeenCalledTimes(2);
  });
  it('المهلة 10 ثوانٍ', () => { expect(SLOW_LOAD_MS).toBe(10000); });
});

describe('clearLocalSession', () => {
  it('يمسح مفاتيح الدخول ونسخة الصلاحيات فقط ويترك الباقي', () => {
    const data: Record<string, string> = { 'sb-abc-auth-token': '1', 'custom-key': '2', mihwar_auth_cache_v1: '3', mihwar_active_branch: '4', draft_invoice: '5' };
    const store = { get length() { return Object.keys(data).length; }, key: (i: number) => Object.keys(data)[i] ?? null, removeItem: (k: string) => { delete data[k]; } };
    const gone = clearLocalSession(store, 'custom-key');
    expect(gone.sort()).toEqual(['custom-key', 'mihwar_auth_cache_v1', 'sb-abc-auth-token']);
    expect(Object.keys(data).sort()).toEqual(['draft_invoice', 'mihwar_active_branch']);
  });
});
