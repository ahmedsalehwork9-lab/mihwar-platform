// =============================================================
// RequestsPanel.tsx — طلبات إعادة الطلب: قائمة بالحالة والفرع وبحث ذكي، تفاصيل الأصناف، اعتماد/رفض/إلغاء.
// الأزرار تُعرض بحسب الصلاحية للتسهيل فقط؛ الإنفاذ الحقيقي في الدوال على الخادم.
// =============================================================
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, RefreshCw, X, Ban } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import SearchSelect from "../../../components/ui/SearchSelect";
import { smartMatch } from "../../lib/smartSearch";
import { cancelRequest, decideRequest, fetchRequests } from "./requestsApi";
import { STATUSES, STATUS_LABEL, canCancelRequest, filterRequests, localizeRpcError, pendingCount, reqNumber, type ReorderRequest, type ReqStatus } from "./requestsLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (s: string | null): string => (s ? s.slice(0, 10) : "—");

type Props = { orgId: number; branches: { id: number; name: string }[]; uid: string | null; canCreate: boolean; canApprove: boolean; reloadKey: number; onChanged: (pending: number) => void };

export default function RequestsPanel({ orgId, branches, uid, canCreate, canApprove, reloadKey, onChanged }: Props) {
  const { t, lang } = useLang();
  const l2 = lang === "en" ? "en" : "ar";
  const names = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const bname = useCallback((id: number): string => names.get(id) ?? `#${id}`, [names]);
  const [rows, setRows] = useState<ReorderRequest[]>([]); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [status, setStatus] = useState<"all" | ReqStatus>("pending"); const [branch, setBranch] = useState<number | null>(null); const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null); const [ask, setAsk] = useState<{ id: number; kind: "reject" | "cancel" } | null>(null); const [reason, setReason] = useState(""); const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); const r = await fetchRequests(orgId); setBusy(false);
    if (r.error) { setMsg({ ok: false, text: r.error }); return; }
    setRows(r.rows); onChanged(pendingCount(r.rows));
  }, [orgId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load, reloadKey]);

  const shown = useMemo(() => filterRequests(rows, { status, branch }, q, bname, smartMatch), [rows, status, branch, q, bname]);

  const run = async (fn: () => Promise<{ error?: string }>, okText: string): Promise<void> => {
    if (acting) return; setActing(true); setMsg(null);
    const r = await fn(); setActing(false);
    if (r.error) { setMsg({ ok: false, text: localizeRpcError(r.error, l2) }); return; }
    setMsg({ ok: true, text: okText }); setAsk(null); setReason(""); await load();
  };

  return (
    <div className="space-y-3" data-testid="rr-panel">
      <div className="flex gap-2 flex-wrap items-center">
        <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, branch, item…", "ابحث بالرقم أو الفرع أو الصنف…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="rr-search" />
        <div className="w-48"><SearchSelect<number> value={branch ?? ""} onChange={(v) => setBranch(v === "" ? null : Number(v))} options={branches.map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("All branches", "كل الفروع")} /></div>
        {(["all", ...STATUSES] as const).map((s) => <button key={s} className={`${BTN} ${status === s ? "!bg-blue-600" : ""}`} onClick={() => setStatus(s)} data-testid={`rr-st-${s}`}>{s === "all" ? t("All", "الكل") : STATUS_LABEL[s][l2]}</button>)}
        <button className={BTN} onClick={() => void load()} disabled={busy} data-testid="rr-refresh"><RefreshCw size={13} className={busy ? "animate-spin" : ""} />{t("Refresh", "تحديث")}</button>
      </div>
      {msg && <div role="alert" data-testid="rr-msg" className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-400"}`}>{msg.text}</div>}
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-xs text-slate-200">
          <thead className="bg-slate-800/60 text-slate-400"><tr>
            <th className="p-2 w-8" /><th className="p-2 text-start">{t("No.", "الرقم")}</th><th className="p-2 text-start">{t("Branch", "الفرع")}</th><th className="p-2">{t("Date", "التاريخ")}</th><th className="p-2">{t("Items", "الأصناف")}</th>
            <th className="p-2">{t("Est. value", "القيمة التقديرية")}</th><th className="p-2">{t("Status", "الحالة")}</th><th className="p-2 text-start">{t("Actions", "إجراءات")}</th>
          </tr></thead>
          <tbody>
            {busy && !rows.length && <tr><td colSpan={8} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
            {!busy && !shown.length && <tr><td colSpan={8} className="p-6 text-center text-slate-500" data-testid="rr-empty">{t("No requests.", "لا توجد طلبات.")}</td></tr>}
            {shown.map((r) => {
              const isOpen = open === r.id; const canCx = canCancelRequest(r, uid, canCreate, canApprove); const pend = r.status === "pending";
              return (
                <Fragment key={r.id}>
                  <tr className="border-t border-slate-800" data-testid="rr-row">
                    <td className="p-2"><button className="text-slate-400" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen} aria-label={t("Details", "التفاصيل")}>{isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button></td>
                    <td className="p-2 font-mono" dir="ltr">{reqNumber(r)}</td><td className="p-2">{bname(r.branchId)}</td><td className="p-2 text-center tabular-nums">{day(r.createdAt)}</td>
                    <td className="p-2 text-center tabular-nums">{r.itemsCount}</td><td className="p-2 text-center tabular-nums">{money(r.estValue)}</td>
                    <td className="p-2 text-center"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_LABEL[r.status].tone}`}>{STATUS_LABEL[r.status][l2]}</span></td>
                    <td className="p-2"><div className="flex gap-1.5 flex-wrap">
                      {pend && canApprove && <button className={`${BTN} !bg-emerald-600 hover:!bg-emerald-500`} disabled={acting} onClick={() => void run(() => decideRequest(orgId, r.id, "approve", ""), t("Request approved.", "تم اعتماد الطلب."))} data-testid="rr-approve"><Check size={13} />{t("Approve", "اعتماد")}</button>}
                      {pend && canApprove && <button className={BTN} disabled={acting} onClick={() => { setAsk({ id: r.id, kind: "reject" }); setReason(""); }} data-testid="rr-reject"><X size={13} />{t("Reject", "رفض")}</button>}
                      {canCx && <button className={BTN} disabled={acting} onClick={() => { setAsk({ id: r.id, kind: "cancel" }); setReason(""); }} data-testid="rr-cancel"><Ban size={13} />{t("Cancel", "إلغاء")}</button>}
                    </div></td>
                  </tr>
                  {ask?.id === r.id && (
                    <tr className="border-t border-slate-800 bg-slate-950/40"><td colSpan={8} className="p-3">
                      <div className="flex gap-2 flex-wrap items-end">
                        <label className="flex-1 min-w-[220px] text-[11px] font-bold text-slate-400">{ask.kind === "reject" ? t("Rejection reason (required)", "سبب الرفض (مطلوب)") : t("Cancellation reason (optional)", "سبب الإلغاء (اختياري)")}
                          <input className={`${INPUT} mt-1`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-testid="rr-reason" />
                        </label>
                        <button className={`${BTN} !bg-blue-600`} disabled={acting || (ask.kind === "reject" && !reason.trim())} data-testid="rr-confirm"
                          onClick={() => void run(() => (ask.kind === "reject" ? decideRequest(orgId, r.id, "reject", reason) : cancelRequest(orgId, r.id, reason)), ask.kind === "reject" ? t("Request rejected.", "تم رفض الطلب.") : t("Request cancelled.", "تم إلغاء الطلب."))}>{t("Confirm", "تأكيد")}</button>
                        <button className={BTN} onClick={() => setAsk(null)}>{t("Back", "رجوع")}</button>
                      </div>
                    </td></tr>
                  )}
                  {isOpen && (
                    <tr className="border-t border-slate-800 bg-slate-950/30"><td colSpan={8} className="p-3 space-y-2" data-testid="rr-details">
                      {r.notes && <div className="text-xs text-slate-300">{t("Notes", "ملاحظات")}: {r.notes}</div>}
                      {r.status !== "pending" && <div className="text-xs text-slate-300">{t("Decision", "القرار")}: {day(r.decidedAt)}{r.reason ? ` — ${r.reason}` : ""}</div>}
                      <table className="w-full text-[11px] text-slate-200">
                        <thead className="text-slate-400"><tr><th className="p-1 text-start">{t("Item", "الصنف")}</th><th className="p-1">{t("On hand", "الرصيد")}</th><th className="p-1">{t("Reorder level", "حد الطلب")}</th><th className="p-1">{t("Suggested", "المقترح")}</th><th className="p-1">{t("Requested", "المطلوب")}</th><th className="p-1">{t("Value", "القيمة")}</th></tr></thead>
                        <tbody>{r.items.map((i) => (
                          <tr key={i.productId} className="border-t border-slate-800"><td className="p-1"><span className="font-mono text-slate-400" dir="ltr">{i.code}</span> {i.name}</td>
                            <td className="p-1 text-center tabular-nums">{i.onHand}</td><td className="p-1 text-center tabular-nums">{i.reorderLevel ?? "—"}</td><td className="p-1 text-center tabular-nums">{i.suggested}</td>
                            <td className="p-1 text-center tabular-nums font-bold">{i.qty}</td><td className="p-1 text-center tabular-nums">{money(i.qty * i.cost)}</td></tr>))}</tbody>
                      </table>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
