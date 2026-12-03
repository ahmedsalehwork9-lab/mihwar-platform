// =============================================================
// src/pages/accounting/prepaid/prepaidApi.ts
// قراءة/كتابة المصروفات المقدمة + ترحيل الأقساط المستحقة. لا حذف: إيقاف فقط.
// إن لم تكن الجداول مطبّقة بعد: القراءة تُرجع missing=true بدل كسر الشاشة.
// =============================================================
import { supabase } from "../../lib/supabase";
import * as DB from "../../lib/accountingDb";
import { buildSchedule, groupByDate, shiftAfterSkip, type DueItem, type PrepaidInput, type PrepaidLike, type PrepaidPeriod } from "./prepaidLogic";

export type PrepaidRecord = { prepaid: PrepaidLike; periods: PrepaidPeriod[] };
const HEAD_BASE = "id, name, total_amount, start_date, months, prepaid_account_id, expense_account_id, branch_id, initial_entry_id, notes, is_active, stop_reason";
const HEAD = `${HEAD_BASE}, excluded_months`;
const num = (v: unknown): number => Number(v) || 0;

export async function fetchPrepaid(orgId: number): Promise<{ records: PrepaidRecord[]; missing: boolean; error?: string }> {
  let h = await supabase.from("gl_prepaid").select(HEAD).eq("organization_id", orgId).order("start_date", { ascending: false });
  // قبل تطبيق migration الأشهر المستثناة: نقرأ بدون العمود بدل كسر الشاشة
  if (h.error && /excluded_months/i.test(h.error.message)) h = await supabase.from("gl_prepaid").select(HEAD_BASE).eq("organization_id", orgId).order("start_date", { ascending: false }) as unknown as typeof h;
  if (h.error) { const miss = /gl_prepaid|does not exist|schema cache/i.test(h.error.message); if (!miss) console.error("fetchPrepaid", h.error); return { records: [], missing: miss, error: miss ? undefined : h.error.message }; }
  const ids = ((h.data as unknown as { id: number }[]) || []).map((x) => x.id);
  const per = ids.length ? await supabase.from("gl_prepaid_periods").select("id, prepaid_id, period_no, due_date, amount, entry_id, posted_at").eq("organization_id", orgId).in("prepaid_id", ids).order("period_no") : { data: [], error: null };
  if (per.error) return { records: [], missing: false, error: per.error.message };
  const by = new Map<number, PrepaidPeriod[]>();
  for (const r of (per.data as (PrepaidPeriod & { prepaid_id: number })[]) || []) by.set(r.prepaid_id, [...(by.get(r.prepaid_id) || []), { id: r.id, period_no: r.period_no, due_date: r.due_date, amount: num(r.amount), entry_id: r.entry_id, posted_at: r.posted_at }]);
  const records = ((h.data as unknown as Record<string, unknown>[]) || []).map((r) => ({ prepaid: { ...(r as unknown as PrepaidLike), total_amount: num(r.total_amount), excluded_months: (r.excluded_months as string[] | null) || [] }, periods: by.get(r.id as number) || [] }));
  return { records, missing: false };
}

export type NewPrepaid = PrepaidInput & { branch_id: number | null; notes: string | null; initial?: { counter_account_id: number; date: string } | null };

export async function createPrepaid(orgId: number, p: NewPrepaid): Promise<{ ok: boolean; error?: string; id?: number }> {
  const excluded = p.excluded_months || [];
  const periods = buildSchedule(p.total, p.start_date, p.months, excluded);
  if (!periods.length) return { ok: false, error: "invalid_schedule" };
  const ins = await supabase.from("gl_prepaid").insert({ organization_id: orgId, name: p.name.trim(), total_amount: p.total, start_date: p.start_date, months: p.months, prepaid_account_id: p.prepaid_account_id, expense_account_id: p.expense_account_id, branch_id: p.branch_id, notes: p.notes, ...(excluded.length ? { excluded_months: excluded } : {}) }).select("id");
  if (ins.error || !ins.data?.[0]) return { ok: false, error: ins.error?.message || "no_permission" };
  const id = (ins.data[0] as { id: number }).id;
  const pr = await supabase.from("gl_prepaid_periods").insert(periods.map((x) => ({ prepaid_id: id, organization_id: orgId, period_no: x.period_no, due_date: x.due_date, amount: x.amount })));
  if (pr.error) { await supabase.from("gl_prepaid").update({ is_active: false, stop_reason: "فشل إنشاء الأقساط" }).eq("id", id); return { ok: false, error: pr.error.message }; }
  if (p.initial) {
    const e = await DB.createEntry(orgId, { date: p.initial.date, description: `دفع مصروف مقدم: ${p.name.trim()}`, branch_id: p.branch_id, entry_type: "prepaid", notes: null, status: "posted" } as Parameters<typeof DB.createEntry>[1], [
      { account_id: p.prepaid_account_id!, debit: p.total, credit: 0, branch_id: p.branch_id, note: p.name.trim() },
      { account_id: p.initial.counter_account_id, debit: 0, credit: p.total, branch_id: p.branch_id, note: p.name.trim() },
    ]);
    if (!e.ok) return { ok: true, id, error: `initial_entry_failed:${e.error || ""}` };
    await supabase.from("gl_prepaid").update({ initial_entry_id: e.id }).eq("id", id);
  }
  return { ok: true, id };
}

