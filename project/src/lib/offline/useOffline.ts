// =============================================================
// src/lib/offline/useOffline.ts
// حالة الاتصال + عدد العمليات المعلّقة + رفع تلقائي عند عودة الإنترنت.
// =============================================================
import { useCallback, useEffect, useState } from "react";
import { listOps, onQueueChange, syncQueue, type QueuedOp, type SyncSummary } from "./queue";

export function useOnline(): boolean {
  const [on, setOn] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener("online", up); window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return on;
}

export function useOfflineQueue() {
  const online = useOnline();
  const [ops, setOps] = useState<QueuedOp[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [last, setLast] = useState<SyncSummary | null>(null);

  const refresh = useCallback(async () => { try { setOps(await listOps()); } catch { setOps([]); } }, []);
  const sync = useCallback(async () => {
    setSyncing(true);
    try { setLast(await syncQueue()); } finally { setSyncing(false); void refresh(); }
  }, [refresh]);

  useEffect(() => { void refresh(); return onQueueChange(() => { void refresh(); }); }, [refresh]);
  // رفع تلقائي: عند عودة الاتصال، وكل دقيقة إن بقي شيء معلّقًا
  useEffect(() => { if (online) void sync(); }, [online, sync]);
  useEffect(() => {
    if (!online) return;
    const t = setInterval(() => { if (ops.some((o) => o.status === "pending")) void sync(); }, 60000);
    return () => clearInterval(t);
  }, [online, ops, sync]);

  return { online, ops, pending: ops.filter((o) => o.status === "pending").length, failed: ops.filter((o) => o.status === "failed").length, syncing, last, sync, refresh };
}
