// =============================================================
// officeApi.ts — استدعاءات مركز المكتب. القراءة/الكتابة عبر الجداول (RLS). لا Service Role.
// إذا لم يُطبَّق مقترح SQL بعد يُرجع available=false وتعرض الصفحة رسالة مفهومة.
// =============================================================
import { supabase } from "../lib/supabase";
import { ATT_BUCKET } from "../lib/accountingDb";
import { isOfficePath, officeFilePath, type OfficeData, type OfficeFile, type OfficeItem, type OfficeKind } from "./officeLogic";
import { officeAttentionCounts, type OfficeAttention } from "./collectionLogic";

export type LoadResult = { items: OfficeItem[]; available: boolean };

const COLS = "id, organization_id, kind, title, data, party_id, expires_on, pinned, updated_at";

export async function fetchItems(orgId: number): Promise<LoadResult> {
  const { data, error } = await supabase.from("office_items").select(COLS).eq("organization_id", orgId).order("updated_at", { ascending: false });
  if (error) {
    const missing = /office_items|does not exist|schema cache|42P01|PGRST205/i.test(`${error.code ?? ""} ${error.message}`);
    return { items: [], available: !missing };
  }
  return { items: (data as unknown as OfficeItem[]).map((r) => ({ ...r, data: (r.data ?? {}) as OfficeData })), available: true };
}

export type ItemInput = { kind: OfficeKind; title: string; data: OfficeData; party_id: number | null; expires_on: string | null; pinned: boolean };

