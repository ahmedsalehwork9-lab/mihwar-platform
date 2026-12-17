// =============================================================
// employeeLogic.ts — منطق نقي لإدارة صلاحيات موظفي المنشأة (يستعمله مالك المنشأة).
// =============================================================
import { normalizeText } from "../accounting/chart/chartLogic";
import { ASSIGNABLE_PAGES } from "./userRequestLogic";
import { ACTION_IDS, pageDef, type Action, type ActionMap } from "../lib/permModel";

export type Employee = { id: string; full_name: string | null; email: string | null; phone: string | null; is_active: boolean; read_only: boolean; store_id: number | null; pages: string[]; branches: number[]; /** null = كل إجراءات كل صفحة (السلوك القديم) */ actions: ActionMap | null };
export type EmployeeDraft = { pages: string[]; readOnly: boolean; active: boolean; allBranches: boolean; branches: number[]; /** null = كل الإجراءات */ actions: ActionMap | null };

const OK_PAGES = new Set(ASSIGNABLE_PAGES.map((p) => p.id));

/** الإجراءات المتاحة لصفحة (من نموذج الصلاحيات؛ صفحة غير معرّفة = الخمسة كلها). */
export const pageActions = (id: string): Action[] => pageDef(id)?.actions ?? ACTION_IDS;
/** خريطة تحوي كل إجراءات الصفحات المحددة (نقطة بدء التخصيص). */
export const fullActionMap = (pages: string[]): ActionMap => Object.fromEntries([...new Set(pages)].map((p) => [p, [...pageActions(p)]]));
/** تنظيف خريطة قادمة من الخادم/الواجهة: صفحات محددة فقط، إجراءات معرّفة للصفحة فقط، بلا تكرار. */
export function cleanActions(raw: unknown, pages: string[]): ActionMap | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const sel = new Set(pages); const out: ActionMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!sel.has(k) || !Array.isArray(v)) continue;
    const ok = new Set(pageActions(k)); out[k] = [...new Set(v.filter((x): x is Action => typeof x === "string" && ok.has(x as Action)))];
  }
  return out;
}
/** صفحة بلا مدخل في الخريطة المخصّصة = لا إجراءات (كما يطبّق canDo)؛ نكمّل الناقص بالفارغ ونعيد null إن كانت الخريطة تعادل «الكل». */
export function normalizeActions(map: ActionMap | null, pages: string[]): ActionMap | null {
  if (!map) return null;
  const full = fullActionMap(pages); const m: ActionMap = {}; let all = true;
  for (const p of Object.keys(full)) { const have = new Set(map[p] ?? []); m[p] = full[p]!.filter((a) => have.has(a)); if (m[p]!.length !== full[p]!.length) all = false; }
  return all ? null : m;
}
const actKey = (m: ActionMap | null): string => (m ? JSON.stringify(Object.keys(m).sort().map((k) => [k, [...m[k]!].sort()])) : "null");

/** يقبل صفوف الخادم بأي شكل ويحوّلها لـ Employee آمن (لا يثق بالأنواع). */
export function parseEmployees(raw: unknown): Employee[] {
  if (!Array.isArray(raw)) return [];
  const out: Employee[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r.id !== "string") continue;
    out.push({
      id: r.id, full_name: typeof r.full_name === "string" ? r.full_name : null, email: typeof r.email === "string" ? r.email : null, phone: typeof r.phone === "string" ? r.phone : null,
      is_active: r.is_active !== false, read_only: r.read_only === true, store_id: r.store_id == null ? null : Number(r.store_id),
      pages: Array.isArray(r.pages) ? (r.pages as unknown[]).filter((x): x is string => typeof x === "string") : [],
      branches: Array.isArray(r.branches) ? (r.branches as unknown[]).map(Number).filter((n) => Number.isFinite(n)) : [],
      actions: r.actions && typeof r.actions === "object" && !Array.isArray(r.actions) ? (r.actions as ActionMap) : null,
    });
  }
  return out;
}