export async function stopPrepaid(id: number, reason: string): Promise<{ ok: boolean; error?: string }> {
  const r = await supabase.from("gl_prepaid").update({ is_active: false, stopped_at: new Date().toISOString(), stop_reason: reason.trim().slice(0, 300) || null }).eq("id", id).select("id");
  if (r.error) return { ok: false, error: r.error.message };
  return r.data?.length ? { ok: true } : { ok: false, error: "no_permission" };
}

/**
 * يرحّل الأقساط المستحقة: قيد واحد لكل تاريخ استحقاق (مدين المصروف / دائن المصروف المقدم).
 * منع الازدواج: يُطالَب بالقسط أولًا (posted_at) بتحديث مشروط، ثم يُنشأ القيد، ثم يُربط؛ وعند فشل القيد يُفكّ الحجز.
 */
export async function postDue(orgId: number, items: DueItem[]): Promise<{ ok: boolean; posted: number; entries: number; total: number; error?: string }> {
  let posted = 0, entries = 0, total = 0;
  for (const g of groupByDate(items)) {
    const ids = g.items.map((x) => x.period.id!).filter(Boolean);
    const claim = await supabase.from("gl_prepaid_periods").update({ posted_at: new Date().toISOString() }).in("id", ids).is("posted_at", null).is("entry_id", null).select("id");
    if (claim.error) return { ok: false, posted, entries, total, error: claim.error.message };
    const got = new Set(((claim.data as { id: number }[]) || []).map((x) => x.id));
    const mine = g.items.filter((x) => got.has(x.period.id!));
    if (!mine.length) continue; // رُحِّلت من جلسة أخرى
    const lines: DB.GLLine[] = [];
    for (const it of mine) {
      lines.push({ account_id: it.prepaid.expense_account_id, debit: it.period.amount, credit: 0, branch_id: it.prepaid.branch_id, note: `إطفاء مصروف مقدم ${it.prepaid.name} (${it.period.period_no}/${it.prepaid.months})` });
      lines.push({ account_id: it.prepaid.prepaid_account_id, debit: 0, credit: it.period.amount, branch_id: it.prepaid.branch_id, note: `${it.prepaid.name} (${it.period.period_no}/${it.prepaid.months})` });
    }
    const branches = new Set(mine.map((x) => x.prepaid.branch_id ?? null));
    const e = await DB.createEntry(orgId, { date: g.date, description: `إطفاء المصروفات المقدمة — ${g.date}`, branch_id: branches.size === 1 ? [...branches][0] : null, entry_type: "prepaid", notes: null, status: "posted" } as Parameters<typeof DB.createEntry>[1], lines);
    if (!e.ok || !e.id) {
      await supabase.from("gl_prepaid_periods").update({ posted_at: null }).in("id", mine.map((x) => x.period.id!)).is("entry_id", null);
      return { ok: false, posted, entries, total, error: e.error || "entry_failed" };
    }
    const link = await supabase.from("gl_prepaid_periods").update({ entry_id: e.id }).in("id", mine.map((x) => x.period.id!)).is("entry_id", null);
    if (link.error) return { ok: false, posted, entries: entries + 1, total, error: `القيد #${e.id} أُنشئ لكن تعذّر ربط الأقساط: ${link.error.message}` };
    posted += mine.length; entries++; total += mine.reduce((s, x) => s + x.period.amount, 0);
  }
  return { ok: true, posted, entries, total: Math.round(total * 100) / 100 };
}

/**
 * تخطي شهر: يزيح القسط المحدد وما بعده (غير المُرحَّل فقط) شهرًا فعّالًا للأمام بنفس المبالغ،
 * ويسجّل الشهر المتخطّى ضمن الأشهر المستثناة. المُرحَّل لا يُمس (والقاعدة تمنعه أيضًا).
 */
export async function skipPeriod(rec: PrepaidRecord, periodNo: number): Promise<{ ok: boolean; moved: number; error?: string }> {
  const target = rec.periods.find((p) => p.period_no === periodNo);
  const moves = shiftAfterSkip(rec.periods, periodNo, rec.prepaid.excluded_months || []);
  if (!target || !moves) return { ok: false, moved: 0, error: "cannot_skip" };
  let moved = 0;
  const CHUNK = 12;
  for (let k = 0; k < moves.length; k += CHUNK) {
    const res = await Promise.all(moves.slice(k, k + CHUNK).map((m) => supabase.from("gl_prepaid_periods").update({ due_date: m.due_date }).eq("id", m.id!).is("entry_id", null).is("posted_at", null).select("id")));
    for (const r of res) { if (r.error) return { ok: false, moved, error: r.error.message }; moved += r.data?.length || 0; }
  }
  if (moved !== moves.length) return { ok: false, moved, error: "partial" };
  const key = target.due_date.slice(0, 7); const cur = rec.prepaid.excluded_months || [];
  if (!cur.includes(key)) {
    const u = await supabase.from("gl_prepaid").update({ excluded_months: [...cur, key] }).eq("id", rec.prepaid.id).select("id");
    if (u.error) return { ok: false, moved, error: u.error.message };
  }
  return { ok: true, moved };
}
