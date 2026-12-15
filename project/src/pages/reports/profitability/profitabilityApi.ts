// =============================================================
// profitabilityApi.ts — قراءة فقط: فواتير المبيعات في فترة + متوسط تكلفة الأصناف الحالي. لا كتابة ولا RPC جديد.
// =============================================================
import { supabase } from "../../lib/supabase";
import type { PInvoice } from "./profitabilityLogic";

const PAGE = 1000; const MAX_ROWS = 5000;

export async function fetchInvoices(orgId: number, from: string, to: string): Promise<{ rows: PInvoice[]; truncated: boolean; error: string | null }> {
  const rows: PInvoice[] = [];
  for (let off = 0; off < MAX_ROWS; off += PAGE) {
    const { data, error } = await supabase.from("gl_sales_invoices").select("id, date, party_id, customer_name, subtotal, status, items")
      .eq("organization_id", orgId).gte("date", from).lte("date", to).order("date").order("id").range(off, off + PAGE - 1);
    if (error) return { rows, truncated: false, error: error.message };
    const got = (data as unknown as PInvoice[]) ?? []; rows.push(...got);
    if (got.length < PAGE) return { rows, truncated: false, error: null };
  }
  return { rows, truncated: true, error: null };
}

/** متوسط التكلفة الحالي (products.price) لمجموعة أصناف. ما لا تسمح به الصلاحيات أو لا يوجد → غائب (يُعدّ مجهول التكلفة). */
export async function fetchCosts(productIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>(); const ids = [...new Set(productIds)];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("products").select("id, price").in("id", ids.slice(i, i + 200));
    if (error) continue;
    for (const r of (data as { id: number; price: number | null }[]) ?? []) { const p = Number(r.price); if (Number.isFinite(p) && p > 0) out.set(r.id, p); }
  }
  return out;
}
