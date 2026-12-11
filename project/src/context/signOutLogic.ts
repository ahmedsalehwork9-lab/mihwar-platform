import { clearLocalSession, type KeyValueStore } from "../pwa/resetApp";

// تسجيل الخروج الموثوق: supabase.auth.signOut() لا يمسح الجلسة المحلية إذا فشل طلب الخادم بخطأ شبكة/5xx
// (يعيد { error } فقط). لو تجاهلنا ذلك ثم أعدنا تحميل الصفحة تعود الجلسة المحفوظة وندخل الحساب من جديد.
// لذلك: نحاول إلغاء الجلسة في الخادم، ثم نمسح الجلسة المحلية دائمًا مهما كانت النتيجة.
export type AuthLike = {
  signOut: (opts?: { scope?: "global" | "local" | "others" }) => Promise<{ error: unknown | null }>;
  storageKey?: string;
};

export async function signOutAndClear(auth: AuthLike, store: KeyValueStore): Promise<{ serverOk: boolean; cleared: string[] }> {
  let serverOk = false;
  try { const r = await auth.signOut(); serverOk = !r.error; } catch { /* نكمل بالمسح المحلي */ }
  const cleared = clearLocalSession(store, auth.storageKey);
  return { serverOk, cleared };
}
