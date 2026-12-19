// =============================================================
// accessLevels.ts — مستويات الصلاحية لكل صفحة على طريقة أودو: لا شيء / قارئ / مستخدم / أدمن.
// طبقة عرض فوق نموذج الصفحات×الإجراءات الحالي (permModel) — لا تغيّر التخزين:
//   قارئ   = اطلاع + تصدير/طباعة      مستخدم = + إضافة وتعديل      أدمن = كل إجراءات الصفحة (حذف، اعتماد/ترحيل…)
// أدوار جاهزة (مثل «Role» في أودو): خفيف = قارئ للجميع · مستخدم = مستخدم للجميع · مدير = أدمن للجميع.
// صفحة «إعدادات الشركة والفروع» لا تُمنح بدور خفيف/مستخدم (تحتاج أدمن صراحةً).
// =============================================================
import { ACTION_IDS, PAGE_IDS, pageDef, type Action, type ActionMap } from "./permModel";

export type Level = "none" | "reader" | "user" | "admin";
export const LEVEL_LABEL: Record<Level, { ar: string; en: string }> = {
  none: { ar: "لا شيء", en: "No access" }, reader: { ar: "قارئ", en: "Reader" }, user: { ar: "مستخدم", en: "User" }, admin: { ar: "أدمن", en: "Administrator" },
};
const SETS: Record<Exclude<Level, "none">, Action[]> = { reader: ["export"], user: ["create", "edit", "export"], admin: ACTION_IDS };
export const SETTINGS_PAGES = ["shop-settings"];

/** إجراءات مستوى على صفحة (مقصورة على ما تدعمه الصفحة). */
export function levelActions(page: string, level: Level): Action[] {
  const def = pageDef(page); if (!def || level === "none") return [];
  return ACTION_IDS.filter((a) => def.actions.includes(a) && SETS[level].includes(a));
}
/** المستويات المتاحة فعليًا للصفحة (تُحذف المستويات المتطابقة، مثل «أدمن» في صفحة إجراءاتها إضافة/تصدير فقط). */
export function levelsAvailable(page: string): Level[] {
  const out: Level[] = ["none"]; let prev: string | null = null;
  for (const l of ["reader", "user", "admin"] as const) { const k = levelActions(page, l).join(","); if (k !== prev) { out.push(l); prev = k; } }
  return out;
}
/** مستوى الصفحة الحالي. custom=true عندما لا تطابق الإجراءات أي مستوى تمامًا (يُعرض «مخصّص» ولا يُفقد شيء). */
export function levelOf(pages: string[], actions: ActionMap, page: string): { level: Level; custom: boolean } {
  if (!pages.includes(page)) return { level: "none", custom: false };
  const cur = ACTION_IDS.filter((a) => (actions[page] ?? []).includes(a)); const avail = levelsAvailable(page).filter((l) => l !== "none");
  for (const l of [...avail].reverse()) if (levelActions(page, l).join(",") === cur.join(",")) return { level: l, custom: false };
  const sub = [...avail].reverse().find((l) => levelActions(page, l).every((a) => cur.includes(a)));
  return { level: sub ?? "reader", custom: true };
}
export function applyLevel(pages: string[], actions: ActionMap, page: string, level: Level): { pages: string[]; actions: ActionMap } {
  const has = pages.includes(page);
  if (level === "none") return { pages: pages.filter((x) => x !== page), actions: { ...actions, [page]: [] } };
  return { pages: has ? pages : [...pages, page], actions: { ...actions, [page]: levelActions(page, level) } };
}

export type Role = "light" | "user" | "admin";
export const ROLE_LABEL: Record<Role, { ar: string; en: string; descAr: string; descEn: string }> = {
  light: { ar: "خفيف", en: "Light", descAr: "اطلاع وتصدير فقط في كل الصفحات", descEn: "View and export only, everywhere" },
  user: { ar: "مستخدم", en: "User", descAr: "إضافة وتعديل بلا حذف أو اعتماد", descEn: "Create and edit, no delete or approve" },
  admin: { ar: "مدير", en: "Administrator", descAr: "كل شيء في كل الصفحات", descEn: "Everything, everywhere" },
};
/** scope: قصر الدور على صفحات محددة (مثل الصفحات القابلة للإسناد لموظف). */
export function rolePreset(role: Role, scope?: string[]): { pages: string[]; actions: ActionMap } {
  const lv: Level = role === "light" ? "reader" : role === "user" ? "user" : "admin";
  const base = scope ?? PAGE_IDS;
  const pages = base.filter((p) => role === "admin" || !SETTINGS_PAGES.includes(p));
  return { pages, actions: Object.fromEntries(base.map((p) => [p, pages.includes(p) ? levelActions(p, lv) : []])) };
}
/** الدور المطابق تمامًا للحالة الحالية (أو null = مخصّص). */
export function detectRole(pages: string[], actions: ActionMap, scope?: string[]): Role | null {
  const base = scope ?? PAGE_IDS; const inScope = pages.filter((x) => base.includes(x));
  for (const r of ["admin", "user", "light"] as const) {
    const p = rolePreset(r, scope); if (p.pages.length !== inScope.length || !p.pages.every((x) => inScope.includes(x))) continue;
    if (base.every((id) => ACTION_IDS.filter((a) => (actions[id] ?? []).includes(a)).join(",") === (p.actions[id] ?? []).join(","))) return r;
  }
  return null;
}
