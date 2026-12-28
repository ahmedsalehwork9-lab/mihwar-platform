// =============================================================
// ReadLineCells.tsx — خلية الصنف لسطر مقروء من مستند المورد: حالة الربط (محفوظ/مقترح/غير مربوط) وإجراءاته.
// =============================================================
import { Link2, PackagePlus, Search } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import type { FLine } from "./entryLogic";
import type { SuggestedProduct } from "./readLines";

type Common = { line: FLine; onPick: (p: SuggestedProduct) => void; onSearch: () => void };
const pct = (c: number): string => `${Math.round(c * 100)}%`;
const BTN = "px-2 py-1 rounded-md border text-[11px] font-bold";

/** سطر له صنف: يعرض نص المستند وحالة الربط، ومع الاقتراح التلقائي زرّا «تأكيد/تغيير» وبدائل. */
export function MatchedNote({ line, onPick, onSearch, onConfirm }: Common & { onConfirm: () => void }): JSX.Element | null {
  const { t } = useLang(); const s = line.src; if (!s) return null;
  const alts = s.sugg.filter((x) => x.id !== line.product_id).slice(0, 2);
  return (
    <div className="mt-1 space-y-1" data-testid="pe-line-src" data-state={s.state}>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-slate-500 truncate max-w-[16rem]" dir="auto" title={s.desc}>{t("From document", "من المستند")}: {s.desc || "—"}</span>
        {s.state === "linked" && <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold inline-flex items-center gap-1"><Link2 size={11} />{t("Saved link", "ربط محفوظ")}</span>}
        {s.state === "auto" && <><span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-bold" data-testid="pe-auto-badge">{t("Suggested", "مقترح")} {s.conf != null ? pct(s.conf) : ""}</span>
          <button type="button" onClick={onConfirm} className={`${BTN} border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10`} data-testid="pe-confirm">{t("Confirm", "تأكيد")}</button></>}
        {s.state !== "none" && <button type="button" onClick={onSearch} className={`${BTN} border-slate-700 text-slate-300 hover:bg-slate-800`} data-testid="pe-change">{t("Change", "تغيير")}</button>}
      </div>
      {s.state === "auto" && alts.length > 0 && <div className="flex flex-wrap gap-1">{alts.map((a) => <button key={a.id} type="button" onClick={() => onPick(a)} className={`${BTN} border-slate-700 text-slate-300 hover:bg-slate-800 max-w-[14rem] truncate`} title={a.name}>{a.name} · {pct(a.conf)}</button>)}</div>}
    </div>
  );
}

/** سطر مقروء بلا صنف: اقتراحات بدرجة ثقة + بحث + صنف جديد. */
export function UnmatchedCell({ line, onPick, onSearch, onCreate }: Common & { onCreate: () => void }): JSX.Element | null {
  const { t } = useLang(); const s = line.src; if (!s) return null;
  return (
    <div className="space-y-1.5" data-testid="pe-line-unmatched">
      <div className="text-sm font-semibold text-amber-300" title={s.desc}>{s.desc || t("(no description)", "(بلا وصف)")}</div>
      {s.sugg.length > 0 && <div className="flex flex-wrap gap-1" data-testid="pe-sugg">{s.sugg.map((a) => <button key={a.id} type="button" onClick={() => onPick(a)} title={`${a.code ?? ""} ${a.name}`.trim()}
        className={`${BTN} border-sky-500/40 text-blue-300 hover:bg-sky-500/10 max-w-[15rem] truncate`}>{a.name} · {pct(a.conf)}</button>)}</div>}
      <div className="flex flex-wrap gap-1">
        <button type="button" onClick={onSearch} className={`${BTN} border-slate-700 text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1`} data-testid="pe-assign"><Search size={11} />{t("Find item", "بحث عن صنف")}</button>
        <button type="button" onClick={onCreate} className={`${BTN} border-slate-700 text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1`} data-testid="pe-newitem"><PackagePlus size={11} />{t("New item", "صنف جديد")}</button>
      </div>
    </div>
  );
}
