// =============================================================
// src/pages/accounting/treasury/treasuryDb.ts
// طبقة بيانات صفحة «الخزن والبنوك» — تُعيد استخدام accountingDb (createEntry / reverseEntry …)
// ولا تُعدّل أي جدول. كل القراءات تُرقَّم صفحات (PostgREST يقطع عند 1000 صف افتراضيًا)
// وتعتمد القيود المُرحّلة فقط في الأرصدة.
// Data helpers for the Cash & Banks page. Reuses accountingDb; no schema changes.
// =============================================================

import { supabase } from "../../lib/supabase";
import * as DB from "../../lib/accountingDb";
import type { GLLine } from "../../lib/accountingDb";

/** gl_treasuries row. bank_name / iban / account_number exist only after the PROPOSED migration. */
export type Treasury = DB.GLTreasury & { bank_name?: string | null; iban?: string | null; account_number?: string | null };

export type MoveLine = {
  id: number; entry_id: number; account_id: number; party_id: number | null;
  debit: number; credit: number; branch_id: number | null; note: string | null;
  entry: DB.GLEntry & { notes?: string | null; entry_type?: string; created_at?: string };
};

export type EntryLine = { entry_id: number; account_id: number; debit: number; credit: number; party_id: number | null; note: string | null };

export type Fetched<T> = { rows: T[]; error?: string };

const PAGE = 1000;

async function paged<T>(make: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Fetched<T>> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) return { rows: out, error: error.message };
    const r = (data as T[]) || [];
    out.push(...r);
    if (r.length < PAGE) break;
  }
  return { rows: out };
}

// ── الأرصدة ─────────────────────────────────────────────────
/** key = `${accountId}|${branchId ?? ""}` → net (debit − credit) of POSTED lines. */
export async function fetchNets(orgId: number, accountIds: number[], when: { lte?: string; lt?: string }): Promise<{ nets: Map<string, number>; error?: string }> {
  const nets = new Map<string, number>();
  if (!accountIds.length) return { nets };
  const r = await paged<{ account_id: number; debit: number; credit: number; branch_id: number | null }>((a, b) => {
    let q = supabase.from("gl_journal_lines")
      .select("id, account_id, debit, credit, branch_id, entry:gl_journal_entries!inner(date, status, organization_id)")
      .in("account_id", accountIds)
      .eq("entry.organization_id", orgId)
      .eq("entry.status", "posted");
    if (when.lte) q = q.lte("entry.date", when.lte);
    if (when.lt) q = q.lt("entry.date", when.lt);
    return q.order("id").range(a, b);
  });
  for (const l of r.rows) {
    const k = `${l.account_id}|${l.branch_id ?? ""}`;
    nets.set(k, (nets.get(k) || 0) + (Number(l.debit) || 0) - (Number(l.credit) || 0));
  }
  return { nets, error: r.error };
}

/**
 * Net posted movement that belongs to ONE treasury.
 * A branch cashbox sees only lines carrying its branch (several cashboxes may share GL account 1101);
 * an organisation-level treasury (branch_id = null) sees every line of its account.
 */
export function treasuryMovementNet(t: Treasury, nets: Map<string, number>, all?: Treasury[]): number {
  if (!t.account_id) return 0;
  if (t.branch_id != null && !(all && soleOnAccount(t, all))) {
    let s = nets.get(`${t.account_id}|${t.branch_id}`) || 0;
    // حركات بلا فرع (افتتاحي، قيود عامة…) تُنسب لهذه الخزنة إن كانت مالكتها (انظر ownsUnbranched)
    if (all && ownsUnbranched(t, all)) s += nets.get(`${t.account_id}|`) || 0;
    return s;
  }
  let s = 0;
  nets.forEach((v, k) => { if (k.startsWith(`${t.account_id}|`)) s += v; });
  return s;
}

/**
 * مالكة الحركات بلا فرع على الحساب: الخزنة على مستوى المنشأة إن وُجدت، وإلا أول خزنة على الحساب
 * (نفس قاعدة ربط السطر بالخزنة في جدول الحركات). Owner of branch-less lines on an account.
 */
export function unbranchedOwner(all: Treasury[], accountId: number): Treasury | undefined {
  const c = all.filter((x) => x.account_id === accountId);
  return c.find((x) => x.branch_id == null) || c[0];
}
/** الخزنة الوحيدة على حسابها: ترى كل أسطر الحساب مهما كان فرع السطر، فيطابق رصيدها الأستاذ العام. */
export const soleOnAccount = (t: Treasury, all: Treasury[]) => !!t.account_id && all.filter((x) => x.account_id === t.account_id).length === 1;
export const ownsUnbranched = (t: Treasury, all: Treasury[]) => !!t.account_id && unbranchedOwner(all, t.account_id)?.id === t.id;

