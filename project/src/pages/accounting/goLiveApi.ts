// =============================================================
// src/pages/accounting/goLiveApi.ts — قراءة أرصدة الدفتر حتى تاريخ وإنشاء قيد التصفير (بلا حذف أو تعديل).
// =============================================================
import { supabase } from "../lib/supabase";
import * as DB from "../lib/accountingDb";
import { buildZeroPlan, dayBefore, groupNets, latestGoLiveDate, GO_LIVE_MARK, type GroupNet, type ZeroPlan } from "./goLiveLogic";

const PAGE = 1000;

/** كل السطور المرحّلة حتى `to` (شاملًا) مجمّعة لكل (حساب، طرف، فرع). */
export async function fetchGroupsUpTo(orgId: number, to: string): Promise<{ groups: GroupNet[]; entries: number; error?: string }> {
  const rows: { account_id: number; party_id: number | null; branch_id: number | null; debit: number; credit: number; entry_id: number }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("gl_journal_lines")
      .select("id, entry_id, account_id, party_id, branch_id, debit, credit, entry:gl_journal_entries!inner(date, status, organization_id)")
      .eq("entry.organization_id", orgId).eq("entry.status", "posted").lte("entry.date", to)
      .order("id").range(from, from + PAGE - 1);
    if (error) return { groups: [], entries: 0, error: error.message };
    const r = (data as any[]) || [];
    rows.push(...r);
    if (r.length < PAGE) break;
  }
  return { groups: groupNets(rows), entries: new Set(rows.map((r) => r.entry_id)).size };
}

export type GoLivePreview = { plan: ZeroPlan; zeroDate: string; entries: number; error?: string };

/** المعاينة: تصفير حتى اليوم السابق لتاريخ البدء. */
export async function previewGoLive(orgId: number, liveDate: string): Promise<GoLivePreview> {
  const zeroDate = dayBefore(liveDate);
  const g = await fetchGroupsUpTo(orgId, zeroDate);
  if (g.error) return { plan: { ok: false, error: "NOTHING", diffCents: 0 }, zeroDate, entries: 0, error: g.error };
  return { plan: buildZeroPlan(g.groups, "تصفير أرصدة التجربة"), zeroDate, entries: g.entries };
}

/** يُعيد حساب الخطة لحظة التنفيذ (لا يثق بالمعاينة القديمة) ثم يُنشئ قيدًا واحدًا من نوع closing. */
export async function runGoLive(orgId: number, liveDate: string): Promise<{ ok: boolean; error?: string; id?: number; lines?: number }> {
  const pv = await previewGoLive(orgId, liveDate);
  if (pv.error) return { ok: false, error: pv.error };
  if (!pv.plan.ok) return { ok: false, error: pv.plan.error === "NOTHING" ? "لا توجد أرصدة لتصفيرها" : `القيد غير متوازن (فرق ${(pv.plan.diffCents / 100).toFixed(2)})` };
  const res = await DB.createEntry(orgId, {
    date: pv.zeroDate, description: "تصفير أرصدة التجربة — بداية التشغيل الفعلي", branch_id: null, entry_type: "closing",
    notes: `${GO_LIVE_MARK} الانتقال من التجربة إلى التشغيل الفعلي؛ لا حذف ولا تعديل للقيود الأصلية`, status: "posted",
  }, pv.plan.lines.map((l) => ({ account_id: l.account_id, debit: l.debit, credit: l.credit, branch_id: l.branch_id, party_id: l.party_id, note: l.note })));
  if (!res.ok || res.id == null) return { ok: false, error: res.error ?? "تعذّر إنشاء القيد" };
  return { ok: true, id: res.id, lines: pv.plan.lines.length };
}

/** تاريخ آخر تصفير go-live ساري (لتصفية القيود الافتتاحية). */
export async function fetchLatestGoLive(orgId: number): Promise<string | null> {
  const { data, error } = await supabase.from("gl_journal_entries").select("date, notes, status, reversed_by")
    .eq("organization_id", orgId).eq("entry_type", "closing").like("notes", `%${GO_LIVE_MARK}%`).order("date", { ascending: false }).limit(5);
  if (error || !data) return null;
  return latestGoLiveDate(data as any[]);
}
