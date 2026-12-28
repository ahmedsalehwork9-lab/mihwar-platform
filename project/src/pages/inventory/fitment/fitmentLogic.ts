// =============================================================
// fitmentLogic.ts — توافق الأصناف مع المركبات (ماركة + طراز + مدى سنوات الصنع). دوال نقية.
// البحث عربي/إنجليزي: تطبيع الهمزات والتاء المربوطة والياء والتشكيل والأرقام الهندية، فيتطابق «ديماكس» مع «ديماكس» بأي كتابة.
// صف بلا سنوات = يناسب كل السنوات. المفتاح: كود الصنف (دون اعتبار حالة الأحرف).
// =============================================================
export type FitRow = { code: string; make: string; model: string; yearFrom: number | null; yearTo: number | null; notes: string };
export type Vehicle = { make?: string; model?: string; year?: number | null };

const HINDI = "٠١٢٣٤٥٦٧٨٩"; const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";
/** تطبيع للمقارنة والبحث (لا يُعرض للمستخدم). */
export function normAr(s: string): string {
  let o = (s || "").toLowerCase();
  o = o.replace(/[\u064B-\u065F\u0670\u0640]/g, "");
  o = o.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  o = o.replace(/[٠-٩]/g, (c) => String(HINDI.indexOf(c))).replace(/[۰-۹]/g, (c) => String(PERSIAN.indexOf(c)));
  o = o.replace(/[\-_/.,()]+/g, " ").replace(/\s+/g, " ").trim();
  return o;
}
const codeKey = (c: string): string => c.trim().toLowerCase();

export const YEAR_MIN = 1950; export const YEAR_MAX = 2100;
export type YearsParse = { ok: true; from: number | null; to: number | null } | { ok: false };
/** «2012-2019» أو «2012 – 2019» أو «2015» أو فارغ (كل السنوات). */
export function parseYears(raw: string): YearsParse {
  const s = normAr(String(raw ?? "")).replace(/[–—−]/g, " ").replace(/\s+/g, " ").trim();
  if (!s || s === "all" || s === "كل السنوات") return { ok: true, from: null, to: null };
  const m = /^(\d{4})(?:\s*(?:الي|الى|to|الى)?\s*(\d{4}))?$/.exec(s.replace(/\s*-\s*/g, " "));
  if (!m) return { ok: false };
  const a = Number(m[1]); const b = m[2] ? Number(m[2]) : a;
  if (a < YEAR_MIN || b > YEAR_MAX || b < a) return { ok: false };
  return { ok: true, from: a, to: b };
}
export const yearsLabel = (r: { yearFrom: number | null; yearTo: number | null }, l: "ar" | "en"): string =>
  r.yearFrom == null || r.yearTo == null ? (l === "en" ? "All years" : "كل السنوات") : r.yearFrom === r.yearTo ? String(r.yearFrom) : `${r.yearFrom}–${r.yearTo}`;

export type RowErr = "MAKE" | "MODEL" | "YEARS" | "LEN";
export function validateRow(r: { make: string; model: string; yearFrom: number | null; yearTo: number | null; notes?: string }): RowErr | null {
  if (!r.make.trim()) return "MAKE"; if (!r.model.trim()) return "MODEL";
  if (r.make.trim().length > 60 || r.model.trim().length > 60 || (r.notes ?? "").length > 200) return "LEN";
  const a = r.yearFrom; const b = r.yearTo;
  if ((a == null) !== (b == null)) return "YEARS";
  if (a != null && b != null && (!Number.isInteger(a) || !Number.isInteger(b) || a < YEAR_MIN || b > YEAR_MAX || b < a)) return "YEARS";
  return null;
}
export const ROW_ERR_TXT: Record<RowErr, { en: string; ar: string }> = {
  MAKE: { en: "Make is required", ar: "الماركة مطلوبة" }, MODEL: { en: "Model is required", ar: "الطراز مطلوب" },
  YEARS: { en: "Years must be both set (from ≤ to, 1950–2100) or both empty", ar: "السنوات: حددهما معًا (من ≤ إلى، 1950–2100) أو اتركهما فارغتين" }, LEN: { en: "Text is too long", ar: "النص أطول من المسموح" },
};

