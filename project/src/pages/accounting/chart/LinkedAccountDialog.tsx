// =============================================================
// src/pages/accounting/chart/LinkedAccountDialog.tsx
// نافذة «إضافة مورد / عميل / خزنة / بنك» من دليل الحسابات: تُنشئ الحساب الفرعي وتربطه تلقائيًا.
// ثنائية اللغة RTL/LTR، بحث ذكي في اختيار الحساب الأب، ألوان مقروءة في الوضعين.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { Truck, Users, Wallet, Landmark, Save, X, Link2, AlertTriangle } from "lucide-react";
import type { GLAccount } from "../../lib/accountingDb";
import { useLang } from "../../../context/LanguageContext";
import { useAuth } from "../../../context/AuthContext";
import { checkParent, createLinkedAccount, existingNames } from "./linkedAccountApi";
import { normalizeText } from "./chartLogic";
import {
  DEFAULT_CREDIT_DAYS, LINKED_KINDS, blockedMessage, isTreasuryKind, parentCandidates, resolveParent, suggestCode, validateLinked,
  type LinkedErr, type LinkedInput, type LinkedKind, type ParentDecision,
} from "./linkedAccountLogic";
import { notify } from '../../../components/Toaster';

const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[11px] text-slate-400 font-bold mb-1 block";
const BTN_SOFT = "inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-bold text-xs transition-colors disabled:opacity-50";
const BTN_SUCCESS = "inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-emerald-950 font-extrabold text-sm transition-colors disabled:opacity-50";

const ICON: Record<LinkedKind, typeof Truck> = { supplier: Truck, customer: Users, cash: Wallet, bank: Landmark };

type Props = { org: { id: number }; accounts: GLAccount[]; initialKind?: LinkedKind; initialParentId?: number; onClose: () => void; onCreated: (accountId: number, parentId: number, converted: boolean) => void };

