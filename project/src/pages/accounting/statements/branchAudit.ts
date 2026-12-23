// =============================================================
// src/pages/accounting/statements/branchAudit.ts
// فحص توزيع القيود على الفروع (قراءة فقط، دوال نقية): يكشف القيود التي رُحِّلت على فرع غير فرع حسابها أو بلا فرع.
// لا يغيّر شيئًا — التصحيح يتم بقيد عكسي وإعادة ترحيل من المحاسب، لا بتعديل قيد مرحَّل.
// Read-only audit of branch attribution in journal entries.
// =============================================================
import type { GLAccount } from "../../lib/accountingDb";
import { entryCounts } from "./statementsLogic";
import type { StmtEntry } from "./statementsLogic";

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export type FindingKind = "account_branch" | "line_entry_branch" | "unbranched";
export type Finding = { kind: FindingKind; entryId: number; entryNo: number | null; entryYear: number | null; date: string; type: string; description: string; amount: number; detail: string };
export type AuditResult = { findings: Finding[]; counts: Record<FindingKind, number>; skipped: { opening: number; reversed: number } };

const SYSTEM_TYPES = new Set(["opening", "closing"]);

/** القيد جزء من زوج عكس (هو الأصل أو العكس): صافيه صفر فلا يستحق تنبيهًا. */
const isReversalPair = (e: StmtEntry): boolean => e.reversed_of != null || e.reversed_by != null;

export function auditBranches(entries: StmtEntry[], accById: Map<number, GLAccount>, from: string, to: string, includeDrafts: boolean, branchNames: Map<number, string> = new Map()): AuditResult {
  const findings: Finding[] = []; const skipped = { opening: 0, reversed: 0 };
  const nm = (b: number | null | undefined): string => (b == null ? "—" : branchNames.get(b) ?? `#${b}`);
  for (const e of entries) {
    if (!entryCounts(e, includeDrafts) || e.date < from || e.date > to) continue;
    const type = e.entry_type ?? "general";
    if (SYSTEM_TYPES.has(type)) { skipped.opening++; continue; }
    if (isReversalPair(e)) { skipped.reversed++; continue; }
    const base = { entryId: e.id, entryNo: e.entry_no ?? null, entryYear: e.entry_year ?? null, date: e.date, type, description: e.description ?? "" };
    const amount = r2((e.lines || []).reduce((s, l) => s + (Number(l.debit) || 0), 0));
    const eb = e.branch_id ?? null;
    // 1) سطر على حساب مخصص لفرع لكن بفرع مختلف أو بلا فرع
    for (const l of e.lines || []) {
      const a = accById.get(l.account_id); if (!a || a.branch_id == null) continue;
      const lb = l.branch_id == null ? null : Number(l.branch_id);
      if (lb !== a.branch_id) findings.push({ ...base, kind: "account_branch", amount: r2((Number(l.debit) || 0) + (Number(l.credit) || 0)), detail: `${a.code} ${a.name} (${nm(a.branch_id)}) ← ${nm(lb)}` });
    }
    // 2) فرع السطر يخالف فرع القيد (كلاهما محدد)
    for (const l of e.lines || []) {
      const lb = l.branch_id == null ? null : Number(l.branch_id);
      if (eb != null && lb != null && lb !== eb) { const a = accById.get(l.account_id); findings.push({ ...base, kind: "line_entry_branch", amount: r2((Number(l.debit) || 0) + (Number(l.credit) || 0)), detail: `${a ? a.code + " " + a.name : l.account_id}: ${nm(lb)} ≠ ${nm(eb)}` }); }
    }
    // 3) قيد حي بلا أي فرع (غير افتتاحي ولا عكسي)
    if (eb == null && (e.lines || []).every((l) => l.branch_id == null)) findings.push({ ...base, kind: "unbranched", amount, detail: "—" });
  }
  const counts: Record<FindingKind, number> = { account_branch: 0, line_entry_branch: 0, unbranched: 0 };
  for (const f of findings) counts[f.kind]++;
  findings.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.entryId - a.entryId));
  return { findings, counts, skipped };
}
