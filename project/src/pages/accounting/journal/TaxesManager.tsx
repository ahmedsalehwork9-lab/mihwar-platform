// =============================================================
// src/pages/accounting/journal/TaxesManager.tsx
// إعداد ضرائب القيود اليدوية: الاسم، النسبة، «شاملة السعر»، حساب المدخلات/المخرجات. تعطيل بدل الحذف.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Percent, Plus, Save, X, Pencil, EyeOff, Eye } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import SearchSelect from "../../../components/ui/SearchSelect";
import { notify } from "../../../components/Toaster";
import type { GLAccount } from "../../lib/accountingDb";
import { suggestVatAccounts, type TaxDef, type TaxKind } from "../ledger/journalTaxLogic";
import { fetchTaxes, saveTax, validateTax, type TaxInput } from "../ledger/taxApi";
import { normalizeDigits } from "./money";
import { PBTN, PBTN_BLUE, PIN, PLBL } from "./JournalPanels";

type Props = { orgId: number; postable: GLAccount[]; defaultRate: number; onClose: () => void; onChanged: () => void };
type Form = { id?: number; name: string; rate: string; price_included: boolean; kind: TaxKind; vat: number | ""; is_active: boolean };
const BLANK: Form = { name: "", rate: "15", price_included: false, kind: "sales", vat: "", is_active: true };

