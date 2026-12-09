// =============================================================
// src/pages/accounting/bankRecon/bankReconLogic.ts
// التسوية البنكية: تحليل كشف الحساب (CSV/Excel كمصفوفة)، مطابقة آلية 1:1 بالمبلغ والتاريخ، وملخص. دوال نقية.
// الإشارة: موجب = إيداع (مدين للخزينة)، سالب = سحب (دائن للخزينة) — نفس إشارة (مدين − دائن) في الدفتر.
// =============================================================
export type StmtLine = { date: string; description: string; reference: string; amount: number };
export type ParseResult = { lines: StmtLine[]; skipped: number; error: string | null; cols: { date: number; desc: number; ref: number; debit: number; credit: number; amount: number }; /** الرصيدان الافتتاحي/الختامي إن أمكن استنتاجهما من عمود الرصيد */ suggest?: { opening: number; closing: number } };

const AR_DIG = "٠١٢٣٤٥٦٧٨٩";
export const normDigits = (s: string): string => s.replace(/[٠-٩]/g, (d) => String(AR_DIG.indexOf(d))).replace(/[٫]/g, ".").replace(/[٬،]/g, ",");

/** رقم من نص (يقبل الفواصل والأقواس السالبة والأرقام العربية). */
export function parseAmount(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v == null) return null;
  let s = normDigits(String(v)).trim(); if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/(CR|DR)\s*$/i.test(s)) { neg = neg || /DR\s*$/i.test(s); s = s.replace(/(CR|DR)\s*$/i, ""); }
  s = s.replace(/[^0-9.,\-+]/g, "").replace(/,/g, "");
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  const x = Number(s); if (!Number.isFinite(x) || s === "") return null;
  return Math.round((neg ? -x : x) * 100) / 100;
}

/** تاريخ → YYYY-MM-DD (يقبل yyyy-mm-dd و dd/mm/yyyy و dd-mm-yyyy ورقم Excel التسلسلي وكائن Date). */
export function parseDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    // قارئ Excel قد يعيد منتصف الليل محليًا أو بالتوقيت العالمي (وقد ينحرف بدقائق): نقرّب لأقرب منتصف ليل ونقرأ المكوّنات الصحيحة
    const a = new Date(v.getTime() + 10 * 60000);
    if (a.getHours() === 0 && a.getMinutes() < 20) return ok(a.getFullYear(), a.getMonth() + 1, a.getDate());
    return ok(a.getUTCFullYear(), a.getUTCMonth() + 1, a.getUTCDate());
  }
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = normDigits(String(v ?? "")).trim(); if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return ok(+m[3], +m[2], +m[1]);
  return null;
}
function ok(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d)); if (dt.getUTCMonth() !== mo - 1) return null;
  return dt.toISOString().slice(0, 10);
}

const H = {
  date: /(تاريخ|date)/i, desc: /(بيان|وصف|تفاصيل|description|details|narration|particulars)/i, ref: /(مرجع|رقم العملية|reference|ref\b|cheque|check|شيك)/i,
  debit: /(مدين|سحب|debit|withdraw)/i, credit: /(دائن|ايداع|إيداع|credit|deposit)/i, amount: /(مبلغ|amount|value)/i, balance: /(^|\s)(الرصيد|رصيد|balance)/i,
};
/** تحليل مصفوفة (الصف الأول أو أحد الصفوف الأولى = العناوين). flip=true يعكس الإشارة. */
export function parseStatementRows(rows: unknown[][], flip = false): ParseResult {
  const empty = { date: -1, desc: -1, ref: -1, debit: -1, credit: -1, amount: -1 };
  let hi = -1; let cols = { ...empty };
  for (let i = 0; i < Math.min(rows.length, 80); i++) {
    const r = (rows[i] || []).map((c) => String(c ?? ""));
    const c = { ...empty };
    r.forEach((t, j) => {
      if (t.length > 40) return;   // خلايا الترويسة قصيرة؛ النصوص الطويلة ليست عناوين أعمدة
      if (c.date < 0 && H.date.test(t)) c.date = j; else if (c.desc < 0 && H.desc.test(t)) c.desc = j; else if (c.ref < 0 && H.ref.test(t)) c.ref = j;
      else if (c.debit < 0 && H.debit.test(t)) c.debit = j; else if (c.credit < 0 && H.credit.test(t)) c.credit = j; else if (c.amount < 0 && H.amount.test(t)) c.amount = j;
    });
    if (c.date >= 0 && (c.amount >= 0 || c.debit >= 0 || c.credit >= 0)) { hi = i; cols = c; break; }
  }
  if (hi < 0) return { lines: [], skipped: 0, error: "NO_HEADER", cols };
  const descCols = (rows[hi] || []).map((c, j) => (H.desc.test(String(c ?? "")) && !H.ref.test(String(c ?? "")) && String(c ?? "").length <= 40 ? j : -1)).filter((j) => j >= 0);
  const balCol = (rows[hi] || []).findIndex((c) => H.balance.test(String(c ?? "")) && String(c ?? "").length <= 40);
  const lines: StmtLine[] = []; const bals: (number | null)[] = []; let skipped = 0;
  for (const r of rows.slice(hi + 1)) {
    if (!r || r.every((c) => c == null || String(c).trim() === "")) continue;
    const date = parseDate(r[cols.date]);
    let amt: number | null = null;
    if (cols.amount >= 0) amt = parseAmount(r[cols.amount]);
    else {
      const d = cols.debit >= 0 ? parseAmount(r[cols.debit]) : null; const c = cols.credit >= 0 ? parseAmount(r[cols.credit]) : null;
      // بعض البنوك تكتب المدين سالبًا (−4,000.00): نأخذ القيمة المطلقة لكل عمود حتى لا ينقلب السحب إيداعًا
      if (d || c) amt = Math.round((Math.abs(c ?? 0) - Math.abs(d ?? 0)) * 100) / 100; // دائن البنك = إيداع (+)، مدين البنك = سحب (−)
    }
    if (!date || amt == null || amt === 0) { skipped++; continue; }
    const dsc = (descCols.length ? descCols : cols.desc >= 0 ? [cols.desc] : []).map((j) => String(r[j] ?? "").trim()).filter(Boolean).join(" — ");
    bals.push(balCol >= 0 ? parseAmount(r[balCol]) : null);
    lines.push({ date, description: dsc, reference: cols.ref >= 0 ? String(r[cols.ref] ?? "").trim() : "", amount: flip ? -amt : amt });
  }
  return { lines, skipped, error: lines.length ? null : "NO_LINES", cols, suggest: suggestBalances(lines, bals) };
}

