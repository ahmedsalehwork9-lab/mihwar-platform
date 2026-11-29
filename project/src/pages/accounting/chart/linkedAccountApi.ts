// =============================================================
// src/pages/accounting/chart/linkedAccountApi.ts
// ينشئ حسابًا فرعيًا ثم يربطه بطرف/خزنة. إن فشلت الخطوة الثانية يُحذف الحساب الذي أُنشئ للتو (فارغ بلا حركات)
// حتى لا يبقى حساب يتيم. لا يمسّ أي حساب أو قيد موجود. Creates account then party/treasury; rolls back only the just-created empty account.
// =============================================================
import { supabase } from "../../lib/supabase";
import * as DB from "../../lib/accountingDb";
import { accountPayload, decideParent, isTreasuryKind, partyPayload, treasuryPayload, type AccountUsage, type LinkedInput, type ParentDecision } from "./linkedAccountLogic";

export async function existingNames(orgId: number, kind: LinkedInput["kind"]): Promise<{ parties: string[]; treasuries: string[] }> {
  if (isTreasuryKind(kind)) return { parties: [], treasuries: (await DB.fetchTreasuries(orgId)).map((t) => t.name) };
  return { parties: (await DB.fetchParties(orgId, kind)).map((p) => p.name), treasuries: [] };
}

export type CreateResult = { ok: true; accountId: number; converted: boolean; convertFailed?: boolean; moved?: boolean; moveFailed?: string } | { ok: false; error: string; rolledBack?: boolean; blocked?: { reason: "inactive" | "inUse"; usage: AccountUsage } };

/** moveOpening: نقل الرصيد الافتتاحي الصافي من الأب إلى الحساب الجديد بقيد افتتاحي بالفروقات (لا يُعدَّل قيد سابق). */
export async function createLinkedAccount(i: LinkedInput, orgId: number, opt: { moveOpening?: boolean } = {}): Promise<CreateResult> {
  // إعادة فحص عند الحفظ: قد تتغير حالة الأب بعد فتح النافذة
  const chk = await checkParent(orgId, i.parent!);
  if ("error" in chk) return { ok: false, error: chk.error };
  if (!chk.decision.ok) return { ok: false, error: chk.decision.reason, blocked: { reason: chk.decision.reason, usage: chk.usage } };
  const a = await supabase.from("gl_accounts").insert(accountPayload(i, orgId)).select("id").single();
  if (a.error || !a.data) return { ok: false, error: a.error?.message ?? "insert account failed" };
  const accountId = Number((a.data as { id: number }).id);
  const second = isTreasuryKind(i.kind)
    ? await supabase.from("gl_treasuries").insert(treasuryPayload(i, orgId, accountId))
    : await supabase.from("gl_parties").insert(partyPayload(i, orgId, accountId));
  if (second.error) {
    const del = await supabase.from("gl_accounts").delete().eq("id", accountId).eq("organization_id", orgId);
    return { ok: false, error: second.error.message, rolledBack: !del.error };
  }
  let converted = false; let convertFailed = false;
  if (chk.decision.convert) { converted = await makeGroup(orgId, i.parent!.id); convertFailed = !converted; }
  let moved: boolean | undefined; let moveFailed: string | undefined;
  const net = chk.usage.openingNet ?? 0;
  if (opt.moveOpening && Math.abs(net) >= 0.005) {
    // تاريخ آخر قيد افتتاحي، حتى يبقى النقل في نفس الفترة الافتتاحية
    const d = await supabase.from("gl_journal_entries").select("date").eq("organization_id", orgId).eq("entry_type", "opening").order("date", { ascending: false }).limit(1);
    const date = (d.data?.[0] as { date?: string } | undefined)?.date ?? new Date().toISOString().slice(0, 10);
    const amt = Math.abs(net);
    const lines = net > 0
      ? [{ account_id: i.parent!.id, debit: 0, credit: amt }, { account_id: accountId, debit: amt, credit: 0 }]
      : [{ account_id: i.parent!.id, debit: amt, credit: 0 }, { account_id: accountId, debit: 0, credit: amt }];
    const r = await DB.createEntry(orgId, { date, description: `نقل رصيد افتتاحي إلى ${i.name.trim()}`, branch_id: null, entry_type: "opening", notes: null, status: "posted" }, lines);
    moved = r.ok; if (!r.ok) moveFailed = r.error ?? "failed";
  }
  return { ok: true, accountId, converted, ...(convertFailed ? { convertFailed } : {}), ...(moved !== undefined ? { moved } : {}), ...(moveFailed ? { moveFailed } : {}) };
}

