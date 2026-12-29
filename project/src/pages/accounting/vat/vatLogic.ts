// =============================================================
// src/pages/accounting/vat/vatLogic.ts
// إقرار ضريبة القيمة المضافة (نموذج هيئة الزكاة والضريبة والجمارك) من القيود المرحّلة — منطق نقي.
// لا توجد فئة ضريبية على القيد، لذا: الضريبة تُقرأ من حسابات المخرجات/المدخلات، والأساس من أسطر الإيراد/المشتريات
// في القيد نفسه. البنود غير المميَّزة في القيد (صفرية/معفاة/تصدير/استيراد) تُدخَل يدويًا ويُنبَّه إلى غير المصنَّف.
// الأعمدة: المبلغ (جانب الائتمان للمبيعات/المدين للمشتريات) · التعديلات (العكس/المردودات، بإشارة سالبة) · الضريبة (الصافي).
// =============================================================
import type { GLAccount } from "../../lib/accountingDb";

export type VEntry = { id: number; entry_no: number; entry_year: number | null; date: string; entry_type: string; branch_id: number | null; reversed_of?: number | null; reversed_by?: number | null };
export type VLine = { entry_id: number; account_id: number; debit: number; credit: number; branch_id: number | null };
export type VatAccounts = { out: Set<number>; inp: Set<number> };

export type Flag = "rate" | "vat_no_base" | "no_vat_sale" | "wrong_acct" | "out_of_scope";
export type EntryVat = {
  id: number; ref: string; date: string; type: string; branch_id: number | null;
  salesBase: number; salesAdj: number; outVat: number;
  purchBase: number; purchAdj: number; inVat: number;
  noVatSales: number;           // إيراد في قيد بلا ضريبة مخرجات (يحتاج تصنيف)
  vatOnly: boolean;             // ضريبة بلا أساس (تسوية سداد/تصحيح) — خارج الإقرار
  vatOnlyAmount: number;        // صافي أثرها: مخرجات (ائتمان−مدين) − مدخلات (مدين−ائتمان)
  outOfScope?: number;          // صافي إيراد في قيد خصم/تحصيل على سلف موظفين (جزاءات): ليس توريدًا خاضعًا فلا يدخل الإقرار
  flags: Flag[];
};

export const RATE = 0.15; export const RATE_TOL = 0.003;
export const r2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number => Number(v) || 0;
export const jvRef = (y: number | null, no: number): string => `JV-${y ?? ""}-${String(no).padStart(4, "0")}`;

/** الحسابات الفرعية المحتسبة أساسًا للمشتريات: مصروفات + أصول (مخزون/ثابتة…) عدا النقد والبنوك والعملاء ومدخلات الضريبة. */
export function isPurchaseBase(a: GLAccount): boolean {
  if (a.is_group) return false;
  if (a.type === "expense") return true;
  return a.type === "asset" && !/^(1101|1102|1103|1106)/.test(a.code);
}

const stripAr = (s: string): string => String(s || "").replace(/[\u064B-\u0652\u0640]/g, "");
/** حساب سلفة موظف: أصل فرعي اسمه (أو اسم أبيه المباشر) فيه «سلف/سلفة/advance» وليس عهدة. */
export function isAdvanceAccount(a: GLAccount | undefined, by: Map<number, GLAccount>): boolean {
  if (!a || a.is_group || a.type !== "asset") return false;
  const re = /سلف|advance/i, cust = /عهد|custody/i; const own = stripAr(a.name);
  if (cust.test(own)) return false;
  if (re.test(own)) return true;
  const p = a.parent_id != null ? by.get(a.parent_id) : undefined; const pn = p ? stripAr(p.name) : "";
  return !!p && re.test(pn) && !cust.test(pn);
}

