// =============================================================
// src/pages/branchRequests/BranchWizard.tsx
// نافذة «إضافة فرع»: أساسيات ← نسخ ومخزن ← مستخدمون ← مراجعة ← إرسال للاعتماد.
// لا تُنشئ شيئًا مباشرة؛ ترسل طلبًا يعتمده صاحب المنصة (أو يُعتمد تلقائيًا ضمن الحد إن فُعّل ذلك للمنشأة).
// =============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import SearchSelect from "../../components/ui/SearchSelect";
import { Check, ChevronLeft, ChevronRight, Lock, Search, X } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { useTheme } from "../../context/ThemeContext";
import { confirmAsync } from "../../components/ConfirmDialog";
import { normalizeText } from "../accounting/chart/chartLogic";
import { submitRequest, type OrgUser } from "./branchRequestApi";
import { EMPTY_DRAFT, buildPayload, limitState, summarizePayload, validateDraft, type Draft, type Usage } from "./branchRequestLogic";

type Props = {
  org: { id: number; name: string };
  branches: { id: number; shop_name: string }[];
  users: OrgUser[];
  usage: Usage;
  takenNames: string[];
  onClose: () => void;
  onSubmitted: (status: string) => void;
};

export default function BranchWizard({ org, branches, users, usage, takenNames, onClose, onSubmitted }: Props) {
  const { t, lang, isRTL } = useLang();
  const { theme } = useTheme();
  const dark = theme !== "light";
  const en = lang === "en";
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>({ ...EMPTY_DRAFT, copyFrom: branches[0]?.id ?? null });
  const [showErr, setShowErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [uq, setUq] = useState("");
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => { firstRef.current?.focus(); }, []);

  const C = dark
    ? { card: "bg-slate-900 border-slate-700 text-slate-100", field: "bg-slate-950 border-slate-700 text-white placeholder:text-slate-500", muted: "text-slate-400", soft: "bg-blue-500/10 text-slate-100", line: "border-slate-800", ghost: "border-slate-700 text-slate-200 hover:bg-slate-800" }
    : { card: "bg-white border-slate-300 text-slate-900", field: "bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-500", muted: "text-slate-600", soft: "bg-blue-50 text-slate-900", line: "border-slate-200", ghost: "border-slate-300 text-slate-800 hover:bg-slate-100" };
  const INPUT = `h-11 w-full rounded-xl border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${C.field}`;
  const errs = useMemo(() => validateDraft(d, takenNames), [d, takenNames]);
  const lim = limitState(usage);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));
  const dirty = d.name.trim() !== "" || d.city.trim() !== "" || d.userIds.length > 0;

  const labels = [t("Basics", "الأساسيات"), t("Copy & warehouse", "النسخ والمخزن"), t("Users", "المستخدمون"), t("Review", "المراجعة")];
  const close = async () => {
    if (result || !dirty || await confirmAsync({ message: t("Discard this request?", "تجاهل هذا الطلب؟"), tone: "warn", confirmLabel: t("Discard", "تجاهل"), cancelLabel: t("Keep editing", "متابعة التعديل") })) onClose();
  };
  const next = () => {
    if (step === 0 && (errs.name || errs.phone || errs.whatsapp)) { setShowErr(true); return; }
    if (step === 1 && errs.whName) { setShowErr(true); return; }
    setShowErr(false); setStep((s) => Math.min(3, s + 1));
  };
  const submit = async () => {
    setBusy(true); setServerErr(null);
    const r = await submitRequest(org.id, buildPayload(d));
    setBusy(false);
    if (!r.ok) { setServerErr(r.error); return; }
    setResult(r.data.status || "pending"); onSubmitted(r.data.status || "pending");
  };

  const shownUsers = useMemo(() => {
    const k = normalizeText(uq.trim());
    return users.filter((u) => !k || k.split(/\s+/).every((tok) => normalizeText(`${u.full_name ?? ""} ${u.email ?? ""} ${u.role ?? ""}`).includes(tok)));
  }, [users, uq]);
  const src = branches.find((b) => b.id === d.copyFrom)?.shop_name ?? null;
  const Next = isRTL ? ChevronLeft : ChevronRight;
  const Prev = isRTL ? ChevronRight : ChevronLeft;
  const err = (k: keyof typeof errs) => showErr && errs[k] ? <span className="text-xs text-red-400" role="alert">{en ? errs[k]!.en : errs[k]!.ar}</span> : null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-3" dir={isRTL ? "rtl" : "ltr"}>
      <div role="dialog" aria-modal="true" aria-label={t("Add a branch", "إضافة فرع جديد")} data-testid="bw-dialog"
        onKeyDown={(e) => { if (e.key === "Escape") void close(); }}
        className={`w-full max-w-2xl max-h-[94vh] overflow-y-auto rounded-2xl border p-5 sm:p-6 flex flex-col gap-4 ${C.card}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-black">{result ? t("Request sent", "أُرسل الطلب") : t("Add a branch", "إضافة فرع جديد")}</h2>
            <p className={`text-xs mt-1 ${C.muted}`}>{t("Company", "المنشأة")}: <b>{org.name}</b></p>
          </div>
          <button type="button" onClick={() => void close()} aria-label={t("Close", "إغلاق")} className={`h-11 w-11 shrink-0 rounded-xl border flex items-center justify-center ${C.ghost}`}><X size={18} /></button>
        </div>

        {!result && (
          <ol className="flex items-center gap-2" aria-label={t("Steps", "الخطوات")}>
            {labels.map((l, i) => (
              <li key={l} className="flex items-center gap-2 flex-1 min-w-0" aria-current={i === step ? "step" : undefined}>
                <span className={`h-7 w-7 shrink-0 rounded-full border-2 text-xs font-bold flex items-center justify-center ${i < step ? "bg-emerald-500 border-emerald-500 text-slate-950" : i === step ? "bg-blue-600 border-blue-600 text-white" : `${dark ? "border-slate-600 text-slate-400" : "border-slate-300 text-slate-600"}`}`}>{i < step ? <Check size={14} /> : i + 1}</span>
                <span className={`text-xs whitespace-nowrap ${i === step ? "font-bold" : C.muted}`}>{l}</span>
                {i < 3 && <span className={`flex-1 h-0.5 rounded min-w-2 ${i < step ? "bg-emerald-500" : dark ? "bg-slate-700" : "bg-slate-300"}`} />}
              </li>
            ))}
          </ol>
        )}

        {!result && lim.blocked && (
          <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            {t(`Branch limit reached (${usage.used} used + ${usage.pending} pending of ${usage.max}). Ask the platform owner to raise your limit.`, `وصلت للحد الأقصى للفروع (${usage.used} مستخدم + ${usage.pending} معلّق من ${usage.max}). اطلب من صاحب المنصة رفع الحد.`)}
          </div>
        )}

        {result ? (
          <div className="flex flex-col items-center gap-3 text-center py-4" data-testid="bw-done">
            <span className={`h-14 w-14 rounded-full flex items-center justify-center ${result === "approved" ? "bg-emerald-500/15 text-emerald-400" : "bg-blue-500/15 text-blue-400"}`}>{result === "approved" ? <Check size={28} /> : <span className="text-2xl" aria-hidden="true">◷</span>}</span>
            <h3 className="text-lg font-black">{result === "approved" ? t("The branch was created", "تم إنشاء الفرع") : t("Sent for approval", "أُرسل للاعتماد")}</h3>
            <p className={`text-sm max-w-md ${C.muted}`}>{result === "approved"
              ? t("It now appears in the branch switcher.", "ظهر الآن في مبدّل الفروع.")
              : t("Nothing is created yet. You will see the status in Branch requests once the platform owner decides.", "لم يُنشأ شيء بعد. تجد الحالة في «طلبات الفروع» حين يقرر صاحب المنصة.")}</p>
            <button type="button" onClick={onClose} className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm">{t("Done", "تم")}</button>
          </div>
        ) : (
          <>
            {step === 0 && (
              <div className="flex flex-col gap-4">
                <div className={`flex items-center gap-2 rounded-xl p-3 text-sm ${C.soft}`}><Lock size={16} className="shrink-0" /><span>{t("Parent company", "المنشأة الأم")}: <b>{org.name}</b> — {t("linked automatically; the branch shares the chart of accounts and books.", "تُربط تلقائيًا؛ يشارك الفرع دليل الحسابات والدفاتر.")}</span></div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-sm font-medium">{t("Branch name", "اسم الفرع")} <span className="text-amber-400">*</span>
                    <input ref={firstRef} value={d.name} onChange={(e) => set("name", e.target.value)} className={INPUT} aria-invalid={showErr && !!errs.name} data-testid="bw-name" />
                    {err("name")}
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium">{t("City", "المدينة")}<input value={d.city} onChange={(e) => set("city", e.target.value)} className={INPUT} /></label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium">{t("Phone", "الهاتف")}<input dir="ltr" value={d.phone} onChange={(e) => set("phone", e.target.value)} className={`${INPUT} text-start`} />{err("phone")}</label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium">{t("WhatsApp", "واتساب")}<input dir="ltr" value={d.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} className={`${INPUT} text-start`} />{err("whatsapp")}</label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">{t("Address", "العنوان")}<input value={d.address} onChange={(e) => set("address", e.target.value)} className={INPUT} /></label>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="flex flex-col gap-4">
                <section className={`rounded-xl border p-4 flex flex-col gap-3 ${C.line}`}>
                  <h3 className="font-bold text-sm">{t("Copy settings from an existing branch", "انسخ الإعدادات من فرع قائم")} <span className={`font-normal text-xs ${C.muted}`}>({t("optional", "اختياري")})</span></h3>
                  <label className="flex flex-col gap-1.5 text-sm">{t("Source branch", "الفرع المصدر")}
                    <SearchSelect<number> value={d.copyFrom ?? ""} onChange={(v) => set("copyFrom", v === "" ? null : Number(v))} className={`${INPUT} flex items-center justify-between gap-2 text-start`} emptyLabel={t("Do not copy", "بدون نسخ")} options={branches.map((b) => ({ value: b.id, label: b.shop_name }))} />
                  </label>
                  {d.copyFrom != null && ([["copyMap", t("Accounting link", "الربط المحاسبي"), t("Cash, sales, stock and tax accounts of this branch.", "حسابات الصندوق والمبيعات والمخزون والضريبة لهذا الفرع.")], ["copyPrint", t("Print settings", "إعدادات الطباعة"), t("Invoice, receipt and header templates.", "قالب الفاتورة والإيصال والترويسة.")], ["copyMargin", t("Default profit margin", "هامش الربح الافتراضي"), t("Used when creating branch items.", "يُستخدم عند إنشاء أصناف الفرع.")]] as const).map(([k, l, s]) => (
                    <label key={k} className="flex items-start gap-3 min-h-11 text-sm cursor-pointer">
                      <input type="checkbox" checked={d[k]} onChange={(e) => set(k, e.target.checked)} className="mt-0.5 h-5 w-5 accent-blue-600" />
                      <span><b>{l}</b><br /><span className={`text-xs ${C.muted}`}>{s}</span></span>
                    </label>
                  ))}
                </section>
                <section className={`rounded-xl border p-4 flex flex-col gap-3 ${C.line}`}>
                  <label className="flex items-center gap-3 min-h-11 text-sm font-bold cursor-pointer"><input type="checkbox" checked={d.createWh} onChange={(e) => set("createWh", e.target.checked)} className="h-5 w-5 accent-blue-600" />{t("Create a default warehouse for this branch", "إنشاء مخزن افتراضي للفرع")}</label>
                  {d.createWh && <label className="flex flex-col gap-1.5 text-sm">{t("Warehouse name", "اسم المخزن")}<input value={d.whName} onChange={(e) => set("whName", e.target.value)} placeholder={`${t("Warehouse", "مخزن")} ${d.name.trim()}`} className={INPUT} />{err("whName")}</label>}
                  <p className={`text-xs ${C.muted}`}>{t("Linked to the inventory account of the copied accounting link, if any.", "يُربط بحساب المخزون من الربط المحاسبي المنسوخ إن وُجد.")}</p>
                </section>
              </div>
            )}

            {step === 2 && (
              <div className="flex flex-col gap-3">
                <p className={`text-sm ${C.muted}`}>{t("Who may access this branch? The company owner always can.", "من يصل إلى هذا الفرع؟ مالك المنشأة يصل دائمًا.")}</p>
                <label className={`flex items-center gap-2 h-11 rounded-xl border px-3 ${C.field}`}><Search size={16} className={C.muted} /><input value={uq} onChange={(e) => setUq(e.target.value)} placeholder={t("Search by name, email or role…", "ابحث بالاسم أو البريد أو الدور…")} aria-label={t("Search users", "بحث في المستخدمين")} className="flex-1 min-w-0 bg-transparent text-sm focus:outline-none" /></label>
                <div className="flex flex-col gap-2 max-h-64 overflow-y-auto" data-testid="bw-users">
                  {shownUsers.map((u) => {
                    const on = d.userIds.includes(u.id);
                    return (
                      <label key={u.id} className={`flex items-center gap-3 min-h-14 rounded-xl border px-3 py-2 cursor-pointer ${on ? "border-blue-500" : C.line}`}>
                        <span className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-sm font-bold ${dark ? "bg-slate-700" : "bg-slate-200"}`}>{(u.full_name || u.email || "?").trim().charAt(0).toUpperCase()}</span>
                        <span className="flex-1 min-w-0 text-sm"><b className="block truncate">{u.full_name || u.email}</b><span className={`text-xs ${C.muted}`}>{u.role || "—"}{u.full_name && u.email ? ` — ${u.email}` : ""}</span></span>
                        <input type="checkbox" checked={on} onChange={() => set("userIds", on ? d.userIds.filter((x) => x !== u.id) : [...d.userIds, u.id])} aria-label={u.full_name || u.email || ""} className="h-5 w-5 accent-blue-600" />
                      </label>
                    );
                  })}
                  {!shownUsers.length && <p className={`text-sm py-4 text-center ${C.muted}`}>{users.length ? t("No users match.", "لا مستخدمين مطابقين.") : t("No linkable users are visible to you. You can link users later.", "لا مستخدمين ظاهرين لك للربط. يمكنك الربط لاحقًا.")}</p>}
                </div>
                <p className={`text-xs ${C.muted}`}>{t("Creating a new login account is not part of this request.", "إنشاء حساب دخول جديد ليس جزءًا من هذا الطلب.")}</p>
              </div>
            )}

            {step === 3 && (
              <div className="flex flex-col gap-3">
                <ul className={`rounded-xl border divide-y ${C.line} ${dark ? "divide-slate-800" : "divide-slate-200"}`} data-testid="bw-summary">
                  {summarizePayload(buildPayload(d), src, d.userIds.length, en).map((l) => <li key={l} className="px-4 py-3 text-sm">{l}</li>)}
                  <li className="px-4 py-3 text-sm">{t("Limit", "الحد المتاح")}: <b>{t(`${usage.used} of ${usage.max} branches — approval makes it ${usage.used + 1}`, `${usage.used} من ${usage.max} فروع — الاعتماد يرفعها إلى ${usage.used + 1}`)}</b></li>
                </ul>
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm leading-relaxed">{t("Nothing is created now. After the platform owner approves, everything runs as one unit; if any step fails the whole request is rolled back and you get the reason.", "لن يُنشأ شيء الآن. بعد اعتماد صاحب المنصة يُنفَّذ كل شيء دفعة واحدة، وإن فشلت أي خطوة يُلغى الطلب بالكامل ويصلك السبب.")}</div>
                {serverErr && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm" data-testid="bw-error">{serverErr}</div>}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                {step < 3
                  ? <button type="button" onClick={next} disabled={lim.blocked} className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm inline-flex items-center gap-2" data-testid="bw-next">{t("Next", "التالي")}<Next size={16} /></button>
                  : <button type="button" onClick={() => void submit()} disabled={busy || lim.blocked} className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm inline-flex items-center gap-2" data-testid="bw-submit"><Check size={16} />{busy ? t("Sending…", "جارٍ الإرسال…") : t("Send for approval", "إرسال للاعتماد")}</button>}
                <button type="button" onClick={() => { setShowErr(false); setStep((s) => Math.max(0, s - 1)); }} disabled={step === 0 || busy} className={`h-11 px-4 rounded-xl border text-sm inline-flex items-center gap-1 disabled:opacity-40 ${C.ghost}`}><Prev size={16} />{t("Back", "السابق")}</button>
              </div>
              <button type="button" onClick={() => void close()} className={`h-11 px-3 text-sm ${C.muted}`}>{t("Cancel", "إلغاء")}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
