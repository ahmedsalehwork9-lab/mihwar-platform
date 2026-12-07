// =============================================================
// src/pages/accounting/bankRecon/bankReconApi.ts — القراءة مباشرة، والكتابة عبر الدوال (RPC) فقط. لا تلمس القيود.
// =============================================================
import { supabase } from "../../lib/supabase";
import { fetchMovements, fetchNets } from "../treasury/treasuryDb";
import type { BankLine, GlLine, StmtLine } from "./bankReconLogic";

export type Statement = { id: number; treasuryId: number; title: string; from: string | null; to: string | null; opening: number; closing: number; status: "open" | "reconciled"; createdAt: string };
export type TreasuryLite = { id: number; name: string; accountId: number; branchId: number | null; kind: string; bank: string | null };

/** رسالة ودّية عند غياب الجداول (لم يُطبَّق SQL المقترح بعد). */
export const friendly = (m: string): string => (/bank_statement|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING_TABLES" : m);

export async function fetchTreasuries(orgId: number): Promise<TreasuryLite[]> {
  const { data } = await supabase.from("gl_treasuries").select("id, name, kind, account_id, branch_id, bank_name, is_active").eq("organization_id", orgId).order("name");
  return ((data as Record<string, unknown>[]) || []).filter((r) => r.is_active !== false && r.account_id != null)
    .map((r) => ({ id: Number(r.id), name: String(r.name), accountId: Number(r.account_id), branchId: r.branch_id == null ? null : Number(r.branch_id), kind: String(r.kind ?? ""), bank: (r.bank_name as string | null) ?? null }));
}

export async function fetchStatements(orgId: number, treasuryId: number): Promise<{ rows: Statement[]; error: string | null }> {
  const { data, error } = await supabase.from("bank_statements").select("id, treasury_id, title, period_from, period_to, opening_balance, closing_balance, status, created_at")
    .eq("organization_id", orgId).eq("treasury_id", treasuryId).order("id", { ascending: false });
  if (error) return { rows: [], error: friendly(error.message) };
  return { rows: ((data as Record<string, unknown>[]) || []).map((r) => ({ id: Number(r.id), treasuryId: Number(r.treasury_id), title: String(r.title), from: (r.period_from as string | null) ?? null, to: (r.period_to as string | null) ?? null,
    opening: Number(r.opening_balance) || 0, closing: Number(r.closing_balance) || 0, status: r.status as "open" | "reconciled", createdAt: String(r.created_at) })), error: null };
}

export async function fetchBankLines(statementId: number): Promise<{ rows: BankLine[]; error: string | null }> {
  const out: BankLine[] = [];
  let cols = "id, tx_date, description, reference, amount, matched_line_id, match_group";
  for (let from = 0; ; from += 1000) {
    let res = await supabase.from("bank_statement_lines").select(cols).eq("statement_id", statementId).order("tx_date").order("id").range(from, from + 999);
    if (res.error && /match_group/i.test(res.error.message)) { cols = "id, tx_date, description, reference, amount, matched_line_id"; res = await supabase.from("bank_statement_lines").select(cols).eq("statement_id", statementId).order("tx_date").order("id").range(from, from + 999); }
    if (res.error) return { rows: out, error: friendly(res.error.message) };
    const l = (res.data as unknown as Record<string, unknown>[]) || [];
    for (const r of l) out.push({ id: Number(r.id), date: String(r.tx_date), amount: Number(r.amount) || 0, description: String(r.description ?? ""), reference: String(r.reference ?? ""), matchedLineId: r.matched_line_id == null ? null : Number(r.matched_line_id), groupId: (r.match_group as string | null | undefined) ?? null });
    if (l.length < 1000) break;
  }
  return { rows: out, error: null };
}

/** أسطر الدفتر المطابَقة ضمن مجموعات (جدول المطابقة المجمّعة)؛ يرجع فارغًا إن لم يُطبَّق ملف SQL بعد. */
export async function fetchGroupGl(statementId: number): Promise<{ groupId: string; glLineId: number }[]> {
  const { data, error } = await supabase.from("bank_match_group_gl").select("group_id, gl_line_id").eq("statement_id", statementId);
  if (error) return [];
  return ((data as Record<string, unknown>[]) || []).map((r) => ({ groupId: String(r.group_id), glLineId: Number(r.gl_line_id) }));
}

const r2 = (x: number): number => Math.round(x * 100) / 100;
/** سطور الدفتر المُرحَّلة لحساب الخزينة في الفترة (± هامش أيام لقبول فروق التاريخ). */
export async function fetchGlLines(orgId: number, accountId: number, from: string, to: string): Promise<{ rows: GlLine[]; error: string | null }> {
  const r = await fetchMovements(orgId, [accountId], from, to, "posted");
  return { rows: r.rows.map((m) => ({ id: m.id, date: String(m.entry.date), amount: r2(m.debit - m.credit), description: m.entry.description || m.note || "", entryLabel: `JV-${m.entry.entry_year}-${String(m.entry.entry_no).padStart(4, "0")}` })).filter((g) => g.amount !== 0), error: r.error ?? null };
}

/** رصيد الدفتر (افتتاحي الخزينة + المرحَّل حتى التاريخ) لحساب واحد. */
export async function fetchBookBalance(orgId: number, accountId: number, upTo: string): Promise<number> {
  const { data } = await supabase.from("gl_treasuries").select("opening_balance").eq("organization_id", orgId).eq("account_id", accountId).limit(1);
  const open = Number((data as { opening_balance?: number }[] | null)?.[0]?.opening_balance) || 0;
  const n = await fetchNets(orgId, [accountId], { lte: upTo });
  let net = 0; for (const [k, v] of n.nets) if (k.startsWith(`${accountId}|`)) net += v;
  return r2(open + net);
}

async function rpc(name: string, args: Record<string, unknown>): Promise<{ ok: boolean; error: string | null; data?: Record<string, unknown> }> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) return { ok: false, error: friendly(error.message) };
  return { ok: true, error: null, data: (data as Record<string, unknown>) ?? {} };
}
export const importStatement = (orgId: number, p: { treasuryId: number; title: string; from: string | null; to: string | null; opening: number; closing: number; lines: StmtLine[] }) =>
  rpc("import_bank_statement", { p_org: orgId, p: { treasury_id: p.treasuryId, title: p.title, period_from: p.from, period_to: p.to, opening_balance: p.opening, closing_balance: p.closing, lines: p.lines.map((l) => ({ date: l.date, description: l.description, reference: l.reference, amount: l.amount })) } });
