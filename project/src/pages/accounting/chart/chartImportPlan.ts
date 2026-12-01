// =============================================================
// src/pages/accounting/chart/chartImportPlan.ts
// فحص مسبق (دوال نقية) لاستيراد دليل حسابات داخل منشأة فيها شجرة قائمة.
// الهدف: منع الخلل الذي يحدث عند دمج شجرتين في منشأة واحدة —
//   • نفس الكود بمعنى مختلف (تعارض كود) فيتعلّق الأبناء بالأب الخطأ
//   • تعليق حساب تحت حساب ورقي (غير مجموعة) أو تحت حساب عليه قيود
//   • أب غير موجود / دورة / نوع لا يطابق الأب / اسم مكرر بكود آخر
// لا يكتب شيئًا في قاعدة البيانات.
// =============================================================
import type { AccType, GLAccount } from "../../lib/accountingDb";
import { normalizeText } from "./chartLogic";

export type PlanRow = { code: string; name: string; type: AccType; parent?: string | null; is_group?: boolean };

export type IssueKind =
  | "dup_code_in_file" | "code_conflict" | "parent_missing" | "parent_not_group"
  | "parent_has_postings" | "cycle" | "type_mismatch" | "dup_name";

export type PlanIssue = { kind: IssueKind; code: string; name: string; detail: string; detailEn: string };

export type ImportPlan = {
  ok: boolean;
  errors: PlanIssue[];
  warnings: PlanIssue[];
  toAdd: PlanRow[];
  same: PlanRow[]; // موجود بنفس الكود والاسم ⇒ يُتخطّى بأمان
};

const WARN: ReadonlySet<IssueKind> = new Set<IssueKind>(["dup_name"]);

export function planChartImport(existing: GLAccount[], rows: PlanRow[], postedIds: ReadonlySet<number> = new Set()): ImportPlan {
  const issues: PlanIssue[] = [];
  const add = (kind: IssueKind, r: PlanRow, detail: string, detailEn: string) => issues.push({ kind, code: r.code, name: r.name, detail, detailEn });

  const dbByCode = new Map(existing.map((a) => [a.code, a] as const));
  const dbById = new Map(existing.map((a) => [a.id, a] as const));
  const kidsInDb = new Set(existing.filter((a) => a.parent_id != null).map((a) => a.parent_id as number));
  void kidsInDb;

  const seen = new Map<string, PlanRow>();
  const fileRows: PlanRow[] = [];
  for (const r of rows) {
    if (seen.has(r.code)) { add("dup_code_in_file", r, `الكود ${r.code} مكرر داخل الملف`, `Code ${r.code} appears twice in the file`); continue; }
    seen.set(r.code, r); fileRows.push(r);
  }

  const toAdd: PlanRow[] = []; const same: PlanRow[] = [];
  for (const r of fileRows) {
    const db = dbByCode.get(r.code);
    if (!db) { toAdd.push(r); continue; }
    if (normalizeText(db.name) === normalizeText(r.name)) { same.push(r); continue; }
    add("code_conflict", r,
      `الكود ${r.code} موجود في المنشأة باسم «${db.name}» وفي الملف باسم «${r.name}» — نفس الكود بمعنى مختلف`,
      `Code ${r.code} exists as “${db.name}” but the file calls it “${r.name}” — same code, different meaning`);
  }

  // الاسم المكرر بكود مختلف (موجود في القاعدة أو في الملف نفسه)
  const nameOwner = new Map<string, string>();
  for (const a of existing) { const k = normalizeText(a.name); if (!nameOwner.has(k)) nameOwner.set(k, a.code); }
  for (const r of toAdd) {
    const k = normalizeText(r.name); const o = nameOwner.get(k);
    if (o && o !== r.code) add("dup_name", r, `الاسم «${r.name}» موجود بالكود ${o}`, `Name “${r.name}” already exists under code ${o}`);
    else nameOwner.set(k, r.code);
  }

  const conflicted = new Set(issues.filter((i) => i.kind === "code_conflict").map((i) => i.code));
  const addSet = new Map(toAdd.map((r) => [r.code, r] as const));

  for (const r of toAdd) {
    const p = (r.parent || "").trim();
    if (!p) continue;
    if (p === r.code) { add("cycle", r, "الحساب أبٌ لنفسه", "Account is its own parent"); continue; }
    if (conflicted.has(p)) continue; // الخطأ الأصلي هو تعارض كود الأب — لا نكرره
    const inFile = addSet.get(p);
    const inDb = dbByCode.get(p);
    if (!inFile && !inDb) { add("parent_missing", r, `كود الأب ${p} غير موجود لا في الملف ولا في المنشأة`, `Parent code ${p} is neither in the file nor in the chart`); continue; }
    const parentType = (inFile ?? inDb)!.type;
    if (parentType !== r.type) add("type_mismatch", r, `النوع لا يطابق نوع الأب ${p}`, `Type differs from parent ${p}`);
    if (inFile) {
      if (!inFile.is_group) add("parent_not_group", r, `الأب ${p} في الملف غير مجمّع (تجميعي = لا)`, `Parent ${p} in the file is not a group`);
    } else if (inDb) {
      if (!inDb.is_group) add("parent_not_group", r, `الأب ${p} («${inDb.name}») حساب ورقي في المنشأة وليس مجموعة`, `Parent ${p} (“${inDb.name}”) is a posting account, not a group`);
      else if (postedIds.has(inDb.id)) add("parent_has_postings", r, `الأب ${p} («${inDb.name}») عليه قيود فلا يصلح أبًا`, `Parent ${p} (“${inDb.name}”) has journal lines`);
    }
  }

  // دورات داخل الملف
  for (const r of toAdd) {
    let cur: string | null | undefined = r.parent; const path = new Set<string>([r.code]);
    while (cur && addSet.has(cur)) {
      if (path.has(cur)) { add("cycle", r, `دورة في الآباء عند ${cur}`, `Parent cycle at ${cur}`); break; }
      path.add(cur); cur = addSet.get(cur)!.parent;
    }
  }
  void dbById;

  const errors = issues.filter((i) => !WARN.has(i.kind));
  const warnings = issues.filter((i) => WARN.has(i.kind));
  return { ok: errors.length === 0, errors, warnings, toAdd, same };
}

export function formatIssues(list: PlanIssue[], en: boolean, max = 10): string {
  const lines = list.slice(0, max).map((i) => `• ${i.code} — ${en ? i.detailEn : i.detail}`);
  if (list.length > max) lines.push(en ? `… and ${list.length - max} more` : `… و${list.length - max} أخرى`);
  return lines.join("\n");
}
