// =============================================================
// QuotationFollowupPage.tsx — متابعة عروض الأسعار: منتهية، تنتهي قريبًا، مرسلة بلا رد، مقبولة لم تُحوَّل، مسودات قديمة.
// إجراءات فردية وجماعية: تعليم كمُرسَل، قبول، إغلاق/رفض بسبب، تمديد الصلاحية، ملاحظة متابعة. التحويل لفاتورة من شاشة «عرض سعر».
// عربي/إنجليزي، RTL/LTR، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, CheckCircle2, Download, RefreshCw } from "lucide-react";
import SearchSelect from "../../../../components/ui/SearchSelect";
import { useAuth } from "../../../../context/AuthContext";
import { useLang } from "../../../../context/LanguageContext";
import { promptAsync, confirmAsync } from "../../../../components/ConfirmDialog";
import { notify } from "../../../../components/Toaster";
import * as DB from "../../../lib/accountingDb";
import { exportXlsx, type TableSpec } from "../../journal/exportKit";
import { applyPatch, fetchOpenQuotations } from "./followupApi";
import { BUCKET_ORDER, DEFAULT_OPTS, allowedActions, buildPatch, buildRows, countByBucket, matchFollow, type Action, type Bucket, type FollowRow } from "./followupLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const BTN = "inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold transition-colors disabled:opacity-50";
const TH = "px-3 py-2 text-start font-bold text-slate-400 whitespace-nowrap";
const TD = "px-3 py-2 text-slate-200";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function QuotationFollowupPage() {
  const { t, isRTL } = useLang();
  const auth = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; readOnly?: boolean }) ?? { ownedShopId: null };
  const readOnly = !!auth.readOnly;
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [parties, setParties] = useState<DB.GLParty[]>([]);
  const [rowsRaw, setRowsRaw] = useState<DB.GLQuotation[]>([]);
  const [branch, setBranch] = useState<number | null>(null);
  const [q, setQ] = useState(""); const [bucket, setBucket] = useState<Bucket | "all">("all");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false);
  const today = ymd(new Date());

  useEffect(() => { let alive = true; (async () => {
    const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (!alive || !o) return;
    setOrg(o); setParties(await DB.fetchParties(o.id));
  })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const load = useCallback(async () => {
    if (!org) return; setLoading(true);
    const r = await fetchOpenQuotations(org.id, branch); if (r.error) notify.error(r.error);
    setRowsRaw(r.rows); setSel(new Set()); setLoading(false);
  }, [org, branch]);
  useEffect(() => { void load(); }, [load]);

  const pById = useMemo(() => new Map(parties.map((p) => [p.id, p] as const)), [parties]);
  const nameOf = useCallback((x: DB.GLQuotation) => x.customer_name || (x.party_id != null ? pById.get(x.party_id)?.name : "") || "", [pById]);
  const phoneOf = useCallback((x: DB.GLQuotation) => String((x.extra as { customer_phone?: string } | null)?.customer_phone || (x.party_id != null ? pById.get(x.party_id)?.phone : "") || ""), [pById]);
  const all = useMemo(() => buildRows(rowsRaw, nameOf, phoneOf, today, DEFAULT_OPTS), [rowsRaw, nameOf, phoneOf, today]);
  const counts = useMemo(() => countByBucket(all), [all]);
  const shown = useMemo(() => all.filter((r) => (bucket === "all" || r.bucket === bucket) && matchFollow(r, q)), [all, bucket, q]);
  const branchOpts = useMemo(() => (auth.branches ?? []).map((b) => ({ value: b.id, label: b.name })), [auth.branches]);
  const bTxt = (b: Bucket): string => ({
    expired: t("Expired", "منتهية الصلاحية"), accepted_open: t("Accepted, not converted", "مقبولة لم تُحوَّل"), expiring: t("Expiring soon", "تنتهي قريبًا"),
    no_reply: t("Sent, no reply", "مرسلة بلا رد"), draft_stale: t("Old drafts", "مسودات قديمة"),
  } as Record<Bucket, string>)[b];
  const bCls = (b: Bucket): string => (b === "expired" ? "bg-red-500/20 text-red-300" : b === "accepted_open" ? "bg-blue-500/20 text-blue-300" : b === "expiring" ? "bg-amber-500/20 text-amber-300" : b === "no_reply" ? "bg-orange-500/20 text-orange-300" : "bg-slate-700 text-slate-200");
  const errTxt = (e: string): string => e === "converted" ? t("Already converted.", "تم تحويله مسبقًا.") : e === "reason_required" ? t("The reason is required.", "السبب مطلوب.") : e === "days_invalid" ? t("Enter days from 1 to 365.", "أدخل عدد أيام بين 1 و365.") : e === "changed" ? t("Changed by someone else — refresh.", "تغيّر من مستخدم آخر — حدّث الصفحة.") : t("Not allowed for this status.", "غير مسموح لهذه الحالة.");

  const run = async (rows: FollowRow[], action: Action, arg?: { reason?: string; days?: number; note?: string }) => {
    if (readOnly || !rows.length) return;
    setBusy(true); let ok = 0; const fails: string[] = [];
    for (const r of rows) {
      const p = buildPatch(r.q, action, today, arg);
      if (!p.ok) { fails.push(`${r.label}: ${errTxt(p.error)}`); continue; }
      const x = await applyPatch(r.q.id, p.patch);
      if (x.ok) ok++; else fails.push(`${r.label}: ${errTxt(x.error)}`);
    }
    setBusy(false);
    if (ok) notify.success(t(`${ok} quotation(s) updated.`, `تم تحديث ${ok} عرض.`));
    if (fails.length) notify.warn(fails.slice(0, 3).join(" · ") + (fails.length > 3 ? ` (+${fails.length - 3})` : ""));
    void load();
  };
  const act = async (rows: FollowRow[], action: Action) => {
    if (action === "rejected") {
      const reason = await promptAsync({ title: t("Close / reject quotations", "إغلاق / رفض العروض"), message: t(`${rows.length} quotation(s). Enter the reason (required).`, `${rows.length} عرض. اكتب السبب (مطلوب).`) });
      if (reason == null) return; if (!reason.trim()) { notify.warn(t("The reason is required.", "السبب مطلوب.")); return; }
      return run(rows, action, { reason });
    }
    if (action === "extend") {
      const v = await promptAsync({ title: t("Extend validity", "تمديد الصلاحية"), message: t("Days to add (from the later of today or the current expiry).", "عدد الأيام المضافة (من الأحدث بين اليوم والصلاحية الحالية)."), initial: "7" });
      if (v == null) return; return run(rows, action, { days: Number(v) });
    }
    if (action === "note") {
      const v = await promptAsync({ title: t("Follow-up note", "ملاحظة متابعة"), initial: rows.length === 1 ? rows[0].note : "" });
      if (v == null) return; return run(rows, action, { note: v });
    }
    if (rows.length > 1 && !(await confirmAsync(t(`Apply to ${rows.length} quotations?`, `تطبيق على ${rows.length} عرض؟`)))) return;
    return run(rows, action);
  };

  const selRows = shown.filter((r) => sel.has(r.q.id));
  const toggleAll = (): void => setSel(selRows.length === shown.length ? new Set() : new Set(shown.map((r) => r.q.id)));
  const toggle = (id: number): void => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const spec = (): TableSpec => ({
    title: t("Quotation follow-up", "متابعة عروض الأسعار"), subtitle: today,
    cols: [{ label: t("Quotation", "العرض") }, { label: t("Date", "التاريخ") }, { label: t("Customer", "العميل") }, { label: t("Phone", "الجوال") }, { label: t("Case", "الحالة") }, { label: t("Valid until", "صالح حتى") }, { label: t("Days since", "أيام منذ"), num: true }, { label: t("Total", "الإجمالي"), num: true }, { label: t("Note", "ملاحظة") }],
    rows: shown.map((r) => [r.label, r.q.date, r.customer, r.phone, bTxt(r.bucket), r.q.valid_until ?? "", r.sinceDays, r.total, r.note]),
    totals: [t("Total", "الإجمالي"), "", "", "", "", "", "", shown.reduce((s, r) => s + r.total, 0), ""],
  });
  const has = (a: Action): boolean => selRows.length > 0 && selRows.every((r) => allowedActions(r.q).includes(a));

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto" data-testid="qfollow-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-black text-white flex items-center gap-2"><BellRing size={18} />{t("Quotation follow-up", "متابعة عروض الأسعار")}</h1>
        <div className="flex gap-1.5">
          <button className={BTN} onClick={() => void load()} disabled={loading}><RefreshCw size={13} />{t("Refresh", "تحديث")}</button>
          <button className={BTN} disabled={!shown.length} onClick={() => exportXlsx(`quotation_followup_${today}.xlsx`, spec(), isRTL)} data-testid="qf-export"><Download size={13} />Excel</button>
        </div>
      </div>
      <p className="text-[11px] text-slate-400">{t("Open quotations that need action. Sent = more than 3 days without a reply; expiring = within 3 days; old draft = over 2 days unsent. Converting to an invoice is done from the Quotation screen.", "عروض مفتوحة تحتاج إجراءً. «بلا رد»: أُرسلت منذ أكثر من 3 أيام؛ «تنتهي قريبًا»: خلال 3 أيام؛ «مسودة قديمة»: أكثر من يومين بلا إرسال. التحويل إلى فاتورة يتم من شاشة «عرض سعر».")}</p>

      <div className={`${CARD} p-4 space-y-3`}>
        <div className="flex gap-2 flex-wrap items-end">
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, customer, phone…", "ابحث بالرقم أو العميل أو الجوال…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="qf-search" />
          <div className="w-52"><label className={LABEL}>{t("Branch", "الفرع")}</label>
            <SearchSelect<number> value={branch ?? ""} onChange={(v) => setBranch(v === "" ? null : Number(v))} options={branchOpts} emptyLabel={t("All branches", "كل الفروع")} className={`${INPUT} flex items-center justify-between`} testId="qf-branch" /></div>
        </div>
        <div className="flex gap-2 flex-wrap" data-testid="qf-kpi">
          <button className={`px-3 py-2 rounded-xl text-xs font-bold border ${bucket === "all" ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-800 border-slate-700 text-slate-200"}`} onClick={() => setBucket("all")}>{t("All", "الكل")}<span className="ms-2 px-1.5 rounded-full text-[10px] bg-slate-700 text-slate-100">{all.length}</span></button>
          {BUCKET_ORDER.map((b) => (
            <button key={b} className={`px-3 py-2 rounded-xl text-xs font-bold border ${bucket === b ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-800 border-slate-700 text-slate-200"}`} onClick={() => setBucket(b)} data-testid={`qf-tab-${b}`}>
              {bTxt(b)}<span className={`ms-2 px-1.5 rounded-full text-[10px] ${counts[b].count === 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500 text-slate-900"}`}>{counts[b].count}</span></button>))}
        </div>
        {!readOnly && selRows.length > 0 && (
          <div className="flex gap-1.5 flex-wrap items-center rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2" data-testid="qf-bulk">
            <span className="text-xs text-slate-100 font-bold">{t(`${selRows.length} selected`, `محدد: ${selRows.length}`)}</span>
            {has("sent") && <button className={BTN} disabled={busy} onClick={() => void act(selRows, "sent")} data-testid="qf-bulk-sent">{t("Mark sent", "تعليم كمُرسَل")}</button>}
            {has("accepted") && <button className={BTN} disabled={busy} onClick={() => void act(selRows, "accepted")}>{t("Accepted", "تم القبول")}</button>}
            {has("extend") && <button className={BTN} disabled={busy} onClick={() => void act(selRows, "extend")}>{t("Extend validity", "تمديد الصلاحية")}</button>}
            {has("rejected") && <button className={BTN} disabled={busy} onClick={() => void act(selRows, "rejected")} data-testid="qf-bulk-close">{t("Close / reject", "إغلاق / رفض")}</button>}
          </div>
        )}
        {loading ? <div className="p-6 text-center text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div> : shown.length === 0 ? (
          <div className="p-6 text-center text-emerald-300 text-sm flex items-center justify-center gap-2" data-testid="qf-empty"><CheckCircle2 size={16} />{t("No quotations need follow-up.", "لا توجد عروض تحتاج متابعة.")}</div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs"><thead className="bg-slate-950"><tr>
              <th className={TH}>{!readOnly && <input type="checkbox" aria-label={t("Select all", "تحديد الكل")} checked={selRows.length === shown.length} onChange={toggleAll} />}</th>
              <th className={TH}>{t("Quotation", "العرض")}</th><th className={TH}>{t("Customer", "العميل")}</th><th className={TH}>{t("Phone", "الجوال")}</th><th className={TH}>{t("Case", "الحالة")}</th>
              <th className={TH}>{t("Valid until", "صالح حتى")}</th><th className={TH}>{t("Days since", "أيام منذ")}</th><th className={TH}>{t("Total", "الإجمالي")}</th><th className={TH}>{t("Actions", "إجراءات")}</th></tr></thead>
              <tbody>{shown.map((r) => { const al = allowedActions(r.q); return (
                <tr key={r.key} className="border-t border-slate-800 align-top">
                  <td className={TD}>{!readOnly && <input type="checkbox" aria-label={r.label} checked={sel.has(r.q.id)} onChange={() => toggle(r.q.id)} />}</td>
                  <td className={`${TD} font-bold`} dir="ltr">{r.label}<div className="text-[10px] text-slate-400 font-normal">{r.q.date}</div></td>
                  <td className={TD}>{r.customer || "—"}{r.note && <div className="text-[10px] text-slate-400">{r.note}</div>}</td>
                  <td className={TD} dir="ltr">{r.phone || "—"}</td>
                  <td className={TD}><span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${bCls(r.bucket)}`}>{bTxt(r.bucket)}</span></td>
                  <td className={`${TD} tabular-nums`}>{r.q.valid_until ?? "—"}{r.toExpiry != null && <div className={`text-[10px] ${r.toExpiry < 0 ? "text-red-300" : "text-slate-400"}`}>{r.toExpiry < 0 ? t(`${-r.toExpiry} d ago`, `منذ ${-r.toExpiry} يوم`) : t(`in ${r.toExpiry} d`, `بعد ${r.toExpiry} يوم`)}</div>}</td>
                  <td className={`${TD} tabular-nums`}>{r.sinceDays}</td><td className={`${TD} tabular-nums font-bold`}>{fmt(r.total)}</td>
                  <td className={TD}>{!readOnly && <div className="flex gap-1 flex-wrap">
                    {al.includes("sent") && <button className={BTN} disabled={busy} onClick={() => void act([r], "sent")}>{t("Sent", "أُرسل")}</button>}
                    {al.includes("accepted") && <button className={BTN} disabled={busy} onClick={() => void act([r], "accepted")}>{t("Accepted", "قُبل")}</button>}
                    {al.includes("extend") && <button className={BTN} disabled={busy} onClick={() => void act([r], "extend")}>{t("Extend", "تمديد")}</button>}
                    {al.includes("note") && <button className={BTN} disabled={busy} onClick={() => void act([r], "note")}>{t("Note", "ملاحظة")}</button>}
                    {al.includes("rejected") && <button className={BTN} disabled={busy} onClick={() => void act([r], "rejected")}>{t("Close", "إغلاق")}</button>}
                  </div>}</td></tr>); })}</tbody></table>
          </div>
        )}
      </div>
    </div>
  );
}
