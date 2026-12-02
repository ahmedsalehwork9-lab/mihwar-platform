// حالة PWA المشتركة: التحديث المتاح + حدث التثبيت.
// بنخزّنها على مستوى الـ module لأن beforeinstallprompt بيتطلق مبكرًا قبل ما React يترسم.
import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PwaState {
  needRefresh: boolean;
  canInstall: boolean;
}

let state: PwaState = { needRefresh: false, canInstall: false };
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function setNeedRefresh(v: boolean) { set({ needRefresh: v }); }
export function setUpdateHandler(fn: (reloadPage?: boolean) => Promise<void>) { updateSW = fn; }

let swReg: ServiceWorkerRegistration | null = null;
export function setRegistration(r: ServiceWorkerRegistration | null) { swReg = r; }

const wait = (ms: number) => new Promise<void>((res) => window.setTimeout(res, ms));

// يطبّق التحديث ويعيد true لو بدأت إعادة التحميل. لا يترك الزر معلّقًا: له مهلة وحل بديل.
export async function applyUpdate(): Promise<boolean> {
  if (!('serviceWorker' in navigator)) { window.location.reload(); return true; }
  const reloaded = new Promise<boolean>((res) => {
    navigator.serviceWorker.addEventListener('controllerchange', () => { window.location.reload(); res(true); }, { once: true });
  });
  try { if (updateSW) void updateSW(true); } catch { /* نكمل بالطريقة المباشرة */ }
  try { swReg?.waiting?.postMessage({ type: 'SKIP_WAITING' }); } catch { /* ignore */ }
  if (await Promise.race([reloaded, wait(4000).then(() => false)])) return true;
  // لم يتفعّل (نافذة/تبويب آخر يمسك النسخة القديمة): أزل الـ service worker والكاشات ثم أعد التحميل.
  // لا يمسّ هذا بيانات IndexedDB ولا الطابور الأوفلاين.
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    if ('caches' in window) { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); }
  } catch { /* ignore */ }
  window.location.reload();
  return true;
}

export async function promptInstall(): Promise<void> {
  if (!deferredPrompt) return;
  const ev = deferredPrompt;
  deferredPrompt = null;
  set({ canInstall: false });
  try {
    await ev.prompt();
    await ev.userChoice;
  } catch {
    /* المستخدم أغلق النافذة — لا شيء */
  }
}

let installListenersAttached = false;
export function attachInstallListeners(): void {
  if (installListenersAttached || typeof window === 'undefined') return;
  installListenersAttached = true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    set({ canInstall: false });
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
const getSnapshot = () => state;

export function usePwaState(): PwaState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
