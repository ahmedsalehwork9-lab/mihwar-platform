// =============================================================
// tableParse.ts — قراءة جدول بنود الفاتورة من نص PDF/OCR له إحداثيات (دوال نقية).
// لا يعتمد على ترتيب الأعمدة (يعمل مع المستندات العربية RTL والإنجليزية): يبحث في كل صف عن ثلاثية أرقام
// كمية × سعر = الخاضع للضريبة (مع خصم اختياري) ويؤكدها بالضريبة والإجمالي. كل بند يحمل درجة تحقق ومربّعه في المستند.
// النتيجة مقترحة وتُراجع دائمًا.
// =============================================================
import { asciiDigits } from "./freeParse";

/** خلية نص بإحداثيات مُطبَّعة 0..1 (y لأسفل) في صفحتها. */
export type Cell = { t: string; x0: number; y0: number; x1: number; y1: number; page: number };
export type Box = { page: number; x0: number; y0: number; x1: number; y1: number };
export type ReadItem = {
  description: string; /** كود الصنف المطبوع في السطر (قراءة الذكاء الاصطناعي) */ code?: string; qty: number; unitPrice: number; discount: number; taxable: number;
  vatRatePct: number | null; vat: number | null; total: number | null;
  /** all: الكمية×السعر والضريبة والإجمالي متسقة؛ partial: الكمية×السعر فقط */
  check: "all" | "partial"; box: Box | null;
};
export type TableResult = { items: ReadItem[]; headerBottom: Box | null; lastRowBottom: Box | null };

const CUR = /^(sar|sr|ر\.?س\.?|ريال|﷼|\$|usd|aed|د\.?إ)$/i;
const r2 = (n: number): number => Math.round(n * 100) / 100;
const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;

/** رقم من نص (أرقام هندية/فواصل آلاف)؛ null إن لم يكن رقمًا بحتًا. */
export function numOf(s: string): number | null {
  const x = asciiDigits(s).replace(/,/g, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(x)) return null;
  const n = Number(x); return Number.isFinite(n) ? n : null;
}

type Num = { v: number; cell: Cell; pct: boolean };
/** أرقام الخلية إن كانت رقمية بحتة (مع رمز عملة و%) وإلا null. */
function numbersOfCell(c: Cell): Num[] | null {
  const raw = asciiDigits(c.t).replace(/%/g, " % ");
  const toks = raw.split(/\s+/).filter(Boolean);
  if (!toks.length) return null;
  const out: Num[] = []; let pct = raw.includes("%");
  for (const k of toks) {
    if (k === "%" || CUR.test(k)) continue;
    const n = numOf(k); if (n == null) return null;
    out.push({ v: n, cell: c, pct });
  }
  return out.length ? out : null;
}

const median = (a: number[]): number => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]!; };
const mid = (c: Cell): number => (c.y0 + c.y1) / 2;
const cx = (c: Cell): number => (c.x0 + c.x1) / 2;

type Rec = { page: number; y: number; nums: Num[]; cells: Cell[] };

const RX_QTY = /(quantity|qty|الكمي|كمي)/i;
/** مفردات رؤوس الجدول والإجماليات: لا تدخل وصف البند */
const RX_HEAD = /(description|quantity|qty|unit\s*price|price|discount|taxable|tax\s*(rate|amount)|incl|vat|total|amount|الوصف|المنتج|الكمي|سعر|الخصم|خصوم|الضريب|نسبة|الاجمال|الإجمال|المجموع|شامل|الخاضع|المبلغ)/i;
/** خلية رموز فقط (SR / % / فواصل) بلا كلمة: تُهمل في الوصف */
const isSymbolOnly = (t: string): boolean => asciiDigits(t).split(/\s+/).filter(Boolean).every((k) => k === "%" || CUR.test(k) || /^[\W_]+$/.test(k));
const RX_PRICE = /(unit\s*price|price|سعر)/i;

type Triple = { q: Num; p: Num; c: Num; disc: number; rate: number | null; tax: number | null; total: number | null; score: number };