export function draftOf(e: Employee, orgBranchIds: number[]): EmployeeDraft {
  const set = new Set(e.branches);
  const all = orgBranchIds.length > 0 && orgBranchIds.every((b) => set.has(b));
  const pages = e.pages.filter((p) => OK_PAGES.has(p));
  return { pages, readOnly: e.read_only, active: e.is_active, allBranches: all, branches: [...e.branches], actions: normalizeActions(cleanActions(e.actions, pages), pages) };
}

export type DraftErrors = Partial<Record<"pages" | "branches", { ar: string; en: string }>>;
export function validateDraft(d: EmployeeDraft, orgBranchIds: number[]): DraftErrors {
  const e: DraftErrors = {};
  if (d.pages.filter((p) => OK_PAGES.has(p)).length < 1) e.pages = { ar: "حدّد صفحة واحدة على الأقل", en: "Select at least one page" };
  const eff = effectiveBranches(d, orgBranchIds);
  if (eff.length < 1) e.branches = { ar: "حدّد فرعًا واحدًا على الأقل", en: "Select at least one branch" };
  return e;
}
export const effectiveBranches = (d: EmployeeDraft, orgBranchIds: number[]): number[] => (d.allBranches ? [...orgBranchIds] : d.branches.filter((b) => orgBranchIds.includes(b)));

/** معاملات الدالة على الخادم. الصفحات تُنظَّف وتُفرَّد. */
/** الإجراءات الفعلية للمسودة: مقصورة على الصفحات المحددة ومطبَّعة. */
export const effectiveActions = (d: EmployeeDraft): ActionMap | null => { const pages = [...new Set(d.pages)].filter((p) => OK_PAGES.has(p)); return normalizeActions(cleanActions(d.actions, pages), pages); };

/** وسيطا الإجراءات يُرسلان فقط عند تغيّرها، فيبقى النداء متوافقًا مع الخادم القديم إن لم يُطبَّق مقترح الإجراءات. */
export function saveArgs(orgId: number, userId: string, d: EmployeeDraft, orgBranchIds: number[], orig?: Employee) {
  const base = { p_org: orgId, p_user: userId, p_pages: [...new Set(d.pages)].filter((p) => OK_PAGES.has(p)), p_read_only: d.readOnly, p_is_active: d.active, p_branches: effectiveBranches(d, orgBranchIds) };
  const eff = effectiveActions(d); const was = orig ? draftOf(orig, orgBranchIds).actions : null;
  return actKey(eff) === actKey(was) ? base : { ...base, p_actions: eff, p_actions_set: true };
}

export function isDirty(e: Employee, d: EmployeeDraft, orgBranchIds: number[]): boolean {
  const a = draftOf(e, orgBranchIds);
  const sortJoin = (x: (string | number)[]): string => [...x].sort().join("|");
  return a.readOnly !== d.readOnly || a.active !== d.active || actKey(a.actions) !== actKey(effectiveActions(d)) || sortJoin(a.pages) !== sortJoin(d.pages.filter((p) => OK_PAGES.has(p)))
    || sortJoin(e.branches.filter((b) => orgBranchIds.includes(b))) !== sortJoin(effectiveBranches(d, orgBranchIds));
}

/** كلمة مرور مؤقتة لإعادة التعيين: 8 أحرف على الأقل، وحد bcrypt 72 بايت. null = صالحة. */
export function validateResetPassword(p: string): { ar: string; en: string } | null {
  if (p.length < 8) return { ar: "كلمة المرور ٨ أحرف على الأقل", en: "Password must be at least 8 characters" };
  if (new TextEncoder().encode(p).length > 72) return { ar: "كلمة المرور طويلة (الحد ٧٢ بايت)", en: "Password is too long (72 bytes max)" };
  return null;
}

export function matchesEmployee(e: Employee, q: string): boolean {
  const k = normalizeText(q.trim()); if (!k) return true;
  const hay = normalizeText([e.full_name ?? "", e.email ?? "", e.phone ?? ""].join(" "));
  return k.split(/\s+/).every((tok) => hay.includes(tok));
}
export const branchSummary = (e: Employee, orgBranchIds: number[]): "all" | number => (orgBranchIds.length > 0 && orgBranchIds.every((b) => e.branches.includes(b)) ? "all" : e.branches.filter((b) => orgBranchIds.includes(b)).length);
