import { useEffect, useState } from "react";
import { useLang } from "../../context/LanguageContext";
import { fetchSubstitutes } from "./substitutes";
import { REASON_TXT, type Substitute } from "./substitutesLogic";

/** بدائل متوفرة لصنف نفد (مستنتجة من رقم القطعة/الأرقام المرجعية/تشابه الاسم). لا تُغيّر السطر تلقائيًا. */
export default function SubstituteHint({ branchId, code }: { branchId: number | null; code: string | null }) {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const [list, setList] = useState<Substitute[] | null>(null);
  useEffect(() => {
    let alive = true; setList(null);
    const h = window.setTimeout(() => { void fetchSubstitutes(branchId, code).then((r) => { if (alive) setList(r); }).catch(() => { if (alive) setList([]); }); }, 300);
    return () => { alive = false; window.clearTimeout(h); };
  }, [branchId, code]);
  if (!list || !list.length) return null;
  return (
    <span className="text-xs text-violet-300 flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="sub-list">
      <b>{t("Available alternatives:", "بدائل متوفرة:")}</b>
      {list.map((s) => <span key={s.product.id} className="px-1.5 py-0.5 rounded bg-violet-500/15" title={REASON_TXT[s.reason][l2]}>{s.product.name} <span dir="ltr" className="font-mono opacity-80">({s.product.code})</span> · <b dir="ltr">{s.product.qty}</b> <span className="opacity-70">· {REASON_TXT[s.reason][l2]}</span></span>)}
    </span>
  );
}
