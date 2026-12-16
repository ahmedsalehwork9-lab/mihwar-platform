// =============================================================
// exportApi.ts — قراءة مُرقَّمة (صفحات) من الجداول عبر RLS؛ لا Service Role ولا كتابة.
// =============================================================
import { supabase } from "../../lib/supabase";

const PAGE = 1000; const MAX_ROWS = 200000;
type Row = Record<string, unknown>;

/** يجلب كل الصفوف بصفحات؛ truncated=true إذا بلغ السقف الأمني. */
export async function fetchAllRows(table: string, orgId: number, opts: { dateCol?: string; from?: string; to?: string; select?: string; order?: string } = {}): Promise<{ rows: Row[]; truncated: boolean; error: string | null }> {
  const rows: Row[] = [];
  for (let off = 0; off < MAX_ROWS; off += PAGE) {
    let q = supabase.from(table).select(opts.select ?? "*").eq("organization_id", orgId);
    if (opts.dateCol && opts.from) q = q.gte(opts.dateCol, opts.from);
    if (opts.dateCol && opts.to) q = q.lte(opts.dateCol, opts.to);
    const { data, error } = await q.order(opts.order ?? "id").range(off, off + PAGE - 1);
    if (error) return { rows, truncated: false, error: `${table}: ${error.message}` };
    const got = (data as unknown as Row[]) ?? []; rows.push(...got);
    if (got.length < PAGE) return { rows, truncated: false, error: null };
  }
  return { rows, truncated: true, error: null };
}

/** الأصناف تتبع الفرع (shop_id) لا المجموعة؛ تُقرأ لفروع المستخدم فقط عبر RLS. */
export async function fetchProductsForShops(shopIds: number[]): Promise<{ rows: Row[]; truncated: boolean; error: string | null }> {
  const rows: Row[] = []; if (!shopIds.length) return { rows, truncated: false, error: null };
  for (let off = 0; off < MAX_ROWS; off += PAGE) {
    const { data, error } = await supabase.from("products").select("*").in("shop_id", shopIds).order("id").range(off, off + PAGE - 1);
    if (error) return { rows, truncated: false, error: `products: ${error.message}` };
    const got = (data as unknown as Row[]) ?? []; rows.push(...got);
    if (got.length < PAGE) return { rows, truncated: false, error: null };
  }
  return { rows, truncated: true, error: null };
}

/** أسطر القيود لقيود الفترة: نقرأ ترويسات القيود أولًا ثم أسطرها على دفعات من المعرّفات. */
export async function fetchLinesForEntries(entryIds: number[]): Promise<{ rows: Row[]; error: string | null }> {
  const rows: Row[] = [];
  for (let i = 0; i < entryIds.length; i += 150) {
    const ids = entryIds.slice(i, i + 150);
    for (let off = 0; ; off += PAGE) {
      const { data, error } = await supabase.from("gl_journal_lines").select("*").in("entry_id", ids).order("id").range(off, off + PAGE - 1);
      if (error) return { rows, error: `gl_journal_lines: ${error.message}` };
      const got = (data as unknown as Row[]) ?? []; rows.push(...got);
      if (got.length < PAGE) break;
    }
  }
  return { rows, error: null };
}
