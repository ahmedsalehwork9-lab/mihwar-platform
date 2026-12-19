// =============================================================
// EmployeesPanel.tsx — مالك المنشأة يدير صلاحيات موظفيه: الصفحات، قراءة فقط، التفعيل، الفروع.
// الكتابة عبر دالة خادم منضبطة (owner_set_employee_access)؛ لا Service Role ولا كتابة مباشرة في profiles.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { confirmAsync } from "../../components/ConfirmDialog";
import { usePalette, type Palette } from "./requestTheme";
import { EMPLOYEES_UNSUPPORTED, listEmployees, resetEmployeePassword, saveEmployeeAccess } from "./branchRequestApi";
import { branchSummary, draftOf, fullActionMap, isDirty, matchesEmployee, pageActions, validateDraft, validateResetPassword, type Employee, type EmployeeDraft } from "./employeeLogic";
import { ACTIONS, pageDef, type Action } from "../lib/permModel";
import { ASSIGNABLE_PAGES } from "./userRequestLogic";
import AccessLevelsEditor from "../../components/AccessLevelsEditor";
import { applyLevel, rolePreset, type Level, type Role } from "../lib/accessLevels";

const inpOf = (P: Palette) => `h-11 rounded-xl border ${P.line} ${P.field} px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`;
const GROUPS: { id: "ops" | "reports" | "settings"; ar: string; en: string }[] = [{ id: "ops", ar: "العمليات", en: "Operations" }, { id: "reports", ar: "التقارير والحسابات", en: "Reports & accounting" }, { id: "settings", ar: "الإعدادات", en: "Settings" }];

