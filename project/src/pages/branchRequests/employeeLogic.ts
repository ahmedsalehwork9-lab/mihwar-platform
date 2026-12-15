// =============================================================
// employeeLogic.ts — منطق نقي لإدارة صلاحيات موظفي المنشأة (يستعمله مالك المنشأة).
// =============================================================
import { normalizeText } from "../accounting/chart/chartLogic";
import { ASSIGNABLE_PAGES } from "./userRequestLogic";

export type Employee = { id: string; full_name: string | null; email: string | null; phone: string | null; is_active: boolean; read_only: boolean; store_id: number | null; pages: string[]; branches: number[] };
export type EmployeeDraft = { pages: string[]; readOnly: boolean; active: boolean; allBranches: boolean; branches: number[] };

const OK_PAGES = new Set(ASSIGNABLE_PAGES.map((p) => p.id));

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
    });
  }
  return out;
}

export function draftOf(e: Employee, orgBranchIds: number[]): EmployeeDraft {
  const set = new Set(e.branches);
  const all = orgBranchIds.length > 0 && orgBranchIds.every((b) => set.has(b));
  return { pages: e.pages.filter((p) => OK_PAGES.has(p)), readOnly: e.read_only, active: e.is_active, allBranches: all, branches: [...e.branches] };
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
export function saveArgs(orgId: number, userId: string, d: EmployeeDraft, orgBranchIds: number[]) {
  return { p_org: orgId, p_user: userId, p_pages: [...new Set(d.pages)].filter((p) => OK_PAGES.has(p)), p_read_only: d.readOnly, p_is_active: d.active, p_branches: effectiveBranches(d, orgBranchIds) };
}

export function isDirty(e: Employee, d: EmployeeDraft, orgBranchIds: number[]): boolean {
  const a = draftOf(e, orgBranchIds);
  const sortJoin = (x: (string | number)[]): string => [...x].sort().join("|");
  return a.readOnly !== d.readOnly || a.active !== d.active || sortJoin(a.pages) !== sortJoin(d.pages.filter((p) => OK_PAGES.has(p)))
    || sortJoin(e.branches.filter((b) => orgBranchIds.includes(b))) !== sortJoin(effectiveBranches(d, orgBranchIds));
}

export function matchesEmployee(e: Employee, q: string): boolean {
  const k = normalizeText(q.trim()); if (!k) return true;
  const hay = normalizeText([e.full_name ?? "", e.email ?? "", e.phone ?? ""].join(" "));
  return k.split(/\s+/).every((tok) => hay.includes(tok));
}
export const branchSummary = (e: Employee, orgBranchIds: number[]): "all" | number => (orgBranchIds.length > 0 && orgBranchIds.every((b) => e.branches.includes(b)) ? "all" : e.branches.filter((b) => orgBranchIds.includes(b)).length);