/** أفضل تفسير حسابي لأرقام الصف: كمية × سعر (− خصم) = خاضع، ثم الضريبة والإجمالي إن وُجدا. */
function bestTriple(nums: Num[], colQty: number | null, colPrice: number | null): Triple | null {
  const pctNums = nums.filter((n) => n.pct); const plain = nums.filter((n) => !n.pct);
  let best: Triple | null = null;
  const consider = (q: Num, p: Num, c: Num): void => {
    for (const d of [0, ...plain.filter((x) => x !== q && x !== p && x !== c && x.v > 0).map((x) => x.v)]) {
      if (!near(q.v * p.v - d, c.v, Math.max(0.02, Math.abs(c.v) * 0.002))) continue;
      const rest = plain.filter((x) => x !== q && x !== p && x !== c);
      let score = d === 0 ? 1 : 0.9; let rate: number | null = null; let tax: number | null = null; let total: number | null = null;
      const rates = pctNums.map((x) => x.v);
      const tryRate = (r: number): boolean => {
        const t = r2(c.v * r / 100); const taxN = rest.find((x) => near(x.v, t, 0.03)); const totN = rest.find((x) => near(x.v, r2(c.v + t), 0.03));
        if (taxN || totN) { rate = r; tax = taxN ? taxN.v : t; total = totN ? totN.v : null; score += (taxN ? 1 : 0) + (totN ? 1 : 0); return true; }
        return false;
      };
      let ok = false; for (const r of rates) if (tryRate(r)) { ok = true; break; }
      if (!ok) for (const r of [15, 5, 0]) if (r > 0 && tryRate(r)) { ok = true; break; }
      if (!ok && rates.length) { rate = rates[0]!; tax = r2(c.v * rate / 100); }
      const cand: Triple = { q, p, c, disc: d, rate, tax, total, score };
      if (!best || cand.score > best.score || (cand.score === best.score && c.v > best.c.v)) best = cand;
    }
  };
  for (const c of plain) for (let i = 0; i < plain.length; i++) for (let j = i + 1; j < plain.length; j++) {
    const a = plain[i]!, b = plain[j]!; if (a === c || b === c || a.v <= 0 || b.v <= 0) continue;
    // الكمية والسعر: من أعمدة العنوان إن وُجدت، وإلا الكمية = العدد الصحيح (وإلا الأصغر)
    let q = a, p = b;
    if (colQty != null && colPrice != null) { if (Math.abs(cx(a.cell) - colQty) + Math.abs(cx(b.cell) - colPrice) > Math.abs(cx(b.cell) - colQty) + Math.abs(cx(a.cell) - colPrice)) { q = b; p = a; } }
    else { const ai = Number.isInteger(a.v), bi = Number.isInteger(b.v); if (bi && !ai) { q = b; p = a; } else if (ai === bi && b.v < a.v) { q = b; p = a; } }
    consider(q, p, c);
  }
  return best;
}

const union = (cells: Cell[]): Box => ({ page: cells[0]!.page, x0: Math.min(...cells.map((c) => c.x0)), y0: Math.min(...cells.map((c) => c.y0)), x1: Math.max(...cells.map((c) => c.x1)), y1: Math.max(...cells.map((c) => c.y1)) });