export default function LinkedAccountDialog({ org, accounts, initialKind = "supplier", initialParentId, onClose, onCreated }: Props) {
  const { t, isRTL, lang } = useLang();
  const { branches, ownedShopId } = useAuth() as unknown as { branches: { id: number; name: string }[]; ownedShopId: number | null };
  const dir = isRTL ? "rtl" : "ltr";
  const isEn = lang === "en";
  const brs = branches ?? [];
  const defaultBranch = (): number | null => (ownedShopId != null && brs.some((b) => b.id === ownedShopId) ? ownedShopId : brs.length === 1 ? brs[0].id : null);

  const [kind, setKind] = useState<LinkedKind>(initialKind);
  const [name, setName] = useState(""); const [nameEn, setNameEn] = useState("");
  const [parentId, setParentId] = useState<number | null>(() => (initialParentId != null && accounts.some((a) => a.id === initialParentId) ? initialParentId : resolveParent(initialKind, accounts)?.id ?? null));
  const [code, setCode] = useState(() => suggestCode(accounts, initialParentId != null ? accounts.find((a) => a.id === initialParentId) ?? null : resolveParent(initialKind, accounts)));
  const [codeTouched, setCodeTouched] = useState(false);
  const [phone, setPhone] = useState(""); const [tax, setTax] = useState(""); const [credit, setCredit] = useState(String(DEFAULT_CREDIT_DAYS));
  const [branchId, setBranchId] = useState<number | null>(isTreasuryKind(initialKind) ? defaultBranch() : null);
  const [opening, setOpening] = useState(""); const [bankName, setBankName] = useState(""); const [accNo, setAccNo] = useState(""); const [iban, setIban] = useState("");
  const [parentQ, setParentQ] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a] as const)), [accounts]);
  const parent = parentId != null ? byId.get(parentId) ?? null : null;
  // حالة الأب الحالية من القاعدة: تجميعي / سيتحوّل تجميعيًا / مرفوض (عليه حركة)
  const [moveOpen, setMoveOpen] = useState(false);
  const [pState, setPState] = useState<{ loading: boolean; decision?: ParentDecision; usage?: Parameters<typeof blockedMessage>[1]; error?: string }>({ loading: false });
  useEffect(() => {
    if (!parent) { setPState({ loading: false }); return; }
    let live = true; setPState({ loading: true });
    void checkParent(org.id, parent).then((r) => { if (!live) return; setPState("error" in r ? { loading: false, error: r.error } : { loading: false, decision: r.decision, usage: r.usage }); });
    return () => { live = false; };
  }, [parent?.id, parent?.is_group, org.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const cands = useMemo(() => {
    const q = normalizeText(parentQ).trim(); const all = parentCandidates(kind, accounts);
    const list = q ? all.filter((a) => normalizeText(`${a.code} ${a.name} ${a.name_en ?? ""}`).includes(q)) : all;
    return parent && !list.some((a) => a.id === parent.id) ? [parent, ...list] : list;
  }, [kind, accounts, parentQ, parent]);
  const dn = (a: GLAccount): string => (lang === "en" && a.name_en ? a.name_en : a.name);

  // تغيير النوع: أب افتراضي جديد + كود جديد + فرع افتراضي مناسب
  const pickKind = (k: LinkedKind) => {
    setKind(k); setErr(null); setParentQ(""); const p = resolveParent(k, accounts); setParentId(p?.id ?? null); setCodeTouched(false); setCode(suggestCode(accounts, p));
    setBranchId(isTreasuryKind(k) ? defaultBranch() : null);
  };
  const pickParent = (id: number | null) => { setParentId(id); if (!codeTouched) setCode(suggestCode(accounts, id != null ? byId.get(id) ?? null : null)); };
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [busy, onClose]);

  const input = (): LinkedInput => ({ kind, name, nameEn, parent, code, phone, tax, creditDays: credit, branchId, openingBalance: opening, bankName, accountNumber: accNo, iban });
  const MSG: Record<LinkedErr, [string, string]> = {
    name: ["Enter the name", "اكتب الاسم"], parent: ["Pick the parent account", "اختر الحساب الأب"], code: ["Enter the account code", "اكتب كود الحساب"],
    codeDup: ["This code is already used", "هذا الكود مستخدم مسبقًا"], accDup: ["An account with this name already exists under the same parent", "يوجد حساب بنفس الاسم تحت نفس الحساب الأب"],
    partyDup: ["A party with this name already exists", "يوجد طرف بنفس هذا الاسم"], treasuryDup: ["A cash box/bank with this name already exists", "توجد خزنة/بنك بنفس هذا الاسم"],
    credit: ["Credit days must be a whole number from 0 to 3650", "أيام الائتمان رقم صحيح من 0 إلى 3650"], opening: ["Opening balance must be a number", "الرصيد الافتتاحي يجب أن يكون رقمًا"],
    iban: ["The IBAN is not valid", "رقم الآيبان غير صحيح"],
  };
  const save = async () => {
    setErr(null); setBusy(true);
    try {
      const ex = await existingNames(org.id, kind);
      const e = validateLinked(input(), accounts, ex);
      if (e) { setErr(t(MSG[e][0], MSG[e][1])); return; }
      const r = await createLinkedAccount(input(), org.id, { moveOpening: moveOpen && openNet !== 0 });
      if (!r.ok && r.blocked) { setErr(blockedMessage(r.blocked.reason, r.blocked.usage, !isEn)); return; }
      if (!r.ok) { setErr(t("Could not save: ", "تعذّر الحفظ: ") + r.error + (r.rolledBack ? t(" (nothing was created)", " (لم يُنشأ شيء)") : "")); return; }
      if (r.moveFailed) notify(t("The account was created, but moving the opening balance failed: ", "تم إنشاء الحساب لكن تعذّر نقل الرصيد الافتتاحي: ") + r.moveFailed + t(" — move it from Opening balances.", " — انقله من «الأرصدة الافتتاحية»."));
      if (r.convertFailed) notify(t("The account was created, but converting the parent to a group failed. Edit the parent and tick \"Group account\".", "تم إنشاء الحساب لكن تعذّر تحويل الحساب الأب إلى تجميعي. عدّل الأب وفعّل «حساب تجميعي».")); onCreated(r.accountId, parent!.id, r.converted);
    } finally { setBusy(false); }
  };

  const kindLabel: Record<LinkedKind, string> = { supplier: t("Supplier", "مورد"), customer: t("Customer", "عميل"), cash: t("Cash box", "خزنة نقدية"), bank: t("Bank account", "حساب بنكي") };
  const treasury = isTreasuryKind(kind);
  const noParent = !parent;
  const blocked = pState.decision && !pState.decision.ok ? pState.decision : null;
  const openNet = pState.decision?.ok ? pState.usage?.openingNet ?? 0 : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" dir={dir} data-testid="linked-modal" role="dialog" aria-modal="true" aria-label={t("Add supplier / customer / cash box", "إضافة مورد / عميل / خزنة")}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 shadow-2xl">
        <h3 className="text-white font-bold text-base mb-1 flex items-center gap-2"><Link2 size={17} className="text-emerald-400" />{t("Add supplier / customer / cash box", "إضافة مورد / عميل / خزنة")}</h3>
        <p className="text-[11px] text-slate-400 mb-4">{t("Creates the sub-account in the chart and links it automatically — nothing else is changed.", "يُنشئ الحساب الفرعي في الدليل ويربطه تلقائيًا — ولا يُغيَّر أي شيء آخر.")}</p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4" role="tablist" data-testid="linked-kinds">
          {LINKED_KINDS.map((k) => { const I = ICON[k]; const on = k === kind; return (
            <button key={k} type="button" role="tab" aria-selected={on} onClick={() => pickKind(k)} data-testid={`kind-${k}`}
              className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-bold transition-colors ${on ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>
              <I size={17} />{kindLabel[k]}</button>); })}
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className={LABEL}>{t("Name (Arabic)", "الاسم (عربي)")} *</label><input value={name} onChange={(e) => { setName(e.target.value); setErr(null); }} className={INPUT} data-testid="l-name" autoFocus /></div>
            <div><label className={LABEL}>{t("Name (English)", "الاسم (إنجليزي)")}</label><input value={nameEn} onChange={(e) => setNameEn(e.target.value)} className={INPUT} dir="ltr" data-testid="l-name-en" /></div>
          </div>

          <div>
            <label className={LABEL}>{t("Parent account", "الحساب الأب")} *</label>
            {noParent && <div className="mb-2 flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] p-2" data-testid="l-noparent"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{t("No default parent account was found in your chart — pick one below.", "لم يُعثر على الحساب الأب الافتراضي في دليلك — اختر حسابًا من القائمة.")}</div>}
            <input value={parentQ} onChange={(e) => setParentQ(e.target.value)} placeholder={t("Search accounts by code or name…", "ابحث في الحسابات بالكود أو الاسم…")} className={`${INPUT} mb-1.5`} data-testid="l-parent-q" />
            <SearchSelect<number> value={parentId ?? ""} onChange={(v) => pickParent(v === "" ? null : Number(v))} className={`${INPUT} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— Select —", "— اختر —")} testId="l-parent" options={cands.map((a) => ({ value: a.id, label: dn(a), hint: a.code }))} />
            {parent && pState.loading && <div className="mt-2 text-[11px] text-slate-400" data-testid="l-pstate-loading">{t("Checking the parent account…", "جارٍ فحص الحساب الأب…")}</div>}
            {parent && pState.error && <div className="mt-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] p-2" data-testid="l-pstate-error">{t("Could not check the parent account: ", "تعذّر فحص الحساب الأب: ")}{pState.error}</div>}
            {blocked && pState.usage && <div className="mt-2 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-[11px] p-2" role="alert" data-testid="l-pstate-blocked">{blockedMessage(blocked.reason, pState.usage, !isEn)}</div>}
            {pState.decision?.ok && pState.decision.convert && <div className="mt-2 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[11px] p-2" data-testid="l-pstate-convert">{t("This account will become a group account (hidden from journal entries and purchases) once the first sub-account is added.", "سيتحوّل هذا الحساب إلى تجميعي (لا يظهر في القيود والمشتريات) عند إضافة أول حساب فرعي.")}</div>}
            {openNet !== 0 && <label className="mt-2 flex items-start gap-2 rounded-xl bg-slate-800/60 border border-slate-700 text-slate-200 text-[11px] p-2 cursor-pointer" data-testid="l-move-opening"><input type="checkbox" checked={moveOpen} onChange={(e) => setMoveOpen(e.target.checked)} className="mt-0.5" /><span>{t(`This account carries an opening balance of ${Math.abs(openNet).toLocaleString("en-US", { minimumFractionDigits: 2 })} (${openNet < 0 ? "credit" : "debit"}). Move it to the new account (posted as an opening adjustment entry; nothing is deleted).`, `على هذا الحساب رصيد افتتاحي ${Math.abs(openNet).toLocaleString("en-US", { minimumFractionDigits: 2 })} (${openNet < 0 ? "دائن" : "مدين"}). انقله إلى الحساب الجديد (يُسجَّل بقيد تعديل افتتاحي ولا يُحذف شيء).`)}</span></label>}
            {pState.decision?.ok && pState.decision.legacy && <div className="mt-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] p-2" data-testid="l-pstate-legacy">{t("This account already has sub-accounts and its own entries; it stays as is.", "هذا الحساب لديه حسابات فرعية وقيود قائمة؛ سيبقى كما هو دون تحويل.")}</div>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className={LABEL}>{t("Account code", "كود الحساب")} *</label><input value={code} onChange={(e) => { setCode(e.target.value); setCodeTouched(true); setErr(null); }} className={`${INPUT} font-mono [direction:ltr]`} data-testid="l-code" /></div>
            {brs.length > 0 && <div><label className={LABEL}>{t("Branch", "الفرع")}</label>
              <SearchSelect<number> value={branchId ?? ""} onChange={(v) => setBranchId(v === "" ? null : Number(v))} className={`${INPUT} flex items-center justify-between gap-2 text-start`} testId="l-branch" emptyLabel={t("All branches", "كل الفروع")} options={brs.map((b) => ({ value: b.id, label: b.name }))} /></div>}
          </div>

          {!treasury ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><label className={LABEL}>{t("Phone", "الهاتف")}</label><input value={phone} onChange={(e) => setPhone(e.target.value)} className={`${INPUT} [direction:ltr]`} data-testid="l-phone" inputMode="tel" /></div>
              <div><label className={LABEL}>{t("VAT number", "الرقم الضريبي")}</label><input value={tax} onChange={(e) => setTax(e.target.value)} className={`${INPUT} [direction:ltr]`} data-testid="l-tax" /></div>
              <div><label className={LABEL}>{t("Credit days", "أيام الائتمان")}</label><input value={credit} onChange={(e) => { setCredit(e.target.value); setErr(null); }} className={`${INPUT} [direction:ltr]`} data-testid="l-credit" inputMode="numeric" placeholder="0" /></div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2"><label className={LABEL}>{t("Opening balance", "الرصيد الافتتاحي")}</label><input value={opening} onChange={(e) => { setOpening(e.target.value); setErr(null); }} className={`${INPUT} [direction:ltr]`} data-testid="l-opening" inputMode="decimal" placeholder="0.00" />
                <p className="text-[10px] text-slate-500 mt-1">{t("Shown in Treasury & Banks only; it does not post a journal entry.", "يظهر في «الخزن والبنوك» فقط، ولا يُنشئ قيدًا يوميًا.")}</p></div>
              {kind === "bank" && <>
                <div><label className={LABEL}>{t("Bank name", "اسم البنك")}</label><input value={bankName} onChange={(e) => setBankName(e.target.value)} className={INPUT} data-testid="l-bank" /></div>
                <div><label className={LABEL}>{t("Account number", "رقم الحساب")}</label><input value={accNo} onChange={(e) => setAccNo(e.target.value)} className={`${INPUT} [direction:ltr]`} data-testid="l-accno" /></div>
                <div className="sm:col-span-2"><label className={LABEL}>IBAN</label><input value={iban} onChange={(e) => { setIban(e.target.value); setErr(null); }} className={`${INPUT} [direction:ltr] font-mono`} data-testid="l-iban" /></div></>}
            </div>
          )}

          {parent && !blocked && name.trim() && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[11px] p-2.5" data-testid="l-preview">
              {t(`Will create account ${code} — ${name.trim()} under ${parent.code} ${dn(parent)}, linked as ${kindLabel[kind]}.`, `سيُنشأ الحساب ${code} — ${name.trim()} تحت ${parent.code} ${dn(parent)} ويُربط كـ ${kindLabel[kind]}.`)}
            </div>)}
          {err && <div className="rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs p-2.5" role="alert" data-testid="l-err">{err}</div>}
        </div>

        <div className="flex gap-2 justify-end mt-5">
          <button onClick={onClose} disabled={busy} className={BTN_SOFT} data-testid="l-cancel"><X size={14} /> {t("Cancel", "إلغاء")}</button>
          <button onClick={() => void save()} disabled={busy || !!blocked} className={BTN_SUCCESS} data-testid="l-save"><Save size={15} /> {busy ? "…" : t("Create & link", "إنشاء وربط")}</button>
        </div>
      </div>
    </div>
  );
}
