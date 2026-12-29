import { registerSW } from 'virtual:pwa-register';
import { startVersionCheck } from './versionCheck';
import { attachInstallListeners, setNeedRefresh, setRegistration, setUpdateHandler } from './pwaStore';

const CHECK_EVERY_MS = 60 * 60 * 1000; // فحص تحديث كل ساعة

// يُستدعى مرة واحدة من main.tsx. لا يعمل في وضع التطوير (devOptions.enabled=false).
export function registerPwa(): void {
  attachInstallListeners();
  startVersionCheck(); // فحص احتياطي لـ /version.json
  // تسجيل الـ Service Worker يبدأ تحميل كل ملفات التطبيق مسبقًا (precache)؛ نؤجله لما بعد اكتمال الصفحة
  // وخمول المتصفح حتى لا ينافس تحميلها الأول على الشبكات البطيئة.
  const start = () => {
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(doRegister, { timeout: 5000 }); else window.setTimeout(doRegister, 2000);
  };
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start, { once: true });
}

function doRegister(): void {
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      setNeedRefresh(true);
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      setRegistration(registration);
      const check = () => { registration.update().catch(() => { /* أوفلاين: تجاهل */ }); };
      window.setInterval(check, CHECK_EVERY_MS);
      // لما المستخدم يرجع للتبويب/التطبيق بعد فترة، نفحص فورًا حتى لا يعلق على نسخة قديمة
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
    onRegisterError(err) {
      console.error('[PWA] service worker registration failed', err);
    },
  });
  setUpdateHandler(update);
}
