// =============================================================
// src/pages/branchSettings/BranchBanksCard.tsx
// «الحسابات البنكية للمستندات» — كل منشأة تضيف حساباتها (بنك، اسم المستفيد، رقم الحساب، الآيبان) فتظهر أسفل عرض السعر المطبوع.
// الجدول org_bank_accounts مقترح؛ إن لم يُطبَّق تظهر رسالة واضحة ولا يتعطل شيء. لا حذف: إخفاء/إظهار فقط.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Landmark, Plus, Save, Search, X } from "lucide-react";
import { fetchBanks, saveBank, setBankActive } from "../lib/orgBanks";
import { setPrintBanks } from "../lib/orgBanksLogic";
import { ibanPretty, validateBank } from "../lib/orgBanksLogic";
import type { BankInput, OrgBank } from "../lib/orgBanksLogic";
import { smartMatch } from "../lib/smartSearch";

type Props = { orgId: number; t: (en: string, ar: string) => string; INP: string; LBL: string; BTN: string; onMsg: (m: { ok: boolean; text: string }) => void };
const EMPTY: BankInput = { bank_name: "", bank_name_en: "", account_holder: "", account_number: "", iban: "", show_on_docs: true };

export default function BranchBanksCard({ orgId, t, INP, LBL, BTN, onMsg }: Props) {
  const [rows, setRows] = useState<OrgBank[]>([]);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<BankInput | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetchBanks(orgId, true);
    setRows(r.rows); setMissing(r.missing); setLoading(false);
    setPrintBanks(r.rows.filter((b) => b.is_active));
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => rows.filter((b) => !q.trim() || smartMatch(q, b.bank_name, b.bank_name_en ?? "", b.account_holder ?? "", b.account_number ?? "", b.iban ?? "")), [rows, q]);
  const err = form ? validateBank(form) : null;

  const submit = async (): Promise<void> => {
    if (!form) return;
    const v = validateBank(form);
    if (v) { onMsg({ ok: false, text: t(v.en, v.ar) }); return; }
    setBusy(true);
    const r = await saveBank(orgId, editId, form, rows.length);
    setBusy(false);
    if (!r.ok) { onMsg({ ok: false, text: t("Could not save the bank account: ", "تعذر حفظ الحساب البنكي: ") + (r.error ?? "") }); return; }
    onMsg({ ok: true, text: t("Bank account saved.", "تم حفظ الحساب البنكي.") });
    setForm(null); setEditId(null); await load();
  };
  const toggle = async (b: OrgBank): Promise<void> => {
    const r = await setBankActive(orgId, b.id, !b.is_active);
    if (!r.ok) onMsg({ ok: false, text: r.error ?? "" }); else await load();
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3" data-testid="bank-card">
      <h3 className="font-bold flex items-center gap-2"><Landmark size={16} className="text-blue-400" />{t("Bank accounts on printed documents", "الحسابات البنكية في المستندات المطبوعة")}</h3>
      <p className="text-[11px] text-slate-500">{t("These accounts are printed at the bottom of quotations (up to 4 visible ones). Each establishment manages its own list.", "تُطبع هذه الحسابات أسفل عروض الأسعار (حتى 4 ظاهرة). كل منشأة تدير قائمتها الخاصة.")}</p>
      {missing && <div className="text-[12px] text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2" data-testid="bank-missing">{t("The bank accounts table is not enabled yet — apply the proposed SQL (20261204_org_bank_accounts.sql) first.", "جدول الحسابات البنكية غير مُفعَّل بعد — طبّق ملف SQL المقترح (20261204_org_bank_accounts.sql) أولًا.")}</div>}
      {!missing && <>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]"><Search size={14} className="absolute top-2.5 text-slate-500 ltr:left-3 rtl:right-3 pointer-events-none" /><input className={`${INP} ltr:pl-9 rtl:pr-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search banks…", "بحث في البنوك…")} data-testid="bank-search" /></div>
          <button type="button" className={BTN} onClick={() => { setForm({ ...EMPTY }); setEditId(null); }} data-testid="bank-add"><Plus size={15} />{t("Add bank account", "إضافة حساب بنكي")}</button>
        </div>
        {form && <div className="rounded-xl border border-slate-700 p-3 space-y-3" data-testid="bank-form">
          <div className="grid gap-3 md:grid-cols-2">
            <div><label className={LBL}>{t("Bank name (Arabic)", "اسم البنك (عربي)")}</label><input className={INP} value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} data-testid="bank-name" /></div>
            <div><label className={LBL}>{t("Bank name (English, optional)", "اسم البنك (إنجليزي، اختياري)")}</label><input dir="ltr" className={INP} value={form.bank_name_en ?? ""} onChange={(e) => setForm({ ...form, bank_name_en: e.target.value })} /></div>
            <div><label className={LBL}>{t("Account holder", "اسم المستفيد")}</label><input className={INP} value={form.account_holder ?? ""} onChange={(e) => setForm({ ...form, account_holder: e.target.value })} /></div>
            <div><label className={LBL}>{t("Account number", "رقم الحساب")}</label><input dir="ltr" className={INP} value={form.account_number ?? ""} onChange={(e) => setForm({ ...form, account_number: e.target.value })} data-testid="bank-acc" /></div>
            <div className="md:col-span-2"><label className={LBL}>{t("IBAN", "رقم الآيبان")}</label><input dir="ltr" className={INP} value={form.iban ?? ""} onChange={(e) => setForm({ ...form, iban: e.target.value })} placeholder="SA00 0000 0000 0000 0000 0000" data-testid="bank-iban" /></div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.show_on_docs} onChange={(e) => setForm({ ...form, show_on_docs: e.target.checked })} className="accent-blue-500" />{t("Show on printed documents", "إظهار في المستندات المطبوعة")}</label>
          {err && form.bank_name && <div className="text-[11px] text-amber-300" data-testid="bank-err">{t(err.en, err.ar)}</div>}
          <div className="flex gap-2 justify-end"><button type="button" className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-sm" onClick={() => { setForm(null); setEditId(null); }}><X size={14} className="inline" /> {t("Cancel", "إلغاء")}</button>
            <button type="button" className={BTN} disabled={busy || !!err} onClick={() => void submit()} data-testid="bank-save"><Save size={15} />{t("Save", "حفظ")}</button></div>
        </div>}
        {loading ? <div className="text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div> : shown.length === 0 ? <div className="text-slate-500 text-sm py-3 text-center" data-testid="bank-none">{t("No bank accounts yet.", "لا توجد حسابات بنكية بعد.")}</div> :
          <div className="space-y-2">{shown.map((b) => (
            <div key={b.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${b.is_active ? "border-slate-800" : "border-slate-800 opacity-60"}`} data-testid={`bank-row-${b.id}`}>
              <div className="min-w-0"><div className="font-bold text-sm">{b.bank_name}{b.bank_name_en ? <span className="text-slate-500 font-normal" dir="ltr"> · {b.bank_name_en}</span> : null}</div>
                <div className="text-[11px] text-slate-400">{b.account_holder}{b.account_number ? <> · <span dir="ltr">{b.account_number}</span></> : null}{b.iban ? <> · <span dir="ltr">{ibanPretty(b.iban)}</span></> : null}</div>
                <div className="text-[10px] text-slate-500">{b.show_on_docs ? t("Shown on documents", "ظاهر في المستندات") : t("Hidden from documents", "غير ظاهر في المستندات")}{!b.is_active ? ` · ${t("Disabled", "معطّل")}` : ""}</div></div>
              <div className="flex gap-2"><button type="button" className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold" onClick={() => { setEditId(b.id); setForm({ bank_name: b.bank_name, bank_name_en: b.bank_name_en, account_holder: b.account_holder, account_number: b.account_number, iban: b.iban, show_on_docs: b.show_on_docs }); }}>{t("Edit", "تعديل")}</button>
                <button type="button" className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold" onClick={() => void toggle(b)}>{b.is_active ? t("Disable", "تعطيل") : t("Enable", "تفعيل")}</button></div>
            </div>))}</div>}
      </>}
    </div>
  );
}