/** يستنتج الرصيد الافتتاحي والختامي من عمود الرصيد (الكشف تنازلي أو تصاعدي) بشرط اتساق الأرصدة مع الحركات. */
export function suggestBalances(lines: StmtLine[], bals: (number | null)[]): { opening: number; closing: number } | undefined {
  const n = lines.length; if (n < 1 || bals.length !== n || bals.some((b) => b == null)) return undefined;
  const b = bals as number[]; const r = (x: number): number => Math.round(x * 100) / 100;
  let desc = 0, asc = 0;
  for (let i = 0; i + 1 < n; i++) { if (Math.abs(r(b[i] - lines[i].amount) - b[i + 1]) < 0.005) desc++; if (Math.abs(r(b[i] + lines[i + 1].amount) - b[i + 1]) < 0.005) asc++; }
  const pairs = n - 1;
  if (pairs > 0 && Math.max(desc, asc) < pairs) return undefined;   // أرصدة غير متسقة: لا نخمّن
  if (n === 1) return { opening: r(b[0] - lines[0].amount), closing: b[0] };
  return desc >= asc ? { opening: r(b[n - 1] - lines[n - 1].amount), closing: b[0] } : { opening: r(b[0] - lines[0].amount), closing: b[n - 1] };
}

export type BankLine = { id: number; date: string; amount: number; description: string; reference: string; matchedLineId: number | null; /** مجموعة مطابقة مجمّعة (إن وُجدت) */ groupId?: string | null };
export type GlLine = { id: number; date: string; amount: number; description: string; entryLabel: string };
export type Pair = { bankId: number; glId: number; dayDiff: number };

const dayMs = 86400000;
export const dayDiff = (a: string, b: string): number => Math.abs(Math.round((new Date(`${a}T00:00:00Z`).getTime() - new Date(`${b}T00:00:00Z`).getTime()) / dayMs));

/** مطابقة آلية 1:1: نفس المبلغ والإشارة وضمن tolDays؛ الأقرب تاريخًا أولًا. لا تلمس المطابَق سابقًا. */
export function autoMatch(bank: BankLine[], gl: GlLine[], matchedGl: Set<number>, tolDays = 3): Pair[] {
  const cands: Pair[] = [];
  for (const b of bank) {
    if (b.matchedLineId != null) continue;
    for (const g of gl) { if (matchedGl.has(g.id) || g.amount !== b.amount) continue; const d = dayDiff(b.date, g.date); if (d <= tolDays) cands.push({ bankId: b.id, glId: g.id, dayDiff: d }); }
  }
  cands.sort((x, y) => x.dayDiff - y.dayDiff || x.bankId - y.bankId || x.glId - y.glId);
  const usedB = new Set<number>(); const usedG = new Set<number>(); const out: Pair[] = [];
  for (const c of cands) { if (usedB.has(c.bankId) || usedG.has(c.glId)) continue; usedB.add(c.bankId); usedG.add(c.glId); out.push(c); }
  return out;
}

