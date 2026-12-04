// =============================================================
// src/pages/sales/substitutes.ts — قراءة فقط: يجلب مرشحي البدائل من نفس الفرع ثم يرتّبهم (substitutesLogic).
// =============================================================
import { supabase } from "../lib/supabase";
import { nameTokens, normCode, rankSubstitutes, type SubProduct, type Substitute } from "./substitutesLogic";

const COLS = "id, product_code, product_name, brand, model, category, quantity, price, attributes";
const toSub = (r: Record<string, unknown>): SubProduct => ({ id: Number(r.id), code: String(r.product_code ?? ""), name: String(r.product_name ?? ""), brand: String(r.brand ?? ""), model: String(r.model ?? ""), category: String(r.category ?? ""),
  qty: Number(r.quantity) || 0, price: Number(r.price) || 0, attributes: (r.attributes && typeof r.attributes === "object" ? (r.attributes as Record<string, unknown>) : null) });
const esc = (s: string): string => s.replace(/[,()%*\\"]/g, " ").trim();

export async function fetchSubstitutes(branchId: number | null, code: string | null, limit = 4): Promise<Substitute[]> {
  const c = (code ?? "").trim(); if (!c || branchId == null) return [];
  const { data: b } = await supabase.from("products").select(COLS).eq("shop_id", branchId).eq("product_code", c).limit(1);
  const base = ((b as Record<string, unknown>[]) || [])[0]; if (!base) return [];
  const bs = toSub(base); const toks = nameTokens(bs.name).slice(0, 3).map(esc).filter(Boolean);
  const core = [...c.split(/[^0-9A-Za-zء-ي]+/)].sort((x, y) => y.length - x.length)[0] ?? "";
  const ors: string[] = [];
  if (bs.category) ors.push(`category.eq.${esc(bs.category)}`); if (bs.model) ors.push(`model.eq.${esc(bs.model)}`);
  for (const t of toks) ors.push(`product_name.ilike.%${t}%`);
  if (normCode(core).length >= 4) ors.push(`product_code.ilike.%${esc(core)}%`);
  if (!ors.length) return [];
  const { data } = await supabase.from("products").select(COLS).eq("shop_id", branchId).gt("quantity", 0).neq("id", bs.id).or(ors.join(",")).limit(300);
  return rankSubstitutes(bs, ((data as Record<string, unknown>[]) || []).map(toSub), { limit });
}
