// =============================================================
// src/pages/branchRequests/BranchRequestsPage.tsx
// صفحة واحدة بعرضين: صاحب المنشأة («طلباتي» + إضافة فرع) وصاحب المنصة («الطلبات الواردة»: اعتماد/رفض).
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, RefreshCw, Search } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLang } from "../../context/LanguageContext";
import { confirmAsync } from "../../components/ConfirmDialog";
import * as DB from "../lib/accountingDb";
import BranchWizard from "./BranchWizard";
import { chipClass, usePalette } from "./requestTheme";
import { MyUserRequests, UserInbox } from "./UserRequestsPanel";
import EmployeesPanel from "./EmployeesPanel";
import {
  approveRequest, cancelRequest, fetchOrgBranches, fetchOrgNames, fetchOrgUsers, fetchUsage, listRequests, rejectRequest,
  type OrgUser,
} from "./branchRequestApi";
import {
  STATUS_META, limitState, matchesRequest, summarizePayload, type BranchReqStatus, type BranchRequest, type Usage,
} from "./branchRequestLogic";

function Chip({ s }: { s: BranchReqStatus }) {
  const { t } = useLang(); const P = usePalette(); const m = STATUS_META[s];
  return <span className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full border text-xs font-bold ${chipClass(s, m.cls, P.dark)}`}><span aria-hidden="true">{m.glyph}</span>{t(m.en, m.ar)}</span>;
}
function Bar({ pct, label }: { pct: number; label: string }) {
  const P = usePalette();
  return <div role="img" aria-label={label} className={`h-2.5 rounded-full ${P.bar} overflow-hidden`}><div className="h-full bg-blue-500" style={{ width: `${pct}%` }} /></div>;
}
const fmt = (iso: string, lang: string) => { try { return new Date(iso).toLocaleDateString(lang === "en" ? "en-GB" : "ar-SA-u-nu-latn", { day: "2-digit", month: "short", year: "numeric" }); } catch { return iso; } };

type TabKey = "branches" | "users" | "employees";
function Tabs({ v, set, withEmployees }: { v: TabKey; set: (x: TabKey) => void; withEmployees?: boolean }) {
  const { t } = useLang(); const P = usePalette();
  return (
    <div className="flex gap-2" role="tablist">
      {((withEmployees ? ["branches", "users", "employees"] : ["branches", "users"]) as TabKey[]).map((k) => (
        <button key={k} type="button" role="tab" aria-selected={v === k} onClick={() => set(k)} data-testid={`br-tab-${k}`}
          className={`h-10 px-5 rounded-xl text-sm border ${v === k ? "bg-blue-600 border-blue-600 text-white font-bold" : `${P.line} ${P.soft} ${P.hover}`}`}>
          {k === "branches" ? t("Add-branch requests", "طلبات إضافة فرع") : k === "users" ? t("Add-employee requests", "طلبات إضافة موظف") : t("Employees & permissions", "الموظفون وصلاحياتهم")}
        </button>
      ))}
    </div>
  );
}

export default function BranchRequestsPage() {
  const { isAdmin } = useAuth() as { isAdmin: boolean };
  return isAdmin ? <Inbox /> : <MyRequests />;
}

/* ───────────── صاحب المنشأة ───────────── */
function MyRequests() {
  const { t, lang, isRTL } = useLang(); const P = usePalette();
  const { ownedShopId } = useAuth() as { ownedShopId: number | null };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [rows, setRows] = useState<BranchRequest[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [branches, setBranches] = useState<{ id: number; shop_name: string }[]>([]);
  const [users, setUsers] = useState<OrgUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("branches");

  const load = useCallback(async (o: { id: number; name: string }) => {
    setLoading(true); setErr(null);
    const [r, u, b] = await Promise.all([listRequests(o.id), fetchUsage(o.id), fetchOrgBranches(o.id)]);
    if (!r.ok) setErr(r.error); else setRows(r.data);
    if (u.ok) setUsage(u.data);
    setBranches(b); setUsers(await fetchOrgUsers(b.map((x) => x.id)));
    setLoading(false);
  }, []);
  useEffect(() => { let a = true; void DB.getOrgForBranch(ownedShopId).then((o) => { if (!a) return; setOrg(o); if (o) void load(o); else setLoading(false); }).catch(() => { if (a) setLoading(false); }); return () => { a = false; }; }, [ownedShopId, load]);

  const taken = useMemo(() => [...branches.map((b) => b.shop_name), ...rows.filter((r) => r.status === "pending").map((r) => r.payload.name)], [branches, rows]);
  const cancel = async (r: BranchRequest) => {
    if (!await confirmAsync({ message: t(`Withdraw the request for “${r.payload.name}”?`, `سحب طلب «${r.payload.name}»؟`), tone: "warn", confirmLabel: t("Withdraw", "سحب"), cancelLabel: t("Keep", "إبقاء") })) return;
    const res = await cancelRequest(r.id);
    setFlash(res.ok ? t("Request withdrawn.", "تم سحب الطلب.") : res.error); if (org) await load(org);
  };
  const lim = usage ? limitState(usage) : null;

  if (loading) return <div className={`p-6 flex items-center gap-2 ${P.muted} text-sm`}><Loader2 className="animate-spin" size={16} />{t("Loading…", "جارٍ التحميل…")}</div>;
  if (!org) return <div className={`p-6 ${P.amber} text-sm`}>{t("The current branch is not linked to a company.", "الفرع الحالي غير مرتبط بشركة.")}</div>;
  return (
    <div className={`p-4 sm:p-6 max-w-4xl mx-auto flex flex-col gap-4 ${P.root}`} dir={isRTL ? "rtl" : "ltr"} data-testid="br-mine">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div><h1 className="text-2xl font-black">{t("Add-branch & employee requests", "طلبات إضافة فرع وموظف")}</h1><p className={`text-xs ${P.muted} mt-1`}>{org.name}</p></div>
        {tab === "branches" && <button type="button" onClick={() => setOpen(true)} disabled={!!lim?.blocked} className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm inline-flex items-center gap-2" data-testid="br-add"><Plus size={18} />{t("Add a branch", "إضافة فرع")}</button>}
      </div>
      <Tabs v={tab} set={setTab} withEmployees />
      {tab === "users" && <MyUserRequests org={org} branches={branches} />}
      {tab === "employees" && <EmployeesPanel org={org} branches={branches} />}
      {tab === "branches" && <>
      {usage && lim && (
        <div className={`rounded-2xl border ${P.line} ${P.card} p-4 flex flex-col gap-2`}>
          <div className="flex justify-between text-sm"><span>{t("Branches in your plan", "الفروع المستخدمة في اشتراكك")}</span><b>{t(`${usage.used} of ${usage.max}`, `${usage.used} من ${usage.max}`)}{usage.pending ? ` ${t(`(+${usage.pending} pending)`, `(+${usage.pending} معلّق)`)}` : ""}</b></div>
          <Bar pct={lim.pctUsed} label={t(`${usage.used} of ${usage.max} branches`, `${usage.used} من ${usage.max} فروع`)} />
          {lim.blocked && <p className={`text-xs ${P.amber}`}>{t("Limit reached — contact the platform owner to raise it.", "وصلت للحد — تواصل مع صاحب المنصة لرفعه.")}</p>}
        </div>
      )}
      {flash && <div role="status" className="rounded-xl border border-blue-500/40 bg-blue-500/10 p-3 text-sm flex justify-between gap-2"><span>{flash}</span><button type="button" onClick={() => setFlash(null)} aria-label={t("Close", "إغلاق")}>✕</button></div>}
      {err && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm">{err}</div>}
      <div className="flex flex-col gap-3">
        {rows.length === 0 && <p className={`text-sm ${P.muted} py-8 text-center`} data-testid="br-empty">{t("No requests yet.", "لا طلبات بعد.")}</p>}
        {rows.map((r) => (
          <article key={r.id} className={`rounded-2xl border ${P.line} ${P.card} p-4 flex flex-col gap-3`} data-testid={`br-row-${r.id}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div><b className="text-base">{r.payload.name}{r.payload.city ? ` — ${r.payload.city}` : ""}</b><div className={`text-xs ${P.muted}`}>{fmt(r.created_at, lang)}</div></div>
              <Chip s={r.status} />
            </div>
            <ul className={`text-xs ${P.muted} list-disc ps-5`}>{summarizePayload(r.payload, branches.find((b) => b.id === r.payload.copy_from_branch_id)?.shop_name ?? null, r.payload.user_ids.length, lang === "en").map((l) => <li key={l}>{l}</li>)}</ul>
            {r.status === "rejected" && r.reject_reason && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Reason:", "سبب الرفض:")}</b> {r.reject_reason}</div>}
            {r.status === "failed" && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Execution failed:", "فشل التنفيذ:")}</b> {r.error}</div>}
            {r.status === "pending" && <div><button type="button" onClick={() => void cancel(r)} className={`h-10 px-4 rounded-xl border ${P.line2} text-sm ${P.hover}`}>{t("Withdraw request", "سحب الطلب")}</button></div>}
          </article>
        ))}
      </div>
      </>}
      {open && usage && (
        <BranchWizard org={org} branches={branches} users={users} usage={usage} takenNames={taken}
          onClose={() => { setOpen(false); void load(org); }} onSubmitted={() => void load(org)} />
      )}
    </div>
  );
}