/** مرشحون يدويون لسطر بنكي: نفس المبلغ بغضّ النظر عن التاريخ، الأقرب أولًا. */
export function candidatesFor(b: BankLine, gl: GlLine[], matchedGl: Set<number>): GlLine[] {
  return gl.filter((g) => !matchedGl.has(g.id) && g.amount === b.amount).sort((x, y) => dayDiff(b.date, x.date) - dayDiff(b.date, y.date) || x.id - y.id);
}

export type Summary = { matched: number; unmatchedBank: number; unmatchedGl: number; unmatchedBankTotal: number; unmatchedGlTotal: number; statementSum: number; statementConsistent: boolean; diff: number };
const r2 = (x: number): number => Math.round(x * 100) / 100;
/** ملخص: يطابق الكشف داخليًا (افتتاحي + حركات = ختامي) ويبيّن البنود المعلّقة، والفرق بين رصيد البنك ورصيد الدفتر. */
export function summarize(bank: BankLine[], glInWindow: GlLine[], matchedGl: Set<number>, opening: number, closing: number, bookBalance: number): Summary {
  const ub = bank.filter((b) => b.matchedLineId == null); const ug = glInWindow.filter((g) => !matchedGl.has(g.id));
  const sum = r2(bank.reduce((a, b) => a + b.amount, 0));
  return { matched: bank.length - ub.length, unmatchedBank: ub.length, unmatchedGl: ug.length, unmatchedBankTotal: r2(ub.reduce((a, b) => a + b.amount, 0)), unmatchedGlTotal: r2(ug.reduce((a, g) => a + g.amount, 0)),
    statementSum: sum, statementConsistent: Math.abs(r2(opening + sum) - r2(closing)) < 0.005, diff: r2(closing - bookBalance) };
}

// ───────────── تطوير المطابقة: ترتيب المرشحين، تجميع نقاط البيع، مطابقة مجمّعة، الرسوم ─────────────
const tokens = (x: string): string[] => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length >= 4);

/** درجة ثقة 0–100 لمرشح مطابقة (المبلغ متساوٍ مسبقًا): قرب التاريخ + تشابه المرجع/النص. */
export function scoreCandidate(b: BankLine, g: GlLine): number {
  let sc = Math.max(0, 70 - dayDiff(b.date, g.date) * 10);
  const hay = `${g.description} ${g.entryLabel}`.toLowerCase();
  if (b.reference && b.reference.length >= 4 && hay.includes(b.reference.toLowerCase())) sc += 20;
  const bt = new Set(tokens(b.description)); if (tokens(g.description).some((w) => bt.has(w))) sc += 10;
  return Math.min(100, sc);
}
/** مرشحو سطر بنكي بنفس المبلغ مرتبين بالثقة (ثم الأقرب تاريخًا). */
export function rankedCandidates(b: BankLine, gl: GlLine[], matchedGl: Set<number>): (GlLine & { score: number; days: number })[] {
  return gl.filter((g) => !matchedGl.has(g.id) && g.amount === b.amount).map((g) => ({ ...g, score: scoreCandidate(b, g), days: dayDiff(b.date, g.date) }))
    .sort((x, y) => y.score - x.score || x.days - y.days || x.id - y.id);
}
/** أسطر دفتر مفتوحة مبلغها قريب من مبلغ السطر (للتلميح فقط، لا تُطابَق آليًا لأن الفرق غير صفري). */
export function nearAmount(b: BankLine, gl: GlLine[], matchedGl: Set<number>, maxDiff: number): (GlLine & { diff: number })[] {
  return gl.filter((g) => !matchedGl.has(g.id) && g.amount !== b.amount && Math.sign(g.amount) === Math.sign(b.amount) && Math.abs(g.amount - b.amount) <= maxDiff)
    .map((g) => ({ ...g, diff: r2(g.amount - b.amount) })).sort((x, y) => Math.abs(x.diff) - Math.abs(y.diff) || dayDiff(b.date, x.date) - dayDiff(b.date, y.date)).slice(0, 5);
}

