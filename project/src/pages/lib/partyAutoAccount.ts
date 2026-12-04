// =============================================================
// src/pages/lib/partyAutoAccount.ts
// ربط تلقائي: عميل/مورد بلا حساب ذمة وبلا مركز ⇒ ننشئ له حسابًا فرعيًا تحت حساب العملاء/الموردين ونربطه به.
// نفس منطق شاشة الأطراف. لا يعدّل أي حساب موجود إلا تحويل الأب إلى «مجموعة» إن كان فارغًا من الحركة.
// =============================================================
import { supabase } from "./supabase";
import * as DB from "./accountingDb";
import type { GLAccount, GLParty } from "./accountingDb";
import { accountPayload, resolveParent, suggestCode, type LinkedInput } from "../accounting/chart/linkedAccountLogic";
import { checkParent, makeGroup } from "../accounting/chart/linkedAccountApi";

import { needsAutoAccount } from "./partyAutoAccountLogic";
export { needsAutoAccount };

export type EnsureRes = { ok: true; accountId: number; created: boolean } | { ok: false; error: string };

export async function ensurePartyAccount(orgId: number, party: GLParty, accounts: GLAccount[], all: GLParty[]): Promise<EnsureRes> {
  if (!needsAutoAccount(party, all)) {
    const acc = party.account_id ?? all.find((x) => x.id === party.parent_id)?.account_id ?? null;
    return acc ? { ok: true, accountId: acc, created: false } : { ok: false, error: "no account" };
  }
  const kind = party.type === "supplier" ? "supplier" : "customer";
  const par = resolveParent(kind, accounts);
  if (!par) return { ok: false, error: "لم يُعثر على حساب العملاء/الموردين في دليل الحسابات" };
  const chk = await checkParent(orgId, par);
  if ("error" in chk) return { ok: false, error: chk.error };
  if (!chk.decision.ok) return { ok: false, error: `حساب ${par.code} عليه حركة فلا يقبل حسابات فرعية` };
  const input: LinkedInput = { kind, name: party.name, nameEn: "", parent: par, code: suggestCode(accounts, par), phone: "", tax: "", creditDays: "", branchId: null, openingBalance: "", bankName: "", accountNumber: "", iban: "" };
  const ins = await supabase.from("gl_accounts").insert(accountPayload(input, orgId)).select("id").single();
  if (ins.error || !ins.data) return { ok: false, error: ins.error?.message || "insert failed" };
  const accountId = Number((ins.data as { id: number }).id);
  const up = await DB.upsertParty({ ...party, account_id: accountId } as Partial<GLParty>);
  if (!up.ok) { await DB.deleteAccount(accountId); return { ok: false, error: up.error || "party update failed" }; }
  if (chk.decision.convert) await makeGroup(orgId, par.id);
  return { ok: true, accountId, created: true };
}
