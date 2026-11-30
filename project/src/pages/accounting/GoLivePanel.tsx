// =============================================================
// src/pages/accounting/GoLivePanel.tsx — «الانتقال من التجربة إلى التشغيل الفعلي»
// معاينة ثم تنفيذ قيد تصفير واحد (بلا حذف). بعده تُدخَل الأرصدة الجديدة من شاشة الأرصدة الافتتاحية.
// =============================================================
import { useState } from "react";
import { Rocket } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import DatePicker from "../../components/ui/DatePicker";
import { previewGoLive, runGoLive, type GoLivePreview } from "./goLiveApi";

const fmt = (n: number) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayStr = () => new Date().toISOString().slice(0, 10);
const CONFIRM_WORD = "تصفير";

export default function GoLivePanel({ orgId, goLive, onDone }: { orgId: number; goLive: string | null; onDone: () => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [liveDate, setLiveDate] = useState(todayStr());
  const [pv, setPv] = useState<GoLivePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [word, setWord] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const preview = async () => { setBusy(true); setMsg(null); setWord(""); setPv(await previewGoLive(orgId, liveDate)); setBusy(false); };
  const run = async () => {
    setBusy(true); setMsg(null);
    const r = await runGoLive(orgId, liveDate);
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: t(`Done — one offsetting entry (${r.lines} lines). Now enter your new opening balances below, dated ${liveDate}.`, `تم — قيد تصفير واحد (${r.lines} سطر). أدخل الآن أرصدتك الجديدة بالأسفل بتاريخ ${liveDate}.`) }); setPv(null); setWord(""); onDone(); }
    else setMsg({ ok: false, text: r.error || t("Failed", "تعذّر التنفيذ") });
  };
  const ready = pv?.plan.ok === true && word.trim() === CONFIRM_WORD && !busy;

  return (
    <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3 mb-4" data-testid="golive-panel">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-2 text-start" data-testid="golive-toggle">
        <Rocket size={16} className="text-violet-300" />
        <span className="text-sm font-bold text-violet-100 flex-1">{t("Move from trial to live — start with new balances", "الانتقال من التجربة إلى التشغيل الفعلي — بداية أرصدة جديدة")}</span>
        {goLive && <span className="text-[11px] text-emerald-300">{t(`Last reset: ${goLive}`, `آخر تصفير: ${goLive}`)}</span>}
        <span className="text-slate-400 text-xs">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-[11px] leading-relaxed text-violet-100/90">
            {t("Posts ONE offsetting entry dated the day before the live start that zeroes every account (and every customer/supplier balance) so trial balances never carry into live. No entry is deleted or edited, and you can reverse it from the journal. Product quantities and invoices are not changed.",
               "يُنشئ قيدًا معاكسًا واحدًا بتاريخ اليوم السابق لبداية التشغيل يُصفّر كل الحسابات وأرصدة العملاء والموردين، فلا تنتقل أرصدة التجربة إلى التشغيل الفعلي. لا يُحذف أو يُعدَّل أي قيد، ويمكن عكسه من شاشة القيود. كميات الأصناف والفواتير لا تتغير.")}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">{t("Live start date (first day of real books)", "تاريخ بداية التشغيل الفعلي (أول يوم للدفاتر الحقيقية)")}</label>
              <DatePicker value={liveDate} onChange={(e) => { setLiveDate(e.target.value); setPv(null); }} />
            </div>
            <button type="button" onClick={preview} disabled={busy} data-testid="golive-preview" className="px-3 py-2 rounded-lg text-xs font-bold bg-violet-500/20 border border-violet-500/40 text-violet-100 hover:bg-violet-500/30 disabled:opacity-50">
              {busy && !pv ? t("Working…", "جارٍ…") : t("Preview", "معاينة")}
            </button>
          </div>
          {pv?.error && <p className="text-xs text-red-300">{pv.error}</p>}
          {pv && !pv.error && pv.plan.ok === false && (
            <p className="text-xs text-amber-200" data-testid="golive-nothing">
              {pv.plan.error === "NOTHING" ? t("Nothing to zero up to that date.", "لا توجد أرصدة لتصفيرها حتى ذلك التاريخ.") : t(`Ledger is off by ${fmt(pv.plan.diffCents / 100)} — fix before resetting.`, `الدفتر غير متوازن بفرق ${fmt(pv.plan.diffCents / 100)} — صحّحه قبل التصفير.`)}
            </p>
          )}
          {pv && pv.plan.ok && (
            <div className="rounded-lg border border-slate-600/40 bg-slate-900/40 p-3 space-y-2" data-testid="golive-summary">
              <p className="text-xs text-slate-200">
                {t(`Entry dated ${pv.zeroDate}: ${pv.plan.groups} lines from ${pv.entries} posted entries; total ${fmt(pv.plan.totalDebit)} debit = ${fmt(pv.plan.totalCredit)} credit.`,
                   `القيد بتاريخ ${pv.zeroDate}: ${pv.plan.groups} سطر من ${pv.entries} قيد مرحّل؛ إجمالي ${fmt(pv.plan.totalDebit)} مدين = ${fmt(pv.plan.totalCredit)} دائن.`)}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input value={word} onChange={(e) => setWord(e.target.value)} placeholder={t(`Type «${CONFIRM_WORD}» to confirm`, `اكتب «${CONFIRM_WORD}» للتأكيد`)} data-testid="golive-word" className="px-3 py-2 rounded-lg text-xs bg-slate-950/60 border border-slate-600/50 text-slate-100 w-48" />
                <button type="button" onClick={run} disabled={!ready} data-testid="golive-run" className="px-3 py-2 rounded-lg text-xs font-bold bg-red-500/20 border border-red-500/40 text-red-100 hover:bg-red-500/30 disabled:opacity-40">
                  {busy ? t("Working…", "جارٍ…") : t("Zero trial balances", "تصفير أرصدة التجربة")}
                </button>
              </div>
            </div>
          )}
          {msg && <p className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`} data-testid="golive-msg">{msg.text}</p>}
        </div>
      )}
    </div>
  );
}
