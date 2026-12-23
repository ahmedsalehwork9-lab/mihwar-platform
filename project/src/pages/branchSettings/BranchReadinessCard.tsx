// =============================================================
// src/pages/branchSettings/BranchReadinessCard.tsx
// بطاقة «جاهزية الفرع المحاسبية» — قراءة فقط. تُظهر ما ينقص قبل أن تُرحَّل فواتير الفرع على حساباته.
// Read-only readiness checklist for a branch's accounting links.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, AlertTriangle, XCircle, Wand2 } from "lucide-react";
import { setupBranchAccounting } from "./branchApi";
import * as DB from "../lib/accountingDb";
import type { GLAccount, GLTreasury } from "../lib/accountingDb";
import { branchReadiness, worstLevel, setupTargets, roleLabel, setupSummary } from "./branchReadiness";
import type { Level } from "./branchReadiness";
import type { MapRow, Wh } from "./branchLogic";

type Props = { orgId: number; branchId: number; accounts: GLAccount[]; map: MapRow[]; whs: Wh[]; lang: "ar" | "en"; t: (en: string, ar: string) => string; canSetup?: boolean; onChanged?: () => void | Promise<void> };

const ICON: Record<Level, JSX.Element> = {
  ok: <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />,
  warn: <AlertTriangle size={15} className="text-amber-500 shrink-0" />,
  error: <XCircle size={15} className="text-red-500 shrink-0" />,
};

export default function BranchReadinessCard({ orgId, branchId, accounts, map, whs, lang, t, canSetup = false, onChanged }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [treasuries, setTreasuries] = useState<GLTreasury[]>([]);
  useEffect(() => { let on = true; void DB.fetchTreasuries(orgId).then((r) => { if (on) setTreasuries(r); }).catch(() => { if (on) setTreasuries([]); }); return () => { on = false; }; }, [orgId, branchId]);
  const items = useMemo(() => branchReadiness({ branchId, accounts, map, whs, treasuries }), [branchId, accounts, map, whs, treasuries]);
  const worst = worstLevel(items);
  const targets = setupTargets(items);
  const run = async (): Promise<void> => {
    setBusy(true); setMsg(null);
    const r = await setupBranchAccounting(branchId);
    setBusy(false); setConfirm(false);
    if (!r.ok) { setMsg({ ok: false, text: r.missing ? t("The setup function is not installed on the database yet.", "دالة التجهيز لم تُنفَّذ على قاعدة البيانات بعد.") : r.error }); return; }
    setMsg({ ok: true, text: setupSummary(r, lang) }); if (onChanged) await onChanged();
  };
  const head = worst === "ok" ? t("Ready — all links are in place", "جاهز — كل الروابط موجودة") : worst === "warn" ? t("Works, but review the notes", "يعمل، لكن راجع الملاحظات") : t("Not ready — posting may fail or use another branch's account", "غير جاهز — قد يفشل الترحيل أو يذهب لحساب فرع آخر");
  return (
    <div className="rounded-xl border border-slate-800 p-3 space-y-2" data-testid="branch-readiness">
      <div className="flex items-center gap-2 text-sm font-bold">{ICON[worst]}<span>{t("Branch accounting readiness", "جاهزية الفرع المحاسبية")}</span><span className="text-[11px] font-normal text-slate-400">· {head}</span></div>
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.key} className="flex items-start gap-2 text-[13px]" data-testid={`ready-${i.key}`} data-level={i.level}>
            {ICON[i.level]}<div className="min-w-0"><div>{lang === "en" ? i.en : i.ar}</div>{i.detail && <div className="text-[11px] text-slate-500 break-words">{i.detail}</div>}</div>
          </li>
        ))}
      </ul>
      {canSetup && targets.length > 0 && !confirm && (
        <button type="button" onClick={() => { setConfirm(true); setMsg(null); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/15 border border-emerald-600/40 text-emerald-300 hover:text-white text-xs font-bold" data-testid="ready-setup"><Wand2 size={14} />{t("Set up this branch's accounts", "تجهيز حسابات الفرع تلقائيًا")}</button>
      )}
      {confirm && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 text-[12px] space-y-2" data-testid="ready-setup-confirm">
          <div>{t("Missing items will be created for this branch only and linked automatically:", "سيُنشأ للفرع فقط ما ينقصه ويُربط تلقائيًا:")} <b>{targets.map((k) => roleLabel(k, lang)).join("، ")}</b>. {t("Existing accounts and entries are not touched. Bank accounts are not created.", "لا تُعدَّل حسابات أو قيود قائمة، ولا يُنشأ حساب بنك.")}</div>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void run()} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50" data-testid="ready-setup-go">{busy ? t("Working…", "جارٍ التنفيذ…") : t("Confirm", "تأكيد")}</button>
            <button type="button" disabled={busy} onClick={() => setConfirm(false)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 font-bold" data-testid="ready-setup-cancel">{t("Cancel", "إلغاء")}</button>
          </div>
        </div>
      )}
      {msg && <div className={`text-[12px] ${msg.ok ? "text-emerald-400" : "text-red-400"}`} data-testid="ready-setup-msg">{msg.text}</div>}
    </div>
  );
}
