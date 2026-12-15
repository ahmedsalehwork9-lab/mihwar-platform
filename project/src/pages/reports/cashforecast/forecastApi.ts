// =============================================================
// forecastApi.ts — جلب بيانات التوقع (قراءة فقط): بنود العملاء/الموردين المفتوحة + رصيد النقدية الحالي.
// =============================================================
import * as DB from "../../lib/accountingDb";
import { buildPartyRows, isPostedLine } from "../../accounting/parties/partiesLogic";
import { detectCashAccounts } from "../../accounting/statements/statementsLogic";
import { openItemsOf, type OpenItem } from "./forecastLogic";

export type ForecastInput = { receivables: OpenItem[]; payables: OpenItem[]; openingCash: number; cashAccounts: number; partyCount: number };

async function openFor(orgId: number, ptype: "customer" | "supplier", asOf: string): Promise<OpenItem[]> {
  const ps = await DB.fetchParties(orgId, ptype, null);
  const accIds = Array.from(new Set(ps.map((p) => p.account_id).filter((x): x is number => !!x)));
  const ls = accIds.length ? await DB.fetchLedgerMulti(orgId, accIds, "2000-01-01", asOf, null, null, true) : [];
  const out: OpenItem[] = [];
  // نستخدم buildPartyRows لنفس منطق الحسابات الرئيسية/الفرعية واستبعاد أزواج العكس، ونلتقط البنود المفتوحة من دالة الأعمار.
  buildPartyRows(ps, ls, asOf, (lines, type, creditDays, asOfDate) => {
    out.push(...openItemsOf(lines, type, creditDays));
    return DB.partyAging(lines, type, creditDays, asOfDate);
  });
  return out;
}

export async function fetchForecastInput(orgId: number, asOf: string): Promise<ForecastInput> {
  const [receivables, payables, accounts, treasuries] = await Promise.all([openFor(orgId, "customer", asOf), openFor(orgId, "supplier", asOf), DB.fetchAccounts(orgId), DB.fetchTreasuries(orgId)]);
  const cashIds = detectCashAccounts(accounts, treasuries.map((t) => t.account_id).filter((x): x is number => x != null));
  const cashLines = cashIds.length ? await DB.fetchLedgerMulti(orgId, cashIds, "2000-01-01", asOf, null, null, false) : [];
  const openingCash = cashLines.filter(isPostedLine).reduce((s, l) => s + (Number(l.debit) || 0) - (Number(l.credit) || 0), 0);
  return { receivables, payables, openingCash: Math.round(openingCash * 100) / 100, cashAccounts: cashIds.length, partyCount: 0 };
}
