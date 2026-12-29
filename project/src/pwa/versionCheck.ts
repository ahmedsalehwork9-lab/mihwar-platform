// فحص احتياطي للإصدار: يقارن معرّف البناء الشغّال بـ /version.json على الخادم. يغطي حالة عدم اكتشاف الـservice worker للتحديث
// (جهاز يظل على واجهة قديمة). عند الاختلاف يُظهر شريط «يوجد تحديث» الموجود أصلًا؛ لا يُحدّث تلقائيًا فلا يضيّع شغلًا غير محفوظ.
import { setNeedRefresh } from './pwaStore';

export const VERSION_EVERY_MS = 30 * 60 * 1000;

/** هل نعرض الشريط؟ فقط إن اختلف معرّف الخادم عن الشغّال ولم نعرضه لهذا المعرّف من قبل في هذه الجلسة. */
export function shouldPrompt(running: string, remote: string | null | undefined, lastPrompted: string | null): boolean {
  if (!remote || typeof remote !== 'string') return false;
  return remote !== running && remote !== lastPrompted;
}

/** نص ختم الإصدار بتوقيت جهاز المستخدم: 202612291619-ab12cd3 (UTC) → «29/12 19:19 · ab12cd3» في الرياض. */
export function buildLabel(id: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(?:-([0-9a-f]+))?$/i.exec(id);
  if (!m) return id;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!)); const p2 = (n: number): string => String(n).padStart(2, '0');
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}${m[6] ? ` · ${m[6]}` : ''}`;
}

let last: string | null = null;
async function check(): Promise<void> {
  if (!navigator.onLine) return;
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const j = (await r.json()) as { id?: string };
    if (shouldPrompt(__BUILD_ID__, j.id, last)) { last = j.id ?? null; setNeedRefresh(true); }
  } catch { /* أوفلاين أو ملف غير موجود: تجاهل */ }
}

export function startVersionCheck(): void {
  if (import.meta.env.DEV || typeof window === 'undefined') return;
  window.setTimeout(() => { void check(); }, 20_000);
  window.setInterval(() => { void check(); }, VERSION_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
}
