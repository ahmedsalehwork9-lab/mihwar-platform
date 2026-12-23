// =============================================================
// src/pages/branchSettings/CreditLimitsCard.tsx
// «سقف البيع الآجل لموظفي الفروع» — سقف افتراضي للمنشأة + استثناء لموظف بعينه. التغيير للمدير أو مالك المنشأة (يفرضه الخادم).
// ثنائي اللغة RTL/LTR، بحث ذكي عن الموظف، فاتح/داكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { smartMatch } from "../lib/smartSearch";
import { fetchCreditLimits, friendlyLimitSetError, parseLimitInput, setCreditLimit } from "../lib/creditLimit";
import type { LimitRow } from "../lib/creditLimit";
import { fetchBranchUsers } from "./branchApi";
import type { BranchUser } from "./branchApi";

type Props = { orgId: number; branchIds: number[]; canEdit: boolean; lang: "ar" | "en"; t: (en: string, ar: string) => string };
const INPUT = "bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100";
const fmt = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CreditLimitsCard({ orgId, branchIds, canEdit, lang, t }: Props) {
  const [rows, setRows] = useState<LimitRow[]>([]); const [users, setUsers] = useState<BranchUser[]>([]);
  const [def, setDef] = useState(""); const [q, setQ] = useState(""); const [pick, setPick] = useState<BranchUser | null>(null); const [amt, setAmt] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const ar = lang === "ar";

  const load = useCallback(async () => {
    const r = await fetchCreditLimits(orgId); setRows(r);
    const d = r.find((x) => x.user_id == null); setDef(d ? String(d.max_credit_amount) : "");
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  const ids = branchIds.join(",");
  useEffect(() => { let on = true; void Promise.all(branchIds.map((b) => fetchBranchUsers(b).catch(() => [] as BranchUser[]))).then((all) => { if (!on) return; const m = new Map<string, BranchUser>(); for (const u of all.flat()) m.set(u.id, u); setUsers([...m.values()]); }); return () => { on = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ids]);

  const nameOf = (id: string): string => { const u = users.find((x) => x.id === id); return u ? (u.full_name || u.email || id) : id; };
  const exceptions = rows.filter((r) => r.user_id != null);
  const candidates = useMemo(() => users.filter((u) => u.is_active !== false && !exceptions.some((e) => e.user_id === u.id) && smartMatch(q, u.full_name ?? "", u.email ?? "")).slice(0, 8), [users, exceptions, q]);

  const save = async (userId: string | null, raw: string): Promise<void> => {
    const v = parseLimitInput(raw); if (v === "invalid") { setMsg({ ok: false, text: t("Enter a valid amount (0 or more).", "أدخل مبلغًا صحيحًا (صفر أو أكثر).") }); return; }
    setBusy(true); setMsg(null); const r = await setCreditLimit(orgId, userId, v); setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: friendlyLimitSetError(r.error || "", ar) }); return; }
    setMsg({ ok: true, text: v == null ? t("Limit removed.", "أُزيل السقف.") : t("Saved.", "تم الحفظ.") }); setPick(null); setAmt(""); setQ(""); await load();
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3" data-testid="credit-limits">
      <div><h3 className="font-bold text-sm">{t("Credit-sale ceiling for branch employees", "سقف البيع الآجل لموظفي الفروع")}</h3>
        <p className="text-[11px] text-slate-400">{t("The unpaid part of one invoice cannot exceed this amount for a branch-restricted employee. Cash sales are unaffected. Managers, owners and group managers have no ceiling. Leave empty for no limit.", "الجزء الآجل من الفاتورة الواحدة لا يتجاوز هذا المبلغ لموظف الفرع المقيَّد. البيع النقدي غير متأثر. المدير والمالك ومدير المجموعة بلا سقف. اترك الحقل فارغًا لإلغاء السقف.")}</p></div>
      {msg && <div className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`} data-testid="cl-msg">{msg.text}</div>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-bold text-slate-300">{t("Default ceiling (SAR)", "السقف الافتراضي (ر.س)")}
          <input value={def} onChange={(e) => setDef(e.target.value)} disabled={!canEdit} dir="ltr" inputMode="decimal" placeholder={t("No limit", "بلا سقف")} data-testid="cl-default" className={`${INPUT} mt-1 block w-44`} /></label>
        {canEdit && <button type="button" disabled={busy} onClick={() => void save(null, def)} data-testid="cl-save-default" className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold disabled:opacity-50">{t("Save", "حفظ")}</button>}
      </div>
      <div className="border-t border-slate-800 pt-3 space-y-2">
        <div className="text-xs font-bold text-slate-300">{t("Exceptions for specific employees", "استثناءات لموظفين بعينهم")}</div>
        {exceptions.length === 0 && <div className="text-[11px] text-slate-500" data-testid="cl-no-exceptions">{t("None — everyone follows the default.", "لا يوجد — الجميع على السقف الافتراضي.")}</div>}
        {exceptions.map((e) => (
          <div key={e.user_id as string} className="flex items-center gap-2 text-xs" data-testid="cl-exception">
            <span className="flex-1 truncate text-slate-100">{nameOf(e.user_id as string)}</span><span dir="ltr" className="font-mono text-slate-300">{fmt(e.max_credit_amount)}</span>
            {canEdit && <button type="button" disabled={busy} onClick={() => void save(e.user_id, "")} data-testid="cl-remove" className="px-2 py-1 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/10 font-bold">{t("Remove", "إزالة")}</button>}
          </div>))}
        {canEdit && (
          <div className="space-y-2">
            {!pick ? (<div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search an employee to add an exception…", "ابحث عن موظف لإضافة استثناء…")} aria-label={t("Search", "بحث")} data-testid="cl-search" className={`${INPUT} w-full ps-9`} />
              {q.trim() !== "" && <div className="mt-1 rounded-xl border border-slate-800 bg-slate-950 overflow-hidden" data-testid="cl-results">
                {candidates.length === 0 ? <div className="px-3 py-2 text-[11px] text-slate-500">{t("No matching employee.", "لا يوجد موظف مطابق.")}</div> : candidates.map((u) => (
                  <button type="button" key={u.id} onClick={() => setPick(u)} data-testid="cl-candidate" className="w-full text-start px-3 py-2 text-xs hover:bg-slate-800 text-slate-100">{u.full_name || u.email}<span className="text-slate-500"> · {u.email}</span></button>))}
              </div>}</div>) : (
              <div className="flex flex-wrap items-end gap-2" data-testid="cl-add-row"><span className="text-xs font-bold text-slate-100 pb-2">{pick.full_name || pick.email}</span>
                <input value={amt} onChange={(e) => setAmt(e.target.value)} dir="ltr" inputMode="decimal" placeholder={t("Ceiling (SAR)", "السقف (ر.س)")} data-testid="cl-add-amount" className={`${INPUT} w-40`} />
                <button type="button" disabled={busy || amt.trim() === ""} onClick={() => void save(pick.id, amt)} data-testid="cl-add-save" className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold disabled:opacity-50">{t("Add", "إضافة")}</button>
                <button type="button" onClick={() => { setPick(null); setAmt(""); }} className="px-3 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold">{t("Cancel", "إلغاء")}</button></div>)}
          </div>)}
      </div>
    </div>
  );
}
