// تتبع الأجهزة — صفحة مالك المنصة فقط (/owner/devices).
// الحماية الفعلية في الخادم: كل دوال owner_* ترفض غير is_admin بـ 42501 (HTTP 403). الواجهة تعرض فقط.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import SearchSelect from "../../components/ui/SearchSelect";
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Download, Layers, Loader2, MonitorSmartphone, RefreshCw, Search, Settings2, ShieldAlert, Store, X } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";
import { filterCompanies, isForbidden, isRpcMissing, toCsv, type CompanyFilter, type CompanyRow } from "../lib/deviceModel";
import { smartMatch } from "../lib/smartSearch";
import {
  ownerAudit, ownerCompanyDevices, ownerOverview, ownerResetUser, ownerRevokeDevice, ownerSetCompanyLimit, ownerSetUserLimit, ownerStructure,
  type AuditRow, type OwnerDeviceRow,
} from "../lib/deviceApi";
import { buildStructure, sliceUsers, structureSearchText, userBranchMap, usersPerBranch, type OrgStructure, type Structure } from "../lib/deviceHierarchy";

import { confirmAsync } from '../../components/ConfirmDialog';
const CARD = "rounded-2xl border border-slate-800 bg-slate-900";
const BTN = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-xs font-bold disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold disabled:opacity-40";
const BTN_RED = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 text-xs font-bold disabled:opacity-40";

const ACTION_LABEL: Record<string, { en: string; ar: string }> = {
  device_registered: { en: "Device registered", ar: "تسجيل جهاز جديد" },
  login_blocked_limit: { en: "Login blocked (limit)", ar: "رفض دخول (وصل الحد)" },
  login_refused_revoked: { en: "Revoked device refused", ar: "رفض جهاز ملغى" },
  login_rate_limited: { en: "Rate-limited", ar: "حد محاولات الدخول" },
  device_revoked: { en: "Device revoked", ar: "إلغاء جهاز" },
  device_removed_by_user: { en: "Device removed by user", ar: "المستخدم حذف جهازه" },
  user_devices_reset: { en: "User devices reset", ar: "تصفير أجهزة مستخدم" },
  company_limit_changed: { en: "Company limit/type changed", ar: "تغيير حد/نوع الشركة" },
  user_limit_changed: { en: "User limit changed", ar: "تغيير حد مستخدم" },
};

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
const errText = (e: unknown): string => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e));