// ───────────── استخدام الحساب (قراءة فقط) وتحويله لتجميعي ─────────────
async function cnt(q: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> {
  const r = await q; if (r.error) throw new Error(r.error.message); return r.count ?? 0;
}
/** يعدّ الحركات والروابط على الحساب. أي فشل قراءة = استثناء (لا نفترض أنه فارغ). */
export async function fetchAccountUsage(orgId: number, accountId: number): Promise<AccountUsage> {
  const H = { count: "exact" as const, head: true };
  const [lines, parties, treasuries, accountMap, assets, warehouses, posExpenses, children] = await Promise.all([
    cnt(supabase.from("gl_journal_lines").select("id", H).eq("account_id", accountId)),
    cnt(supabase.from("gl_parties").select("id", H).eq("organization_id", orgId).eq("account_id", accountId)),
    cnt(supabase.from("gl_treasuries").select("id", H).eq("organization_id", orgId).eq("account_id", accountId)),
    cnt(supabase.from("gl_account_map").select("id", H).eq("organization_id", orgId).eq("account_id", accountId)),
    cnt(supabase.from("gl_assets").select("id", H).eq("organization_id", orgId).or(`account_id.eq.${accountId},accum_account_id.eq.${accountId},expense_account_id.eq.${accountId}`)),
    cnt(supabase.from("warehouses").select("id", H).eq("inventory_account_id", accountId)),
    cnt(supabase.from("gl_pos_shift_expenses").select("id", H).eq("organization_id", orgId).eq("expense_account_id", accountId)),
    cnt(supabase.from("gl_accounts").select("id", H).eq("organization_id", orgId).eq("parent_id", accountId)),
  ]);
  // سطور القيود الافتتاحية المرحّلة غير المعكوسة على الحساب: عددها وصافيها (مدين − دائن). فشل القراءة = نعامل كأنها غير موجودة فيبقى المنع على الحركات الحقيقية فقط.
  let openingLines = 0; let openingNet = 0;
  try {
    const r = await supabase.from("gl_journal_lines").select("debit, credit, gl_journal_entries!inner(entry_type, status, reversed_by, reversed_of)").eq("account_id", accountId).eq("gl_journal_entries.entry_type", "opening").limit(5000);
    if (!r.error) for (const row of (r.data ?? []) as unknown as { debit: number | string; credit: number | string; gl_journal_entries: { status: string | null; reversed_by: number | null; reversed_of: number | null } | { status: string | null; reversed_by: number | null; reversed_of: number | null }[] }[]) {
      const e = Array.isArray(row.gl_journal_entries) ? row.gl_journal_entries[0] : row.gl_journal_entries;
      openingLines++;
      if (e && e.status === "posted" && e.reversed_by == null && e.reversed_of == null) openingNet += (Number(row.debit) || 0) - (Number(row.credit) || 0);
    }
  } catch { openingLines = 0; openingNet = 0; }
  openingNet = Math.round(openingNet * 100) / 100;
  return { lines, parties, treasuries, accountMap, assets, warehouses, posExpenses, children, openingLines, openingNet };
}

/** يقرّر هل يقبل الحساب أبناء (يقرأ الاستخدام الحالي من القاعدة). */
export async function checkParent(orgId: number, parent: { id: number; is_group: boolean; is_active?: boolean }): Promise<{ decision: ParentDecision; usage: AccountUsage } | { error: string }> {
  try { const usage = await fetchAccountUsage(orgId, parent.id); return { decision: decideParent(parent, usage), usage }; }
  catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
}

/** يحوّل الأب إلى تجميعي (يُستدعى بعد نجاح إنشاء الابن). لا يلمس أي شيء آخر. */
export async function makeGroup(orgId: number, accountId: number): Promise<boolean> {
  const r = await supabase.from("gl_accounts").update({ is_group: true }).eq("id", accountId).eq("organization_id", orgId);
  return !r.error;
}