export default function TaxesManager({ orgId, postable, defaultRate, onClose, onChanged }: Props) {
  const { lang } = useLang(); const ar = lang === "ar"; const T = (en: string, a: string) => (ar ? a : en);
  const [taxes, setTaxes] = useState<TaxDef[]>([]); const [missing, setMissing] = useState(false); const [loading, setLoading] = useState(true);
  const [f, setF] = useState<Form | null>(null); const [saving, setSaving] = useState(false); const [err, setErr] = useState("");
  const load = useCallback(async () => { setLoading(true); const r = await fetchTaxes(orgId, true); setTaxes(r.taxes); setMissing(r.missing); setLoading(false); }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  const accOpts = useMemo(() => postable.map((a) => ({ value: a.id, label: a.name, hint: a.code })), [postable]);
  const accName = (id: number | null) => { const a = postable.find((x) => x.id === id); return a ? `${a.code} · ${a.name}` : "—"; };

  const edit = (t: TaxDef) => { setErr(""); setF({ id: Number(t.id), name: t.name, rate: String(t.rate), price_included: !!t.price_included, kind: t.kind, vat: t.vat_account_id ?? "", is_active: t.is_active !== false }); };
  const submit = async () => {
    if (!f) return;
    const input: TaxInput = { id: f.id, name: f.name, rate: Number(normalizeDigits(f.rate)), price_included: f.price_included, kind: f.kind, vat_account_id: f.vat === "" ? null : Number(f.vat), is_active: f.is_active };
    const bad = validateTax(input);
    if (bad) { setErr(bad === "name" ? T("Enter a tax name", "أدخل اسم الضريبة") : bad === "rate" ? T("Rate must be between 0 and 100", "النسبة بين 0 و100") : T("Pick the VAT account", "اختر حساب ضريبة القيمة المضافة")); return; }
    setSaving(true); const r = await saveTax(orgId, input); setSaving(false);
    if (!r.ok) { setErr(r.error === "no_permission" ? T("You do not have permission to save taxes", "ليس لديك صلاحية حفظ الضرائب") : (r.error || "")); return; }
    notify.success(T("Tax saved", "تم حفظ الضريبة")); setF(null); await load(); onChanged();
  };
  const toggle = async (t: TaxDef) => {
    const r = await saveTax(orgId, { id: Number(t.id), name: t.name, rate: t.rate, price_included: t.price_included, kind: t.kind, vat_account_id: t.vat_account_id, is_active: t.is_active === false });
    if (!r.ok) { notify.error(r.error || T("Failed", "تعذّر التنفيذ")); return; } await load(); onChanged();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" dir={ar ? "rtl" : "ltr"} role="dialog" aria-modal="true" aria-label={T("Taxes", "الضرائب")} data-testid="taxes-manager">
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-white font-black text-lg flex items-center gap-2"><Percent size={18} className="text-blue-400" aria-hidden="true" />{T("Journal entry taxes", "ضرائب القيود اليدوية")}</h3>
          <button type="button" onClick={onClose} aria-label={T("Close", "إغلاق")} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"><X size={18} /></button>
        </div>
        {missing && <div role="alert" className="mb-3 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs">{T("The taxes table is not set up yet. Apply the proposed migration first.", "جدول الضرائب غير مُفعّل بعد في قاعدة البيانات. يلزم تطبيق الـ migration المقترح أولًا.")}</div>}
        {!f && <>
          <div className="space-y-2" data-testid="tax-list">
            {loading ? <div className="text-slate-400 text-sm py-6 text-center">…</div> : taxes.length === 0 ? <div className="text-slate-400 text-sm py-6 text-center">{T("No custom taxes yet. The four ready options (sales / purchases × included / excluded) are always available on the line.", "لا توجد ضرائب مضافة بعد. الخيارات الأربعة الجاهزة (مبيعات/مشتريات × شاملة/غير شاملة) متاحة دائمًا على السطر.")}</div> :
              taxes.map((t) => (
                <div key={t.id} className={`rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex items-center justify-between gap-3 ${t.is_active === false ? "opacity-60" : ""}`} data-testid={`tax-row-${t.id}`}>
                  <div className="min-w-0">
                    <div className="text-white font-bold text-sm">{t.name} <span className="font-mono text-blue-300" dir="ltr">{t.rate}%</span>
                      <span className={`ms-2 text-[10px] px-2 py-0.5 rounded-full border ${t.price_included ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-slate-700 text-slate-300"}`}>{t.price_included ? T("Price included", "شاملة السعر") : T("Price excluded", "غير شاملة")}</span>
                      {t.is_active === false && <span className="ms-2 text-[10px] text-slate-400">({T("disabled", "معطّلة")})</span>}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{t.kind === "sales" ? T("Sales → output VAT", "مبيعات ← ضريبة المخرجات") : T("Purchases → input VAT", "مشتريات ← ضريبة المدخلات")}: {accName(t.vat_account_id)}</div>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button type="button" onClick={() => edit(t)} aria-label={T("Edit", "تعديل")} className="w-8 h-8 rounded-lg bg-slate-700/40 text-slate-300 hover:bg-slate-700 flex items-center justify-center"><Pencil size={14} /></button>
                    <button type="button" onClick={() => void toggle(t)} aria-label={t.is_active === false ? T("Enable", "تفعيل") : T("Disable", "تعطيل")} title={t.is_active === false ? T("Enable", "تفعيل") : T("Disable", "تعطيل")} className="w-8 h-8 rounded-lg bg-slate-700/40 text-slate-300 hover:bg-slate-700 flex items-center justify-center">{t.is_active === false ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                  </div>
                </div>))}
          </div>
          <div className="mt-4"><button type="button" onClick={() => { setErr(""); setF({ ...BLANK, rate: String(defaultRate), vat: suggestVatAccounts(postable).output ?? "" }); }} disabled={missing} className={PBTN_BLUE} data-testid="tax-add"><Plus size={14} /> {T("New tax", "ضريبة جديدة")}</button></div>
        </>}
        {f && (
          <div className="space-y-3" data-testid="tax-form">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2"><label className={PLBL}>{T("Tax name", "اسم الضريبة")}</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={PIN} data-testid="tax-name" maxLength={80} /></div>
              <div><label className={PLBL}>{T("Rate %", "النسبة %")}</label><input value={f.rate} onChange={(e) => setF({ ...f, rate: normalizeDigits(e.target.value) })} inputMode="decimal" dir="ltr" className={PIN} data-testid="tax-rate" /></div>
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-200 cursor-pointer">
              <input type="checkbox" checked={f.price_included} onChange={(e) => setF({ ...f, price_included: e.target.checked })} className="mt-1" data-testid="tax-included" />
              <span><b>{T("Price included", "ضريبة شاملة السعر")}</b><span className="block text-[11px] text-slate-400">{T("The amount you enter on the line is the total (tax included). Off: the amount is the base and tax is added on top.", "المبلغ المُدخل في السطر هو الإجمالي (شامل الضريبة). وعند إيقافها يكون المبلغ هو الأساس وتُضاف الضريبة فوقه.")}</span></span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className={PLBL}>{T("Tax type", "نوع الضريبة")}</label>
                <SearchSelect value={f.kind} onChange={(v) => { const kind = (v || "sales") as TaxKind; const sug = suggestVatAccounts(postable); setF({ ...f, kind, vat: (kind === "sales" ? sug.output : sug.input) ?? f.vat }); }} options={[{ value: "sales", label: T("Sales (output VAT)", "مبيعات (ضريبة المخرجات)") }, { value: "purchases", label: T("Purchases (input VAT)", "مشتريات (ضريبة المدخلات)") }]} className={PIN} testId="tax-kind" /></div>
              <div><label className={PLBL}>{T("VAT account", "حساب ضريبة القيمة المضافة")}</label><SearchSelect value={f.vat} onChange={(v) => setF({ ...f, vat: v === "" ? "" : Number(v) })} options={accOpts} emptyLabel={T("— not set —", "— غير محدد —")} className={PIN} testId="tax-vat-acc" /></div>
            </div>
            {err && <div role="alert" className="text-red-400 text-xs">{err}</div>}
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => void submit()} disabled={saving} className={PBTN_BLUE} data-testid="tax-save"><Save size={14} /> {saving ? "…" : T("Save", "حفظ")}</button>
              <button type="button" onClick={() => setF(null)} disabled={saving} className={PBTN}>{T("Cancel", "إلغاء")}</button>
            </div>
          </div>)}
      </div>
    </div>
  );
}