/** هل يخص سطر (بفرع معيّن) هذه الخزنة؟ Does a ledger line (with its branch) belong to this treasury? */
export function lineBelongsTo(t: Treasury, lineBranch: number | null, all: Treasury[]): boolean {
  if (t.branch_id == null || soleOnAccount(t, all)) return true;
  if (lineBranch === t.branch_id) return true;
  return lineBranch == null && ownsUnbranched(t, all);
}

export const treasuryBalance = (t: Treasury, nets: Map<string, number>, all?: Treasury[]) => (Number(t.opening_balance) || 0) + treasuryMovementNet(t, nets, all);

/** True when two active treasuries read overlapping ledger lines (same account, one of them org-wide or same branch). */
export function overlappingTreasuries(ts: Treasury[]): string[] {
  const names = new Set<string>();
  const byAcc = new Map<number, Treasury[]>();
  ts.filter((t) => t.account_id && t.is_active).forEach((t) => { const a = byAcc.get(t.account_id!) || []; a.push(t); byAcc.set(t.account_id!, a); });
  byAcc.forEach((arr) => {
    if (arr.length < 2) return;
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      if (arr[i].branch_id == null || arr[j].branch_id == null || arr[i].branch_id === arr[j].branch_id) { names.add(arr[i].name); names.add(arr[j].name); }
    }
  });
  return Array.from(names);
}

// ── الحركات ────────────────────────────────────────────────
export async function fetchMovements(orgId: number, accountIds: number[], from: string, to: string, status: "posted" | "draft" = "posted"): Promise<Fetched<MoveLine>> {
  if (!accountIds.length) return { rows: [] };
  const r = await paged<MoveLine>((a, b) => supabase.from("gl_journal_lines")
    .select("id, entry_id, account_id, party_id, debit, credit, branch_id, note, entry:gl_journal_entries!inner(*)")
    .in("account_id", accountIds)
    .eq("entry.organization_id", orgId)
    .eq("entry.status", status)
    .gte("entry.date", from).lte("entry.date", to)
    .order("id").range(a, b));
  return { rows: r.rows.map((x) => ({ ...x, debit: Number(x.debit) || 0, credit: Number(x.credit) || 0 })), error: r.error };
}

/** All lines of the given entries (to see the counter-account / detect internal transfers). */
export async function fetchEntryLines(entryIds: number[]): Promise<Fetched<EntryLine>> {
  const ids = Array.from(new Set(entryIds));
  const out: EntryLine[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const r = await paged<EntryLine>((a, b) => supabase.from("gl_journal_lines").select("id, entry_id, account_id, debit, credit, party_id, note").in("entry_id", chunk).order("id").range(a, b));
    if (r.error) return { rows: out, error: r.error };
    out.push(...r.rows.map((x) => ({ ...x, debit: Number(x.debit) || 0, credit: Number(x.credit) || 0 })));
  }
  return { rows: out };
}

export type EntryState = "posted" | "reversed" | "reversal" | "draft";
export function entryState(e: { status?: string; notes?: string | null }): EntryState {
  if ((e.status || "posted") !== "posted") return "draft";
  const n = e.notes || "";
  if (n.includes("[REVERSAL]")) return "reversal";
  if (n.includes("[REVERSED]")) return "reversed";
  return "posted";
}

import { buildTransferLines } from "./transferLogic";
export const isTransferEntry = (notes?: string | null) => (notes || "").includes("[TRANSFER]");

// ── التحويل بين الخزن/البنوك ─────────────────────────────────
// قيد واحد متوازن: مدين = الوجهة، دائن = المصدر. لا يُحتسب قبضًا/صرفًا خارجيًا.
export async function createTransfer(orgId: number, a: {
  date: string; from: Treasury; to: Treasury; amount: number; description: string | null; reference: string | null;
  fee?: { account_id: number | null; amount: number; label: string } | null;
}): Promise<{ ok: boolean; error?: string; id?: number }> {
  if (a.from.id === a.to.id) return { ok: false, error: "SAME" };
  if (a.from.account_id && a.from.account_id === a.to.account_id && (a.from.branch_id ?? null) === (a.to.branch_id ?? null)) return { ok: false, error: "SAME" };
  const b = buildTransferLines({
    from: { account_id: a.from.account_id as number, branch_id: a.from.branch_id ?? null, name: a.from.name },
    to: { account_id: a.to.account_id as number, branch_id: a.to.branch_id ?? null, name: a.to.name }, amount: a.amount, fee: a.fee ?? null,
  });
  if (!b.ok) return { ok: false, error: b.error };
  const notes = ["[TRANSFER]", a.fee && a.fee.amount > 0 ? "[NETWORK-SETTLEMENT]" : "", a.reference ? `ref: ${a.reference}` : ""].filter(Boolean).join(" ");
  return DB.createEntry(orgId, {
    date: a.date, description: a.description, branch_id: a.from.branch_id ?? null,
    entry_type: "general", notes, status: "posted",
  }, b.lines as GLLine[]);
}

// ── CSV (UTF-8 مع BOM ليفتح العربي صحيحًا في Excel) ────────────
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
