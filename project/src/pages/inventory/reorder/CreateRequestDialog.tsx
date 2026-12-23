// =============================================================
// CreateRequestDialog.tsx — إرسال طلب إعادة الطلب لفرع: كميات قابلة للتعديل وملاحظات. الخادم يعيد التحقق من كل شيء.
// =============================================================
import { useMemo, useState } from "react";
import { X, Send } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { checkDraft, type DraftLine } from "./requestsLogic";
import { createRequest } from "./requestsApi";
import { localizeRpcError } from "./requestsLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Props = { orgId: number; branchId: number; branchName: string; lines: DraftLine[]; onClose: () => void; onSent: (label: string) => void };

export default function CreateRequestDialog({ orgId, branchId, branchName, lines, onClose, onSent }: Props) {
  const { t, lang } = useLang();
  const [rows, setRows] = useState<DraftLine[]>(lines);
  const [notes, setNotes] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const chk = useMemo(() => checkDraft(rows), [rows]);
  const setQty = (id: number, v: string): void => setRows((p) => p.map((r) => (r.productId === id ? { ...r, qty: v } : r)));
  const drop = (id: number): void => setRows((p) => p.filter((r) => r.productId !== id));
  const send = async (): Promise<void> => {
    if (busy || chk.invalid > 0 || chk.payload.length === 0) return;
    setBusy(true); setErr(null);
    const r = await createRequest(orgId, branchId, chk.payload, notes);
    setBusy(false);
    if (r.error) { setErr(localizeRpcError(r.error, lang === "en" ? "en" : "ar")); return; }
    onSent(`RR-${r.year}-${String(r.no ?? 0).padStart(4, "0")}`);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" data-testid="rr-create">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-slate-800">
          <h2 className="text-base font-black text-slate-100">{t("Send reorder request", "إرسال طلب إعادة الطلب")} — {branchName}</h2>
          <button className={BTN} onClick={onClose} aria-label={t("Close", "إغلاق")}><X size={14} /></button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <p className="text-xs text-slate-400">{t("Adjust quantities if needed, then send to procurement for approval. One pending request per branch.", "عدّل الكميات إن لزم ثم أرسل الطلب للمشتريات للاعتماد. يُسمح بطلب معلّق واحد لكل فرع.")}</p>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2">{t("On hand", "الرصيد")}</th><th className="p-2">{t("Suggested", "المقترح")}</th><th className="p-2 w-32">{t("Requested qty", "الكمية المطلوبة")}</th><th className="p-2">{t("Est. value", "القيمة التقديرية")}</th><th className="p-2 w-8" />
              </tr></thead>
              <tbody>
                {rows.map((r) => { const bad = chk.payload.every((p) => p.product_id !== r.productId); const q = Number(r.qty); return (
                  <tr key={r.productId} className="border-t border-slate-800">
                    <td className="p-2"><span className="font-mono text-slate-400" dir="ltr">{r.code}</span> {r.name}</td>
                    <td className="p-2 text-center tabular-nums">{r.onHand}</td><td className="p-2 text-center tabular-nums">{r.suggested}</td>
                    <td className="p-2"><input type="number" min={0} step="any" className={`${INPUT} ${bad ? "!border-red-500" : ""}`} value={r.qty} onChange={(e) => setQty(r.productId, e.target.value)} data-testid="rr-qty" aria-invalid={bad} aria-label={t("Requested qty", "الكمية المطلوبة")} /></td>
                    <td className="p-2 text-center tabular-nums">{bad ? "—" : money(q * r.cost)}</td>
                    <td className="p-2"><button className="text-slate-400 hover:text-red-400" onClick={() => drop(r.productId)} aria-label={t("Remove", "إزالة")}><X size={14} /></button></td>
                  </tr>); })}
                {!rows.length && <tr><td colSpan={6} className="p-4 text-center text-slate-500">{t("No items.", "لا توجد أصناف.")}</td></tr>}
              </tbody>
            </table>
          </div>
          <label className="block text-[11px] font-bold text-slate-400">{t("Notes (optional)", "ملاحظات (اختياري)")}
            <textarea className={`${INPUT} mt-1`} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="rr-notes" />
          </label>
          {chk.invalid > 0 && <div className="text-xs text-amber-300" data-testid="rr-invalid">{t(`${chk.invalid} line(s) have an invalid quantity — fix or remove them.`, `${chk.invalid} سطر بكمية غير صالحة — صحّحها أو أزلها.`)}</div>}
          {err && <div className="text-xs text-red-400" data-testid="rr-error" role="alert">{err}</div>}
        </div>
        <div className="flex items-center justify-between gap-2 p-4 border-t border-slate-800">
          <div className="text-xs text-slate-300">{t("Items", "الأصناف")}: <b className="tabular-nums">{chk.payload.length}</b> · {t("Est. total", "الإجمالي التقديري")}: <b className="tabular-nums">{money(chk.value)}</b></div>
          <button className={`${BTN} !bg-blue-600 hover:!bg-blue-500`} onClick={() => void send()} disabled={busy || chk.invalid > 0 || chk.payload.length === 0} data-testid="rr-send"><Send size={13} />{busy ? t("Sending…", "جارٍ الإرسال…") : t("Send request", "إرسال الطلب")}</button>
        </div>
      </div>
    </div>
  );
}