// ── المطابقة ────────────────────────────────────────────────
export function rowFits(r: FitRow, v: Vehicle): boolean {
  if (v.make && normAr(r.make) !== normAr(v.make)) return false;
  if (v.model && normAr(r.model) !== normAr(v.model)) return false;
  if (v.year != null && r.yearFrom != null && r.yearTo != null && (v.year < r.yearFrom || v.year > r.yearTo)) return false;
  return true;
}
/** أكواد الأصناف المناسبة لمركبة (مفاتيح بأحرف صغيرة). */
export function codesForVehicle(rows: FitRow[], v: Vehicle): Set<string> {
  const out = new Set<string>(); for (const r of rows) if (rowFits(r, v)) out.add(codeKey(r.code)); return out;
}
/** بحث حر: كل كلمات الاستعلام (مطبَّعة) داخل «ماركة طراز سنوات». لا كلمات = لا مطابقة. */
export function matchQuery(r: FitRow, query: string): boolean {
  const toks = normAr(query).split(" ").filter(Boolean); if (!toks.length) return false;
  const years = r.yearFrom != null && r.yearTo != null ? Array.from({ length: Math.min(r.yearTo - r.yearFrom + 1, 60) }, (_, i) => String((r.yearFrom as number) + i)).join(" ") : "";
  const hay = `${normAr(r.make)} ${normAr(r.model)} ${years}`;
  return toks.every((t) => hay.includes(t));
}
export function codesForQuery(rows: FitRow[], query: string): Set<string> { const o = new Set<string>(); for (const r of rows) if (matchQuery(r, query)) o.add(codeKey(r.code)); return o; }

const uniqSorted = (a: string[]): string[] => { const m = new Map<string, string>(); for (const x of a) { const k = normAr(x); if (k && !m.has(k)) m.set(k, x.trim()); } return [...m.values()].sort((x, y) => x.localeCompare(y)); };
export const makesOf = (rows: FitRow[]): string[] => uniqSorted(rows.map((r) => r.make));
export const modelsOf = (rows: FitRow[], make: string): string[] => uniqSorted(rows.filter((r) => !make || normAr(r.make) === normAr(make)).map((r) => r.model));
export function yearsOf(rows: FitRow[], make: string, model: string): number[] {
  const s = new Set<number>(); for (const r of rows) { if (make && normAr(r.make) !== normAr(make)) continue; if (model && normAr(r.model) !== normAr(model)) continue; if (r.yearFrom != null && r.yearTo != null) for (let y = r.yearFrom; y <= r.yearTo; y++) s.add(y); }
  return [...s].sort((a, b) => b - a);
}
export const fitCount = (rows: FitRow[]): Map<string, number> => { const m = new Map<string, number>(); for (const r of rows) m.set(codeKey(r.code), (m.get(codeKey(r.code)) ?? 0) + 1); return m; };
export const forCode = (rows: FitRow[], code: string): FitRow[] => rows.filter((r) => codeKey(r.code) === codeKey(code));

