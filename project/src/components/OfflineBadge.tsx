// =============================================================
// src/components/OfflineBadge.tsx
// شارة الاتصال في الهيدر: «غير متصل» / «N بانتظار الرفع» + لوحة العمليات المعلّقة.
// تظهر فقط عند الحاجة (انقطاع أو عمليات معلّقة). ثنائية اللغة و RTL.
// =============================================================
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WifiOff, UploadCloud, AlertTriangle, RefreshCw, X } from "lucide-react";
import { useLang } from "../context/LanguageContext";
import { useOfflineQueue } from "../lib/offline/useOffline";
import { removeOp, retryOp } from "../lib/offline/queue";
import { registerSalesOfflineHandler } from "../pages/sales/offlineSales";
import { registerVoucherOfflineHandler } from "../pages/accounting/treasury/offlineVoucher";
import { registerPurchaseOfflineHandler } from "../pages/purchases/offlinePurchase";
import { registerReturnOfflineHandlers } from "../pages/purchases/offlineReturns";
import { registerEntityOfflineHandlers } from "../pages/lib/offlineEntities";
import { registerShiftExpenseHandler } from "../pages/accounting/pos/offlineShiftExpense";
import { registerParkedOfflineHandlers } from "../pages/accounting/pos/offlineParked";
import { registerPosOfflineHandler } from "../pages/accounting/pos/offlinePos";
import { registerShiftOfflineHandlers } from "../pages/accounting/pos/offlineShift";

import { confirmAsync } from './ConfirmDialog';
registerSalesOfflineHandler();
registerVoucherOfflineHandler();
registerPurchaseOfflineHandler();
registerReturnOfflineHandlers();
registerEntityOfflineHandlers();
registerShiftExpenseHandler();
registerParkedOfflineHandlers();
registerPosOfflineHandler();
registerShiftOfflineHandlers();

export default function OfflineBadge() {
  const { t, isRTL } = useLang();
  const { online, ops, pending, failed, syncing, last, sync } = useOfflineQueue();
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 64, left: 8 });
  const toggle = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left + r.width / 2 - 160, window.innerWidth - 328)) });
    setOpen((o) => !o);
  };
  if (online && ops.length === 0) return null;

  const tone = !online ? "border-amber-500/40 bg-amber-500/10 text-amber-300" : failed ? "border-red-500/40 bg-red-500/10 text-red-300" : "border-blue-500/40 bg-blue-500/10 text-blue-300";
  const Icon = !online ? WifiOff : failed ? AlertTriangle : UploadCloud;
  const label = !online ? t("Offline", "غير متصل") : failed ? t(`${failed} need review`, `${failed} تحتاج مراجعة`) : t(`${pending} pending upload`, `${pending} بانتظار الرفع`);

  return (
    <div className="relative" dir={isRTL ? "rtl" : "ltr"}>
      <button ref={btnRef} data-testid="offline-badge" onClick={toggle} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold ${tone}`}>
        <Icon size={14} className={syncing ? "animate-pulse" : ""} /> {label}{!online && pending > 0 ? ` · ${pending}` : ""}
      </button>
      {open && createPortal(
        <div dir={isRTL ? "rtl" : "ltr"} data-testid="offline-panel" style={{ position: "fixed", top: pos.top, left: pos.left, width: 320, maxWidth: "94vw", zIndex: 1000 }} className="rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <b className="text-sm">{t("Offline operations", "العمليات غير المرفوعة")}</b>
            <button onClick={() => setOpen(false)} aria-label={t("Close", "إغلاق")} className="text-slate-400 hover:text-white"><X size={15} /></button>
          </div>
          <p className="text-[11px] text-slate-400">{online ? t("Connected — uploads run automatically.", "متصل — يتم الرفع تلقائيًا.") : t("Work is saved on this device and uploads when internet returns.", "العمل محفوظ على هذا الجهاز ويُرفع عند عودة الإنترنت.")}</p>
          {ops.length === 0 && <p className="text-xs text-slate-500">{t("Nothing pending.", "لا شيء معلّق.")}</p>}
          <ul className="space-y-1.5 max-h-64 overflow-y-auto">
            {ops.map((o) => (
              <li key={o.id} className="rounded-xl bg-slate-800/70 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2"><span className="font-bold">{o.label}</span><span className={o.status === "failed" ? "text-red-300" : "text-amber-300"}>{o.status === "failed" ? t("Failed", "فشلت") : t("Pending", "معلّقة")}</span></div>
                {o.error && <div className="text-[11px] text-red-300 mt-1 break-words">{o.error}</div>}
                {o.status === "failed" && (
                  <div className="flex gap-2 mt-1.5">
                    <button onClick={() => void retryOp(o.id)} className="px-2 py-1 rounded-lg bg-blue-600 text-white">{t("Retry", "إعادة")}</button>
                    <button onClick={async () => { if (await confirmAsync(t("Discard this operation permanently?", "حذف هذه العملية نهائيًا؟"))) void removeOp(o.id); }} className="px-2 py-1 rounded-lg bg-slate-700 text-slate-200">{t("Discard", "حذف")}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {last && last.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200 space-y-1">
              <b>{t("Review after sync", "مراجعة بعد المزامنة")}</b>
              {last.warnings.map((w) => <div key={w.id}>{w.label}: {w.warnings.join("، ")}</div>)}
            </div>
          )}
          <button onClick={() => void sync()} disabled={!online || syncing || pending === 0} className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-40">
            <RefreshCw size={13} className={syncing ? "animate-spin" : ""} /> {t("Sync now", "رفع الآن")}
          </button>
        </div>,
        document.body
      )}
    </div>
  );
}
