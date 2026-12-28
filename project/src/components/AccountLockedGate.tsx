// =============================================================
// AccountLockedGate.tsx — شاشة تحجب التطبيق كله عن حساب أُوقف (انتهاء التجربة/إيقاف).
// لا تظهر لأدمن المنصة. الخروج متاح. ثنائية اللغة + RTL.
// =============================================================
import { Lock, MessageCircle } from "lucide-react";
import { useLang } from "../context/LanguageContext";
import { useAuth } from "../context/AuthContext";
import { SUPPORT_WHATSAPP_DISPLAY, supportWaLink, type LockReason } from "../pages/lib/accountLock";

export default function AccountLockedGate({ reason, endsAt }: { reason: LockReason; endsAt?: string | null }): JSX.Element {
  const { t, isRTL } = useLang();
  const ar = isRTL;
  const { signOut } = useAuth();
  const msg = reason === "trial_expired"
    ? t(`Your trial period ended${endsAt ? ` on ${String(endsAt).slice(0, 10)}` : ""}. The account is stopped and no work can be done on it until the platform administrator reactivates it.`,
        `انتهت فترتك التجريبية${endsAt ? ` بتاريخ ${String(endsAt).slice(0, 10)}` : ""}. تم إيقاف الحساب ولا يمكن العمل عليه حتى يعيد مدير المنصة تفعيله.`)
    : t("This account is suspended by the platform administrator. No work can be done on it until it is reactivated.",
        "هذا الحساب موقوف من مدير المنصة، ولا يمكن العمل عليه حتى تتم إعادة تفعيله.");
  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="min-h-screen flex items-center justify-center p-6 bg-slate-950" data-testid="account-locked-gate" role="alert">
      <div className="max-w-md w-full rounded-2xl border border-red-500/40 bg-slate-900 p-8 text-center space-y-4">
        <Lock className="mx-auto text-red-400" size={36} />
        <h1 className="text-xl font-black text-white">{t("Account stopped", "الحساب موقوف")}</h1>
        <p className="text-sm text-slate-300 leading-relaxed">{msg}</p>
        <p className="text-sm font-bold text-slate-200">{t("Contact support to renew or reactivate your account.", "تواصل مع الدعم لتجديد حسابك أو إعادة تفعيله.")}</p>
        <a href={supportWaLink(reason, ar)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black" data-testid="account-locked-whatsapp">
          <MessageCircle size={18} /> {t("WhatsApp support", "الدعم عبر واتساب")} <span dir="ltr" className="font-mono">{SUPPORT_WHATSAPP_DISPLAY}</span>
        </a>
        <button type="button" onClick={() => { void signOut(); }} className="h-10 px-5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-sm font-bold" data-testid="account-locked-signout">{t("Sign out", "تسجيل الخروج")}</button>
      </div>
    </div>
  );
}
