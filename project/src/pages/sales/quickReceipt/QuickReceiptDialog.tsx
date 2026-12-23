// =============================================================
// QuickReceiptDialog.tsx — سند قبض من داخل فاتورة المبيعات دون مغادرتها.
// يحمّل ما تحتاجه نافذة سند القبض الموجودة في «الخزن والبنوك» (الحسابات، الأطراف، الخزن، الأرصدة) ويفتحها فوق الفاتورة بالعميل معبَّأً.
// لا منطق محاسبي جديد: الحفظ كله عبر DB.createVoucher نفسها.
// =============================================================
import { useBackClose } from "../../../components/navGuards";
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { supabase } from "../../lib/supabase";
import { VoucherDialog } from "../../accounting/treasury/TreasuryDialogs";
import { useTr } from "../../accounting/treasury/i18n";
import { fetchNets, treasuryBalance, type Treasury } from "../../accounting/treasury/treasuryDb";
import { todayLocal } from "../../accounting/treasury/ui";
import type { Ctx } from "../../accounting/treasury/types";
import { notify } from "../../../components/Toaster";

type Loaded = { postable: DB.GLAccount[]; accById: Map<number, DB.GLAccount>; parties: DB.GLParty[]; treasuries: Treasury[]; nets: Map<string, number>; shop: Ctx["shop"] };
type Props = { orgId: number; orgName: string; shopId: number | null; branches: { id: number; name: string }[]; partyId: number | null; onClose: () => void; onSaved: () => void };

export default function QuickReceiptDialog({ orgId, orgName, shopId, branches, partyId, onClose, onSaved }: Props) {
  const { t } = useLang(); const T = useTr();
  useBackClose(onClose);
  const [data, setData] = useState<Loaded | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [accounts, parties, treasuries, shopRes] = await Promise.all([
          DB.fetchAccounts(orgId), DB.fetchParties(orgId), DB.fetchTreasuries(orgId) as Promise<Treasury[]>,
          shopId ? supabase.from("shops").select("id, shop_name, logo_url, commercial_registration, phone, address").eq("id", shopId).maybeSingle() : Promise.resolve({ data: null }),
        ]);
        const ids = Array.from(new Set(treasuries.map((x) => x.account_id).filter(Boolean) as number[]));
        const nets = await fetchNets(orgId, ids, { lte: todayLocal() });
        if (!alive) return;
        setData({ postable: accounts.filter((a) => !a.is_group).sort((a, b) => a.code.localeCompare(b.code)), accById: new Map(accounts.map((a) => [a.id, a] as const)), parties, treasuries, nets: nets.nets, shop: (shopRes.data as Ctx["shop"]) ?? null });
      } catch (e) { if (alive) setErr(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { alive = false; };
  }, [orgId, shopId]);

  const ctx: Ctx | null = useMemo(() => data && ({
    org: { id: orgId, name: orgName }, postable: data.postable, accById: data.accById, branches, parties: data.parties, shop: data.shop,
    notify: (msg: string, tone?: "ok" | "err" | "info") => { if (tone === "err") notify.error(msg); else if (tone === "ok") notify.success(msg); else notify.info(msg); },
  }), [data, orgId, orgName, branches]);
  const balances = useMemo(() => { const m = new Map<number, number>(); data?.treasuries.forEach((x) => m.set(x.id, treasuryBalance(x, data.nets, data.treasuries))); return m; }, [data]);

  if (err) return (<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="alertdialog"><div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 max-w-sm text-center space-y-3"><p className="text-sm text-red-400" data-testid="qr-error">{err}</p><button className="rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100" onClick={onClose}>{t("Close", "إغلاق")}</button></div></div>);
  if (!ctx || !data) return (<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="status"><div className="rounded-2xl border border-slate-700 bg-slate-900 px-6 py-4 text-sm text-slate-300">{t("Loading…", "جارٍ التحميل…")}</div></div>);
  return <VoucherDialog ctx={ctx} T={T} treasuries={data.treasuries.filter((x) => x.is_active && x.account_id)} allTreasuries={data.treasuries} balances={balances} initialKind="receipt" lockKind initialPartyId={partyId ?? undefined} onClose={onClose} onSaved={onSaved} />;
}
