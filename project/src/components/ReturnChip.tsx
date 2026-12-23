// =============================================================
// ReturnChip.tsx — شريط «رجوع إلى …» يظهر بعد قفزة من صفحة أخرى (يُنشئه returnTo.setReturn). يزول بالرجوع أو الإغلاق.
// =============================================================
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useLang } from "../context/LanguageContext";
import { clearReturn, getReturn, setResume, shouldShowReturn, type ReturnInfo } from "./returnTo";

type Props = { page: string; accSection?: string | null; onBack: (info: ReturnInfo) => void };

export default function ReturnChip({ page, accSection, onBack }: Props) {
  const { t, isRTL } = useLang();
  const [info, setInfo] = useState<ReturnInfo | null>(() => getReturn());
  useEffect(() => {
    const cur = getReturn();
    if (cur && cur.page === page) { if (cur.draftId) setResume(cur.draftId); clearReturn(); setInfo(null); } else setInfo(cur);
  }, [page, accSection]);
  if (!shouldShowReturn(info, page) || !info) return null;
  const Icon = isRTL ? ArrowRight : ArrowLeft;
  return (
    <div className="mb-3 flex items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2" data-testid="return-chip" role="navigation" aria-label={t("Return", "رجوع")}>
      <button type="button" className="flex flex-1 items-center gap-2 text-start text-sm font-bold text-blue-300 hover:text-blue-200" data-testid="return-chip-go"
        onClick={() => { if (info.draftId) setResume(info.draftId); clearReturn(); setInfo(null); onBack(info); }}>
        <Icon size={16} aria-hidden="true" /><span>{t(info.labelEn, info.labelAr)}</span>
        {info.draftId ? <span className="text-[11px] font-normal text-slate-400">{t("(your draft will reopen)", "(تُفتح مسودتك كما تركتها)")}</span> : null}
      </button>
      <button type="button" className="rounded-lg p-1 text-slate-400 hover:text-white" aria-label={t("Dismiss", "إخفاء")} data-testid="return-chip-close" onClick={() => { clearReturn(); setInfo(null); }}><X size={14} /></button>
    </div>
  );
}