export function parseItems(cells: Cell[]): TableResult {
  const live = cells.filter((c) => c.t.trim() !== "");
  const h = median(live.map((c) => c.y1 - c.y0)) || 0.01; const tol = Math.max(0.003, h * 0.5);
  // أعمدة الكمية والسعر من صف العنوان (إن وُجد)
  let colQty: number | null = null, colPrice: number | null = null;
  const qh = live.filter((c) => RX_QTY.test(c.t) && numOf(c.t) == null), ph = live.filter((c) => RX_PRICE.test(c.t) && numOf(c.t) == null);

  // سجلات الصفوف الرقمية
  const numCells = live.map((c) => ({ c, n: numbersOfCell(c) })).filter((x): x is { c: Cell; n: Num[] } => x.n != null);
  const pages = [...new Set(numCells.map((x) => x.c.page))].sort((a, b) => a - b);
  const recs: Rec[] = [];
  for (const pg of pages) {
    const arr = numCells.filter((x) => x.c.page === pg).sort((a, b) => mid(a.c) - mid(b.c));
    let cur: Rec | null = null;
    for (const x of arr) {
      if (cur && Math.abs(mid(x.c) - cur.y) <= tol) { cur.nums.push(...x.n); cur.cells.push(x.c); cur.y = (cur.y * (cur.cells.length - 1) + mid(x.c)) / cur.cells.length; }
      else { cur = { page: pg, y: mid(x.c), nums: [...x.n], cells: [x.c] }; recs.push(cur); }
    }
  }
  const cand = recs.filter((r) => r.nums.length >= 3);
  // عنوان الأعمدة: أقرب خلية «كمية/سعر» فوق أول صف مرشّح
  const first = cand[0];
  if (first) {
    const above = (c: Cell): boolean => c.page < first.page || (c.page === first.page && mid(c) < first.y);
    const pick = (arr: Cell[]): Cell | null => { const a = arr.filter(above); return a.length ? a.reduce((m, c) => (mid(c) > mid(m) ? c : m)) : null; };
    const q = pick(qh), p = pick(ph); if (q && p && q !== p) { colQty = cx(q); colPrice = cx(p); }
  }
  const rows: { rec: Rec; tr: Triple }[] = [];
  for (const r of cand) { const tr = bestTriple(r.nums, colQty, colPrice); if (tr) rows.push({ rec: r, tr }); }
  if (!rows.length) return { items: [], headerBottom: null, lastRowBottom: null };

  // مجموعة المرشّحات الضعيفة (تطابق كمية×سعر فقط بلا ضريبة ولا إجمالي) تُهمل إن وُجدت صفوف مؤكدة: تجنّبًا لصفوف الإجماليات
  const strong = rows.filter((x) => x.tr.score >= 2); const use = strong.length ? strong : rows;

  // وصف كل بند: الخلايا النصية بين منتصف الفاصل السابق واللاحق (على الصفحة نفسها)
  const firstRec = use[0]!.rec;
  // أسفل رأس الجدول: أدنى خلية ذات مفردات رأس فوق أول بند (على صفحته وضمن ربع الصفحة)
  const headBottom = Math.max(0, ...live.filter((c) => c.page === firstRec.page && mid(c) < firstRec.y && firstRec.y - mid(c) < 0.25 && numbersOfCell(c) == null && RX_HEAD.test(c.t)).map((c) => c.y1));
  const textCells = live.filter((c) => numbersOfCell(c) == null && !isSymbolOnly(c.t) && !RX_QTY.test(c.t) && !RX_PRICE.test(c.t));
  const items: ReadItem[] = [];
  const gaps: number[] = []; for (let i = 1; i < use.length; i++) if (use[i]!.rec.page === use[i - 1]!.rec.page) gaps.push(use[i]!.rec.y - use[i - 1]!.rec.y);
  const gap = median(gaps) || h * 4;
  use.forEach((x, i) => {
    const prev = use[i - 1], next = use[i + 1];
    let top = prev && prev.rec.page === x.rec.page ? (prev.rec.y + x.rec.y) / 2 : x.rec.y - gap * 0.6;
    if (!prev && x.rec.page === firstRec.page) top = Math.max(top, headBottom);
    let bot = next && next.rec.page === x.rec.page ? (next.rec.y + x.rec.y) / 2 : x.rec.y + gap * 0.6;
    // آخر بند: يتوقف عند أول خلية إجماليات/رأس تحته
    if (!next) { const stop = live.filter((c) => c.page === x.rec.page && mid(c) > x.rec.y + h && RX_HEAD.test(c.t) && numbersOfCell(c) == null).map(mid); if (stop.length) bot = Math.min(bot, Math.min(...stop)); }
    const own = textCells.filter((c) => c.page === x.rec.page && mid(c) >= top && mid(c) < bot && !(RX_HEAD.test(c.t) && c.t.trim().split(/\s+/).length <= 3 && mid(c) < x.rec.y - h * 3));
    // أسطر الوصف: تجميع حسب y ثم ترتيب أفقي (يمينًا لليسار إن كان النص عربيًا)
    const lines: Cell[][] = []; for (const c of own.sort((a, b) => mid(a) - mid(b))) { const L = lines[lines.length - 1]; if (L && Math.abs(mid(L[0]!) - mid(c)) <= tol) L.push(c); else lines.push([c]); }
    const description = lines.map((L) => { const ar = L.some((c) => /[\u0600-\u06ff]/.test(c.t)); return L.sort((a, b) => (ar ? cx(b) - cx(a) : cx(a) - cx(b))).map((c) => c.t.trim()).join(" "); }).join(" ").replace(/\s+/g, " ").trim();
    const tr = x.tr; const sel = [...x.rec.cells, ...own];
    items.push({ description, qty: tr.q.v, unitPrice: tr.p.v, discount: tr.disc, taxable: tr.c.v, vatRatePct: tr.rate, vat: tr.tax, total: tr.total, check: tr.score >= 2 ? "all" : "partial", box: sel.length ? union(sel) : null });
  });
  const last = use[use.length - 1]!; const firstU = use[0]!;
  return { items, headerBottom: { page: firstU.rec.page, x0: 0, x1: 1, y0: firstU.rec.y, y1: firstU.rec.y }, lastRowBottom: { page: last.rec.page, x0: 0, x1: 1, y0: last.rec.y, y1: last.rec.y } };
}

/** مربّع أول خلية رقمها يساوي القيمة داخل نطاق الصفحات/الارتفاع المعطى (لتمييز الإجماليات في المستند). */
export function locateNumber(cells: Cell[], value: number, opts?: { belowPage?: number; belowY?: number }): Box | null {
  if (!(value > 0)) return null;
  const hits = cells.filter((c) => asciiDigits(c.t).split(/\s+/).some((k) => { const v = numOf(k); return v != null && near(v, value, 0.005); }))
    .filter((c) => opts?.belowPage == null || c.page > opts.belowPage || (c.page === opts.belowPage && mid(c) > (opts.belowY ?? 0)));
  hits.sort((a, b) => a.page - b.page || mid(a) - mid(b));
  return hits[0] ? { page: hits[0].page, x0: hits[0].x0, y0: hits[0].y0, x1: hits[0].x1, y1: hits[0].y1 } : null;
}
/** مربّع أول خلية تحتوي النص (بعد حذف المسافات). */
export function locateText(cells: Cell[], text: string): Box | null {
  const q = text.replace(/\s+/g, "").toLowerCase(); if (q.length < 3) return null;
  const c = cells.find((x) => x.t.replace(/\s+/g, "").toLowerCase().includes(q));
  return c ? { page: c.page, x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 } : null;
}