/** رقم التسوية (RECON NO) في بيان نقاط البيع؛ يربط الإيداع بضريبته وعمولته. */
export const reconKey = (desc: string): string | null => { const m = /RECON\s*NO\s*[:：]?\s*(\d+)/i.exec(desc || ""); return m ? m[1] : null; };
export type BankGroup = { key: string; lines: BankLine[]; total: number; from: string; to: string };
/** تجميع الأسطر غير المطابقة بنفس رقم التسوية (مجموعات من سطرين فأكثر). */
export function groupByRecon(bank: BankLine[]): BankGroup[] {
  const map = new Map<string, BankLine[]>();
  for (const b of bank) { if (b.matchedLineId != null) continue; const k = reconKey(b.description); if (!k) continue; const a = map.get(k) ?? []; a.push(b); map.set(k, a); }
  return [...map.entries()].filter(([, ls]) => ls.length >= 2).map(([key, lines]) => { const dates = lines.map((l) => l.date).sort(); return { key, lines, total: r2(lines.reduce((a, l) => a + l.amount, 0)), from: dates[0], to: dates[dates.length - 1] }; })
    .sort((a, b) => a.from.localeCompare(b.from) || a.key.localeCompare(b.key));
}
export type GroupSuggestion = { group: BankGroup; glIds: number[]; days: number };
/** لكل مجموعة: سطر دفتر (أو سطرا دفتر) غير مطابَق مجموعه = مجموع المجموعة وضمن مهلة الأيام. كل سطر دفتر يُقترح مرة واحدة. */
export function suggestGroupMatches(groups: BankGroup[], gl: GlLine[], matchedGl: Set<number>, tolDays = 3): GroupSuggestion[] {
  const used = new Set<number>(); const out: GroupSuggestion[] = [];
  for (const grp of groups) {
    const near = gl.filter((g) => !matchedGl.has(g.id) && !used.has(g.id) && dayDiff(grp.to, g.date) <= tolDays);
    let best: GroupSuggestion | null = null;
    for (const g of near) if (g.amount === grp.total) { const d = dayDiff(grp.to, g.date); if (!best || d < best.days) best = { group: grp, glIds: [g.id], days: d }; }
    if (!best) for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) if (r2(near[i].amount + near[j].amount) === grp.total) {
      const d = Math.max(dayDiff(grp.to, near[i].date), dayDiff(grp.to, near[j].date)); if (!best || d < best.days) best = { group: grp, glIds: [near[i].id, near[j].id], days: d };
    }
    if (best) { best.glIds.forEach((id) => used.add(id)); out.push(best); }
  }
  return out;
}
/** هل مجموع الأسطر المحدّدة من الجهتين متساوٍ (شرط المطابقة المجمّعة)؟ */
export const groupBalanced = (bankAmts: number[], glAmts: number[]): boolean => bankAmts.length > 0 && glAmts.length > 0 && r2(bankAmts.reduce((a, x) => a + x, 0)) === r2(glAmts.reduce((a, x) => a + x, 0));

/** أسطر الرسوم والعمولات والضرائب البنكية غير المطابقة (سحوبات صغيرة بنوعها المعروف). نص النوع = ما قبل « — » في البيان. */
/** عمليات شراء/سحب بالبطاقة ليست رسومًا حتى لو ذُكرت فيها « نقاط بيع »: تُقيَّد كمشتريات/مصروفات بحسابها الحقيقي. */
const NOT_FEE_RE = /(شراء|مشتريات|سحب نقدي|صراف|purchase|\batm\b|withdrawal)/i;
const FEE_RE = /(ضريبة|رسوم|عمولة|مصروفات بنكية|\bfees?\b|\bvat\b|commission)/i;
export function feeCandidates(bank: BankLine[]): BankLine[] {
  return bank.filter((b) => { if (b.matchedLineId != null || b.amount >= 0 || b.amount < -1000) return false; const kind = (b.description || "").split(" — ")[0]; if (NOT_FEE_RE.test(kind)) return false; return FEE_RE.test(kind) || /نقاط بيع/.test(kind); });
}

export type ExistingLine = { id: number; date: string; amount: number; label: string; draft: boolean };
/**
 * منع تكرار قيد الرسوم: سطر الرسوم البنكي له مقابل موجود فعلًا في الدفتر (قيد مسودة أو مُرحَّل) بنفس التاريخ والمبلغ
 * (سحب = مدين − دائن سالب) فلا يُنشأ له قيد جديد. كل سطر موجود يُستهلك مرة واحدة فقط (مبالغ صغيرة تتكرر).
 */
export function splitFeeDuplicates(fees: BankLine[], existing: ExistingLine[]): { fresh: BankLine[]; dups: { line: BankLine; with: ExistingLine }[] } {
  const pool = [...existing].sort((a, b) => Number(a.draft) - Number(b.draft) || a.id - b.id); const used = new Set<number>();
  const fresh: BankLine[] = []; const dups: { line: BankLine; with: ExistingLine }[] = [];
  for (const f of [...fees].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    const hit = pool.find((e) => !used.has(e.id) && e.date === f.date && e.amount === f.amount);
    if (hit) { used.add(hit.id); dups.push({ line: f, with: hit }); } else fresh.push(f);
  }
  return { fresh, dups };
}
