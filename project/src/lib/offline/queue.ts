// =============================================================
// src/lib/offline/queue.ts
// طابور العمليات المعلّقة (بيع/سند…) أثناء انقطاع الإنترنت ثم رفعها بالترتيب.
// القواعد:
//  • كل عملية لها مفتاح تكرار (idempotency key) ثابت فلا تُرفع مرتين.
//  • الرفع بالترتيب (الأقدم أولًا) ويتوقف عند أول خطأ شبكة ليُستأنف لاحقًا.
//  • خطأ نهائي من الخادم (رفض) لا يوقف بقية الطابور — تُعلَّم العملية "failed"
//    وتبقى ظاهرة للمراجعة ولا تُحذف بصمت.
//  • لا شيء يُحذف إلا بعد نجاح الرفع.
// =============================================================
import { defaultKV, type KV } from "./storage";

export type OpStatus = "pending" | "failed";

export type QueuedOp<P = unknown> = {
  id: string;            // مفتاح التكرار (يُرسل للخادم أيضًا)
  type: string;          // نوع العملية: "sales_invoice" | "voucher" …
  payload: P;
  label: string;         // وصف للعرض: «فاتورة OFF-0003 — 150.00»
  createdAt: number;
  attempts: number;
  status: OpStatus;
  error?: string;
  /** ملاحظات تُعرض في قائمة المراجعة بعد المزامنة (مثل رصيد سالب) */
  warnings?: string[];
};

export type HandlerResult =
  | { ok: true; warnings?: string[] }
  | { ok: false; error: string; retry: boolean }; // retry=true: مشكلة اتصال، أوقف وأعد لاحقًا

export type Handler<P = unknown> = (op: QueuedOp<P>) => Promise<HandlerResult>;

const handlers = new Map<string, Handler>();
export function registerOfflineHandler<P>(type: string, h: Handler<P>) { handlers.set(type, h as Handler); }
export function clearHandlers() { handlers.clear(); }

const listeners = new Set<() => void>();
export function onQueueChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
function notify() { listeners.forEach((f) => { try { f(); } catch { /* ignore */ } }); }

export function newOpId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueue<P>(type: string, payload: P, label: string, opts: { id?: string; kv?: KV; now?: number } = {}): Promise<QueuedOp<P>> {
  const kv = opts.kv ?? defaultKV();
  const id = opts.id ?? newOpId();
  const existing = await kv.get<QueuedOp<P>>("queue", id);
  if (existing) return existing; // نفس المفتاح = نفس العملية (لا تكرار)
  const op: QueuedOp<P> = { id, type, payload, label, createdAt: opts.now ?? Date.now(), attempts: 0, status: "pending" };
  await kv.set("queue", id, op);
  notify();
  return op;
}

export async function listOps(kv: KV = defaultKV()): Promise<QueuedOp[]> {
  const all = await kv.all<QueuedOp>("queue");
  return all.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export async function removeOp(id: string, kv: KV = defaultKV()) { await kv.del("queue", id); notify(); }

/** إعادة عملية فاشلة إلى الانتظار بعد أن يصلح المستخدم السبب. */
export async function retryOp(id: string, kv: KV = defaultKV()) {
  const op = await kv.get<QueuedOp>("queue", id);
  if (!op) return;
  await kv.set("queue", id, { ...op, status: "pending", error: undefined });
  notify();
}

export type SyncSummary = { sent: number; failed: number; remaining: number; stoppedOffline: boolean; warnings: { id: string; label: string; warnings: string[] }[] };

let running = false;

/** يرفع العمليات المعلّقة بالترتيب. آمن للاستدعاء المتكرر (لا يعمل بالتوازي). */
export async function syncQueue(kv: KV = defaultKV()): Promise<SyncSummary> {
  const out: SyncSummary = { sent: 0, failed: 0, remaining: 0, stoppedOffline: false, warnings: [] };
  if (running) { out.remaining = (await listOps(kv)).filter((o) => o.status === "pending").length; return out; }
  running = true;
  try {
    const ops = (await listOps(kv)).filter((o) => o.status === "pending");
    for (const op of ops) {
      const h = handlers.get(op.type);
      if (!h) { continue; } // نوع غير مسجَّل بعد: يبقى منتظرًا
      let r: HandlerResult;
      try { r = await h(op); }
      catch (e) { r = { ok: false, error: e instanceof Error ? e.message : String(e), retry: true }; }
      if (r.ok) {
        await kv.del("queue", op.id);
        out.sent++;
        if (r.warnings?.length) out.warnings.push({ id: op.id, label: op.label, warnings: r.warnings });
      } else if (r.retry) {
        await kv.set("queue", op.id, { ...op, attempts: op.attempts + 1, error: r.error });
        out.stoppedOffline = true;
        break;
      } else {
        await kv.set("queue", op.id, { ...op, attempts: op.attempts + 1, status: "failed" as OpStatus, error: r.error });
        out.failed++;
      }
    }
    out.remaining = (await listOps(kv)).filter((o) => o.status === "pending").length;
    return out;
  } finally {
    running = false;
    notify();
  }
}

/** خطأ شبكة؟ (لتمييزه عن رفض الخادم) */
export function isNetworkError(e: unknown): boolean {
  const m = (e instanceof Error ? e.message : typeof e === "string" ? e : (e as { message?: string })?.message ?? "").toLowerCase();
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_network|timeout/.test(m);
}
