// =============================================================
// src/pages/accounting/vat/vatApi.ts — قراءة فقط: قيود الفترة المرحّلة + حسابات الضريبة + رصيد ما قبل الفترة.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { GLAccount } from "../../lib/accountingDb";
import { descendantsOf } from "../../reports/journalSales";
import { fetchNets } from "../treasury/treasuryDb";
import type { VEntry, VLine, VatAccounts } from "./vatLogic";

const PAGE = 1000;
type Raw = { entry_id: number; account_id: number; debit: number; credit: number; branch_id: number | null; entry: { id: number; date: string; entry_type: string; entry_no: number; entry_year: number | null; branch_id: number | null; reversed_of: number | null; reversed_by: number | null } };

export async function resolveVatAccounts(orgId: number, accounts: GLAccount[]): Promise<VatAccounts> {
  const [maps, taxes] = await Promise.all([
    supabase.from("gl_account_map").select("role, account_id").eq("organization_id", orgId).in("role", ["output_vat", "input_vat"]),
    supabase.from("gl_taxes").select("kind, vat_account_id").eq("organization_id", orgId),
  ]);
  const out: number[] = [], inp: number[] = [];
  for (const r of (maps.data as { role: string; account_id: number }[] | null) || []) (r.role === "output_vat" ? out : inp).push(Number(r.account_id));
  for (const t of (taxes.data as { kind: string; vat_account_id: number | null }[] | null) || []) if (t.vat_account_id != null) (t.kind === "purchases" ? inp : out).push(Number(t.vat_account_id));
  for (const a of accounts) { if (a.code === "2103") out.push(a.id); if (a.code === "1106") inp.push(a.id); } // الدليل القياسي كاحتياط
  const tree = accounts.map((a) => ({ id: a.id, parent_id: a.parent_id }));
  return { out: descendantsOf(out, tree), inp: descendantsOf(inp, tree) };
}

export async function loadVatPeriod(orgId: number, from: string, to: string, vat: VatAccounts): Promise<{ entries: VEntry[]; lines: VLine[]; prior: number; periodNet: number; error?: string }> {
  const rows: Raw[] = [];
  for (let a = 0; ; a += PAGE) {
    const { data, error } = await supabase.from("gl_journal_lines")
      .select("entry_id, account_id, debit, credit, branch_id, entry:gl_journal_entries!inner(id, date, status, organization_id, entry_type, entry_no, entry_year, branch_id, reversed_of, reversed_by)")
      .eq("entry.organization_id", orgId).eq("entry.status", "posted").gte("entry.date", from).lte("entry.date", to).order("id").range(a, a + PAGE - 1);
    if (error) return { entries: [], lines: [], prior: 0, periodNet: 0, error: error.message };
    const r = ((data as unknown) as Raw[]) || []; rows.push(...r); if (r.length < PAGE) break;
  }
  const em = new Map<number, VEntry>(); const lines: VLine[] = [];
  for (const r of rows) {
    if (!em.has(r.entry.id)) em.set(r.entry.id, { id: r.entry.id, entry_no: r.entry.entry_no, entry_year: r.entry.entry_year ?? null, date: r.entry.date, entry_type: r.entry.entry_type, branch_id: r.entry.branch_id ?? null, reversed_of: r.entry.reversed_of ?? null, reversed_by: r.entry.reversed_by ?? null });
    lines.push({ entry_id: r.entry_id, account_id: r.account_id, debit: Number(r.debit) || 0, credit: Number(r.credit) || 0, branch_id: r.branch_id ?? null });
  }
  const ids = [...vat.out, ...vat.inp];
  const n = await fetchNets(orgId, ids, { lt: from });
  if (n.error) return { entries: [...em.values()], lines, prior: 0, periodNet: 0, error: n.error };
  let outNet = 0, inNet = 0;
  for (const [k, v] of n.nets) { const id = Number(k.split("|")[0]); if (vat.out.has(id)) outNet += -v; else if (vat.inp.has(id)) inNet += v; }
  // حركة الفترة على حسابات الضريبة كلها (بما فيها القيود المستبعدة) لمطابقة رصيد الأستاذ بنهاية الفترة
  let pOut = 0, pIn = 0; for (const l of lines) { if (vat.out.has(l.account_id)) pOut += l.credit - l.debit; else if (vat.inp.has(l.account_id)) pIn += l.debit - l.credit; }
  return { entries: [...em.values()], lines, prior: Math.round((outNet - inNet) * 100) / 100, periodNet: Math.round((pOut - pIn) * 100) / 100 };
}