export default function OwnerDevicesPage() {
  const { t, lang, isRTL } = useLang();
  const { isAdmin } = useAuth();
  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<{ kind: "forbidden" | "missing" | "other"; text: string } | null>(null);
  const [flt, setFlt] = useState<CompanyFilter>({ type: "all", atLimit: false, q: "" });
  const [tab, setTab] = useState<"companies" | "audit">("companies");
  const [open, setOpen] = useState<CompanyRow | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [limitFor, setLimitFor] = useState<CompanyRow | null>(null);
  const [structure, setStructure] = useState<Structure>(new Map());
  const [branchOf, setBranchOf] = useState<Map<string, number>>(new Map());
  const [structOk, setStructOk] = useState(true);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const fmt = useCallback((d: string | null) => (d ? new Date(d).toLocaleString(lang === "en" ? "en-GB" : "ar-SA", { dateStyle: "medium", timeStyle: "short" }) : "—"), [lang]);
  const toast = (m: string) => { setFlash(m); window.setTimeout(() => setFlash(null), 3500); };
  const fail = (e: unknown) => {
    const x = e as { code?: string; message?: string; status?: number };
    setErr({ kind: isForbidden(x) ? "forbidden" : isRpcMissing(x) ? "missing" : "other", text: errText(e) });
  };

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setRows(await ownerOverview()); } catch (e) { fail(e); } finally { setLoading(false); }
    // الهيكل للعرض فقط: لو فشلت القراءة نكمل بالقائمة المسطّحة بدل حجب الصفحة
    try { const st = await ownerStructure(); setStructure(buildStructure(st.groups, st.shops)); setBranchOf(userBranchMap(st.profiles, st.shops)); setStructOk(true); } catch { setStructOk(false); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isAdmin) void load(); else setLoading(false); }, [isAdmin, load]);
  useEffect(() => { if (tab === "audit" && isAdmin) void ownerAudit(null, 300).then(setAudit).catch(fail); }, [tab, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => filterCompanies(rows, flt, (r) => structureSearchText(structure.get(r.company_id))), [rows, flt, structure]);
  const totals = useMemo(() => { let g = 0, b = 0; for (const st of structure.values()) { g += st.groups.length; b += st.branches.length; } return { groups: g, branches: b }; }, [structure]);
  const branchCounts = useMemo(() => usersPerBranch(branchOf, branchOf.keys()), [branchOf]);
  const toggle = (id: number) => setExpanded((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const stats = useMemo(() => ({
    companies: rows.length, demo: rows.filter((r) => r.account_type === "demo").length, paid: rows.filter((r) => r.account_type === "paid").length,
    devices: rows.reduce((a, r) => a + r.active_devices, 0), atLimit: rows.filter((r) => r.users_at_limit > 0).length,
  }), [rows]);

  if (!isAdmin) return <div className="p-10 text-center text-red-400 font-bold" data-testid="od-denied">{t("Not authorized (403)", "غير مصرح (403)")}</div>;

  const exportCompanies = () => download("devices-companies.csv", toCsv(
    ["group", "companies_branches", "type", "users", "active_devices", "limit_per_user", "users_at_limit", "last_activity"],
    shown.map((r) => [r.company_name, (structure.get(r.company_id)?.branches.map((b) => b.name).join(" | ")) ?? "", r.account_type, r.users_count, r.active_devices, r.max_devices, r.users_at_limit, r.last_activity ?? ""])));

  return (
    <div className="p-4 lg:p-6 min-h-screen" dir={isRTL ? "rtl" : "ltr"} data-testid="owner-devices">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-white text-2xl font-black flex items-center gap-2"><MonitorSmartphone className="text-blue-400" size={24} />{t("Device Tracking", "تتبع الأجهزة")}</h1>
            <p className="text-slate-500 text-sm mt-1">{t("Platform owner only — devices per user, by group and company/branch", "لمالك المنصة فقط — أجهزة كل مستخدم حسب المجموعة والشركة/الفرع")}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={exportCompanies} disabled={!shown.length} className={BTN} data-testid="od-export"><Download size={14} />{t("Export CSV", "تصدير CSV")}</button>
            <button onClick={() => void load()} className={BTN}><RefreshCw size={14} className={loading ? "animate-spin" : ""} />{t("Refresh", "تحديث")}</button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-5">
          {([["companies", t("Groups (accounts)", "المجموعات (الحسابات)"), stats.companies], ["branches", t("Companies / branches", "الشركات / الفروع"), totals.branches], ["demo", t("Demo", "ديمو"), stats.demo], ["paid", t("Paid", "مدفوع"), stats.paid], ["devices", t("Active devices", "أجهزة نشطة"), stats.devices], ["limit", t("At limit", "وصلت الحد"), stats.atLimit]] as const).map(([k, label, n]) => (
            <div key={k} className={`${CARD} p-3`}><div className={`text-2xl font-black ${k === "limit" && n > 0 ? "text-red-400" : "text-white"}`}>{n}</div><div className="text-xs text-slate-400">{label}</div></div>
          ))}
        </div>

        <div className="flex gap-2 mb-4" role="tablist">
          {(["companies", "audit"] as const).map((x) => (
            <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)} className={`px-4 py-2 rounded-lg text-sm font-bold border-b-2 ${tab === x ? "bg-blue-600/20 text-blue-200 border-blue-500" : "text-slate-400 border-transparent hover:text-white"}`}>
              {x === "companies" ? t("Groups & companies", "المجموعات والشركات") : t("Audit log", "سجل التدقيق")}
            </button>
          ))}
        </div>

        {flash && <div className="mb-3 rounded-lg bg-slate-800 px-4 py-2 text-sm text-slate-100" role="status">{flash}</div>}
        {err && (
          <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200" role="alert" data-testid="od-error">
            {err.kind === "forbidden" ? t("Not authorized (403) — platform owner only.", "غير مصرح (403) — لمالك المنصة فقط.")
              : err.kind === "missing" ? t("Device tracking SQL has not been applied yet. Run the reviewed migration first.", "ملف SQL الخاص بتتبع الأجهزة لم يُطبَّق بعد. نفّذه بعد المراجعة.")
              : err.text}
          </div>
        )}

        {tab === "companies" && (<>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
              <input value={flt.q} onChange={(e) => setFlt({ ...flt, q: e.target.value })} data-testid="od-search" placeholder={t("Search group, company/branch…", "ابحث باسم المجموعة أو الشركة/الفرع…")} className="w-full rounded-xl bg-slate-900 border border-slate-800 ps-9 pe-3 py-2.5 text-sm text-white outline-none focus:border-blue-500" />
            </div>
            <select value={flt.type} onChange={(e) => setFlt({ ...flt, type: e.target.value as CompanyFilter["type"] })} aria-label={t("Account type", "نوع الحساب")} className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5 text-sm text-white">
              <option value="all">{t("All types", "كل الأنواع")}</option><option value="demo">{t("Demo", "ديمو")}</option><option value="paid">{t("Paid", "مدفوع")}</option>
            </select>
            <label className="inline-flex items-center gap-2 text-sm text-slate-300 px-2"><input type="checkbox" checked={flt.atLimit} onChange={(e) => setFlt({ ...flt, atLimit: e.target.checked })} data-testid="od-atlimit" />{t("At limit only", "وصلت الحد فقط")}</label>
          </div>
          <p className="text-[11px] text-slate-500 mb-3">{t("Tip: search matches the group, its sub-groups and its companies/branches; open a group to search users by email.", "ملاحظة: البحث يطابق اسم المجموعة ومجموعاتها الفرعية وشركاتها/فروعها؛ افتح المجموعة للبحث في إيميلات مستخدميها.")}{!structOk && <span className="text-amber-300"> — {t("Branch structure could not be loaded; showing groups only.", "تعذّر تحميل هيكل الفروع؛ تُعرض المجموعات فقط.")}</span>}</p>

          {loading ? <div className="flex justify-center py-16 text-slate-400"><Loader2 className="animate-spin" /></div>
            : shown.length === 0 ? <div className={`${CARD} p-10 text-center text-slate-400`} data-testid="od-empty">{t("No groups", "لا توجد مجموعات")}</div>
            : (<>
              <div className={`${CARD} overflow-x-auto hidden md:block`}>
                <table className="w-full text-sm">
                  <thead><tr className="text-slate-400 text-xs border-b border-slate-800">
                    {[t("Group (account)", "المجموعة (الحساب)"), t("Companies / branches", "الشركات / الفروع"), t("Type", "النوع"), t("Users", "المستخدمون"), t("Active devices", "أجهزة نشطة"), t("Limit / user", "الحد لكل مستخدم"), t("Last activity", "آخر نشاط"), ""].map((h, i) => <th key={i} className="p-3 text-start font-semibold">{h}</th>)}
                  </tr></thead>
                  <tbody>{shown.map((r) => { const st = structure.get(r.company_id); const isOpen = expanded.has(r.company_id); const nb = st?.branches.length ?? 0; const ng = st?.groups.length ?? 0; return (
                    <Fragment key={r.company_id}>
                    <tr className="border-b border-slate-800/60 hover:bg-slate-800/40 cursor-pointer" onClick={() => setOpen(r)} data-testid="od-row">
                      <td className="p-3 text-white font-bold">
                        <button className="me-2 align-middle text-slate-400 hover:text-white" aria-label={t("Show companies/branches", "عرض الشركات/الفروع")} aria-expanded={isOpen} disabled={nb === 0} onClick={(e) => { e.stopPropagation(); toggle(r.company_id); }}>{isOpen ? <ChevronDown size={16} /> : isRTL ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}</button>
                        {r.company_name}{r.users_at_limit > 0 && <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-[11px] px-2 py-0.5" data-testid="od-badge-limit"><AlertTriangle size={11} />{t("At limit", "وصل الحد")} ({r.users_at_limit})</span>}</td>
                      <td className="p-3 text-slate-200 whitespace-nowrap"><span className="inline-flex items-center gap-1"><Store size={13} className="text-slate-500" />{nb}</span>{ng > 0 && <span className="ms-3 inline-flex items-center gap-1 text-slate-400 text-xs"><Layers size={13} />{ng} {t("sub-groups", "مجموعات فرعية")}</span>}</td>
                      <td className="p-3"><span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${r.account_type === "demo" ? "bg-amber-500/15 text-amber-300 border-amber-500/30" : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"}`}>{r.account_type === "demo" ? t("Demo", "ديمو") : t("Paid", "مدفوع")}</span></td>
                      <td className="p-3 text-slate-200">{r.users_count}</td><td className="p-3 text-slate-200">{r.active_devices}</td><td className="p-3 text-slate-200">{r.max_devices}</td>
                      <td className="p-3 text-slate-400 whitespace-nowrap">{fmt(r.last_activity)}</td>
                      <td className="p-3"><button className={BTN} onClick={(e) => { e.stopPropagation(); setLimitFor(r); }} aria-label={t("Group device settings", "إعدادات أجهزة المجموعة")}><Settings2 size={14} /></button></td>
                    </tr>
                    {isOpen && <tr className="border-b border-slate-800/60 bg-slate-950/40"><td colSpan={8} className="px-6 py-3"><BranchList st={st} counts={branchCounts} /></td></tr>}
                    </Fragment>); })}
                  </tbody>
                </table>
              </div>
              <ul className="space-y-3 md:hidden" data-testid="od-cards">{shown.map((r) => (
                <li key={r.company_id} className={`${CARD} p-4`} onClick={() => setOpen(r)}>
                  <div className="flex items-start justify-between gap-2"><div><div className="text-white font-bold">{r.company_name}</div><div className="text-slate-400 text-xs mt-0.5 inline-flex items-center gap-1"><Store size={12} />{structure.get(r.company_id)?.branches.length ?? 0} {t("companies/branches", "شركات/فروع")}</div></div>
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${r.account_type === "demo" ? "bg-amber-500/15 text-amber-300 border-amber-500/30" : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"}`}>{r.account_type === "demo" ? t("Demo", "ديمو") : t("Paid", "مدفوع")}</span></div>
                  {r.users_at_limit > 0 && <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-[11px] px-2 py-0.5"><AlertTriangle size={11} />{t("At limit", "وصل الحد")} ({r.users_at_limit})</div>}
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs text-slate-400">
                    <div><div className="text-lg font-black text-white">{r.users_count}</div>{t("Users", "المستخدمون")}</div>
                    <div><div className="text-lg font-black text-white">{r.active_devices}</div>{t("Devices", "الأجهزة")}</div>
                    <div><div className="text-lg font-black text-white">{r.max_devices}</div>{t("Limit", "الحد")}</div></div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-400"><span>{fmt(r.last_activity)}</span>
                    <button className={BTN} onClick={(e) => { e.stopPropagation(); setLimitFor(r); }} aria-label={t("Company settings", "إعدادات الشركة")}><Settings2 size={14} />{t("Settings", "إعدادات")}</button></div>
                </li>))}</ul></>)}
        </>)}

        {tab === "audit" && (
          <div className={`${CARD} overflow-x-auto`} data-testid="od-audit">
            <table className="w-full text-sm min-w-[680px]">
              <thead><tr className="text-slate-400 text-xs border-b border-slate-800">{[t("When", "متى"), t("Who", "من"), t("Action", "الإجراء"), t("Target", "المستهدف"), t("Details", "تفاصيل")].map((h) => <th key={h} className="p-3 text-start font-semibold">{h}</th>)}</tr></thead>
              <tbody>{audit.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-slate-400">{t("No records", "لا سجلات")}</td></tr> : audit.map((a) => (
                <tr key={a.id} className="border-b border-slate-800/60">
                  <td className="p-3 text-slate-400 whitespace-nowrap">{fmt(a.at)}</td><td className="p-3 text-slate-200" dir="ltr">{a.actor_email ?? "—"}</td>
                  <td className="p-3 text-white font-semibold">{ACTION_LABEL[a.action]?.[lang === "en" ? "en" : "ar"] ?? a.action}</td>
                  <td className="p-3 text-slate-300" dir="ltr">{a.target_email ?? "—"}</td>
                  <td className="p-3 text-slate-500 text-xs" dir="ltr">{Object.keys(a.details || {}).length ? JSON.stringify(a.details) : ""}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </div>

      {open && <CompanyPanel company={open} st={structure.get(open.company_id)} branchOf={branchOf} onClose={() => setOpen(null)} onChanged={() => void load()} fmt={fmt} toast={toast} />}
      {limitFor && <LimitDialog company={limitFor} onClose={() => setLimitFor(null)} onSaved={() => { setLimitFor(null); toast(t("Saved", "تم الحفظ")); void load(); }} />}
    </div>
  );
}

// ───────── تفاصيل الشركة: المستخدمون وأجهزتهم ─────────
function CompanyPanel({ company, st, branchOf, onClose, onChanged, fmt, toast }: { company: CompanyRow; st: OrgStructure | undefined; branchOf: Map<string, number>; onClose: () => void; onChanged: () => void; fmt: (d: string | null) => string; toast: (m: string) => void }) {
  const { t, isRTL } = useLang();
  const [data, setData] = useState<OwnerDeviceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [userLimit, setUserLimit] = useState<{ id: string; email: string | null; cur: number } | null>(null);
  const [groupSel, setGroupSel] = useState<string>("all");
  const [branchSel, setBranchSel] = useState<string>("all");

  const load = useCallback(async () => { setLoading(true); try { setData(await ownerCompanyDevices(company.company_id)); } catch (e) { toast(errText(e)); } finally { setLoading(false); } }, [company.company_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const users = useMemo(() => {
    const m = new Map<string, { user_id: string; head: OwnerDeviceRow; devices: OwnerDeviceRow[] }>();
    for (const r of data) { const g = m.get(r.user_id) ?? { user_id: r.user_id, head: r, devices: [] }; if (r.device_row_id) g.devices.push(r); m.set(r.user_id, g); }
    return [...m.values()].filter((g) => smartMatch(q.trim(), g.head.email, g.head.full_name));
  }, [data, q]);

  const parse = (v: string): "all" | "none" | number => (v === "all" || v === "none" ? v : Number(v));
  const slices = useMemo(() => sliceUsers(users, st, branchOf, { group: parse(groupSel), branch: parse(branchSel) }), [users, st, branchOf, groupSel, branchSel]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasStruct = !!st && st.branches.length > 0;
  const branchChoices = (st?.branches ?? []).filter((b) => groupSel === "all" || (groupSel === "none" ? b.groupId == null : b.groupId === Number(groupSel)));
  const branchName = (uid: string): string => { const b = branchOf.get(uid); return st?.branches.find((x) => x.id === b)?.name ?? ""; };
  const groupName = (uid: string): string => { const b = st?.branches.find((x) => x.id === branchOf.get(uid)); return b?.groupId != null ? st?.groups.find((g) => g.id === b.groupId)?.name ?? "" : ""; };
  const act = async (key: string, fn: () => Promise<unknown>, msg: string) => {
    setBusy(key); try { await fn(); toast(msg); await load(); onChanged(); } catch (e) { toast(errText(e)); } finally { setBusy(null); }
  };
  const exportDevices = () => download(`devices-${company.company_name}.csv`, toCsv(
    ["group", "sub_group", "company_branch", "user_email", "user_name", "browser", "os", "ip", "first_seen", "last_seen", "status"],
    data.filter((r) => r.device_row_id).map((r) => [company.company_name, groupName(r.user_id), branchName(r.user_id), r.email, r.full_name, r.browser, r.os, r.ip, r.first_seen_at, r.last_seen_at, r.status])));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={onClose} role="dialog" aria-modal="true" dir={isRTL ? "rtl" : "ltr"} data-testid="od-panel">
      <div className="w-full max-w-3xl h-full overflow-y-auto bg-slate-950 border-s border-slate-800 p-4 lg:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div><h2 className="text-white text-xl font-black">{company.company_name}</h2>
            <p className="text-slate-400 text-xs mt-1">{company.account_type === "demo" ? t("Demo", "ديمو") : t("Paid", "مدفوع")} · {t("Default limit", "الحد الافتراضي")}: {company.max_devices}</p></div>
          <div className="flex gap-2"><button className={BTN} onClick={exportDevices} disabled={!data.length}><Download size={14} />CSV</button><button className={BTN} onClick={onClose} aria-label={t("Close", "إغلاق")}><X size={14} /></button></div>
        </div>
        <div className="relative mb-4"><Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search user name or email…", "ابحث باسم أو إيميل المستخدم…")} className="w-full rounded-xl bg-slate-900 border border-slate-800 ps-9 pe-3 py-2.5 text-sm text-white outline-none focus:border-blue-500" /></div>
        {hasStruct && (
          <div className="flex flex-wrap gap-2 mb-4" data-testid="od-filters">
            {st!.groups.length > 0 && (
              <SearchSelect<string> value={groupSel} onChange={(v) => { setGroupSel(String(v)); setBranchSel("all"); }} ariaLabel={t("Sub-group", "المجموعة الفرعية")} className={`rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white min-w-[180px] flex items-center justify-between gap-2 text-start`} options={[{ value: "all", label: t("All sub-groups", "كل المجموعات الفرعية") }, ...st!.groups.map((g) => ({ value: String(g.id), label: g.name })), { value: "none", label: t("No sub-group", "بدون مجموعة فرعية") }]} />)}
            <SearchSelect<string> value={branchSel} onChange={(v) => setBranchSel(String(v))} ariaLabel={t("Company / branch", "الشركة / الفرع")} testId="od-branch-filter" className={`rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white min-w-[200px] flex items-center justify-between gap-2 text-start`} options={[{ value: "all", label: t("All companies / branches", "كل الشركات / الفروع") }, ...branchChoices.map((b) => ({ value: String(b.id), label: b.name })), { value: "none", label: t("No branch assigned", "بدون فرع") }]} />
          </div>)}
        {loading ? <div className="flex justify-center py-12 text-slate-400"><Loader2 className="animate-spin" /></div>
          : users.length === 0 ? <div className={`${CARD} p-8 text-center text-slate-400`}>{t("No users", "لا مستخدمين")}</div>
          : slices.length === 0 ? <div className={`${CARD} p-8 text-center text-slate-400`}>{t("No users in this selection", "لا مستخدمين في هذا الاختيار")}</div>
          : <div className="space-y-6">{slices.map((sl) => (
            <div key={sl.key} data-testid="od-slice">
              {hasStruct && (
                <h3 className="flex flex-wrap items-center gap-2 text-sm font-black text-slate-200 mb-3">
                  {sl.groupName && <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 text-violet-200 border border-violet-500/30 px-2 py-0.5 text-xs"><Layers size={12} />{sl.groupName}</span>}
                  <span className="inline-flex items-center gap-1"><Store size={14} className="text-slate-400" />{sl.branchName ?? t("No branch assigned", "بدون فرع")}</span>
                  <span className="text-xs font-semibold text-slate-500">({sl.users.length} {t("users", "مستخدم")})</span>
                </h3>)}
              <div className="space-y-4">
              {sl.users.map(({ head, devices }) => (
            <section key={head.user_id} className={`${CARD} p-4`} data-testid="od-user">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div><div className="text-white font-bold" dir="ltr">{head.email ?? "—"}</div><div className="text-slate-400 text-xs">{head.full_name ?? ""}</div></div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${head.active_count >= head.user_limit ? "bg-red-500/15 text-red-300 border-red-500/30" : "bg-slate-800 text-slate-200 border-slate-700"}`}>{head.active_count} / {head.user_limit}{head.limit_overridden ? " ★" : ""}</span>
                  <button className={BTN} onClick={() => setUserLimit({ id: head.user_id, email: head.email, cur: head.user_limit })}><Settings2 size={13} />{t("Limit", "الحد")}</button>
                  <button className={BTN_RED} disabled={busy === "r" + head.user_id || devices.length === 0} onClick={async () => { if (await confirmAsync(t("Remove ALL devices of this user and sign them out?", "حذف كل أجهزة هذا المستخدم وتسجيل خروجه؟"))) void act("r" + head.user_id, () => ownerResetUser(head.user_id), t("Devices reset", "تم تصفير الأجهزة")); }}>{t("Reset devices", "تصفير الأجهزة")}</button>
                </div>
              </div>
              {devices.length === 0 ? <p className="text-slate-500 text-sm">{t("No devices recorded yet", "لا أجهزة مسجلة بعد")}</p> : (
                <ul className="space-y-2">{devices.map((d) => (
                  <li key={d.device_row_id!} className="rounded-xl border border-slate-800 bg-slate-800/40 p-3 flex flex-wrap items-center justify-between gap-2" data-testid="od-device">
                    <div className="min-w-0 text-xs">
                      <div className="text-sm font-bold text-white flex flex-wrap items-center gap-2">{d.browser ?? "—"} · {d.os ?? "—"}
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${d.status === "active" ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" : "bg-red-500/15 text-red-300 border-red-500/30"}`}>{d.status === "active" ? t("Active", "نشط") : t("Revoked", "ملغى")}</span></div>
                      <div className="text-slate-400 mt-1"><span dir="ltr">{d.ip ?? "—"}</span></div>
                      <div className="text-slate-400 mt-0.5">{t("First seen", "أول ظهور")}: {fmt(d.first_seen_at)}</div>
                      <div className="text-slate-400 mt-0.5">{t("Last login", "آخر دخول")}: {fmt(d.last_seen_at)}</div>
                    </div>
                    {d.status === "active" && <button className={BTN_RED} disabled={busy === d.device_row_id} data-testid="od-revoke" onClick={async () => { if (await confirmAsync(t("Revoke this device? It will be signed out and refused.", "إلغاء هذا الجهاز؟ سيُسجَّل خروجه ويُرفض دخوله."))) void act(d.device_row_id!, () => ownerRevokeDevice(d.device_row_id!), t("Device revoked", "تم إلغاء الجهاز")); }}><ShieldAlert size={13} />{t("Revoke", "إلغاء")}</button>}
                  </li>))}</ul>)}
            </section>))}
              </div>
            </div>))}</div>}
      </div>
      {userLimit && <NumberDialog title={t("Device limit for user", "حد الأجهزة للمستخدم")} sub={userLimit.email ?? ""} initial={userLimit.cur} allowDefault onClose={() => setUserLimit(null)}
        onSave={async (n) => { await ownerSetUserLimit(userLimit.id, n); setUserLimit(null); toast(t("Saved", "تم الحفظ")); await load(); onChanged(); }} />}
    </div>
  );
}

// ───────── قائمة الشركات/الفروع داخل الحساب (صف موسّع) ─────────
function BranchList({ st, counts }: { st: OrgStructure | undefined; counts: Map<number, number> }) {
  const { t } = useLang();
  if (!st || st.branches.length === 0) return <p className="text-slate-500 text-xs">{t("No companies/branches", "لا شركات/فروع")}</p>;
  const sections: { key: string; name: string | null; items: typeof st.branches }[] = [
    ...st.groups.map((g) => ({ key: `g${g.id}`, name: g.name as string | null, items: st.branches.filter((b) => b.groupId === g.id) })),
    { key: "none", name: null, items: st.branches.filter((b) => b.groupId == null) },
  ].filter((x) => x.items.length > 0);
  return (
    <div className="space-y-2" data-testid="od-branches">
      {sections.map((sec) => (
        <div key={sec.key} className="flex flex-wrap items-center gap-2">
          {sec.name && <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 text-violet-200 border border-violet-500/30 px-2 py-0.5 text-xs font-bold"><Layers size={12} />{sec.name}</span>}
          {sec.items.map((b) => (
            <span key={b.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/60 text-slate-200 px-2.5 py-1 text-xs"><Store size={12} className="text-slate-400" />{b.name}<span className="text-slate-400">· {counts.get(b.id) ?? 0} {t("users", "مستخدم")}</span></span>))}
        </div>))}
    </div>
  );
}

// ───────── حد/نوع الشركة ─────────
function LimitDialog({ company, onClose, onSaved }: { company: CompanyRow; onClose: () => void; onSaved: () => void }) {
  const { t } = useLang();
  const [type, setType] = useState<"demo" | "paid">(company.account_type);
  return (
    <NumberDialog title={t("Group device settings", "إعدادات أجهزة المجموعة")} sub={company.company_name} initial={company.max_devices} allowDefault onClose={onClose}
      extra={<div className="mb-3"><label className="block text-xs font-semibold text-slate-400 mb-1">{t("Account type", "نوع الحساب")}</label>
        <select value={type} onChange={(e) => setType(e.target.value as "demo" | "paid")} className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white" data-testid="od-type"><option value="demo">{t("Demo (default limit 2)", "ديمو (الافتراضي 2)")}</option><option value="paid">{t("Paid (default limit 3)", "مدفوع (الافتراضي 3)")}</option></select></div>}
      onSave={async (n) => { await ownerSetCompanyLimit(company.company_id, n, type); onSaved(); }} />
  );
}

function NumberDialog({ title, sub, initial, allowDefault, extra, onSave, onClose }: { title: string; sub: string; initial: number; allowDefault?: boolean; extra?: JSX.Element; onSave: (n: number | null) => Promise<void>; onClose: () => void }) {
  const { t, isRTL } = useLang();
  const [v, setV] = useState(String(initial)); const [busy, setBusy] = useState(false); const [e, setE] = useState("");
  const submit = async (n: number | null) => {
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 100)) { setE(t("Enter a number between 1 and 100", "أدخل رقمًا بين 1 و100")); return; }
    setBusy(true); setE(""); try { await onSave(n); } catch (x) { setE(errText(x)); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" onClick={(ev) => { ev.stopPropagation(); onClose(); }} dir={isRTL ? "rtl" : "ltr"} role="dialog" aria-modal="true">
      <div className={`${CARD} w-full max-w-sm p-5`} onClick={(ev) => ev.stopPropagation()}>
        <h3 className="text-white font-black">{title}</h3><p className="text-slate-400 text-xs mb-4" dir="auto">{sub}</p>
        {extra}
        <label className="block text-xs font-semibold text-slate-400 mb-1">{t("Max active devices per user", "أقصى عدد أجهزة نشطة لكل مستخدم")}</label>
        <input type="number" min={1} max={100} value={v} onChange={(ev) => setV(ev.target.value)} data-testid="od-limit-input" className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white outline-none focus:border-blue-500" />
        {e && <p className="text-red-300 text-xs mt-2" role="alert">{e}</p>}
        <div className="flex flex-wrap gap-2 mt-4">
          <button className={BTN_BLUE} disabled={busy} onClick={() => void submit(Number(v))} data-testid="od-limit-save">{busy ? <Loader2 size={14} className="animate-spin" /> : t("Save", "حفظ")}</button>
          {allowDefault && <button className={BTN} disabled={busy} onClick={() => void submit(null)}>{t("Use default", "الافتراضي")}</button>}
          <button className={BTN} onClick={onClose}>{t("Cancel", "إلغاء")}</button>
        </div>
      </div>
    </div>
  );
}
