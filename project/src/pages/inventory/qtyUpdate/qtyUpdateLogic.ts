// =============================================================
// qtyUpdateLogic.ts — تحديث كميات الأصناف من Excel/CSV (دوال نقية).
// يغيّر الكمية فقط؛ لا اسم ولا سعر ولا قيود. الخلية الفارغة = تجاهل الصنف. التكرار في الملف أو في الفرع يُتخطّى ولا يُخمَّن.
// =============================================================
export type QtyItem = { id: number; shop_id: number; code: string; name: string; qty: number; cost: number };
export type QtyFileRow = { line: number; code: string; qtyRaw: string };
export type QtyStatus = "update" | "same" | "not_found" | "invalid" | "dup_file" | "ambiguous";
export type QtyPlanRow = { line: number; code: string; name: string; id: number | null; oldQty: number | null; newQty: number | null; cost: number; status: QtyStatus };
export type QtySummary = { update: number; same: number; not_found: number; invalid: number; dup_file: number; ambiguous: number; blank: number; valueBefore: number; valueAfter: number };

export const QTY_MAX = 1_000_000_000;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const fold = (s: unknown): string => String(s ?? "").trim().toLowerCase().replace(/[\s_\-]+/g, "");
export const codeKey = (s: unknown): string => String(s ?? "").trim().toLowerCase();
const CODE_H = new Set(["productcode", "code", "itemcode", "الكود", "كودالصنف", "رمزالصنف"].map(fold));
const QTY_H = new Set(["quantity", "qty", "newquantity", "newqty", "الكمية", "الكميةالجديدة", "الكميةالفعلية"].map(fold));

/** يقرأ الصفوف الخام: يكتشف رأس الجدول (الكود/الكمية) ثم يُرجع الصفوف ذات الكود. كمية فارغة تُحسب «فارغة». */
export function parseQtyFile(all: string[][]): { rows: QtyFileRow[]; blank: number; error: "NO_HEADER" | "NO_ROWS" | null } {
  const hi = all.findIndex((r) => r.some((c) => CODE_H.has(fold(c))) && r.some((c) => QTY_H.has(fold(c))));
  if (hi < 0) return { rows: [], blank: 0, error: "NO_HEADER" };
  const h = all[hi]; const ci = h.findIndex((c) => CODE_H.has(fold(c))); const qi = h.findIndex((c) => QTY_H.has(fold(c)));
  const rows: QtyFileRow[] = []; let blank = 0;
  for (let k = hi + 1; k < all.length; k++) {
    const code = String(all[k][ci] ?? "").trim(); if (!code) continue;
    const q = String(all[k][qi] ?? "").trim();
    if (q === "") { blank++; continue; }
    rows.push({ line: k + 1, code, qtyRaw: q });
  }
  return { rows, blank, error: rows.length || blank ? null : "NO_ROWS" };
}

/** رقم الكمية: يقبل الأرقام العربية والفاصلة العشرية العربية؛ غير سالب، حتى 3 خانات، وبحد أعلى. */
export function parseQty(raw: string): number | null {
  const s = raw.trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,]/g, ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s); return Number.isFinite(n) && n >= 0 && n <= QTY_MAX ? r3(n) : null;
}

export function planQtyUpdate(items: QtyItem[], rows: QtyFileRow[], blank = 0): { plan: QtyPlanRow[]; summary: QtySummary } {
  const byCode = new Map<string, QtyItem[]>();
  for (const it of items) { const k = codeKey(it.code); if (!k) continue; const a = byCode.get(k); if (a) a.push(it); else byCode.set(k, [it]); }
  const seen = new Map<string, number>(); for (const r of rows) seen.set(codeKey(r.code), (seen.get(codeKey(r.code)) ?? 0) + 1);
  const plan: QtyPlanRow[] = rows.map((r) => {
    const base = { line: r.line, code: r.code, name: "", id: null as number | null, oldQty: null as number | null, newQty: null as number | null, cost: 0 };
    const n = parseQty(r.qtyRaw);
    if (n == null) return { ...base, status: "invalid" as const };
    if ((seen.get(codeKey(r.code)) ?? 0) > 1) return { ...base, newQty: n, status: "dup_file" as const };
    const hit = byCode.get(codeKey(r.code));
    if (!hit) return { ...base, newQty: n, status: "not_found" as const };
    if (hit.length > 1) return { ...base, name: hit[0].name, newQty: n, status: "ambiguous" as const };
    const it = hit[0];
    return { line: r.line, code: it.code, name: it.name, id: it.id, oldQty: it.qty, newQty: n, cost: it.cost, status: r3(it.qty) === n ? ("same" as const) : ("update" as const) };
  });
  const s: QtySummary = { update: 0, same: 0, not_found: 0, invalid: 0, dup_file: 0, ambiguous: 0, blank, valueBefore: 0, valueAfter: 0 };
  for (const p of plan) s[p.status]++;
  const upd = new Map(plan.filter((p) => p.status === "update" && p.id != null).map((p) => [p.id as number, p.newQty as number]));
  let before = 0; let after = 0;
  for (const it of items) { before += it.qty * it.cost; after += (upd.get(it.id) ?? it.qty) * it.cost; }
  s.valueBefore = r2(before); s.valueAfter = r2(after);
  return { plan, summary: s };
}

export const STATUS_TXT: Record<QtyStatus, { en: string; ar: string; tone: string }> = {
  update: { en: "Will update", ar: "سيُحدَّث", tone: "text-emerald-300" },
  same: { en: "Same quantity", ar: "نفس الكمية", tone: "text-slate-400" },
  not_found: { en: "Code not found in this branch", ar: "الكود غير موجود في هذا الفرع", tone: "text-amber-300" },
  invalid: { en: "Invalid quantity", ar: "كمية غير صالحة", tone: "text-red-300" },
  dup_file: { en: "Repeated in the file (skipped)", ar: "مكرر في الملف (يُتخطّى)", tone: "text-amber-300" },
  ambiguous: { en: "Code used by more than one item in the branch (skipped)", ar: "الكود لأكثر من صنف في الفرع (يُتخطّى)", tone: "text-amber-300" },
};
