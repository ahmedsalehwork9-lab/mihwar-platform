// =============================================================
// src/pages/branchSettings/BranchReadinessCard.tsx
// بطاقة «جاهزية الفرع المحاسبية» — قراءة فقط. تُظهر ما ينقص قبل أن تُرحَّل فواتير الفرع على حساباته.
// Read-only readiness checklist for a branch's accounting links.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import * as DB from "../lib/accountingDb";
import type { GLAccount, GLTreasury } from "../lib/accountingDb";
import { branchReadiness, worstLevel } from "./branchReadiness";
import type { Level } from "./branchReadiness";
import type { MapRow, Wh } from "./branchLogic";

type Props = { orgId: number; branchId: number; accounts: GLAccount[]; map: MapRow[]; whs: Wh[]; lang: "ar" | "en"; t: (en: string, ar: string) => string };

const ICON: Record<Level, JSX.Element> = {
  ok: <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />,
  warn: <AlertTriangle size={15} className="text-amber-500 shrink-0" />,
  error: <XCircle size={15} className="text-red-500 shrink-0" />,
};

export default function BranchReadinessCard({ orgId, branchId, accounts, map, whs, lang, t }: Props) {
  const [treasuries, setTreasuries] = useState<GLTreasury[]>([]);
  useEffect(() => { let on = true; void DB.fetchTreasuries(orgId).then((r) => { if (on) setTreasuries(r); }).catch(() => { if (on) setTreasuries([]); }); return () => { on = false; }; }, [orgId, branchId]);
  const items = useMemo(() => branchReadiness({ branchId, accounts, map, whs, treasuries }), [branchId, accounts, map, whs, treasuries]);
  const worst = worstLevel(items);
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
    </div>
  );
}
