// =============================================================
// src/pages/accounting/openingApi.ts
// حفظ الأرصدة الافتتاحية كقيد «تعديل افتتاحي» بالفروقات (لا حذف ولا عكس ولا تعديل لقيود سابقة).
// =============================================================
import * as DB from "../lib/accountingDb";
import { fetchLatestGoLive } from "./goLiveApi";
import { liveOpening } from "./goLiveLogic";
import { deltaLines, desiredNet, isBalanced, netByAccount, type Nature, type OpenEntry } from "./openingLogic";

export type OpeningState = { entries: DB.EntryWithLines[]; net: Map<number, number>; firstDate: string | null; goLive: string | null };

export async function loadOpening(orgId: number): Promise<OpeningState> {
  const goLive = await fetchLatestGoLive(orgId);
  // بعد «تصفير التجربة» تُحتسب القيود الافتتاحية الأحدث من التصفير فقط
  const entries = liveOpening(await DB.fetchOpeningEntries(orgId), goLive);
  return { entries, net: netByAccount(entries as unknown as OpenEntry[]), firstDate: entries[0]?.date ?? null, goLive };
}

export type SaveOpeningResult = { ok: true; changed: false } | { ok: true; changed: true; entryId: number; lines: number; plug: number } | { ok: false; error: string };

/** يقرأ الحالي من القاعدة لحظة الحفظ (لا من الشاشة) ويُنشئ قيد الفروقات فقط. */
export async function saveOpeningDelta(orgId: number, p: { date: string; branchId: number | null; balances: Record<number, string>; natureOf: (id: number) => Nature; balancingId: number | null }): Promise<SaveOpeningResult> {
  const cur = await loadOpening(orgId);
  if (cur.goLive && p.date <= cur.goLive) return { ok: false, error: `تاريخ القيد يجب أن يكون بعد تاريخ تصفير التجربة (${cur.goLive})` };
  const { net, plug } = desiredNet(p.balances, p.natureOf, p.balancingId);
  const lines = deltaLines(cur.net, net);
  if (!lines.length) return { ok: true, changed: false };
  if (!isBalanced(lines)) return { ok: false, error: "القيد غير متوازن — اختر حساب الموازنة أو عدّل الأرصدة" };
  const first = cur.entries.length === 0;
  const res = await DB.createEntry(orgId, { date: p.date, description: first ? "الأرصدة الافتتاحية" : "تعديل الأرصدة الافتتاحية", branch_id: p.branchId, entry_type: "opening", notes: null, status: "posted" }, lines);
  if (!res.ok || res.id == null) return { ok: false, error: res.error ?? "تعذّر إنشاء القيد" };
  return { ok: true, changed: true, entryId: res.id, lines: lines.length, plug };
}
