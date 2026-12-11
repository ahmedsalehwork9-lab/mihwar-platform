// مهلة لطلبات بدء الجلسة: لو تعلّق الاتصال لا تبقى الشاشة على شاشة البداية للأبد.
export const AUTH_INIT_TIMEOUT_MS = 12000;
export const TIMED_OUT = Symbol("timed-out");
export function raceTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => resolve(TIMED_OUT), ms);
    Promise.resolve(p).then((v) => { clearTimeout(id); resolve(v); }, (e) => { clearTimeout(id); reject(e); });
  });
}
