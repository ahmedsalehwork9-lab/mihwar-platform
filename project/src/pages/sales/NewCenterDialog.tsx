// =============================================================
// src/pages/sales/NewCenterDialog.tsx
// إضافة فئة / مركز جديد (طرف عميل بحساب ذمة خاص يتبعه عملاء فرعيون) مباشرةً من شاشة الفاتورة.
// =============================================================
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import * as DB from "../lib/accountingDb";
import type { GLAccount, GLParty } from "../lib/accountingDb";
import { ensurePartyAccount } from "../lib/partyAutoAccount";
import { notify } from "../../components/Toaster";
import { useLang } from "../../context/LanguageContext";

type Props = { orgId: number; branchId: number | null; accounts: GLAccount[]; parties: GLParty[]; onClose: () => void; onCreated: (center: GLParty) => void; inputCls: string; labelCls: string };

export default function NewCenterDialog({ orgId, branchId, accounts, parties, onClose, onCreated, inputCls, labelCls }: Props): JSX.Element {
  const { t } = useLang();
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [tax, setTax] = useState(""); const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); const h = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);

  const save = async (): Promise<void> => {
    const nm = name.trim();
    if (!nm) { notify(t("Enter the category / center name.", "أدخل اسم الفئة / المركز.")); return; }
    if (parties.some((p) => p.type === "customer" && p.name.trim() === nm)) { notify(t("A customer with this name already exists — pick it from the list.", "يوجد عميل بهذا الاسم — اخترْه من القائمة.")); return; }
    setBusy(true);
    const r = await DB.upsertParty({ organization_id: orgId, branch_id: branchId, type: "customer", name: nm, account_id: null, parent_id: null, credit_days: 0, phone: phone.trim() || null, tax_number: tax.trim() || null, address: null, notes: null, is_active: true } as Partial<GLParty>);
    if (!r.ok) { setBusy(false); notify(t("Could not save: ", "تعذّر الحفظ: ") + (r.error ?? "")); return; }
    const all = await DB.fetchParties(orgId);
    const created = all.filter((p) => p.type === "customer" && p.name.trim() === nm).sort((a, b) => b.id - a.id)[0];
    if (!created) { setBusy(false); notify(t("Saved, but could not reload — refresh the page.", "تم الحفظ لكن تعذّر التحميل — حدّث الصفحة.")); return; }
    const er = await ensurePartyAccount(orgId, created, accounts, all);
    setBusy(false);
    if (!er.ok) { notify(t("Center saved without a ledger account: ", "حُفظ المركز بلا حساب في الدليل: ") + er.error); onCreated(created); onClose(); return; }
    notify(t("Center created with its own ledger account", "تم إنشاء المركز وحساب ذمة خاص به"));
    onCreated({ ...created, account_id: er.accountId }); onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="new-center-dialog" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-bold">{t("New category / center", "فئة / مركز جديد")}</h3><button type="button" onClick={onClose} className="text-slate-400 hover:text-white" aria-label="close"><X size={18} /></button></div>
        <div><label className={labelCls}>{t("Name", "الاسم")} *</label><input ref={ref} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} data-testid="center-name" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={labelCls}>{t("Phone", "الجوال")}</label><input className={inputCls} dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div><label className={labelCls}>{t("VAT No", "الرقم الضريبي")}</label><input className={inputCls} dir="ltr" value={tax} onChange={(e) => setTax(e.target.value)} /></div>
        </div>
        <div className="text-[11px] text-slate-400">{t("A ledger account is created for the center automatically; its customers post to it.", "يُنشأ للمركز حساب ذمة تلقائيًا، وتُقيَّد عليه فواتير عملائه.")}</div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-bold">{t("Cancel", "إلغاء")}</button>
          <button type="button" disabled={busy} onClick={() => void save()} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold disabled:opacity-40" data-testid="center-save">{busy ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")}</button></div>
      </div>
    </div>
  );
}
