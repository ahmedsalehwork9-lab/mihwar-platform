import { useEffect, useState } from "react";
import { useLang } from "../../context/LanguageContext";
import { fetchConfirmedElsewhere, fetchSubstitutes } from "./substitutes";
import { REASON_TXT, type ElsewhereAlt, type Substitute } from "./substitutesLogic";

/** بدائل متوفرة لصنف نفد (مستنتجة من رقم القطعة/الأرقام المرجعية/تشابه الاسم). لا تُغيّر السطر تلقائيًا. */
export default function SubstituteHint({ branchId, code }: { branchId: number | null; code: string | null }) {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const [list, setList] = useState<Substitute[] | null>(null);
  const [far, setFar] = useState<ElsewhereAlt[]>([]);
  useEffect(() => {
    let alive = true; setList(null); setFar([]);
    const h = window.setTimeout(() => { void fetchSubstitutes(branchId, code).then((r) => { if (alive) setList(r); }).catch(() => { if (alive) setList([]); }); void fetchConfirmedElsewhere(branchId, code).then((r) => { if (alive) setFar(r); }).catch(() => undefined); }, 300);
    return () => { alive = false; window.clearTimeout(h); };
  }, [branchId, code]);
  const here = new Set((list ?? []).map((x) => x.product.code.trim().toLowerCase()));
  const farList = far.filter((a) => !here.has(a.code.trim().toLowerCase()));
  if ((!list || !list.length) && !farList.length) return null;
  return (
    <>
    {list && list.length > 0 && <span className="text-xs text-violet-300 flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="sub-list">
      <b>{t("Available alternatives:", "بدائل متوفرة:")}</b>
      {list.map((s) => <span key={s.product.id} className="px-1.5 py-0.5 rounded bg-violet-500/15" title={REASON_TXT[s.reason][l2]}>{s.product.name} <span dir="ltr" className="font-mono opacity-80">({s.product.code})</span> · <b dir="ltr">{s.product.qty}</b> <span className="opacity-70">· {REASON_TXT[s.reason][l2]}</span></span>)}
    </span>}
    {farList.length > 0 && (
      <span className="text-xs text-emerald-300 flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="sub-far">
        <b>{t("Confirmed alternatives in other branches:", "بدائل مؤكَّدة في فروع أخرى:")}</b>
        {farList.map((a) => <span key={a.code} className="px-1.5 py-0.5 rounded bg-emerald-500/15" title={a.name}><span dir="ltr" className="font-mono">{a.code}</span> · {a.branches.map((b) => `${b.name}: ${b.qty}`).join(" · ")}</span>)}
        <span className="text-slate-400">{t("— use Branch Transfer to bring it.", "— يمكن جلبه عبر «التحويل بين الفروع».")}</span>
      </span>
    )}
    </>
  );
}
