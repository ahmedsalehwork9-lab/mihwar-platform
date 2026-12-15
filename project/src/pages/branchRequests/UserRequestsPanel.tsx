// =============================================================
// src/pages/branchRequests/UserRequestsPanel.tsx
// طلبات إضافة موظف: عرض المالك (إرسال/متابعة/سحب) وعرض صاحب المنصة (اعتماد بإنشاء الحساب/رفض).
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import SearchSelect from "../../components/ui/SearchSelect";
import { Loader2, Plus } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { confirmAsync } from "../../components/ConfirmDialog";
import { chipClass, usePalette, type Palette } from "./requestTheme";
import {
  approveUserRequest, cancelUserRequest, fetchOrgNames, listUserRequests, rejectUserRequest, submitUserRequestWithAccount,
} from "./branchRequestApi";
import {
  ASSIGNABLE_PAGES, EMPTY_USER_DRAFT, matchesUserRequest, validateUserDraft,
  type UserDraft, type UserReqStatus, type UserRequest,
} from "./userRequestLogic";

const META: Record<UserReqStatus, { ar: string; en: string; glyph: string; cls: string }> = {
  pending: { ar: "بانتظار الاعتماد", en: "Pending approval", glyph: "◷", cls: "bg-amber-500/15 text-amber-300 border-amber-500/40" },
  approved: { ar: "معتمد", en: "Approved", glyph: "✓", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40" },
  rejected: { ar: "مرفوض", en: "Rejected", glyph: "✕", cls: "bg-red-500/15 text-red-300 border-red-500/40" },
  cancelled: { ar: "مسحوب", en: "Withdrawn", glyph: "—", cls: "bg-slate-500/15 text-slate-300 border-slate-500/40" },
};
function Chip({ s }: { s: UserReqStatus }) {
  const { t } = useLang(); const P = usePalette(); const m = META[s];
  return <span className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full border text-xs font-bold ${chipClass(s, m.cls, P.dark)}`}><span aria-hidden="true">{m.glyph}</span>{t(m.en, m.ar)}</span>;
}
const inpOf = (P: Palette) => `h-11 rounded-xl border ${P.line} ${P.field} px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`;

/* ───────────── المالك ───────────── */
export function MyUserRequests({ org, branches }: { org: { id: number; name: string }; branches: { id: number; shop_name: string }[] }) {
  const { t, lang } = useLang(); const P = usePalette(); const inp = inpOf(P);
  const [rows, setRows] = useState<UserRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<UserDraft>(EMPTY_USER_DRAFT);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [touched, setTouched] = useState(false);
  const [showPw, setShowPw] = useState(false);

  const load = useCallback(async () => { setLoading(true); const r = await listUserRequests(org.id); if (r.ok) setRows(r.data); else setMsg({ ok: false, text: r.error }); setLoading(false); }, [org.id]);
  useEffect(() => { void load(); }, [load]);
  const taken = useMemo(() => rows.filter((r) => r.status === "pending").map((r) => r.payload.email), [rows]);
  const errs = validateUserDraft(d, taken);
  const bad = Object.keys(errs).length > 0;
  const branchName = (id: number) => branches.find((b) => b.id === id)?.shop_name ?? `#${id}`;

  const submit = async () => {
    setTouched(true); if (bad) return;
    const home = d.allBranches ? (branches[0]?.id ?? null) : d.branchId;
    if (home == null) { setMsg({ ok: false, text: t("This company has no branches yet.", "لا توجد فروع في هذه المنشأة بعد.") }); return; }
    setBusy(true); const r = await submitUserRequestWithAccount(org.id, d, home); setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    const wantsAll = d.allBranches;
    setOpen(false); setD(EMPTY_USER_DRAFT); setTouched(false);
    const fresh = await listUserRequests(org.id); if (fresh.ok) setRows(fresh.data);
    // حارس: إن لم يحفظ الخادم خيار «كل الفروع» (تحديث قاعدة البيانات غير مطبّق) لا نوحي بنجاح كامل
    const saved = fresh.ok ? fresh.data.find((x) => x.id === r.data.id) : undefined;
    if (wantsAll && saved && !saved.payload.all_branches) setMsg({ ok: false, text: t("The request was sent for ONE branch only: the server does not support group-wide employees yet. Withdraw it and ask the platform owner to apply the update.", "أُرسل الطلب لفرع واحد فقط: الخادم لا يدعم الموظف على مستوى المجموعة بعد. اسحب الطلب واطلب من صاحب المنصة تطبيق التحديث.") });
    else setMsg({ ok: true, text: t("Request sent. The employee can sign in once the platform owner approves.", "تم إرسال الطلب. يستطيع الموظف تسجيل الدخول بعد اعتماد صاحب المنصة.") });
  };
  const cancel = async (r: UserRequest) => {
    if (!await confirmAsync({ message: t(`Withdraw the request for “${r.payload.full_name}”?`, `سحب طلب «${r.payload.full_name}»؟`), tone: "warn", confirmLabel: t("Withdraw", "سحب"), cancelLabel: t("Keep", "إبقاء") })) return;
    const res = await cancelUserRequest(r.id); setMsg(res.ok ? { ok: true, text: t("Request withdrawn.", "تم سحب الطلب.") } : { ok: false, text: res.error }); await load();
  };
  const fe = (k: keyof typeof errs) => (touched && errs[k] ? <span role="alert" className={`text-xs ${P.red}`}>{t(errs[k]!.en, errs[k]!.ar)}</span> : null);

  return (
    <div className={`flex flex-col gap-3 ${P.root}`} data-testid="ur-mine">
      <div className="flex justify-end"><button type="button" onClick={() => setOpen(true)} className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm inline-flex items-center gap-2" data-testid="ur-add"><Plus size={18} />{t("Add an employee", "إضافة موظف")}</button></div>
      {msg && <div role={msg.ok ? "status" : "alert"} className={`rounded-xl border p-3 text-sm flex justify-between gap-2 ${msg.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}><span>{msg.text}</span><button type="button" onClick={() => setMsg(null)} aria-label={t("Close", "إغلاق")}>✕</button></div>}
      {loading && <div className={`flex items-center gap-2 ${P.muted} text-sm`}><Loader2 className="animate-spin" size={16} />{t("Loading…", "جارٍ التحميل…")}</div>}
      {!loading && rows.length === 0 && <p className={`text-sm ${P.muted} py-8 text-center`}>{t("No requests yet.", "لا طلبات بعد.")}</p>}
      {rows.map((r) => (
        <article key={r.id} className={`rounded-2xl border ${P.line} ${P.card} p-4 flex flex-col gap-2`} data-testid={`ur-row-${r.id}`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div><b>{r.payload.full_name}</b><div className={`text-xs ${P.muted}`} dir="ltr">{r.payload.email}</div></div><Chip s={r.status} />
          </div>
          <div className={`text-xs ${P.muted}`}>{r.payload.all_branches ? t("All branches (group-wide)", "كل فروع المجموعة") : `${t("Branch", "الفرع")}: ${branchName(r.payload.branch_id)}`} · {new Date(r.created_at).toLocaleDateString(lang === "en" ? "en-GB" : "ar-SA-u-nu-latn")}</div>
          {r.status === "rejected" && r.reject_reason && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Reason:", "سبب الرفض:")}</b> {r.reject_reason}</div>}
          {r.status === "approved" && <div className={`text-xs ${P.green}`}>{t("Account created — the platform owner will share the login details with you.", "تم إنشاء الحساب — سيسلّمك صاحب المنصة بيانات الدخول.")}</div>}
          {r.status === "pending" && <div><button type="button" onClick={() => void cancel(r)} className={`h-10 px-4 rounded-xl border ${P.line2} text-sm ${P.hover}`}>{t("Withdraw request", "سحب الطلب")}</button></div>}
        </article>
      ))}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" data-testid="ur-dialog">
          <div className={`w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl border ${P.line} ${P.dlg} ${P.root} p-5 flex flex-col gap-3`}>
            <h2 className="text-lg font-black">{t("Add an employee", "إضافة موظف")}</h2>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Full name", "الاسم الكامل")}<input className={inp} value={d.fullName} onChange={(e) => setD({ ...d, fullName: e.target.value })} data-testid="ur-name" />{fe("fullName")}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Login email", "إيميل الدخول")}<input className={inp} dir="ltr" type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} data-testid="ur-email" />{fe("email")}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Phone (optional)", "الهاتف (اختياري)")}<input className={inp} dir="ltr" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />{fe("phone")}</label>
            <label className={`flex items-start gap-2 rounded-xl border p-3 text-sm cursor-pointer ${d.allBranches ? P.sel : P.selOff}`} data-testid="ur-allbranches">
              <input type="checkbox" className="mt-1" checked={d.allBranches} onChange={(e) => setD({ ...d, allBranches: e.target.checked })} />
              <span><b>{t("Group-wide employee (all branches)", "موظف على مستوى المجموعة (كل الفروع)")}</b><span className={`block text-xs ${P.muted}`}>{t("Linked to every current branch of the company, not one branch. Branches added later need to be granted to him.", "يُربط بكل فروع المنشأة الحالية وليس بفرع واحد. الفروع التي تُضاف لاحقًا تُمنح له عند إنشائها.")}</span></span>
            </label>
            {!d.allBranches && (<label className="flex flex-col gap-1 text-sm font-medium">{t("Branch", "الفرع")}
              <SearchSelect<number> value={d.branchId ?? ""} onChange={(v) => setD({ ...d, branchId: v === "" ? null : Number(v) })} className={`${inp} flex items-center justify-between gap-2 text-start`} testId="ur-branch" emptyLabel={t("— Select —", "— اختر —")} options={branches.map((b) => ({ value: b.id, label: b.shop_name }))} />{fe("branchId")}</label>)}
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Password (min 8)", "كلمة المرور (٨ أحرف فأكثر)")}
              <span className="flex gap-2"><input className={`${inp} flex-1 min-w-0`} dir="ltr" type={showPw ? "text" : "password"} autoComplete="new-password" value={d.password} onChange={(e) => setD({ ...d, password: e.target.value })} data-testid="ur-password" />
                <button type="button" onClick={() => setShowPw((v) => !v)} className={`h-11 px-3 rounded-xl border ${P.line2} text-xs ${P.hover}`}>{showPw ? t("Hide", "إخفاء") : t("Show", "إظهار")}</button></span>{fe("password")}</label>
            <fieldset className="flex flex-col gap-2" data-testid="ur-pages">
              <legend className="text-sm font-medium mb-1">{t("Pages this employee can open", "الصفحات المسموحة للموظف")}</legend>
              <div className="flex gap-2 text-xs"><button type="button" onClick={() => setD({ ...d, pages: ASSIGNABLE_PAGES.map((p) => p.id) })} className={`h-8 px-3 rounded-lg border ${P.line2} ${P.hover}`}>{t("Select all", "تحديد الكل")}</button><button type="button" onClick={() => setD({ ...d, pages: [] })} className={`h-8 px-3 rounded-lg border ${P.line2} ${P.hover}`}>{t("Clear", "مسح")}</button></div>
              <div className={`grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto rounded-xl border ${P.line} p-2`}>
                {ASSIGNABLE_PAGES.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-xs cursor-pointer"><input type="checkbox" checked={d.pages.includes(p.id)} onChange={(e) => setD({ ...d, pages: e.target.checked ? [...d.pages, p.id] : d.pages.filter((x) => x !== p.id) })} />{t(p.en, p.ar)}</label>
                ))}
              </div>{fe("pages")}
            </fieldset>
            <label className={`flex items-start gap-2 rounded-xl border p-3 text-sm cursor-pointer ${d.readOnly ? P.sel : P.selOff}`} data-testid="ur-readonly">
              <input type="checkbox" className="mt-1" checked={d.readOnly} onChange={(e) => setD({ ...d, readOnly: e.target.checked })} />
              <span><b>{t("Read-only access", "صلاحية قراءة فقط")}</b><span className={`block text-xs ${P.muted}`}>{t("The employee can view the selected pages but cannot add, edit or delete anything.", "يستطيع الموظف عرض الصفحات المحددة فقط، دون إضافة أو تعديل أو حذف.")}</span></span>
            </label>
            <p className={`text-xs ${P.muted}`}>{t("The account stays disabled until the platform owner approves. The password is never stored in our tables.", "يبقى الحساب معطّلًا حتى يعتمد صاحب المنصة. كلمة المرور لا تُخزَّن في جداولنا.")}</p>
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" onClick={() => { setOpen(false); setTouched(false); }} className={`h-11 px-5 rounded-xl border ${P.line2} text-sm`}>{t("Cancel", "إلغاء")}</button>
              <button type="button" onClick={() => void submit()} disabled={busy} className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm" data-testid="ur-submit">{busy ? t("Sending…", "جارٍ الإرسال…") : t("Send request", "إرسال الطلب")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────── صاحب المنصة ───────────── */
export function UserInbox({ query }: { query: string }) {
  const { t, lang } = useLang(); const P = usePalette(); const inp = inpOf(P);
  const [rows, setRows] = useState<UserRequest[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState<UserReqStatus>("pending");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [reason, setReason] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    setLoading(true); const r = await listUserRequests(null);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); setLoading(false); return; }
    setRows(r.data); setNames(await fetchOrgNames([...new Set(r.data.map((x) => x.organization_id))])); setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const shown = useMemo(() => rows.filter((r) => r.status === filter && matchesUserRequest(r, names[r.organization_id] ?? "", query)), [rows, filter, query, names]);
  const count = (s: UserReqStatus) => rows.filter((r) => r.status === s).length;

  const approve = async (r: UserRequest) => {
    if (!await confirmAsync({ message: t(`Approve “${r.payload.full_name}”? The employee will be able to sign in.`, `اعتماد «${r.payload.full_name}»؟ سيتمكن الموظف من تسجيل الدخول.`), tone: "primary", confirmLabel: t("Approve", "اعتماد"), cancelLabel: t("Back", "رجوع") })) return;
    setBusyId(r.id); const res = await approveUserRequest(r.id); setBusyId(null);
    setMsg(res.ok ? { ok: true, text: t("Approved. The employee can now sign in with the password the owner chose.", "تم الاعتماد. يستطيع الموظف الدخول بكلمة المرور التي حدّدها المالك.") } : { ok: false, text: res.error }); await load();
  };
  const reject = async (r: UserRequest) => {
    const why = (reason[r.id] ?? "").trim();
    if (why.length < 3) { setMsg({ ok: false, text: t("A rejection reason is required.", "سبب الرفض مطلوب.") }); return; }
    setBusyId(r.id); const res = await rejectUserRequest(r.id, why); setBusyId(null);
    setMsg(res.ok ? { ok: true, text: t("Request rejected.", "تم رفض الطلب.") } : { ok: false, text: res.error }); await load();
  };

  return (
    <div className={`flex flex-col gap-3 ${P.root}`} data-testid="ur-inbox">
      <div className="flex gap-2 flex-wrap" role="tablist">
        {(["pending", "approved", "rejected", "cancelled"] as UserReqStatus[]).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={filter === s} onClick={() => setFilter(s)} className={`h-9 px-4 rounded-full text-sm border ${filter === s ? "bg-blue-600 border-blue-600 text-white font-bold" : `${P.line} ${P.soft} ${P.hover}`}`}>{t(META[s].en, META[s].ar)} {count(s)}</button>
        ))}
      </div>
      {msg && <div role={msg.ok ? "status" : "alert"} className={`rounded-xl border p-3 text-sm flex justify-between gap-2 ${msg.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}><span>{msg.text}</span><button type="button" onClick={() => setMsg(null)} aria-label={t("Close", "إغلاق")}>✕</button></div>}
      {loading && <div className={`flex items-center gap-2 ${P.muted} text-sm`}><Loader2 className="animate-spin" size={16} />{t("Loading…", "جارٍ التحميل…")}</div>}
      {!loading && !shown.length && <p className={`text-sm ${P.muted} py-8 text-center`}>{t("No requests here.", "لا طلبات هنا.")}</p>}
      {shown.map((r) => (
        <article key={r.id} className={`rounded-2xl border ${P.line} ${P.card} p-4 flex flex-col gap-3`} data-testid={`ur-req-${r.id}`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div><b>{r.payload.full_name}</b> <span className={`text-xs ${P.muted}`}>— {names[r.organization_id] ?? `#${r.organization_id}`}</span><div className={`text-xs ${P.muted}`} dir="ltr">{r.payload.email}{r.payload.phone ? ` · ${r.payload.phone}` : ""}</div></div>
            <div className="flex items-center gap-2"><span className={`text-xs ${P.muted}`}>{new Date(r.created_at).toLocaleDateString(lang === "en" ? "en-GB" : "ar-SA-u-nu-latn")}</span><Chip s={r.status} /></div>
          </div>
          {r.status === "rejected" && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Reason:", "سبب الرفض:")}</b> {r.reject_reason}</div>}
          <div className={`text-xs ${P.muted}`}>{r.payload.all_branches ? <b className={P.green}>{t("All branches (group-wide)", "كل فروع المجموعة")}</b> : <>{t("Branch", "الفرع")} #{r.payload.branch_id}</>} · {r.payload.read_only && <b className={P.amber}>{t("Read-only", "قراءة فقط")} · </b>}{t("Pages", "الصفحات")}: {(r.payload.pages ?? []).map((id) => { const p = ASSIGNABLE_PAGES.find((x) => x.id === id); return p ? t(p.en, p.ar) : id; }).join("، ") || "—"}</div>
          {r.status === "pending" && (
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-sm font-medium">{t("Rejection reason", "سبب الرفض")}<input className={inp} value={reason[r.id] ?? ""} onChange={(e) => setReason({ ...reason, [r.id]: e.target.value })} /></label>
              <div className="flex gap-2 flex-wrap">
                <button type="button" onClick={() => void approve(r)} disabled={busyId === r.id} className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm" data-testid={`ur-approve-${r.id}`}>{t("Approve", "اعتماد")}</button>
                <button type="button" onClick={() => void reject(r)} disabled={busyId === r.id} className={`h-11 px-5 rounded-xl border border-red-500 ${P.red} ${P.hover} disabled:opacity-50 font-bold text-sm`}>{t("Reject", "رفض")}</button>
              </div>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

