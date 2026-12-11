// إعادة ضبط نسخة التطبيق المخزَّنة في المتصفح (للأجهزة التي تأخرت عن عدة تحديثات).
// تُلغي تسجيل الـ Service Worker وتمسح كاش الملفات (Cache Storage) ثم تُعيد التحميل لجلب النسخة الحالية كاملة.
// لا تلمس localStorage (الجلسة والفرع النشط والمسودات) ولا أي بيانات في الخادم.
export type ResetEnv = {
  serviceWorker?: { getRegistrations: () => Promise<ReadonlyArray<{ unregister: () => Promise<boolean> }>> };
  caches?: { keys: () => Promise<string[]>; delete: (k: string) => Promise<boolean> };
  reload: () => void;
};

export async function resetAppCache(env: ResetEnv): Promise<{ unregistered: number; cachesDeleted: number }> {
  let unregistered = 0; let cachesDeleted = 0;
  try {
    const regs = (await env.serviceWorker?.getRegistrations()) ?? [];
    for (const r of regs) { try { if (await r.unregister()) unregistered++; } catch { /* نكمل */ } }
  } catch { /* غير مدعوم */ }
  try {
    const keys = (await env.caches?.keys()) ?? [];
    for (const k of keys) { try { if (await env.caches!.delete(k)) cachesDeleted++; } catch { /* نكمل */ } }
  } catch { /* غير مدعوم */ }
  env.reload();
  return { unregistered, cachesDeleted };
}

export function browserResetEnv(): ResetEnv {
  return {
    serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
    caches: typeof caches !== 'undefined' ? caches : undefined,
    reload: () => window.location.reload(),
  };
}

// بعد كم ملّي ثانية من شاشة البداية نعرض زر الإنقاذ
export const SLOW_LOAD_MS = 10000;

// مسح الجلسة المحلية فقط (مفاتيح Supabase للدخول ونسخة الصلاحيات المحفوظة) ليُطلب تسجيل دخول جديد.
// لا يمس أي بيانات في الخادم ولا المسودات؛ يحذف مفاتيح الدخول فقط.
export type KeyValueStore = { length: number; key: (i: number) => string | null; removeItem: (k: string) => void };
export function clearLocalSession(store: KeyValueStore, authStorageKey?: string | null): string[] {
  const doomed: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (!k) continue;
    if (k === authStorageKey || k.startsWith('sb-') || k === 'mihwar_auth_cache_v1') doomed.push(k);
  }
  for (const k of doomed) { try { store.removeItem(k); } catch { /* نكمل */ } }
  return doomed;
}