/* ───────────── صاحب المنصة ───────────── */
function Inbox() {
  const { t, lang, isRTL } = useLang(); const P = usePalette();
  const [rows, setRows] = useState<BranchRequest[]>([]);
  const [orgNames, setOrgNames] = useState<Record<number, string>>({});
  const [usage, setUsage] = useState<Record<number, Usage>>({});
  const [filter, setFilter] = useState<BranchReqStatus>("pending");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("branches");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await listRequests(null);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); setLoading(false); return; }
    setRows(r.data);
    const ids = [...new Set(r.data.map((x) => x.organization_id))];
    setOrgNames(await fetchOrgNames(ids));
    const us: Record<number, Usage> = {};
    await Promise.all(ids.map(async (id) => { const u = await fetchUsage(id); if (u.ok) us[id] = u.data; }));
    setUsage(us); setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => { const c: Record<string, number> = {}; rows.forEach((r) => { c[r.status] = (c[r.status] || 0) + 1; }); return c; }, [rows]);
  const shown = useMemo(() => rows.filter((r) => r.status === filter && matchesRequest(r, orgNames[r.organization_id] ?? "", q)), [rows, filter, q, orgNames]);
  const cur = rows.find((r) => r.id === sel) ?? shown[0] ?? null;
  useEffect(() => { setReason(""); }, [cur?.id]);

  const approve = async () => {
    if (!cur) return;
    if (!await confirmAsync({ message: t(`Approve and create “${cur.payload.name}” now?`, `اعتماد وإنشاء «${cur.payload.name}» الآن؟`), tone: "primary", confirmLabel: t("Approve", "اعتماد"), cancelLabel: t("Back", "رجوع") })) return;
    setBusy(true); const r = await approveRequest(cur.id); setBusy(false);
    setMsg(r.ok ? { ok: true, text: t("Approved and created.", "تم الاعتماد والإنشاء.") } : { ok: false, text: r.error }); await load();
  };
  const reject = async () => {
    if (!cur) return;
    if (reason.trim().length < 3) { setMsg({ ok: false, text: t("A rejection reason is required.", "سبب الرفض مطلوب.") }); return; }
    setBusy(true); const r = await rejectRequest(cur.id, reason.trim()); setBusy(false);
    setMsg(r.ok ? { ok: true, text: t("Request rejected.", "تم رفض الطلب.") } : { ok: false, text: r.error }); await load();
  };
  const u = cur ? usage[cur.organization_id] : undefined;
  const lim = u ? limitState(u) : null;
  const overLimit = !!lim && u != null && u.used + 1 > u.max;

  return (
    <div className={`p-4 sm:p-6 max-w-6xl mx-auto flex flex-col gap-4 ${P.root}`} dir={isRTL ? "rtl" : "ltr"} data-testid="br-inbox">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div><h1 className="text-2xl font-black">{t("Incoming branch requests", "الطلبات الواردة — الفروع")}</h1><p className={`text-xs ${P.muted} mt-1`}>{t("Platform management", "إدارة المنصة")}</p></div>
        <div className="flex items-center gap-2">
          <label className={`flex items-center gap-2 h-11 w-72 max-w-full rounded-xl border ${P.line} ${P.dlg} px-3`}><Search size={16} className={`${P.muted}`} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search company or branch…", "ابحث باسم المنشأة أو الفرع…")} aria-label={t("Search requests", "بحث في الطلبات")} className="flex-1 min-w-0 bg-transparent text-sm focus:outline-none" /></label>
          <button type="button" onClick={() => void load()} aria-label={t("Refresh", "تحديث")} className={`h-11 w-11 rounded-xl border ${P.line} flex items-center justify-center ${P.hover}`}><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button>
        </div>
      </div>
      <Tabs v={tab} set={setTab} />
      {tab === "users" && <UserInbox query={q} />}
      {tab === "branches" && <>
      <div className="flex gap-2 flex-wrap" role="tablist">
        {(["pending", "approved", "rejected", "failed", "cancelled"] as BranchReqStatus[]).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={filter === s} onClick={() => { setFilter(s); setSel(null); }} className={`h-9 px-4 rounded-full text-sm border ${filter === s ? "bg-blue-600 border-blue-600 text-white font-bold" : `${P.line} ${P.soft} ${P.hover}`}`}>{t(STATUS_META[s].en, STATUS_META[s].ar)} {counts[s] || 0}</button>
        ))}
      </div>
      {msg && <div role={msg.ok ? "status" : "alert"} className={`rounded-xl border p-3 text-sm flex justify-between gap-2 ${msg.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}><span>{msg.text}</span><button type="button" onClick={() => setMsg(null)} aria-label={t("Close", "إغلاق")}>✕</button></div>}
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className="flex flex-col gap-2" data-testid="br-list">
          {!shown.length && <p className={`text-sm ${P.muted} py-8 text-center`}>{loading ? t("Loading…", "جارٍ التحميل…") : t("No requests here.", "لا طلبات هنا.")}</p>}
          {shown.map((r) => (
            <button key={r.id} type="button" onClick={() => setSel(r.id)} className={`text-start rounded-2xl border-2 p-4 flex flex-col gap-1 ${cur?.id === r.id ? "border-blue-500 bg-blue-500/10" : `${P.line} ${P.card} ${P.hover}`}`}>
              <div className="flex justify-between gap-2"><b>{orgNames[r.organization_id] ?? `#${r.organization_id}`}</b><span className={`text-xs ${P.muted}`}>{fmt(r.created_at, lang)}</span></div>
              <span className="text-sm">{r.payload.name}{r.payload.city ? ` — ${r.payload.city}` : ""}</span>
            </button>
          ))}
        </div>
        {cur && (
          <section className={`rounded-2xl border ${P.line} ${P.card} p-5 flex flex-col gap-4`} data-testid="br-detail">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div><h2 className="text-xl font-black">{t("Branch request", "طلب فرع")} «{cur.payload.name}»</h2><p className={`text-xs ${P.muted} mt-1`}>{orgNames[cur.organization_id] ?? `#${cur.organization_id}`}</p></div>
              <Chip s={cur.status} />
            </div>
            {u && lim && (
              <div className={`rounded-xl border p-4 flex flex-col gap-2 ${overLimit ? "border-amber-500/50 bg-amber-500/10" : `${P.line}`}`}>
                <div className="flex justify-between text-sm"><b>{t("Limit check", "فحص الحد")}</b><span>{t(`${u.used} of ${u.max} → ${u.used + 1}`, `${u.used} من ${u.max} ← ${u.used + 1}`)}</span></div>
                <Bar pct={lim.pctWithRequest} label={t(`${u.used + 1} of ${u.max}`, `${u.used + 1} من ${u.max}`)} />
                <span className={`text-xs font-bold ${overLimit ? `${P.amber}` : `${P.green}`}`}>{overLimit ? t("⚠ Exceeds the allowed limit", "⚠ يتجاوز الحد المسموح") : t("✓ Within the allowed limit", "✓ ضمن الحد المسموح")}</span>
              </div>
            )}
            <div className={`rounded-xl border ${P.line} p-4 text-sm leading-7`}>
              <b className="block mb-1">{t("What runs on approval", "ما سيُنفَّذ عند الاعتماد")}</b>
              <ul className="list-disc ps-5">{summarizePayload(cur.payload, cur.payload.copy_from_branch_id ? `#${cur.payload.copy_from_branch_id}` : null, cur.payload.user_ids.length, lang === "en").map((l) => <li key={l}>{l}</li>)}</ul>
              <p className={`${P.amber} text-xs mt-2`}>{t("Does not create new login accounts.", "لا يتضمن إنشاء حسابات دخول جديدة.")}</p>
            </div>
            {cur.status === "rejected" && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Reason:", "سبب الرفض:")}</b> {cur.reject_reason}</div>}
            {cur.status === "failed" && <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm"><b>{t("Execution failed:", "فشل التنفيذ:")}</b> {cur.error}</div>}
            {cur.status === "pending" && (
              <>
                <label className="flex flex-col gap-1.5 text-sm font-medium">{t("Rejection reason", "سبب الرفض")} <span className={`text-xs font-normal ${P.muted}`}>{t("(shown to the company owner; required to reject)", "(يظهر لصاحب المنشأة، مطلوب عند الرفض)")}</span>
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={`rounded-xl border ${P.line} ${P.field} px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`} data-testid="br-reason" />
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <button type="button" onClick={() => void approve()} disabled={busy} className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm" data-testid="br-approve">{t("Approve & create", "اعتماد وتنفيذ")}</button>
                  <button type="button" onClick={() => void reject()} disabled={busy} className={`h-11 px-5 rounded-xl border border-red-500 ${P.red} hover:bg-red-500/10 disabled:opacity-50 font-bold text-sm`} data-testid="br-reject">{t("Reject", "رفض")}</button>
                  <span className={`text-xs ${P.muted}`}>{t("Runs as one unit; on failure nothing is created.", "يُنفَّذ دفعة واحدة، وعند الفشل لا يُنشأ شيء.")}</span>
                </div>
              </>
            )}
          </section>
        )}
      </div>
      </>}
    </div>
  );
}
