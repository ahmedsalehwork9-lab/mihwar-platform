import { useEffect, useState } from "react";
import { useLang } from "../../context/LanguageContext";
import { fetchOtherBranchStock, type BranchQty } from "./otherBranchStock";

/** سطر يبيّن توفر الصنف الحالي في الفروع الأخرى (يُعرض عند نفاد الرصيد أو انخفاضه). */
export default function OtherBranchStockHint({ orgId, branchId, code }: { orgId: number; branchId: number | null; code: string | null }) {
  const { t } = useLang();
  const [state, setState] = useState<{ list: BranchQty[]; total: number } | null>(null);
  useEffect(() => {
    let alive = true; setState(null);
    const h = window.setTimeout(() => { void fetchOtherBranchStock(orgId, branchId, code).then((r) => { if (alive) setState(r); }).catch(() => { if (alive) setState({ list: [], total: 0 }); }); }, 250);
    return () => { alive = false; window.clearTimeout(h); };
  }, [orgId, branchId, code]);
  if (!state) return <span className="text-slate-500 text-xs">{t("Checking other branches…", "جارٍ فحص الفروع الأخرى…")}</span>;
  if (!state.list.length) return <span className="text-slate-400 text-xs" data-testid="ob-none">{t("Not available in other branches", "غير متوفر في الفروع الأخرى")}</span>;
  return (
    <span className="text-xs text-sky-300 flex flex-wrap items-center gap-x-2" data-testid="ob-list">
      <b>{t("Available in other branches:", "متوفر في فروع أخرى:")}</b>
      {state.list.map((b) => <span key={b.branchId} className="px-1.5 py-0.5 rounded bg-sky-500/15">{b.name}: <b dir="ltr">{b.qty}</b></span>)}
      <span className="text-slate-400">{t("— use Branch Transfer to bring it.", "— يمكن جلبه عبر «التحويل بين الفروع».")}</span>
    </span>
  );
}
