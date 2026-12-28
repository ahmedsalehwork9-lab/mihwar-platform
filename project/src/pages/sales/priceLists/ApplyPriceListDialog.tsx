// =============================================================
// ApplyPriceListDialog.tsx — تطبيق قائمة أسعار على بنود عرض السعر الحالي: اختيار قائمة + معاينة قبل/بعد + تطبيق.
// يغيّر أسعار البنود في المسودة فقط (لا يحفظ ولا يرحّل شيئًا). عربي/إنجليزي، RTL/LTR، بحث ذكي.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { Tags, X } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import { fetchBases, fetchLists } from "./priceListApi";
import { SKIP_TXT, planApply, ruleLabel, type Base, type PlanLine, type PriceList } from "./priceListLogic";

export type ApplyLine = PlanLine & { code: string; description: string };
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const n2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Dialog({ orgId, lines, onApply, onClose }: { orgId: number; lines: ApplyLine[]; onApply: (u: { key: string; price: number }[], listName: string) => void; onClose: () => void }) {
  const { t, lang, isRTL } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const [lists, setLists] = useState<PriceList[] | null>(null); const [missing, setMissing] = useState(false); const [sel, setSel] = useState<string>("");
  const [bases, setBases] = useState<Map<number, Base>>(new Map()); const [q, setQ] = useState("");
  useEffect(() => { let alive = true; void (async () => {
    const [l, b] = await Promise.all([fetchLists(orgId, true), fetchBases(lines.map((x) => x.productId).filter((x): x is number => x != null))]);
    if (!alive) return; if (l.error) { setMissing(true); setLists([]); } else setLists(l.rows); setBases(b);
  })(); return () => { alive = false; }; }, [orgId]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = lists?.find((x) => String(x.id) === sel) ?? null;
  const plan = useMemo(() => (list ? planApply(lines, bases, list.rules) : []), [lines, bases, list]);
  const byKey = useMemo(() => new Map(lines.map((x) => [x.key, x])), [lines]);
  const shown = plan.filter((p) => { const x = byKey.get(p.key); return !!x && smartMatch(q, x.code, x.description); });
  const count = plan.filter((p) => !p.skipped).length;
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-3" dir={isRTL ? "rtl" : "ltr"} role="dialog" aria-modal="true" data-testid="pl-apply-dialog">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-3 text-slate-100">
        <div className="flex items-center justify-between"><h2 className="text-base font-extrabold flex items-center gap-2"><Tags size={16} />{t("Apply a price list", "تطبيق قائمة أسعار")}</h2><button className={BTN} onClick={onClose} aria-label={t("Close", "إغلاق")}><X size={14} /></button></div>
        {lists == null ? <div className="p-6 text-center text-slate-400 text-sm">{t("Loading…", "جارٍ التحميل…")}</div>
          : missing ? <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="pl-missing">{t("Price lists are not enabled on the server yet.", "قوائم الأسعار غير مفعّلة على الخادم بعد.")}</div>
          : lists.length === 0 ? <div className="text-sm text-slate-300 p-4 text-center">{t("No active price lists. Create one from Sales → Price lists.", "لا توجد قوائم أسعار فعّالة. أنشئ واحدة من المبيعات ← قوائم الأسعار.")}</div> : (<>
            <div className="grid gap-2 md:grid-cols-2">
              <div><label className="text-[11px] text-slate-400 font-bold mb-1 block">{t("Price list", "قائمة الأسعار")}</label>
                <SearchSelect<string> value={sel} onChange={(v) => setSel(v ?? "")} options={lists.map((x) => ({ value: String(x.id), label: x.name }))} className={`${INPUT} flex items-center justify-between`} testId="pl-select" /></div>
              <div><label className="text-[11px] text-slate-400 font-bold mb-1 block">{t("Search lines", "بحث في البنود")}</label><input className={INPUT} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Code or name…", "الكود أو الاسم…")} /></div>
            </div>
            {list && <div className="text-[11px] text-slate-300 flex flex-wrap gap-1.5">{list.rules.map((r, i) => <span key={i} className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700" dir="ltr">{ruleLabel(r, l2)}</span>)}</div>}
            <div className="overflow-x-auto max-h-[45vh] overflow-y-auto rounded-lg border border-slate-800"><table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-900"><tr className="text-xs text-slate-300 border-b border-slate-800"><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2 text-start">{t("Qty", "الكمية")}</th><th className="p-2 text-start">{t("Old price", "السعر الحالي")}</th><th className="p-2 text-start">{t("New price", "السعر الجديد")}</th><th className="p-2 text-start">{t("Note", "ملاحظة")}</th></tr></thead>
              <tbody>{!list ? <tr><td colSpan={5} className="p-4 text-center text-slate-300">{t("Choose a price list to preview.", "اختر قائمة أسعار لعرض المعاينة.")}</td></tr> : shown.map((p) => { const x = byKey.get(p.key)!; return (
                <tr key={p.key} className="border-b border-slate-800/60"><td className="p-2"><span dir="ltr" className="font-bold">{x.code}</span> {x.description}</td><td className="p-2 tabular-nums" dir="ltr">{x.qty}</td><td className="p-2 tabular-nums" dir="ltr">{n2(p.oldPrice)}</td>
                  <td className={`p-2 tabular-nums font-bold ${p.skipped ? "text-slate-400" : "text-emerald-300"}`} dir="ltr">{p.skipped === "NO_BASE" || p.skipped === "NO_PRODUCT" || p.skipped === "NO_RULE" ? "—" : n2(p.newPrice)}</td>
                  <td className="p-2 text-xs text-slate-300" dir="auto">{p.skipped ? SKIP_TXT[p.skipped][l2] : p.rule ? ruleLabel(p.rule, l2) : ""}</td></tr>); })}</tbody></table></div>
            <div className="text-[11px] text-slate-400">{t("Only unit prices in this draft change. Nothing is saved until you save the quotation.", "تتغير أسعار الوحدة في هذه المسودة فقط، ولا يُحفظ شيء حتى تحفظ عرض السعر.")}</div>
          </>)}
        <div className="flex items-center justify-between gap-2"><span className="text-xs text-slate-300">{list ? t(`${count} line(s) will change`, `سيتغير سعر ${count} بند`) : ""}</span>
          <div className="flex gap-2"><button className={BTN} onClick={onClose}>{t("Cancel", "إلغاء")}</button>
            <button className={BTN_BLUE} disabled={!list || count === 0} onClick={() => list && onApply(plan.filter((p) => !p.skipped).map((p) => ({ key: p.key, price: p.newPrice })), list.name)} data-testid="pl-apply">{t("Apply", "تطبيق")}</button></div></div>
      </div>
    </div>
  );
}

export default function ApplyPriceListButton({ orgId, lines, onApply, disabled, className }: { orgId: number | null | undefined; lines: ApplyLine[]; onApply: (u: { key: string; price: number }[], listName: string) => void; disabled?: boolean; className?: string }) {
  const { t } = useLang(); const [open, setOpen] = useState(false);
  if (!orgId) return null;
  return (<>
    <button type="button" disabled={disabled || lines.length === 0} onClick={() => setOpen(true)} data-testid="pl-open"
      className={className ?? "inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-xs font-bold disabled:opacity-40"}><Tags size={14} />{t("Price list", "قائمة أسعار")}</button>
    {open && <Dialog orgId={orgId} lines={lines} onApply={(u, n) => { onApply(u, n); setOpen(false); }} onClose={() => setOpen(false)} />}
  </>);
}