export const matchLine = (orgId: number, line: number, gl: number) => rpc("match_bank_line", { p_org: orgId, p_line: line, p_gl_line: gl });
export const unmatchLine = (orgId: number, line: number) => rpc("unmatch_bank_line", { p_org: orgId, p_line: line });
export const setStatus = (orgId: number, id: number, status: "open" | "reconciled") => rpc("set_bank_statement_status", { p_org: orgId, p_id: id, p_status: status });
export const deleteStatement = (orgId: number, id: number) => rpc("delete_bank_statement", { p_org: orgId, p_id: id });

/** هل دالة المطابقة المجمّعة مفعّلة في قاعدة البيانات؟ (استدعاء بمنظمة غير صالحة: وجود الدالة يكفي، يرفضها الخادم بلا أي كتابة) */
export async function probeGroupMatch(): Promise<boolean> {
  const { error } = await supabase.rpc("match_bank_group", { p_org: -1, p_lines: [], p_gl: [] });
  return !(error && /Could not find the function|PGRST202|does not exist|schema cache/i.test(error.message));
}
export const matchGroup = (orgId: number, lines: number[], gl: number[]) => rpc("match_bank_group", { p_org: orgId, p_lines: lines, p_gl: gl });
export const unmatchGroup = (orgId: number, group: string) => rpc("unmatch_bank_group", { p_org: orgId, p_group: group });

/** سطور دفتر مطابَقة في كشوف أخرى (الفهرس الفريد يمنع مطابقة السطر مرتين): gl_line_id → statement_id. */
export async function fetchMatchedElsewhere(orgId: number, glIds: number[], exceptStatement: number): Promise<Map<number, number>> {
  const out = new Map<number, number>(); const ids = Array.from(new Set(glIds));
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("bank_statement_lines").select("matched_line_id, statement_id").eq("organization_id", orgId).neq("statement_id", exceptStatement).in("matched_line_id", ids.slice(i, i + 200));
    if (error) return out;
    for (const r of (data as { matched_line_id: number; statement_id: number }[]) || []) out.set(Number(r.matched_line_id), Number(r.statement_id));
  }
  return out;
}

/** سطور الدفتر على حساب الخزينة في قيود المسودة (لمنع تكرار قيد الرسوم). */
export async function fetchDraftGlLines(orgId: number, accountId: number, from: string, to: string): Promise<GlLine[]> {
  const r = await fetchMovements(orgId, [accountId], from, to, "draft");
  return r.rows.map((m) => ({ id: m.id, date: String(m.entry.date), amount: r2(m.debit - m.credit), description: m.entry.description || m.note || "", entryLabel: m.entry.entry_no ? `JV-${m.entry.entry_year}-${String(m.entry.entry_no).padStart(4, "0")}` : `#${m.entry_id}` })).filter((g) => g.amount !== 0);
}
