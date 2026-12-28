// =============================================================
// priceListApi.ts — قراءة قوائم الأسعار؛ الكتابة عبر RPC فقط (مالك المنشأة/المشرف). غياب الجداول = لا قوائم (عروض الأسعار لا تتأثر).
// =============================================================
import { supabase } from "../../lib/supabase";
import { orgProductsFilter } from "../../lib/orgProducts";
import type { Base, MatchKind, PLRule, PriceList } from "./priceListLogic";

export const friendly = (m: string): string => (/gl_price_list|does not exist|schema cache|PGRST20/i.test(m) ? "MISSING_TABLES" : /owner or admin|42501/i.test(m) ? "NOT_ALLOWED" : /Read-only/i.test(m) ? "READ_ONLY" : /gl_price_lists_name_uq|duplicate key/i.test(m) ? "DUP_NAME" : m);
const num = (x: unknown): number => Number(x) || 0;

export async function fetchLists(orgId: number, onlyActive = false): Promise<{ rows: PriceList[]; error: string | null }> {
  let q = supabase.from("gl_price_lists").select("id, name, notes, active").eq("organization_id", orgId).order("name");
  if (onlyActive) q = q.eq("active", true);
  const [l, r] = await Promise.all([q, supabase.from("gl_price_list_rules").select("list_id, match_kind, match_value, min_qty, pct").eq("organization_id", orgId).order("id")]);
  if (l.error) return { rows: [], error: friendly(l.error.message) };
  if (r.error) return { rows: [], error: friendly(r.error.message) };
  const by = new Map<number, PLRule[]>();
  for (const x of (r.data as Record<string, unknown>[]) || []) {
    const id = num(x.list_id); const arr = by.get(id) ?? []; arr.push({ matchKind: x.match_kind as MatchKind, matchValue: String(x.match_value ?? ""), minQty: num(x.min_qty) || 1, pct: num(x.pct) }); by.set(id, arr);
  }
  return { rows: ((l.data as Record<string, unknown>[]) || []).map((x): PriceList => ({ id: num(x.id), name: String(x.name ?? ""), notes: String(x.notes ?? ""), active: x.active !== false, rules: by.get(num(x.id)) ?? [] })), error: null };
}
export async function saveList(orgId: number, l: Omit<PriceList, "id"> & { id: number | null }): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase.rpc("gl_price_list_save", { p_org: orgId, p: { id: l.id, name: l.name.trim(), notes: l.notes.trim(), active: l.active,
    rules: l.rules.map((r) => ({ match_kind: r.matchKind, match_value: r.matchKind === "all" ? null : r.matchValue.trim(), min_qty: r.minQty, pct: r.pct })) } });
  return { ok: !error, error: error ? friendly(error.message) : null };
}
export async function deleteList(orgId: number, id: number): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase.rpc("gl_price_list_delete", { p_org: orgId, p_id: id });
  return { ok: !error, error: error ? friendly(error.message) : null };
}
/** الفئات والماركات الموجودة فعلًا في أصناف المنشأة (لاختيارها في القاعدة بدل الكتابة الحرة). */
export async function fetchFacets(orgId: number): Promise<{ categories: string[]; brands: string[] }> {
  const scope = await orgProductsFilter(orgId); const cats = new Map<string, string>(); const brs = new Map<string, string>();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase.from("products").select("category, brand").or(scope).order("id").range(from, from + 999);
    if (error) break; const rows = (data as Record<string, unknown>[]) || [];
    for (const r of rows) { const c = String(r.category ?? "").trim(); const b = String(r.brand ?? "").trim(); if (c && !cats.has(c.toLowerCase())) cats.set(c.toLowerCase(), c); if (b && !brs.has(b.toLowerCase())) brs.set(b.toLowerCase(), b); }
    if (rows.length < 1000) break;
  }
  const s = (m: Map<string, string>): string[] => [...m.values()].sort((a, b) => a.localeCompare(b));
  return { categories: s(cats), brands: s(brs) };
}
export async function fetchBases(ids: number[]): Promise<Map<number, Base>> {
  const out = new Map<number, Base>(); const u = [...new Set(ids)];
  for (let i = 0; i < u.length; i += 200) {
    const { data } = await supabase.from("products").select("id, category, brand, selling_price").in("id", u.slice(i, i + 200));
    for (const r of (data as Record<string, unknown>[]) || []) out.set(num(r.id), { category: String(r.category ?? ""), brand: String(r.brand ?? ""), selling: r.selling_price == null ? null : num(r.selling_price) });
  }
  return out;
}