// ── الاستيراد من Excel ───────────────────────────────────────
export const TEMPLATE_HEADERS = ["product_code", "make", "model", "years", "notes"] as const;
const H: Record<string, "code" | "make" | "model" | "years" | "from" | "to" | "notes"> = {
  "product code": "code", code: "code", "item code": "code", "كود الصنف": "code", الكود: "code", كود: "code",
  make: "make", brand: "make", الماركه: "make", الشركه: "make", ماركه: "make",
  model: "model", الطراز: "model", الموديل: "model", طراز: "model",
  years: "years", year: "years", السنوات: "years", السنه: "years", سنوات: "years", "سنوات الصنع": "years",
  "year from": "from", year_from: "from", من: "from", "من سنه": "from", "year to": "to", year_to: "to", الي: "to", "الي سنه": "to",
  notes: "notes", note: "notes", ملاحظات: "notes", ملاحظه: "notes",
};
export type ImportParse = { rows: FitRow[]; errors: { line: number; reason: "NO_HEADER" | "CODE" | "MAKE" | "MODEL" | "YEARS" | "DUP" }[]; total: number };
/** table: الصف الأول رؤوس (عربي أو إنجليزي). يقبل عمود «years» («2012-2019») أو عمودي year_from/year_to. */
export function parseImport(table: string[][]): ImportParse {
  const out: ImportParse = { rows: [], errors: [], total: 0 }; if (!table.length) return { ...out, errors: [{ line: 1, reason: "NO_HEADER" }] };
  const idx: Partial<Record<"code" | "make" | "model" | "years" | "from" | "to" | "notes", number>> = {};
  table[0].forEach((h, i) => { const k = H[normAr(String(h ?? "")).replace(/_/g, " ")] ?? H[normAr(String(h ?? ""))] ?? H[String(h ?? "").trim().toLowerCase()]; if (k && idx[k] == null) idx[k] = i; });
  if (idx.code == null || idx.make == null || idx.model == null) return { ...out, errors: [{ line: 1, reason: "NO_HEADER" }] };
  const seen = new Set<string>();
  for (let i = 1; i < table.length; i++) {
    const r = table[i]; if (!r || r.every((c) => String(c ?? "").trim() === "")) continue; out.total++;
    const cell = (k: keyof typeof idx): string => String(idx[k] != null ? r[idx[k] as number] ?? "" : "").trim();
    const code = cell("code"); const make = cell("make"); const model = cell("model");
    if (!code) { out.errors.push({ line: i + 1, reason: "CODE" }); continue; } if (!make) { out.errors.push({ line: i + 1, reason: "MAKE" }); continue; } if (!model) { out.errors.push({ line: i + 1, reason: "MODEL" }); continue; }
    let from: number | null = null; let to: number | null = null;
    if (idx.years != null) { const y = parseYears(cell("years")); if (!y.ok) { out.errors.push({ line: i + 1, reason: "YEARS" }); continue; } from = y.from; to = y.to; }
    else if (idx.from != null || idx.to != null) {
      const a = cell("from"); const b = cell("to");
      if (a || b) { const y = parseYears(a && b ? `${a}-${b}` : a || b); if (!y.ok || (!!a !== !!b && false)) { out.errors.push({ line: i + 1, reason: "YEARS" }); continue; } from = y.ok ? y.from : null; to = y.ok ? y.to : null; }
    }
    const row: FitRow = { code, make, model, yearFrom: from, yearTo: to, notes: cell("notes").slice(0, 200) };
    if (validateRow(row)) { out.errors.push({ line: i + 1, reason: "YEARS" }); continue; }
    const key = `${codeKey(code)}|${normAr(make)}|${normAr(model)}|${from ?? 0}|${to ?? 0}`;
    if (seen.has(key)) { out.errors.push({ line: i + 1, reason: "DUP" }); continue; } seen.add(key);
    out.rows.push(row);
  }
  return out;
}
export const IMPORT_ERR_TXT: Record<string, { en: string; ar: string }> = {
  NO_HEADER: { en: "Header row must include product_code, make and model", ar: "صف الرؤوس يجب أن يحوي product_code وmake وmodel" }, CODE: { en: "Missing item code", ar: "كود الصنف ناقص" },
  MAKE: { en: "Missing make", ar: "الماركة ناقصة" }, MODEL: { en: "Missing model", ar: "الطراز ناقص" }, YEARS: { en: "Invalid years", ar: "سنوات غير صالحة" }, DUP: { en: "Duplicate row in the file", ar: "صف مكرر في الملف" },
};
export const chunk = <T,>(a: T[], n: number): T[][] => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