export async function saveItem(orgId: number, id: number | null, v: ItemInput): Promise<{ ok: boolean; error?: string }> {
  const row = { organization_id: orgId, kind: v.kind, title: v.title.trim(), data: v.data, party_id: v.party_id, expires_on: v.expires_on || null, pinned: v.pinned };
  const { error } = id == null
    ? await supabase.from("office_items").insert(row)
    : await supabase.from("office_items").update(row).eq("id", id).eq("organization_id", orgId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function deleteItem(orgId: number, id: number): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.from("office_items").delete().eq("id", id).eq("organization_id", orgId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function togglePin(orgId: number, id: number, pinned: boolean): Promise<boolean> {
  const { error } = await supabase.from("office_items").update({ pinned }).eq("id", id).eq("organization_id", orgId);
  return !error;
}

/** تسجيل الاطلاع/النسخ/المشاركة. لا يُفشل العملية أبدًا. */
export async function logAccess(itemId: number, action: "reveal" | "copy" | "share"): Promise<void> {
  try { await supabase.rpc("office_log_access", { p_item: itemId, p_action: action }); } catch { /* best-effort */ }
}

// ───────── المهام (المرحلة 2) ─────────
import type { OfficeTask, Priority, Recurrence } from "./tasksLogic";
const TCOLS = "id, organization_id, title, notes, due_on, priority, status, recurrence, party_id, updated_at";

export async function fetchTasks(orgId: number): Promise<{ tasks: OfficeTask[]; available: boolean }> {
  const { data, error } = await supabase.from("office_tasks").select(TCOLS).eq("organization_id", orgId);
  if (error) return { tasks: [], available: !/office_tasks|does not exist|schema cache|42P01|PGRST205/i.test(`${error.code ?? ""} ${error.message}`) };
  return { tasks: data as unknown as OfficeTask[], available: true };
}
export type TaskInput = { title: string; notes: string | null; due_on: string | null; priority: Priority; recurrence: Recurrence; party_id: number | null };
export async function saveTask(orgId: number, id: number | null, v: TaskInput): Promise<{ ok: boolean; error?: string }> {
  const row = { organization_id: orgId, ...v, title: v.title.trim() };
  const { error } = id == null ? await supabase.from("office_tasks").insert(row) : await supabase.from("office_tasks").update(row).eq("id", id).eq("organization_id", orgId);
  return error ? { ok: false, error: error.message } : { ok: true };
}
export async function setTaskState(orgId: number, id: number, patch: { status: "open" | "done"; due_on: string | null }): Promise<boolean> {
  const { error } = await supabase.from("office_tasks").update({ ...patch, done_at: patch.status === "done" ? new Date().toISOString() : null }).eq("id", id).eq("organization_id", orgId);
  return !error;
}
export async function deleteTask(orgId: number, id: number): Promise<boolean> {
  const { error } = await supabase.from("office_tasks").delete().eq("id", id).eq("organization_id", orgId);
  return !error;
}

/** أعداد تنبيهات الرئيسية. أي خطأ أو جداول غير مفعّلة → null (لا يُظهر شيئًا). */
export async function fetchOfficeAttention(orgId: number): Promise<OfficeAttention | null> {
  try {
    const [t, i] = await Promise.all([fetchTasks(orgId), fetchItems(orgId)]);
    if (!t.available && !i.available) return null;
    return officeAttentionCounts(t.tasks, i.items);
  } catch { return null; }
}

// ───────── ملفات المستندات: نفس الـbucket الخاص للمرفقات، مسار <المنشأة>/office/… وروابط موقّعة مؤقتة فقط ─────────
export async function uploadOfficeFile(orgId: number, file: File): Promise<{ ok: true; file: OfficeFile } | { ok: false; error: string }> {
  const path = officeFilePath(orgId, Date.now(), file.name);
  const { error } = await supabase.storage.from(ATT_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
  return error ? { ok: false, error: error.message } : { ok: true, file: { name: file.name, path, size: file.size, mime: file.type || "" } };
}
export async function removeOfficeFiles(orgId: number, paths: string[]): Promise<void> {
  const ok = paths.filter((p) => isOfficePath(orgId, p));
  if (!ok.length) return;
  try { await supabase.storage.from(ATT_BUCKET).remove(ok); } catch { /* best-effort */ }
}
/** رابط مؤقت (10 دقائق) لفتح الملف */
export async function officeFileUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(ATT_BUCKET).createSignedUrl(path, 600);
  return error ? null : data?.signedUrl ?? null;
}

// ───────── ملخص اليوم وسجل الاطلاع ─────────
import type { DayInvoice } from "./dailyLogic";
import type { AccessRow } from "./accessLogLogic";

/** فواتير اليوم (مبيعات/مشتريات) حسب الصلاحية. أي خطأ → قائمة فارغة. */
export async function fetchDayRows(orgId: number, day: string, wantSales: boolean, wantPurch: boolean): Promise<{ sales: DayInvoice[]; purchases: DayInvoice[] }> {
  const one = async (table: string): Promise<DayInvoice[]> => {
    const { data, error } = await supabase.from(table).select("total, status").eq("organization_id", orgId).eq("date", day).limit(2000);
    return error ? [] : ((data as unknown as DayInvoice[]) ?? []);
  };
  const [sales, purchases] = await Promise.all([wantSales ? one("gl_sales_invoices") : Promise.resolve([]), wantPurch ? one("gl_purchase_invoices") : Promise.resolve([])]);
  return { sales, purchases };
}

/** سجل الاطلاع (للمدير: تسمح به السياسة). يُرجع الصفوف مع أسماء العناصر والمستخدمين إن أمكن. */
export async function fetchAccessLog(orgId: number): Promise<{ rows: AccessRow[]; titles: Map<number, string>; users: Map<string, string> }> {
  const titles = new Map<number, string>(); const users = new Map<string, string>();
  const { data, error } = await supabase.from("office_access_log").select("id, item_id, action, user_id, created_at").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(300);
  if (error || !data) return { rows: [], titles, users };
  const rows = data as unknown as AccessRow[];
  const itemIds = [...new Set(rows.map((r) => r.item_id).filter((x): x is number => x != null))];
  const userIds = [...new Set(rows.map((r) => r.user_id).filter((x): x is string => !!x))];
  try {
    if (itemIds.length) { const r = await supabase.from("office_items").select("id, title").in("id", itemIds); for (const x of (r.data as { id: number; title: string }[] | null) ?? []) titles.set(x.id, x.title); }
    if (userIds.length) { const r = await supabase.from("profiles").select("id, full_name, email").in("id", userIds); for (const x of (r.data as { id: string; full_name: string | null; email: string | null }[] | null) ?? []) { const n = x.full_name || x.email; if (n) users.set(x.id, n); } }
  } catch { /* الأسماء اختيارية */ }
  return { rows, titles, users };
}
