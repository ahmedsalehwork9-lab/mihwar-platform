// =============================================================
// src/pages/accounting/journal/NewAccountDialog.tsx
// إضافة حساب جديد (حساب حركة) من داخل شاشة القيود دون مغادرتها.
// الكود يُقترح تلقائيًا تحت الأب المختار ويمكن تعديله، ونوع الحساب يُورَّث من الأب.
// نفس قواعد دليل الحسابات: الأب الذي عليه حركة يُرفض، والأب النظيف يتحوّل تجميعيًا.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { Plus, Save, X } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { notify } from "../../../components/Toaster";
import * as DB from "../../lib/accountingDb";
import type { GLAccount } from "../../lib/accountingDb";
import { nextChildCode } from "../chart/chartLogic";
import { checkParent, createLinkedAccount, existingNames, makeGroup } from "../chart/linkedAccountApi";
import { DEFAULT_CREDIT_DAYS, blockedMessage, partyKindOfParent, validateLinked, type LinkedErr, type LinkedInput } from "../chart/linkedAccountLogic";

type Props = { orgId: number; accounts: GLAccount[]; ar: boolean; onClose: () => void; onSaved: (code: string) => void | Promise<void> };
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-400 font-bold mb-1 block";

export default function NewAccountDialog({ orgId, accounts, ar, onClose, onSaved }: Props) {
  const T = (en: string, a: string): string => (ar ? a : en);
  const [name, setName] = useState(""); const [nameEn, setNameEn] = useState(""); const [parentId, setParentId] = useState<number | "">("");
  const [code, setCode] = useState(""); const [codeTouched, setCodeTouched] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [asParty, setAsParty] = useState(true); const [credit, setCredit] = useState(String(DEFAULT_CREDIT_DAYS));
  // نتيجة فحص الحساب الأب فور اختياره (نفس قواعد دليل الحسابات)
  const [pstate, setPstate] = useState<{ kind: "idle" | "checking" | "ok" | "convert" | "blocked" | "error"; msg: string }>({ kind: "idle", msg: "" });
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a] as const)), [accounts]);
  const parent = parentId === "" ? undefined : byId.get(parentId);
  const partyKind = useMemo(() => partyKindOfParent(parent, accounts), [parent, accounts]);
  const opts = useMemo(() => accounts.filter((a) => a.is_active !== false).sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true })).map((a) => ({ value: a.id, label: ar ? a.name : a.name_en || a.name, hint: a.code, keywords: `${a.name} ${a.name_en || ""}` })), [accounts, ar]);
  useEffect(() => { if (!codeTouched && parent) setCode(nextChildCode(accounts, parent.id)); }, [parent, accounts, codeTouched]);
  useEffect(() => {
    if (!parent) { setPstate({ kind: "idle", msg: "" }); return; }
    let live = true; setPstate({ kind: "checking", msg: "" });
    void checkParent(orgId, parent).then((chk) => {
      if (!live) return;
      if ("error" in chk) { setPstate({ kind: "error", msg: T("Could not check the parent account: ", "تعذّر فحص الحساب الأب: ") + chk.error }); return; }
      if (!chk.decision.ok) { const m = blockedMessage(chk.decision.reason, chk.usage, ar); setPstate({ kind: "blocked", msg: m }); notify.warn(m); return; }
      if (chk.decision.convert) { setPstate({ kind: "convert", msg: T("This parent has no postings, so it will become a group account when you save.", "هذا الحساب الأب نظيف (بلا حركات)، وسيتحوّل إلى حساب تجميعي عند الحفظ.") }); return; }
      setPstate({ kind: "ok", msg: T("Parent account is a group — OK.", "الحساب الأب تجميعي — مناسب.") });
    });
    return () => { live = false; };
  }, [parentId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) { e.stopPropagation(); onClose(); } }; window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true); }, [busy, onClose]);

  const save = async () => {
    const nm = name.trim(); const cd = code.trim();
    if (!nm) { setErr(T("Enter the account name", "أدخل اسم الحساب")); return; }
    if (!parent) { setErr(T("Pick the parent account", "اختر الحساب الأب")); return; }
    if (!cd) { setErr(T("Enter the account code", "أدخل كود الحساب")); return; }
    if (accounts.some((a) => a.code === cd)) { setErr(T(`Code ${cd} already exists`, `الكود ${cd} مستخدم مسبقًا`)); return; }
    setBusy(true); setErr("");
    const chk = await checkParent(orgId, parent);
    if ("error" in chk) { setBusy(false); setErr(T("Could not check the parent account: ", "تعذّر فحص الحساب الأب: ") + chk.error); return; }
    if (!chk.decision.ok) { setBusy(false); setErr(blockedMessage(chk.decision.reason, chk.usage, ar)); return; }
    if (partyKind && asParty) {
      // عميل/مورد: ننشئ الحساب والطرف معًا بمدة الائتمان حتى يظهر في أعمار الديون بتاريخ الاستحقاق
      const li: LinkedInput = { kind: partyKind, name: nm, nameEn, parent, code: cd, phone: "", tax: "", creditDays: credit.trim(), branchId: null, openingBalance: "", bankName: "", accountNumber: "", iban: "" };
      const existing = await existingNames(orgId, partyKind);
      const bad = validateLinked(li, accounts, existing);
      const M: Partial<Record<LinkedErr, string>> = { partyDup: T("A party with this name already exists — pick it from the parties list instead.", "يوجد طرف بنفس الاسم — اختره من قائمة العملاء/الموردين."), credit: T("Credit days must be a whole number between 0 and 3650.", "مدة الائتمان عدد صحيح بين 0 و3650."), accDup: T("An account with this name already exists under the parent.", "يوجد حساب بنفس الاسم تحت هذا الأب."), codeDup: T(`Code ${cd} already exists`, `الكود ${cd} مستخدم مسبقًا`) };
      if (bad) { setBusy(false); setErr(M[bad] ?? T("Check the entered data.", "راجع البيانات المدخلة.")); return; }
      const cr = await createLinkedAccount(li, orgId);
      if (!cr.ok) { setBusy(false); setErr(T("Save failed: ", "تعذّر الحفظ: ") + cr.error); return; }
      if (cr.convertFailed) notify.warn(T("The account was saved, but converting the parent to a group failed. Edit the parent in the chart of accounts.", "تم حفظ الحساب لكن تعذّر تحويل الأب إلى تجميعي. عدّله من دليل الحسابات."));
      await onSaved(cd); setBusy(false);
      notify.success(T("Account and party added — it will appear in the aging report", "تمت إضافة الحساب والطرف — سيظهر في تقرير أعمار الديون"));
      onClose(); return;
    }
    const r = await DB.upsertAccount({ organization_id: orgId, code: cd, name: nm, name_en: nameEn.trim() || null, type: parent.type, is_group: false, is_active: true, parent_id: parent.id } as Partial<GLAccount>);
    if (!r.ok) { setBusy(false); setErr(T("Save failed: ", "تعذّر الحفظ: ") + (r.error || "")); return; }
    if (chk.decision.convert && !(await makeGroup(orgId, parent.id))) notify.warn(T("The account was saved, but converting the parent to a group failed. Edit the parent in the chart of accounts.", "تم حفظ الحساب لكن تعذّر تحويل الأب إلى حساب تجميعي. عدّل الأب من دليل الحسابات."));
    await onSaved(cd); setBusy(false);
    notify.success(T("Account added", "تمت إضافة الحساب"));
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={T("New account", "حساب جديد")} dir={ar ? "rtl" : "ltr"} data-testid="new-acc-dialog">
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" onClick={() => !busy && onClose()} aria-hidden="true" />
      <div className="relative w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-5">
        <div className="flex items-center justify-between mb-4"><h3 className="text-white font-black text-base flex items-center gap-2"><Plus size={16} className="text-blue-400" />{T("New account", "حساب جديد")}</h3><button type="button" onClick={onClose} disabled={busy} aria-label={T("Close", "إغلاق")} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"><X size={16} /></button></div>
        <div className="space-y-3">
          <div><label className={LABEL}>{T("Parent account", "الحساب الأب")}</label><SearchSelect<number> value={parentId} onChange={(v) => { setParentId(v === "" ? "" : Number(v)); setCodeTouched(false); }} options={opts} emptyLabel={T("— select —", "— اختر —")} className={`${INPUT} flex items-center justify-between gap-2 text-start`} testId="na-parent" /></div>
          <div><label className={LABEL}>{T("Account name", "اسم الحساب")}</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={INPUT} maxLength={120} data-testid="na-name" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={LABEL}>{T("Code", "الكود")}</label><input value={code} onChange={(e) => { setCode(e.target.value); setCodeTouched(true); }} dir="ltr" className={INPUT} data-testid="na-code" /></div>
            <div><label className={LABEL}>{T("English name (optional)", "الاسم الإنجليزي (اختياري)")}</label><input value={nameEn} onChange={(e) => setNameEn(e.target.value)} dir="ltr" className={INPUT} maxLength={120} /></div>
          </div>
          {parent && !codeTouched && code && <div className="text-[11px] text-emerald-300" data-testid="na-code-hint">{T(`Code ${code} was generated automatically under the parent account.`, `تم توليد الكود ${code} تلقائيًا تحت الحساب الأب.`)}</div>}
          {pstate.kind === "blocked" && <div role="alert" className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2" data-testid="na-blocked">{pstate.msg}</div>}
          {pstate.kind === "error" && <div role="alert" className="text-[11px] text-amber-300">{pstate.msg}</div>}
          {pstate.kind === "convert" && <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2" data-testid="na-convert">{pstate.msg}</div>}
          {parent && pstate.kind !== "blocked" && <div className="text-[11px] text-slate-400">{T("Type is inherited from the parent. The new account accepts entries (posting account).", "النوع يُورَّث من الحساب الأب، والحساب الجديد حساب حركة يقبل القيود.")}</div>}
          {partyKind && pstate.kind !== "blocked" && (
            <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 space-y-2" data-testid="na-party">
              <label className="flex items-center gap-2 text-xs text-slate-200 font-bold cursor-pointer"><input type="checkbox" checked={asParty} onChange={(e) => setAsParty(e.target.checked)} data-testid="na-as-party" />{partyKind === "customer" ? T("Register as a customer in the aging report", "تسجيله كعميل في تقرير أعمار الديون") : T("Register as a supplier in the aging report", "تسجيله كمورد في تقرير أعمار الديون")}</label>
              {asParty && (<div>
                <label className={LABEL} htmlFor="na-credit">{T("Credit period (days)", "فترة الائتمان (أيام)")}</label>
                <input id="na-credit" type="number" min={0} max={3650} step={1} inputMode="numeric" dir="ltr" value={credit} onChange={(e) => setCredit(e.target.value)} placeholder={String(DEFAULT_CREDIT_DAYS)} className={INPUT} data-testid="na-credit" />
                <div className="mt-1 text-[11px] text-slate-400">{T("Due date = entry date + credit days. Default 30 days — change it, or enter 0 for due immediately. Unpaid amounts are aged from the due date.", "تاريخ الاستحقاق = تاريخ القيد + أيام الائتمان. الافتراضي 30 يومًا — عدّلها، أو اكتب 0 للاستحقاق الفوري. وتُصنَّف المبالغ غير المسددة بالتأخير من تاريخ الاستحقاق.")}</div>
              </div>)}
            </div>)}
          {err && <div role="alert" className="text-red-400 text-xs">{err}</div>}
        </div>
        <div className="flex gap-2 mt-4"><button type="button" onClick={() => void save()} disabled={busy || pstate.kind === "blocked" || pstate.kind === "checking"} data-testid="na-save" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0a58ca] hover:bg-[#084298] text-[#fff] font-bold text-xs disabled:opacity-50"><Save size={14} /> {busy ? "…" : T("Save and use", "حفظ واستخدام")}</button>
          <button type="button" onClick={onClose} disabled={busy} className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-bold text-xs">{T("Cancel", "إلغاء")}</button></div>
      </div>
    </div>
  );
}