export default function EmployeesPanel({ org, branches }: { org: { id: number; name: string }; branches: { id: number; shop_name: string }[] }) {
  const { t } = useLang(); const P = usePalette(); const inp = inpOf(P);
  const [rows, setRows] = useState<Employee[]>([]); const [loading, setLoading] = useState(true); const [unsupported, setUnsupported] = useState(false);
  const [q, setQ] = useState(""); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [edit, setEdit] = useState<Employee | null>(null); const [d, setD] = useState<EmployeeDraft | null>(null); const [pq, setPq] = useState(""); const [busy, setBusy] = useState(false); const [touched, setTouched] = useState(false);
  const orgBranchIds = useMemo(() => branches.map((b) => b.id), [branches]);
  const bName = (id: number): string => branches.find((b) => b.id === id)?.shop_name ?? `#${id}`;

  const load = useCallback(async () => {
    setLoading(true); const r = await listEmployees(org.id);
    if (r.ok) { setRows(r.data); setUnsupported(false); } else if (r.error === EMPLOYEES_UNSUPPORTED) setUnsupported(true); else setMsg({ ok: false, text: r.error });
    setLoading(false);
  }, [org.id]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => rows.filter((e) => matchesEmployee(e, q)), [rows, q]);
  const open = (e: Employee): void => { setEdit(e); setD(draftOf(e, orgBranchIds)); setPq(""); setTouched(false); };
  const [advanced, setAdvanced] = useState(false);
  const scope = useMemo(() => ASSIGNABLE_PAGES.map((p) => p.id), []);
  const setLevel = (page: string, l: Level): void => setD((x) => { if (!x) return x; const r = applyLevel(x.pages, x.actions ?? fullActionMap(x.pages), page, l); return { ...x, pages: r.pages, actions: r.actions }; });
  const setRole = (r: Role): void => setD((x) => { if (!x) return x; const p = rolePreset(r, scope); return { ...x, pages: p.pages, actions: p.actions }; });
  const [pw, setPw] = useState(""); const [pwBusy, setPwBusy] = useState(false); const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const close = (): void => { setEdit(null); setD(null); setPw(""); setPwMsg(null); };
  const errs = d ? validateDraft(d, orgBranchIds) : {};
  const fe = (k: keyof typeof errs) => (touched && errs[k] ? <span role="alert" className={`text-xs ${P.red}`}>{t(errs[k]!.en, errs[k]!.ar)}</span> : null);

  const save = async (): Promise<void> => {
    if (!edit || !d) return; setTouched(true); if (Object.keys(errs).length) return;
    if (!isDirty(edit, d, orgBranchIds)) { close(); return; }
    const warn = d.readOnly !== edit.read_only || d.active !== edit.is_active || !d.active;
    if (warn && !await confirmAsync({ message: t(`Apply these changes to “${edit.full_name ?? edit.email}”?${!d.active ? " The account will be unable to sign in." : ""}`, `تطبيق التغييرات على «${edit.full_name ?? edit.email}»؟${!d.active ? " لن يستطيع الحساب تسجيل الدخول." : ""}`), tone: "warn", confirmLabel: t("Apply", "تطبيق"), cancelLabel: t("Cancel", "إلغاء") })) return;
    setBusy(true); const r = await saveEmployeeAccess(org.id, edit.id, d, orgBranchIds, edit); setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error === EMPLOYEES_UNSUPPORTED ? t("The server update for employee permissions is not applied yet. Ask the platform owner.", "تحديث الخادم لصلاحيات الموظفين غير مطبّق بعد. اطلب من صاحب المنصة.") : r.error }); return; }
    setMsg({ ok: true, text: t("Permissions saved. They apply at the employee's next sign-in or refresh.", "تم حفظ الصلاحيات. تسري عند دخول الموظف التالي أو تحديث الصفحة.") }); close(); await load();
  };

  const doReset = async (): Promise<void> => {
    if (!edit || pwBusy) return; const bad = validateResetPassword(pw); if (bad) { setPwMsg({ ok: false, text: t(bad.en, bad.ar) }); return; }
    if (!await confirmAsync({ message: t(`Set a new password for “${edit.full_name ?? edit.email}”? Their current sessions will be signed out.`, `تعيين كلمة مرور جديدة لـ«${edit.full_name ?? edit.email}»؟ ستنتهي جلساته الحالية.`) })) return;
    setPwBusy(true); const r = await resetEmployeePassword(org.id, edit.id, pw); setPwBusy(false);
    if (!r.ok) { setPwMsg({ ok: false, text: r.error === EMPLOYEES_UNSUPPORTED ? t("The server update for password reset is not applied yet. Ask the platform owner.", "تحديث الخادم لإعادة تعيين كلمة المرور غير مفعّل بعد. اطلب من صاحب المنصة.") : r.error }); return; }
    setPw(""); setPwMsg({ ok: true, text: t("Password changed. Give it to the employee privately; they should change it after signing in.", "تم تغيير كلمة المرور. سلّمها للموظف بشكل خاص، وعليه تغييرها بعد الدخول.") });
  };

  const visiblePages = useMemo(() => { const k = pq.trim().toLowerCase(); return ASSIGNABLE_PAGES.filter((p) => !k || p.ar.includes(pq.trim()) || p.en.toLowerCase().includes(k)); }, [pq]);
  const togglePage = (id: string, on: boolean): void => setD((x) => {
    if (!x) return x; const pages = on ? [...new Set([...x.pages, id])] : x.pages.filter((p) => p !== id);
    const actions = x.actions ? { ...x.actions, ...(on && !x.actions[id] ? { [id]: [...pageActions(id)] } : {}) } : null; if (actions && !on) delete actions[id];
    return { ...x, pages, actions };
  });
  const setAction = (page: string, a: Action, on: boolean): void => setD((x) => {
    if (!x) return x; const cur = x.actions ?? fullActionMap(x.pages); const list = new Set(cur[page] ?? []); if (on) list.add(a); else list.delete(a);
    return { ...x, actions: { ...cur, [page]: pageActions(page).filter((k) => list.has(k)) } };
  });
  const actLabel = (page: string, a: Action): string => { const l = pageDef(page)?.labels?.[a]; const base = ACTIONS.find((k) => k.id === a)!; return t(l?.en ?? base.en, l?.ar ?? base.ar); };
  const pageName = (id: string): string => { const p = ASSIGNABLE_PAGES.find((x) => x.id === id); return p ? t(p.en, p.ar) : id; };

  return (
    <div className={`flex flex-col gap-3 ${P.root}`} data-testid="emp-panel">
      <div className="relative"><Search size={16} className={`absolute top-3.5 start-3 ${P.muted}`} /><input className={`${inp} w-full ps-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search employees…", "ابحث في الموظفين…")} data-testid="emp-search" /></div>
      {msg && <div role={msg.ok ? "status" : "alert"} className={`rounded-xl border p-3 text-sm flex justify-between gap-2 ${msg.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}><span>{msg.text}</span><button type="button" onClick={() => setMsg(null)} aria-label={t("Close", "إغلاق")}>✕</button></div>}
      {unsupported && <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="emp-unsupported">{t("Employee permission management is not enabled on the server yet. Ask the platform owner to apply the update.", "إدارة صلاحيات الموظفين غير مفعّلة على الخادم بعد. اطلب من صاحب المنصة تطبيق التحديث.")}</div>}
      {loading && <div className={`flex items-center gap-2 ${P.muted} text-sm`}><Loader2 className="animate-spin" size={16} />{t("Loading…", "جارٍ التحميل…")}</div>}
      {!loading && !unsupported && shown.length === 0 && <p className={`text-sm ${P.muted} py-8 text-center`} data-testid="emp-empty">{t("No employees.", "لا موظفين.")}</p>}
      {shown.map((e) => { const bs = branchSummary(e, orgBranchIds); return (
        <article key={e.id} className={`rounded-2xl border ${P.line} ${P.card} p-4 flex flex-col gap-2`} data-testid="emp-row">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div><b>{e.full_name ?? e.email}</b><div className={`text-xs ${P.muted}`} dir="ltr">{e.email}{e.phone ? ` · ${e.phone}` : ""}</div></div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`h-7 px-3 rounded-full border text-xs font-bold inline-flex items-center ${e.is_active ? "border-emerald-500/40 text-emerald-600" : "border-red-500/40 text-red-600"}`}>{e.is_active ? t("Active", "نشط") : t("Disabled", "معطّل")}</span>
              {e.actions && <span className="h-7 px-3 rounded-full border border-blue-500/40 text-blue-600 text-xs font-bold inline-flex items-center" data-testid="emp-actions-badge">{t("Custom actions", "إجراءات مخصصة")}</span>}
              {e.read_only && <span className="h-7 px-3 rounded-full border border-amber-500/40 text-amber-600 text-xs font-bold inline-flex items-center">{t("Read-only", "قراءة فقط")}</span>}
              <button type="button" onClick={() => open(e)} className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold" data-testid="emp-edit">{t("Edit permissions", "تعديل الصلاحيات")}</button>
            </div>
          </div>
          <div className={`text-xs ${P.muted}`}>{bs === "all" ? t("All branches", "كل الفروع") : `${t("Branches", "الفروع")}: ${e.branches.filter((b) => orgBranchIds.includes(b)).map(bName).join("، ") || "—"}`} · {t("Pages", "الصفحات")}: {e.pages.length}</div>
        </article>); })}
      {edit && d && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" data-testid="emp-dialog">
          <div className={`w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border ${P.line} ${P.dlg} ${P.root} p-5 flex flex-col gap-3`}>
            <h2 className="text-lg font-black">{t("Permissions", "صلاحيات")}: {edit.full_name ?? edit.email}</h2>
            <label className={`flex items-start gap-2 rounded-xl border p-3 text-sm cursor-pointer ${d.active ? P.sel : P.selOff}`}><input type="checkbox" className="mt-1" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} data-testid="emp-active" /><span><b>{t("Account active", "الحساب نشط")}</b><span className={`block text-xs ${P.muted}`}>{t("Turn off to block sign-in without deleting anything.", "أوقفه لمنع الدخول دون حذف أي شيء.")}</span></span></label>
            <label className={`flex items-start gap-2 rounded-xl border p-3 text-sm cursor-pointer ${d.readOnly ? P.sel : P.selOff}`}><input type="checkbox" className="mt-1" checked={d.readOnly} onChange={(e) => setD({ ...d, readOnly: e.target.checked })} data-testid="emp-readonly" /><span><b>{t("Read-only access", "صلاحية قراءة فقط")}</b><span className={`block text-xs ${P.muted}`}>{t("Can view and print selected pages; cannot add, edit or delete.", "يعرض ويطبع الصفحات المحددة دون إضافة أو تعديل أو حذف.")}</span></span></label>
            <fieldset className="flex flex-col gap-2" data-testid="emp-branches">
              <legend className="text-sm font-medium mb-1">{t("Branches", "الفروع")}</legend>
              <label className={`flex items-center gap-2 text-sm rounded-xl border p-2.5 cursor-pointer ${d.allBranches ? P.sel : P.selOff}`}><input type="checkbox" checked={d.allBranches} onChange={(e) => setD({ ...d, allBranches: e.target.checked })} data-testid="emp-allbranches" /><b>{t("Group-wide (all branches)", "على مستوى المجموعة (كل الفروع)")}</b></label>
              {!d.allBranches && <div className={`grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto rounded-xl border ${P.line} p-2`}>{branches.map((b) => (<label key={b.id} className="flex items-center gap-2 text-xs cursor-pointer"><input type="checkbox" checked={d.branches.includes(b.id)} onChange={(e) => setD({ ...d, branches: e.target.checked ? [...d.branches, b.id] : d.branches.filter((x) => x !== b.id) })} />{b.shop_name}</label>))}</div>}
              {fe("branches")}
            </fieldset>
            <div className="flex justify-end"><button type="button" data-testid="emp-advanced" onClick={() => setAdvanced((v) => !v)} className="h-8 rounded-lg border border-current px-3 text-xs font-bold text-sky-700 dark:text-sky-200">{advanced ? t("Simple view (levels)", "العرض المبسّط (مستويات)") : t("Advanced (pages & actions)", "متقدم (صفحات وإجراءات)")}</button></div>
            {!advanced && <div data-testid="emp-levels"><AccessLevelsEditor pages={d.pages} actions={d.actions ?? fullActionMap(d.pages)} onLevel={setLevel} onRole={setRole} scope={scope} />{fe("pages")}</div>}
            {advanced && <>
            <fieldset className="flex flex-col gap-2" data-testid="emp-pages">
              <legend className="text-sm font-medium mb-1">{t("Pages this employee can open", "الصفحات المسموحة للموظف")}</legend>
              <div className="flex gap-2 text-xs flex-wrap"><input className={`${inp} h-9 flex-1 min-w-[140px]`} value={pq} onChange={(e) => setPq(e.target.value)} placeholder={t("Search pages…", "ابحث في الصفحات…")} data-testid="emp-pq" />
                <button type="button" onClick={() => { const pages = ASSIGNABLE_PAGES.map((p) => p.id); setD({ ...d, pages, actions: d.actions ? { ...fullActionMap(pages), ...d.actions } : null }); }} className={`h-9 px-3 rounded-lg border ${P.line2} ${P.hover}`}>{t("Select all", "تحديد الكل")}</button>
                <button type="button" onClick={() => setD({ ...d, pages: [], actions: d.actions ? {} : null })} className={`h-9 px-3 rounded-lg border ${P.line2} ${P.hover}`}>{t("Clear", "مسح")}</button></div>
              <div className={`rounded-xl border ${P.line} p-2 max-h-56 overflow-y-auto flex flex-col gap-2`}>
                {GROUPS.map((g) => { const ps = visiblePages.filter((p) => p.group === g.id); return ps.length === 0 ? null : (
                  <div key={g.id}><div className={`text-[11px] font-bold ${P.muted} mb-1`}>{t(g.en, g.ar)}</div><div className="grid grid-cols-2 gap-1.5">{ps.map((p) => (<label key={p.id} className="flex items-center gap-2 text-xs cursor-pointer"><input type="checkbox" checked={d.pages.includes(p.id)} onChange={(e) => togglePage(p.id, e.target.checked)} />{t(p.en, p.ar)}</label>))}</div></div>); })}
              </div>{fe("pages")}
            </fieldset>
            {d.pages.length > 0 && (
              <fieldset className="flex flex-col gap-2" data-testid="emp-actions">
                <legend className="text-sm font-medium mb-1">{t("Actions per page", "الإجراءات لكل صفحة")}</legend>
                <label className={`flex items-start gap-2 text-sm rounded-xl border p-2.5 cursor-pointer ${d.actions ? P.sel : P.selOff}`}>
                  <input type="checkbox" className="mt-1" checked={d.actions !== null} onChange={(e) => setD({ ...d, actions: e.target.checked ? fullActionMap(d.pages) : null })} data-testid="emp-actions-custom" />
                  <span>{t("Customize actions (otherwise every action on the allowed pages)", "تخصيص الإجراءات (وإلا فكل الإجراءات في الصفحات المسموحة)")}</span>
                </label>
                {d.actions && (
                  <div className={`rounded-xl border ${P.line} p-2 max-h-64 overflow-y-auto flex flex-col gap-2`}>
                    {d.pages.filter((p) => pageActions(p).length > 0).map((p) => (
                      <div key={p} className="flex flex-col gap-1" data-testid={`emp-act-${p}`}>
                        <div className="text-xs font-bold">{pageName(p)}</div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {pageActions(p).map((a) => (<label key={a} className="flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" checked={(d.actions![p] ?? []).includes(a)} onChange={(e) => setAction(p, a, e.target.checked)} />{actLabel(p, a)}</label>))}
                        </div>
                      </div>))}
                  </div>)}
                {d.readOnly && <p className={`text-xs ${P.muted}`}>{t("Read-only is on: add/edit/delete/approve stay blocked whatever is ticked here.", "وضع القراءة فقط مفعّل: الإضافة والتعديل والحذف والاعتماد ممنوعة مهما حُدّد هنا.")}</p>}
              </fieldset>)}
            </>}
            <fieldset className="flex flex-col gap-2" data-testid="emp-pw">
              <legend className="text-sm font-medium mb-1">{t("Reset password", "إعادة تعيين كلمة المرور")}</legend>
              <div className="flex gap-2 flex-wrap">
                <input type="password" autoComplete="new-password" dir="ltr" className={`${inp} flex-1 min-w-[160px]`} value={pw} onChange={(e) => { setPw(e.target.value); setPwMsg(null); }} placeholder={t("New temporary password (8+ characters)", "كلمة مرور مؤقتة جديدة (٨ أحرف فأكثر)")} data-testid="emp-pw-input" />
                <button type="button" onClick={() => void doReset()} disabled={pwBusy || !pw} className={`h-11 px-4 rounded-xl border ${P.line2} ${P.hover} text-sm font-bold disabled:opacity-40`} data-testid="emp-pw-save">{pwBusy ? t("Saving…", "جارٍ الحفظ…") : t("Set password", "تعيين")}</button>
              </div>
              {pwMsg && <span role={pwMsg.ok ? "status" : "alert"} className={`text-xs ${pwMsg.ok ? "text-emerald-600" : P.red}`}>{pwMsg.text}</span>}
            </fieldset>
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" onClick={close} className={`h-11 px-5 rounded-xl border ${P.line2} text-sm`}>{t("Cancel", "إلغاء")}</button>
              <button type="button" onClick={() => void save()} disabled={busy} className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm" data-testid="emp-save">{busy ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
