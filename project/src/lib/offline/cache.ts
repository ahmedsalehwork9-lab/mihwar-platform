// =============================================================
// src/lib/offline/cache.ts
// نسخة محلية من بيانات القراءة (الأصناف/الأسعار) لتعمل الشاشات عند انقطاع الإنترنت.
// الشبكة أولًا؛ عند فشلها نعرض آخر نسخة محفوظة مع وقت حفظها.
// =============================================================
import { defaultKV, type KV } from "./storage";

export type CacheEntry<T> = { data: T; savedAt: number };

export async function saveCache<T>(key: string, data: T, kv: KV = defaultKV(), now = Date.now()): Promise<void> {
  try { await kv.set<CacheEntry<T>>("cache", key, { data, savedAt: now }); } catch { /* التخزين المحلي اختياري */ }
}

export async function loadCache<T>(key: string, kv: KV = defaultKV()): Promise<CacheEntry<T> | null> {
  try { return (await kv.get<CacheEntry<T>>("cache", key)) ?? null; } catch { return null; }
}

/** مفتاح ثابت لنطاق بيانات: تفصل النسخ بين الفروع والمخازن. */
export function cacheKey(...parts: (string | number | null | undefined)[]): string {
  return parts.map((p) => (p == null ? "_" : String(p))).join(":");
}
