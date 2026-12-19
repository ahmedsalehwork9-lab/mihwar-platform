// =============================================================
// AccessLevelsEditor.tsx — محرّر صلاحيات على طريقة أودو: دور عام (خفيف/مستخدم/مدير) ثم مستوى لكل صفحة
// (لا شيء/قارئ/مستخدم/أدمن) في أقسام. يكتب على نفس الحالة (صفحات+إجراءات) فلا تغيير في التخزين. عربي/إنجليزي + بحث.
// =============================================================
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useLang } from "../context/LanguageContext";
import { PERM_GROUPS, type ActionMap } from "../pages/lib/permModel";
import { LEVEL_LABEL, ROLE_LABEL, detectRole, levelOf, levelsAvailable, type Level, type Role } from "../pages/lib/accessLevels";

type Props = { pages: string[]; actions: ActionMap; onLevel: (page: string, level: Level) => void; onRole: (role: Role) => void; disabled?: boolean; /** قصر المحرّر على صفحات محددة */ scope?: string[] };
export default function AccessLevelsEditor({ pages, actions, onLevel, onRole, disabled, scope }: Props) {
  const { t, isRTL } = useLang(); const [q, setQ] = useState("");
  const role = useMemo(() => detectRole(pages, actions, scope), [pages, actions, scope]);
  const norm = q.trim().toLowerCase();
  const groups = PERM_GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => (!scope || scope.includes(p.id)) && (!norm || p.ar.toLowerCase().includes(norm) || p.en.toLowerCase().includes(norm) || p.id.includes(norm))) })).filter((g) => g.pages.length > 0);
  return (
    <div dir={isRTL ? "rtl" : "ltr"} data-testid="access-levels" className={disabled ? "opacity-40 pointer-events-none" : ""}>
      <div className="mb-4">
        <h4 className="mb-1 text-[11px] font-black tracking-wide text-slate-400">{t("ROLE", "الدور")}</h4>
        <div role="radiogroup" aria-label={t("Role", "الدور")} className="flex flex-wrap gap-4">
          {(["light", "user", "admin"] as const).map((r) => (
            <label key={r} className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-100" title={t(ROLE_LABEL[r].descEn, ROLE_LABEL[r].descAr)}>
              <input type="radio" name="al-role" data-testid={`role-${r}`} checked={role === r} onChange={() => onRole(r)} className="h-4 w-4 accent-blue-500" />{t(ROLE_LABEL[r].en, ROLE_LABEL[r].ar)}
            </label>))}
          {role === null && <span className="text-xs text-amber-300" data-testid="role-custom">{t("Custom", "مخصّص")}</span>}
        </div>
      </div>
      <div className="relative mb-3"><Search size={14} aria-hidden="true" className="pointer-events-none absolute top-2.5 start-3 text-slate-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search pages", "بحث في الصفحات")} placeholder={t("Search pages…", "ابحث في الصفحات…")} className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 ps-9 pe-3 text-sm text-slate-100" /></div>
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
        {groups.map((g) => (
          <section key={g.id} aria-label={t(g.en, g.ar)}>
            <h4 className="mb-2 border-b border-slate-800 pb-1 text-[11px] font-black tracking-wide text-slate-300">{t(g.en, g.ar)}</h4>
            <div className="space-y-1.5">
              {g.pages.map((p) => { const cur = levelOf(pages, actions, p.id); const av = levelsAvailable(p.id); return (
                <div key={p.id} className="flex items-center justify-between gap-2">
                  <label htmlFor={`lv-${p.id}`} className="min-w-0 truncate text-sm text-slate-200">{t(p.en, p.ar)}</label>
                  <select id={`lv-${p.id}`} data-testid={`lv-${p.id}`} value={cur.custom ? "custom" : cur.level} onChange={(e) => onLevel(p.id, e.target.value as Level)} className="w-32 shrink-0 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100">
                    {cur.custom && <option value="custom" disabled>{t("Custom", "مخصّص")}</option>}
                    {av.map((l) => <option key={l} value={l}>{t(LEVEL_LABEL[l].en, LEVEL_LABEL[l].ar)}</option>)}
                  </select>
                </div>); })}
            </div>
          </section>))}
      </div>
      {groups.length === 0 && <p className="text-xs text-slate-500">{t("No pages match.", "لا توجد صفحات مطابقة.")}</p>}
    </div>
  );
}