export function classifyEntries(entries: VEntry[], lines: VLine[], accounts: GLAccount[], vat: VatAccounts): EntryVat[] {
  const by = new Map(accounts.map((a) => [a.id, a]));
  const lineBy = new Map<number, VLine[]>();
  for (const l of lines) { const a = lineBy.get(l.entry_id) || []; a.push(l); lineBy.set(l.entry_id, a); }
  const out: EntryVat[] = [];
  for (const e of entries) {
    if (e.entry_type === "opening") continue;
    const ls = lineBy.get(e.id) || [];
    let rc = 0, rd = 0, oc = 0, od = 0, ic = 0, id = 0, pc = 0, pd = 0; let hasOut = false, hasIn = false; let hasNonRev = false, nonRevAllAdvance = true;
    for (const l of ls) {
      const a = by.get(l.account_id); const d = num(l.debit), c = num(l.credit);
      if (vat.out.has(l.account_id)) { oc += c; od += d; hasOut = true; continue; }
      if (vat.inp.has(l.account_id)) { ic += c; id += d; hasIn = true; continue; }
      if (!a) { if (d > 0 || c > 0) { hasNonRev = true; nonRevAllAdvance = false; } continue; }
      if (a.type === "revenue" && !a.is_group) { rc += c; rd += d; }
      else { if (d > 0 || c > 0) { hasNonRev = true; if (!isAdvanceAccount(a, by)) nonRevAllAdvance = false; } if (isPurchaseBase(a)) { pd += d; pc += c; } }
    }
    const outVat = oc - od, inVat = id - ic;
    const hasRev = Math.abs(rc - rd) > 0.004 || rc > 0 || rd > 0;
    const row: EntryVat = { id: e.id, ref: jvRef(e.entry_year, e.entry_no), date: e.date, type: e.entry_type, branch_id: e.branch_id, salesBase: 0, salesAdj: 0, outVat: 0, purchBase: 0, purchAdj: 0, inVat: 0, noVatSales: 0, vatOnly: false, vatOnlyAmount: 0, flags: [] };
    const salesBaseExists = hasOut && hasRev; const purchBaseExists = hasIn && (pd > 0 || pc > 0);
    if (salesBaseExists) { row.salesBase = r2(rc); row.salesAdj = r2(-rd); row.outVat = r2(outVat); }
    if (purchBaseExists) { row.purchBase = r2(pd); row.purchAdj = r2(-pc); row.inVat = r2(inVat); }
    // خصم جزاء/تحصيل على سلفة موظف (قيد يدوي: إيراد مقابل حساب سلف فقط، بلا ضريبة): خارج نطاق الضريبة لا «مبيعات بلا ضريبة»
    const staffAdj = e.entry_type === "general" && !hasOut && !hasIn && hasRev && hasNonRev && nonRevAllAdvance;
    if (staffAdj) { row.outOfScope = r2(rc - rd); row.flags.push("out_of_scope"); }
    else if (!hasOut && hasRev) { row.noVatSales = r2(rc - rd); row.flags.push("no_vat_sale"); }
    // ضريبة بلا أساس في هذا الجانب: تسوية سداد/قيد ضريبة يدوي → خارج الإقرار
    const outOrphan = hasOut && !salesBaseExists && Math.abs(outVat) > 0.004; const inOrphan = hasIn && !purchBaseExists && Math.abs(inVat) > 0.004;
    // ضريبة رُحِّلت على حساب الجانب المقابل: مرتجع مبيعات على ضريبة المدخلات، أو مشتريات/مرتجع مشتريات على ضريبة المخرجات (بلا إيراد في القيد)
    const purchLine = pd > 0 || pc > 0;
    if ((hasIn && !hasOut && hasRev && Math.abs(inVat) > 0.004) || (hasOut && !hasIn && !hasRev && purchLine && Math.abs(outVat) > 0.004)) row.flags.push("wrong_acct");
    if (outOrphan || inOrphan) { row.vatOnly = true; row.vatOnlyAmount = r2((outOrphan ? outVat : 0) - (inOrphan ? inVat : 0)); row.flags.push("vat_no_base"); }
    if (salesBaseExists) { const b = row.salesBase + row.salesAdj; if (Math.abs(b) > 0.004 && Math.abs(row.outVat / b - RATE) > RATE_TOL) row.flags.push("rate"); else if (Math.abs(b) <= 0.004 && Math.abs(row.outVat) > 0.004 && !row.flags.includes("rate")) row.flags.push("rate"); }
    if (purchBaseExists) { const b = row.purchBase + row.purchAdj; if (Math.abs(b) > 0.004 && Math.abs(row.inVat / b - RATE) > RATE_TOL && !row.flags.includes("rate")) row.flags.push("rate"); }
    if (row.salesBase || row.salesAdj || row.outVat || row.purchBase || row.purchAdj || row.inVat || row.noVatSales || row.vatOnly || row.outOfScope) out.push(row);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
}

export type Manual = {
  b2Amount: number; b2Vat: number; b3Amount: number; b4Amount: number; b5Amount: number;
  b8Amount: number; b8Vat: number; b9Amount: number; b9Vat: number; b10Amount: number; b11Amount: number;
  corrections: number;
};
export const EMPTY_MANUAL: Manual = { b2Amount: 0, b2Vat: 0, b3Amount: 0, b4Amount: 0, b5Amount: 0, b8Amount: 0, b8Vat: 0, b9Amount: 0, b9Vat: 0, b10Amount: 0, b11Amount: 0, corrections: 0 };

export type Row3 = { amount: number; adj: number; vat: number };
export type VatReturn = {
  b1: Row3; b2: Row3; b3: Row3; b4: Row3; b5: Row3; b6: Row3;
  b7: Row3; b8: Row3; b9: Row3; b10: Row3; b11: Row3; b12: Row3;
  totalOutput: number; totalInput: number; corrections: number; netThisPeriod: number; priorBalance: number; netDue: number;
  noVatSales: number; allocatedNoVat: number; unallocated: number;
  excludedVat: number; excludedCount: number;
  outOfScope: number; outOfScopeCount: number;
  flagged: number; wrongAcctRefs: string[];
};
const row = (amount = 0, adj = 0, vat = 0): Row3 => ({ amount: r2(amount), adj: r2(adj), vat: r2(vat) });
const sumRows = (...rs: Row3[]): Row3 => row(rs.reduce((s, x) => s + x.amount, 0), rs.reduce((s, x) => s + x.adj, 0), rs.reduce((s, x) => s + x.vat, 0));

/** priorBalance: صافي ضريبة (مخرجات − مدخلات) في الأستاذ قبل الفترة؛ موجب = مستحق غير مسدّد، سالب = رصيد دائن مُرحَّل. */
export function buildReturn(rows: EntryVat[], m: Manual, priorBalance: number): VatReturn {
  let sBase = 0, sAdj = 0, sVat = 0, pBase = 0, pAdj = 0, pVat = 0, noVat = 0, exVat = 0, exN = 0, flagged = 0, oos = 0, oosN = 0; const wrong: string[] = [];
  for (const r of rows) {
    sBase += r.salesBase; sAdj += r.salesAdj; sVat += r.outVat; pBase += r.purchBase; pAdj += r.purchAdj; pVat += r.inVat; noVat += r.noVatSales;
    if (r.vatOnly) { exVat += r.vatOnlyAmount; exN++; }
    if (r.flags.includes("out_of_scope")) { oos += r.outOfScope ?? 0; oosN++; }
    if (r.flags.includes("rate")) flagged++;
    if (r.flags.includes("wrong_acct")) wrong.push(r.ref);
  }
  const b1 = row(sBase, sAdj, sVat);
  const b2 = row(m.b2Amount, 0, m.b2Vat), b3 = row(m.b3Amount), b4 = row(m.b4Amount), b5 = row(m.b5Amount);
  const b6 = sumRows(b1, b2, b3, b4, b5);
  const b7 = row(pBase, pAdj, pVat), b8 = row(m.b8Amount, 0, m.b8Vat), b9 = row(m.b9Amount, 0, m.b9Vat), b10 = row(m.b10Amount), b11 = row(m.b11Amount);
  const b12 = sumRows(b7, b8, b9, b10, b11);
  // ضريبة المبيعات المستحقة تشمل ضريبة المشتريات بالاحتساب العكسي (البند 9)؛ وتُخصم مدخلات المشتريات المحلية والجمارك والاحتساب العكسي
  const totalOutput = r2(b6.vat + b9.vat);
  const totalInput = r2(b7.vat + b8.vat + b9.vat);
  const netThisPeriod = r2(totalOutput - totalInput + m.corrections);
  const allocated = r2(m.b2Amount + m.b3Amount + m.b4Amount + m.b5Amount);
  return { b1, b2, b3, b4, b5, b6, b7, b8, b9, b10, b11, b12, totalOutput, totalInput, corrections: r2(m.corrections), netThisPeriod, priorBalance: r2(priorBalance), netDue: r2(netThisPeriod + priorBalance),
    noVatSales: r2(noVat), allocatedNoVat: allocated, unallocated: r2(noVat - allocated), excludedVat: r2(exVat), excludedCount: exN, outOfScope: r2(oos), outOfScopeCount: oosN, flagged, wrongAcctRefs: wrong };
}

/**
 * أزواج القيد الأصلي + قيد العكس المرحّلان داخل الفترة نفسها: إن صافر أحدهما الآخر في كل مكوّنات الإقرار يُستبعدان معًا
 * (لا هما توريد ولا مردودات). أي فرق ولو قرشًا، أو قرين خارج الفترة، يُبقيهما كما هما فيظهر أثرهما الحقيقي.
 */
export function splitCorrected(rows: EntryVat[], entries: VEntry[]): { kept: EntryVat[]; excluded: EntryVat[]; pairs: number } {
  const byId = new Map(entries.map((e) => [e.id, e])); const rowBy = new Map(rows.map((r) => [r.id, r]));
  const parts = (r?: EntryVat): number[] => (r ? [r.salesBase + r.salesAdj, r.outVat, r.purchBase + r.purchAdj, r.inVat, r.noVatSales, r.vatOnlyAmount, r.outOfScope ?? 0] : [0, 0, 0, 0, 0, 0, 0]);
  const drop = new Set<number>(); let pairs = 0;
  for (const e of entries) {
    if (e.reversed_by == null) continue;
    const rev = byId.get(e.reversed_by); if (!rev) continue;
    const a = rowBy.get(e.id), b = rowBy.get(rev.id); if (!a && !b) continue;
    const pa = parts(a), pb = parts(b);
    if (pa.every((v, i) => Math.abs(v + pb[i]) < 0.005)) { if (a) drop.add(a.id); if (b) drop.add(b.id); pairs++; }
  }
  return { kept: rows.filter((r) => !drop.has(r.id)), excluded: rows.filter((r) => drop.has(r.id)), pairs };
}

/** نطاقات سريعة للفترة: الشهر الحالي/الماضي والربع الحالي/الماضي. */
export function presetRange(key: "month" | "lastMonth" | "quarter" | "lastQuarter", today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number); const z = (n: number) => String(n).padStart(2, "0");
  const end = (yy: number, mm: number) => `${yy}-${z(mm)}-${z(new Date(Date.UTC(yy, mm, 0)).getUTCDate())}`;
  if (key === "month") return { from: `${y}-${z(m)}-01`, to: end(y, m) };
  if (key === "lastMonth") { const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1; return { from: `${py}-${z(pm)}-01`, to: end(py, pm) }; }
  const q = Math.floor((m - 1) / 3); const qs = key === "quarter" ? q : q - 1;
  const yy = qs < 0 ? y - 1 : y; const qq = (qs + 4) % 4; const sm = qq * 3 + 1;
  return { from: `${yy}-${z(sm)}-01`, to: end(yy, sm + 2) };
}
