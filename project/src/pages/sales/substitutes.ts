// =============================================================
// src/pages/sales/substitutes.ts — قراءة فقط: يجلب مرشحي البدائل من نفس الفرع ثم يرتّبهم (substitutesLogic).
// =============================================================
import { supabase } from "../lib/supabase";
import { normCodeKey } from "../inventory/alternates/altLogic";
import { nameTokens, normCode, rankSubstitutes, type SubProduct, type Substitute } from "./substitutesLogic";

const COLS = "id, product_code, product_name, brand, model, category, quantity, price, attributes";
const toSub = (r: Record<string, unknown>): SubProduct => ({ id: Number(r.id), code: String(r.product_code ?? ""), name: String(r.product_name ?? ""), brand: String(r.brand ?? ""), model: String(r.model ?? ""), category: String(r.category ?? ""),
  qty: Number(r.quantity) || 0, price: Number(r.price) || 0, attributes: (r.attributes && typeof r.attributes === "object" ? (r.attributes as Record<string, unknown>) : null) });
const esc = (s: string): string => s.replace(/[,()%*\\"]/g, " ").trim();

/** البدائل المؤكَّدة يدويًا (gl_item_alternates) المتوفرة في هذا الفرع. صامتة عند أي خطأ (مثلًا الجدول غير منشأ بعد). */
async function fetchConfirmed(branchId: number, base: SubProduct): Promise<Substitute[]> {
  try {
    const { data: sh } = await supabase.from("shops").select("organization_id").eq("id", branchId).maybeSingle();
    const org = Number((sh as { organization_id?: number } | null)?.organization_id ?? 0); if (!org) return [];
    const k = normCodeKey(base.code);
    const { data: ln, error } = await supabase.from("gl_item_alternates").select("code_a, code_b").eq("organization_id", org).or(`code_a.eq.${esc(k)},code_b.eq.${esc(k)}`).limit(50);
    if (error) return [];
    const keys = new Set<string>(); for (const r of (ln as { code_a: string; code_b: string }[]) || []) keys.add(r.code_a === k ? r.code_b : r.code_a);
    if (!keys.size) return [];
    const { data: ps } = await supabase.from("products").select(COLS).eq("shop_id", branchId).gt("quantity", 0).neq("id", base.id).limit(2000);
    return ((ps as Record<string, unknown>[]) || []).map(toSub).filter((p) => keys.has(normCodeKey(p.code))).map((p) => ({ product: p, score: 200, reason: "manual" as const, shared: [p.code] }));
  } catch { return []; }
}

export async function fetchSubstitutes(branchId: number | null, code: string | null, limit = 4): Promise<Substitute[]> {
  const c = (code ?? "").trim(); if (!c || branchId == null) return [];
  const { data: b } = await supabase.from("products").select(COLS).eq("shop_id", branchId).eq("product_code", c).limit(1);
  const base = ((b as Record<string, unknown>[]) || [])[0]; if (!base) return [];
  const bs = toSub(base); const confirmed = await fetchConfirmed(branchId, bs); const toks = nameTokens(bs.name).slice(0, 3).map(esc).filter(Boolean);
  const core = [...c.split(/[^0-9A-Za-zء-ي]+/)].sort((x, y) => y.length - x.length)[0] ?? "";
  const ors: string[] = [];
  if (bs.category) ors.push(`category.eq.${esc(bs.category)}`); if (bs.model) ors.push(`model.eq.${esc(bs.model)}`);
  for (const t of toks) ors.push(`product_name.ilike.%${t}%`);
  if (normCode(core).length >= 4) ors.push(`product_code.ilike.%${esc(core)}%`);
  if (!ors.length) return confirmed.slice(0, limit);
  const { data } = await supabase.from("products").select(COLS).eq("shop_id", branchId).gt("quantity", 0).neq("id", bs.id).or(ors.join(",")).limit(300);
  const ids = new Set(confirmed.map((c) => c.product.id));
  const inferred = rankSubstitutes(bs, ((data as Record<string, unknown>[]) || []).map(toSub).filter((p) => !ids.has(p.id)), { limit });
  return [...confirmed.sort((a, b) => b.product.qty - a.product.qty), ...inferred].slice(0, limit);
}
