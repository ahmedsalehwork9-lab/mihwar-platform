// =============================================================
// ReadOnlyGate.tsx — تظهر بدل صفحة إدخال خالصة لحساب «قراءة فقط».
// =============================================================
import { Eye } from "lucide-react";
import { useLang } from "../context/LanguageContext";

export default function ReadOnlyGate({ onHome }: { onHome: () => void }): JSX.Element {
  const { t } = useLang();
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6 text-center space-y-3" role="status" data-testid="readonly-gate">
      <Eye className="mx-auto text-amber-300" size={28} />
      <h2 className="text-lg font-black text-slate-100">{t("This page is for data entry", "هذه الصفحة للإدخال فقط")}</h2>
      <p className="text-sm text-slate-300">{t("Your account is read-only, so you can't create or change records here. You can view them in the reports and accounting pages.", "حسابك بصلاحية «قراءة فقط»، فلا يمكنك إنشاء أو تعديل سجلات هنا. يمكنك عرضها من صفحات التقارير والحسابات.")}</p>
      <button type="button" onClick={onHome} className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold" data-testid="readonly-gate-home">{t("Back to home", "العودة للرئيسية")}</button>
    </div>
  );
}
