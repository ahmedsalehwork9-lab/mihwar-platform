// =============================================================
// src/pages/branchRequests/UserRequestsPanel.tsx
// طلبات إضافة موظف: عرض المالك (إرسال/متابعة/سحب) وعرض صاحب المنصة (اعتماد بإنشاء الحساب/رفض).
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { confirmAsync } from "../../components/ConfirmDialog";
import {
  approveUserRequest, cancelUserRequest, fetchOrgNames, listUserRequests, rejectUserRequest, submitUserRequest,
} from "./branchRequestApi";
import {
  EMPTY_USER_DRAFT, buildUserPayload, generateTempPassword, matchesUserRequest, validateTempPassword, validateUserDraft,
  type UserDraft, type UserReqStatus, type UserRequest,
} from "./userRequestLogic";

const META: Record<UserReqStatus, { ar: string; en: string; glyph: string; cls: string }> = {
  pending: { ar: "بانتظار الاعتماد", en: "Pending approval", glyph: "◷", cls: "bg-amber-500/15 text-amber-300 border-amber-500/40" },
  approved: { ar: "معتمد", en: "Approved", glyph: "✓", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40" },
  rejected: { ar: "مرفوض", en: "Rejected", glyph: "✕", cls: "bg-red-500/15 text-red-300 border-red-500/40" },
  cancelled: { ar: "مسحوب", en: "Withdrawn", glyph: "—", cls: "bg-slate-500/15 text-slate-300 border-slate-500/40" },
};
function Chip({ s }: { s: UserReqStatus }) {
  const { t } = useLang(); const m = META[s];
  return <span className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full border text-xs font-bold ${m.cls}`}><span aria-hidden="true">{m.glyph}</span>{t(m.en, m.ar)}</span>;
}
const inp = "h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";

/* ───────────── المالك ───────────── */
export function MyUserRequests({ org, branches }: { org: { id: number; name: string }; branches: { id: number; shop_name: string }[] }) {
  const { t, lang } = useLang();
  const [rows, setRows] = useState<UserRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<UserDraft>(EMPTY_USER_DRAFT);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [touched, setTouched] = useState(false);

  const load = useCallback(async () => { setLoading(true); const r = await listUserRequests(org.id); if (r.ok) setRows(r.data); else setMsg({ ok: false, text: r.error }); setLoading(false); }, [org.id]);
  useEffect(() => { void load(); }, [load]);
  const taken = useMemo(() => rows.filter((r) => r.status === "pending").map((r) => r.payload.email), [rows]);
  const errs = validateUserDraft(d, taken);
  const bad = Object.keys(errs).length > 0;
  const branchName = (id: number) => branches.find((b) => b.id === id)?.shop_name ?? `#${id}`;

  const submit = async () => {
    setTouched(true); if (bad) return;
    setBusy(true); const r = await submitUserRequest(org.id, buildUserPayload(d)); setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: t("Request sent. The platform owner will create the account after approval.", "تم إرسال الطلب. سينشئ صاحب المنصة الحساب بعد الاعتماد.") });
    setOpen(false); setD(EMPTY_USER_DRAFT); setTouched(false); await load();
  };
  const cancel = async (r: UserRequest) => {
    if (!await confirmAsync({ message: t(`Withdraw the request for “${r.payload.full_name}”?`, `سحب طلب «${r.payload.full_name}»؟`), tone: "warn", confirmLabel: t("Withdraw", "سحب"), cancelLabel: t("Keep", "إبقاء") })) return;
    const res = await cancelUserRequest(r.id); setMsg(res.ok ? { ok: true, text: t("Request withdrawn.", "تم سحب الطلب.") } : { ok: false, text: res.error }); await load();
  };
  const fe = (k: keyof typeof errs) => (touched && errs[k] ? <span role="alert" className="text-xs text-red-400">{t(errs[k]!.en, errs[k]!.ar)}</span> : null);

  return (
    <div className="flex flex-col gap-3" data-testid="ur-mine">
      <div className="flex justify-end"><button type="button" onClick={() => setOpen(true)} className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm inline-flex items-center gap-2" data-testid="ur-add"><Plus size={18} />{t("Add an employee", "إضافة موظف")}</button></div>
      {msg && <div role={msg.ok ? "status" : "alert"} className={`rounded-xl border p-3 text-sm flex justify-between gap-2 ${msg.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}><span>{msg.text}</span><button type="button" onClick={() => setMsg(null)} aria-label={t("Close", "إغلاق")}>✕</button></div>}
      {loading && <div className="flex items-center gap-2 text-slate-400 text-sm"><Loader2 className="animate-spin" size={16} />{t("Loading…", "جارٍ التحميل…")}</div>}
      {!loading && rows.length === 0 && <p className="text-sm text-slate-400 py-8 text-center">{t("No requests yet.", "لا طلبات بعد.")}</p>}
      {rows.map((r) => (
        <article key={r.id} className="rounded-2xl border border-slate-700 bg-slate-900/60 p-4 flex flex-col gap-2" data-testid={`ur-row-${r.id}`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div><b>{r.payload.full_name}</b><div className="text-xs text-slate-400" dir="ltr">{r.payload.email}</div></div><Chip s={r.status} />
          </div>
          <div className="text-xs text-slate-400">{t("Branch", "الفرع")}: {branchName(r.payload.branch_id)} · {new Date(r.created_at).toLocaleDateString(lang === "en" ? "en-GB" : "ar-SA-u-nu-latn")}</div>
          {r.status === "rejected" && r.reject_reason && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Reason:", "سبب الرفض:")}</b> {r.reject_reason}</div>}
          {r.status === "approved" && <div className="text-xs text-emerald-400">{t("Account created — the platform owner will share the login details with you.", "تم إنشاء الحساب — سيسلّمك صاحب المنصة بيانات الدخول.")}</div>}
          {r.status === "pending" && <div><button type="button" onClick={() => void cancel(r)} className="h-10 px-4 rounded-xl border border-slate-600 text-sm hover:bg-slate-800">{t("Withdraw request", "سحب الطلب")}</button></div>}
        </article>
      ))}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" data-testid="ur-dialog">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 flex flex-col gap-3">
            <h2 className="text-lg font-black">{t("Add an employee", "إضافة موظف")}</h2>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Full name", "الاسم الكامل")}<input className={inp} value={d.fullName} onChange={(e) => setD({ ...d, fullName: e.target.value })} data-testid="ur-name" />{fe("fullName")}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Login email", "إيميل الدخول")}<input className={inp} dir="ltr" type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} data-testid="ur-email" />{fe("email")}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Phone (optional)", "الهاتف (اختياري)")}<input className={inp} dir="ltr" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />{fe("phone")}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Branch", "الفرع")}
              <select className={inp} value={d.branchId ?? ""} onChange={(e) => setD({ ...d, branchId: e.target.value ? Number(e.target.value) : null })} data-testid="ur-branch">
                <option value="">{t("— Select —", "— اختر —")}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.shop_name}</option>)}
              </select>{fe("branchId")}</label>
            <p className="text-xs text-slate-400">{t("No password is sent. The platform owner sets it when approving.", "لا تُرسَل كلمة مرور؛ يضبطها صاحب المنصة عند الاعتماد.")}</p>
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" onClick={() => { setOpen(false); setTouched(false); }} className="h-11 px-5 rounded-xl border border-slate-600 text-sm">{t("Cancel", "إلغاء")}</button>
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
  const { t, lang } = useLang();
  const [rows, setRows] = useState<UserRequest[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState<UserReqStatus>("pending");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pw, setPw] = useState<Record<number, string>>({});
  const [reason, setReason] = useState<Record<number, string>>({});
  const [done, setDone] = useState<{ email: string; password: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); const r = await listUserRequests(null);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); setLoading(false); return; }
    setRows(r.data); setNames(await fetchOrgNames([...new Set(r.data.map((x) => x.organization_id))])); setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const shown = useMemo(() => rows.filter((r) => r.status === filter && matchesUserRequest(r, names[r.organization_id] ?? "", query)), [rows, filter, query, names]);
  const count = (s: UserReqStatus) => rows.filter((r) => r.status === s).length;

  const approve = async (r: UserRequest) => {
    const p = pw[r.id] ?? "";
    const bad = validateTempPassword(p); if (bad) { setMsg({ ok: false, text: t(bad.en, bad.ar) }); return; }
    if (!await confirmAsync({ message: t(`Create the account for “${r.payload.full_name}” and approve?`, `إنشاء حساب «${r.payload.full_name}» واعتماد الطلب؟`), tone: "primary", confirmLabel: t("Create & approve", "إنشاء واعتماد"), cancelLabel: t("Back", "رجوع") })) return;
    setBusyId(r.id); const res = await approveUserRequest(r.id, r.payload, p); setBusyId(null);
    if (!res.ok) { setMsg({ ok: false, text: res.error }); await load(); return; }
    setDone({ email: r.payload.email, password: p }); setMsg(null); await load();
  };
  const reject = async (r: UserRequest) => {
    const why = (reason[r.id] ?? "").trim();
    if (why.length < 3) { setMsg({ ok: false, text: t("A rejection reason is required.", "سبب الرفض مطلوب.") }); return; }
    setBusyId(r.id); const res = await rejectUserRequest(r.id, why); setBusyId(null);
    setMsg(res.ok ? { ok: true, text: t("Request rejected.", "تم رفض الطلب.") } : { ok: false, text: res.error }); await load();
  };

  return (
    <div className="flex flex-col gap-3" data-testid="ur-inbox">
      <div className="flex gap-2 flex-wrap" role="tablist">
        {(["pending", "approved", "rejected", "cancelled"] as UserReqStatus[]).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={filter === s} onClick={() => setFilter(s)} className={`h-9 px-4 rounded-full text-sm border ${filter === s ? "bg-blue-600 border-blue-600 text-white font-bold" : "border-slate-700 text-slate-300 hover:bg-slate-800"}`}>{t(META[s].en, META[s].ar)} {count(s)}</button>
        ))}
      </div>
      {msg && <div role={msg.ok ? "status" : "alert"} className={`rounded-xl border p-3 text-sm flex justify-between gap-2 ${msg.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}><span>{msg.text}</span><button type="button" onClick={() => setMsg(null)} aria-label={t("Close", "إغلاق")}>✕</button></div>}
      {done && (
        <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm flex flex-col gap-1" data-testid="ur-done">
          <b>{t("Account created. Share these details with the owner now — the password is not stored.", "تم إنشاء الحساب. سلّم هذه البيانات للمالك الآن — كلمة المرور لا تُحفظ.")}</b>
          <span dir="ltr">{done.email}</span><span dir="ltr" className="font-mono">{done.password}</span>
          <div><button type="button" onClick={() => setDone(null)} className="h-9 px-4 rounded-xl border border-slate-600 text-sm mt-1">{t("Done", "تم")}</button></div>
        </div>
      )}
      {loading && <div className="flex items-center gap-2 text-slate-400 text-sm"><Loader2 className="animate-spin" size={16} />{t("Loading…", "جارٍ التحميل…")}</div>}
      {!loading && !shown.length && <p className="text-sm text-slate-400 py-8 text-center">{t("No requests here.", "لا طلبات هنا.")}</p>}
      {shown.map((r) => (
        <article key={r.id} className="rounded-2xl border border-slate-700 bg-slate-900/60 p-4 flex flex-col gap-3" data-testid={`ur-req-${r.id}`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div><b>{r.payload.full_name}</b> <span className="text-xs text-slate-400">— {names[r.organization_id] ?? `#${r.organization_id}`}</span><div className="text-xs text-slate-400" dir="ltr">{r.payload.email}{r.payload.phone ? ` · ${r.payload.phone}` : ""}</div></div>
            <div className="flex items-center gap-2"><span className="text-xs text-slate-400">{new Date(r.created_at).toLocaleDateString(lang === "en" ? "en-GB" : "ar-SA-u-nu-latn")}</span><Chip s={r.status} /></div>
          </div>
          {r.status === "rejected" && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Reason:", "سبب الرفض:")}</b> {r.reject_reason}</div>}
          {r.status === "pending" && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-medium">{t("Temporary password (min 8)", "كلمة مرور مؤقتة (٨ أحرف فأكثر)")}
                <span className="flex gap-2"><input className={`${inp} flex-1 min-w-0`} dir="ltr" value={pw[r.id] ?? ""} onChange={(e) => setPw({ ...pw, [r.id]: e.target.value })} data-testid={`ur-pw-${r.id}`} />
                  <button type="button" onClick={() => setPw({ ...pw, [r.id]: generateTempPassword() })} className="h-11 px-3 rounded-xl border border-slate-600 text-xs hover:bg-slate-800">{t("Generate", "توليد")}</button></span></label>
              <label className="flex flex-col gap-1 text-sm font-medium">{t("Rejection reason", "سبب الرفض")}<input className={inp} value={reason[r.id] ?? ""} onChange={(e) => setReason({ ...reason, [r.id]: e.target.value })} /></label>
              <div className="sm:col-span-2 flex gap-2 flex-wrap">
                <button type="button" onClick={() => void approve(r)} disabled={busyId === r.id} className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm" data-testid={`ur-approve-${r.id}`}>{t("Create account & approve", "إنشاء الحساب واعتماد")}</button>
                <button type="button" onClick={() => void reject(r)} disabled={busyId === r.id} className="h-11 px-5 rounded-xl border border-red-500 text-red-400 hover:bg-red-500/10 disabled:opacity-50 font-bold text-sm">{t("Reject", "رفض")}</button>
              </div>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

