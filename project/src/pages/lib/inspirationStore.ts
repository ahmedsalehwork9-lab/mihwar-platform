// =============================================================
// src/pages/lib/inspirationStore.ts
// مخزن تفضيلات «رسائل الإلهام» لكل مستخدم: قاعدة البيانات (user_inspiration_prefs) + نسخة محلية احتياطية.
// - لا يرمي أخطاء أبدًا: إن لم يوجد الجدول أو انقطع الاتصال تبقى التفضيلات تعمل محليًا والواجهة لا تتأثر.
// - مخزن خارجي صغير (useSyncExternalStore) فيتزامن الشريط ونافذة الإعدادات لحظيًا.
// =============================================================
import { useSyncExternalStore } from "react";
import { supabase } from "./supabase";
import { DEFAULT_PREFS, normalizePrefs, type InspirationPrefs } from "./inspiration";

export type StoreState = { prefs: InspirationPrefs; loaded: boolean; userId: string | null };

const CACHE = (uid: string) => `mihwar-inspiration-prefs:${uid}`;
let state: StoreState = { prefs: DEFAULT_PREFS, loaded: false, userId: null };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const set = (next: StoreState) => { state = next; emit(); };

const readCache = (uid: string): InspirationPrefs | null => {
  try { const raw = localStorage.getItem(CACHE(uid)); return raw ? normalizePrefs(JSON.parse(raw)) : null; } catch { return null; }
};
const writeCache = (uid: string, p: InspirationPrefs): void => { try { localStorage.setItem(CACHE(uid), JSON.stringify(p)); } catch { /* ignore */ } };

/** تحميل التفضيلات: النسخة المحلية فورًا ثم القاعدة (إن وُجد الجدول). */
export async function loadPrefs(userId: string): Promise<void> {
  if (state.userId === userId && state.loaded) return;
  set({ prefs: readCache(userId) ?? DEFAULT_PREFS, loaded: false, userId });
  try {
    const { data, error } = await supabase
      .from("user_inspiration_prefs")
      .select("enabled, kind, frequency, last_shown_id, last_shown_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (!error && data && state.userId === userId) {
      const p = normalizePrefs(data);
      writeCache(userId, p);
      set({ prefs: p, loaded: true, userId });
      return;
    }
  } catch { /* الجدول غير موجود أو لا اتصال: نكمل محليًا */ }
  if (state.userId === userId) set({ ...state, loaded: true });
}

/** حفظ تعديل جزئي: يُطبَّق فورًا محليًا ثم يُرسل للقاعدة بصمت. */
export async function savePrefs(patch: Partial<InspirationPrefs>): Promise<void> {
  const uid = state.userId;
  const next = normalizePrefs({ ...state.prefs, ...patch });
  set({ ...state, prefs: next });
  if (!uid) return;
  writeCache(uid, next);
  try {
    await supabase.from("user_inspiration_prefs").upsert({ user_id: uid, ...next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  } catch { /* best-effort */ }
}

export const getState = (): StoreState => state;
/** للاختبارات فقط. */
export const __resetStore = (): void => { state = { prefs: DEFAULT_PREFS, loaded: false, userId: null }; emit(); };

export function useInspirationState(): StoreState {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, getState, getState);
}
