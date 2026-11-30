// =============================================================
// src/lib/offline/storage.ts
// مخزن مفتاح/قيمة محلي للعمل بلا إنترنت. الواجهة مجرّدة (KV) ليسهل اختبار
// المنطق بمخزن ذاكرة، والتنفيذ الفعلي على IndexedDB بلا أي مكتبة خارجية.
// =============================================================

export interface KV {
  get<T>(store: string, key: string): Promise<T | undefined>;
  set<T>(store: string, key: string, value: T): Promise<void>;
  del(store: string, key: string): Promise<void>;
  all<T>(store: string): Promise<T[]>;
}

export const STORES = ["queue", "cache"] as const;

/** مخزن ذاكرة — للاختبارات ولحالة عدم توفر IndexedDB (وضع خاص). */
export function memoryKV(): KV {
  const m = new Map<string, Map<string, unknown>>();
  const s = (n: string) => { let x = m.get(n); if (!x) { x = new Map(); m.set(n, x); } return x; };
  return {
    async get<T>(st: string, k: string) { return s(st).get(k) as T | undefined; },
    async set<T>(st: string, k: string, v: T) { s(st).set(k, v); },
    async del(st: string, k: string) { s(st).delete(k); },
    async all<T>(st: string) { return [...s(st).values()] as T[]; },
  };
}

const DB_NAME = "mihwar-offline";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const n of STORES) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const rq = fn(tx.objectStore(store));
    rq.onsuccess = () => resolve(rq.result as T);
    rq.onerror = () => reject(rq.error);
  });
}

export function indexedDbKV(): KV {
  let dbp: Promise<IDBDatabase> | null = null;
  const db = () => (dbp ??= openDb());
  return {
    async get<T>(st: string, k: string) { return run<T | undefined>(await db(), st, "readonly", (s) => s.get(k)); },
    async set<T>(st: string, k: string, v: T) { await run(await db(), st, "readwrite", (s) => s.put(v, k)); },
    async del(st: string, k: string) { await run(await db(), st, "readwrite", (s) => s.delete(k)); },
    async all<T>(st: string) { return run<T[]>(await db(), st, "readonly", (s) => s.getAll()); },
  };
}

let current: KV | null = null;
/** المخزن الافتراضي: IndexedDB إن توفّر وإلا الذاكرة. */
export function defaultKV(): KV {
  if (!current) current = typeof indexedDB !== "undefined" ? indexedDbKV() : memoryKV();
  return current;
}
/** للاختبارات فقط. */
export function setDefaultKV(kv: KV | null) { current = kv; }
