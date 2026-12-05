// =============================================================
// src/pages/accounting/journal/journalImportLogic.ts
// استيراد القيود اليومية من Excel/CSV: تحليل الأعمدة، تجميع الأسطر في قيود، وفحص كامل قبل أي حفظ.
// دوال نقية، كل المبالغ بالهللات. القيود الصالحة تُحفظ «مسودات» فقط (لا ترحيل تلقائي).
// =============================================================
import { hasValidScale, normalizeDigits, toCents } from "./money";
import { inferAccount, type InfAccount } from "./accountInference";
import { normalizeText } from "../../lib/smartSearch";

export type ImpInferred = { text: string; score: number; chosen?: boolean };
export type ImpLine = { line: number; accountId: number; accountCode: string; accountName: string; debitC: number; creditC: number; note: string; inferred?: ImpInferred };
export type ImpEntry = { ref: string; date: string; description: string; lines: ImpLine[]; firstLine: number };
export type ImpIssueKind =
  | "no_ref" | "no_date" | "bad_date" | "date_mismatch" | "no_desc" | "no_account" | "unknown_account" | "not_postable"
  | "ambiguous_account" | "no_match" | "bad_amount" | "both_sides" | "no_amount" | "unbalanced" | "few_lines" | "locked" | "exists" | "too_many";
/** key: مفتاح الحسم (النص المطبَّع، أو معرّف السطر عند غياب النص). optionIds: المرشحون عند الغموض. */
export type ImpIssue = { ref: string; line: number; kind: ImpIssueKind; detail?: string; key?: string; text?: string; optionIds?: number[] };
export const overrideKey = (text: string, ref: string, line: number): string => { const t = normalizeText(text).trim(); return t ? `t:${t}` : `l:${ref}:${line}`; };

export const JOURNAL_TEMPLATE_HEADERS = ["entry_ref", "date", "description", "account_name", "debit", "credit", "note"] as const;
export const JOURNAL_TEMPLATE_HELP: { col: string; ar: string; en: string; required: boolean; example: string }[] = [
  { col: "entry_ref", ar: "رقم/مرجع القيد: الأسطر التي لها نفس المرجع تُجمع في قيد واحد. اتركه فارغًا ليتبع السطر السابق.", en: "Entry reference: rows with the same reference form one entry. Leave blank to continue the previous entry.", required: true, example: "1001" },
  { col: "date", ar: "التاريخ بصيغة YYYY-MM-DD أو DD/MM/YYYY (يوم/شهر/سنة).", en: "Date as YYYY-MM-DD or DD/MM/YYYY (day first).", required: true, example: "2026-12-01" },
  { col: "description", ar: "بيان القيد (مطلوب).", en: "Entry description (required).", required: true, example: "إيجار ديسمبر" },
  { col: "account_name", ar: "اسم الحساب بالكلام العادي: إيجار، رواتب، نقدًا، تحويل بنكي، مبيعات… يستنتج النظام الحساب المناسب. إن تُرك فارغًا لسطر واحد فقط يُستنتج من بيان القيد.", en: "Account in plain words: rent, salaries, cash, bank transfer, sales… The matching account is inferred. If left blank for a single line, it is inferred from the entry description.", required: true, example: "إيجار" },
  { col: "debit", ar: "المدين (حتى منزلتين عشريتين).", en: "Debit (up to 2 decimals).", required: false, example: "3500.00" },
  { col: "credit", ar: "الدائن (حتى منزلتين عشريتين). السطر إما مدين أو دائن.", en: "Credit (up to 2 decimals). A line is either debit or credit.", required: false, example: "0" },
  { col: "note", ar: "ملاحظة السطر (اختياري).", en: "Line note (optional).", required: false, example: "" },
];

const COLS: Record<(typeof JOURNAL_TEMPLATE_HEADERS)[number] | "account_code", string[]> = {
  entry_ref: ["entry_ref", "ref", "reference", "entry", "entry no", "رقم القيد", "مرجع القيد", "المرجع", "رقم"],
  date: ["date", "entry_date", "التاريخ", "تاريخ"],
  description: ["description", "desc", "narration", "statement", "البيان", "الوصف", "بيان القيد"],
  account_code: ["account_code", "account", "code", "account code", "كود الحساب", "رقم الحساب", "كود"],
  account_name: ["account_name", "account name", "اسم الحساب", "الحساب", "حساب"],
  debit: ["debit", "dr", "مدين", "المدين"],
  credit: ["credit", "cr", "دائن", "الدائن"],
  note: ["note", "notes", "line_note", "ملاحظة", "ملاحظات"],
};
export const MAX_IMPORT_ENTRIES = 500;

/** يقبل YYYY-MM-DD أو DD/MM/YYYY أو DD-MM-YYYY أو رقم تسلسلي من Excel. يعيد null إن لم يكن تاريخًا حقيقيًا. */
export function parseDate(raw: unknown): string | null {
  if (raw instanceof Date) { if (Number.isNaN(raw.getTime())) return null; return raw.toISOString().slice(0, 10); }
  const s = normalizeDigits(String(raw ?? "")).trim().replace(/\./g, "/");
  if (!s) return null;
  let y = 0, m = 0, d = 0, mt: RegExpMatchArray | null;
  if ((mt = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; }
  else if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Math.floor(Number(s)); if (n < 20000 || n > 80000) return null;
    return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
  } else return null;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); if (d > last) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export type ParsedRow = { line: number; ref: string; date: string; description: string; accountCode: string; accountName?: string; debit: string; credit: string; note: string };
export function parseJournalRows(all: unknown[][]): { rows: ParsedRow[]; headerOk: boolean } {
  const head = (all[0] ?? []).map((h) => String(h ?? "").trim().toLowerCase());
  const idx = (k: keyof typeof COLS): number => head.findIndex((h) => COLS[k].includes(h));
  const c = { ref: idx("entry_ref"), date: idx("date"), desc: idx("description"), acc: idx("account_code"), an: idx("account_name"), dr: idx("debit"), cr: idx("credit"), note: idx("note") };
  if ((c.acc < 0 && c.an < 0) || (c.dr < 0 && c.cr < 0)) return { rows: [], headerOk: false };
  const cell = (r: unknown[], i: number): string => { if (i < 0) return ""; const v = r[i]; return v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").trim(); };
  const rows: ParsedRow[] = [];
  all.slice(1).forEach((r, k) => {
    if (!r.some((x) => String(x ?? "").trim())) return;
    rows.push({ line: k + 2, ref: cell(r, c.ref), date: cell(r, c.date), description: cell(r, c.desc), accountCode: cell(r, c.acc), accountName: cell(r, c.an), debit: cell(r, c.dr), credit: cell(r, c.cr), note: cell(r, c.note) });
  });
  return { rows, headerOk: true };
}

export type ImpAccount = InfAccount;
const normCode = (s: string): string => normalizeDigits(s).trim().toLowerCase();

export type CheckResult = { entries: ImpEntry[]; issues: ImpIssue[]; skippedRefs: string[] };
/** يجمّع الصفوف في قيود ويفحصها. القيد الذي فيه أي مشكلة يُستبعد كاملًا (لا قيود ناقصة). */
export function checkJournalRows(rows: ParsedRow[], accounts: ImpAccount[], opts: { lockThrough?: string | null; existingRefs?: Set<string>; infer?: boolean; overrides?: ReadonlyMap<string, number> } = {}): CheckResult {
  const byCode = new Map<string, ImpAccount>(); for (const a of accounts) byCode.set(normCode(a.code), a);
  const groups = new Map<string, ParsedRow[]>(); const order: string[] = []; let cur = "";
  const issues: ImpIssue[] = [];
  for (const r of rows) {
    if (r.ref) cur = r.ref.trim();
    if (!cur) { issues.push({ ref: "", line: r.line, kind: "no_ref" }); continue; }
    if (!groups.has(cur)) { groups.set(cur, []); order.push(cur); }
    groups.get(cur)!.push(r);
  }
  const bad = new Set<string>(); const flag = (ref: string, line: number, kind: ImpIssueKind, detail?: string, extra?: Partial<ImpIssue>) => { issues.push({ ref, line, kind, detail, ...extra }); bad.add(ref); };
  const byId = new Map<number, ImpAccount>(); for (const a of accounts) byId.set(a.id, a);
  const entries: ImpEntry[] = [];
  if (order.length > MAX_IMPORT_ENTRIES) { issues.push({ ref: "", line: 0, kind: "too_many", detail: String(order.length) }); return { entries: [], issues, skippedRefs: order }; }
  for (const ref of order) {
    const rs = groups.get(ref)!;
    const dates = [...new Set(rs.map((r) => r.date).filter(Boolean))];
    const date = parseDate(dates[0] ?? "");
    if (!dates.length) flag(ref, rs[0].line, "no_date");
    else if (!date) flag(ref, rs[0].line, "bad_date", dates[0]);
    else if (dates.length > 1 && new Set(dates.map(parseDate)).size > 1) flag(ref, rs[0].line, "date_mismatch");
    else if (opts.lockThrough && date <= opts.lockThrough) flag(ref, rs[0].line, "locked", opts.lockThrough);
    const description = rs.map((r) => r.description).find(Boolean) ?? "";
    if (!description) flag(ref, rs[0].line, "no_desc");
    if (opts.existingRefs?.has(ref)) flag(ref, rs[0].line, "exists");
    const lines: ImpLine[] = []; let d = 0, c = 0;
    // الوصف العام للقيد لا يُستعمل لاستنتاج حساب إلا إذا بقي سطر واحد فقط بلا كود ولا اسم ولا ملاحظة (وإلا لطابق كل الأسطر).
    const blank = rs.filter((r) => !r.accountCode && !r.accountName && !r.note).length;
    for (const r of rs) {
      let acc = r.accountCode ? byCode.get(normCode(r.accountCode)) : undefined; let inferred: ImpInferred | undefined;
      if (opts.infer && (!acc || acc.isGroup || !acc.active)) {
        const own = r.accountName || r.note; const useDesc = !own && blank === 1 && !!description;
        const text = own || (useDesc ? description : "");
        const key = overrideKey(text, ref, r.line); const chosen = opts.overrides?.get(key); const ch = chosen != null ? byId.get(chosen) : undefined;
        const res = text ? inferAccount(text, accounts.filter((a) => !a.isGroup && a.active && (!acc || (a.code !== acc.code && a.code.startsWith(acc.code))))) : ({ kind: "none" } as const);
        if (res.kind === "ok") { acc = res.acc; inferred = { text, score: res.score }; }
        else if (ch && !ch.isGroup && ch.active) { acc = ch; inferred = { text: text || "—", score: 1, chosen: true }; }
        else if (res.kind === "ambiguous") { flag(ref, r.line, "ambiguous_account", res.options.map((o) => o.code).join(" / "), { key, text, optionIds: res.options.map((o) => o.id) }); continue; }
        else if (!acc && !r.accountCode) { flag(ref, r.line, "no_match", undefined, { key, text }); continue; }
      }
      if (!r.accountCode && !acc) { flag(ref, r.line, "no_account"); continue; }
      if (!acc) { flag(ref, r.line, "unknown_account", r.accountCode); continue; }
      if (acc.isGroup || !acc.active) { flag(ref, r.line, "not_postable", r.accountCode || acc.code); continue; }
      const dr = r.debit.trim(), cr = r.credit.trim();
      if (!hasValidScale(dr) || !hasValidScale(cr) || /^-/.test(normalizeDigits(dr)) || /^-/.test(normalizeDigits(cr))) { flag(ref, r.line, "bad_amount"); continue; }
      const dc = toCents(dr), cc = toCents(cr);
      if (dc > 0 && cc > 0) { flag(ref, r.line, "both_sides"); continue; }
      if (dc === 0 && cc === 0) { flag(ref, r.line, "no_amount"); continue; }
      d += dc; c += cc; lines.push({ line: r.line, accountId: acc.id, accountCode: acc.code, accountName: acc.name, debitC: dc, creditC: cc, note: r.note, ...(inferred ? { inferred } : {}) });
    }
    if (!bad.has(ref)) {
      if (lines.length < 2) flag(ref, rs[0].line, "few_lines");
      else if (d !== c) flag(ref, rs[0].line, "unbalanced", String(Math.abs(d - c)));
    }
    if (!bad.has(ref) && date) entries.push({ ref, date, description, lines, firstLine: rs[0].line });
  }
  return { entries, issues, skippedRefs: order.filter((x) => bad.has(x)) };
}

export const IMPORT_ISSUE_TXT: Record<ImpIssueKind, { en: string; ar: string }> = {
  no_ref: { en: "Row has no entry reference and no previous entry", ar: "سطر بلا مرجع قيد ولا قيد سابق" },
  no_date: { en: "Missing date", ar: "التاريخ مفقود" },
  bad_date: { en: "Invalid date", ar: "تاريخ غير صالح" },
  date_mismatch: { en: "Rows of the same entry have different dates", ar: "أسطر القيد الواحد بتواريخ مختلفة" },
  no_desc: { en: "Missing description", ar: "البيان مفقود" },
  no_account: { en: "Missing account code", ar: "كود الحساب مفقود" },
  no_match: { en: "Could not infer the account from the text", ar: "تعذّر استنتاج الحساب من النص" },
  ambiguous_account: { en: "Several accounts match — put the account code", ar: "عدة حسابات تطابق النص — اكتب كود الحساب" },
  unknown_account: { en: "Account code not found", ar: "كود الحساب غير موجود" },
  not_postable: { en: "Account is a parent group or inactive", ar: "الحساب أب أو موقوف" },
  bad_amount: { en: "Invalid amount (negative or more than 2 decimals)", ar: "مبلغ غير صالح (سالب أو أكثر من منزلتين)" },
  both_sides: { en: "Line has both debit and credit", ar: "السطر فيه مدين ودائن معًا" },
  no_amount: { en: "Line has no amount", ar: "السطر بلا مبلغ" },
  unbalanced: { en: "Entry is not balanced", ar: "القيد غير متوازن" },
  few_lines: { en: "Entry needs at least two valid lines", ar: "القيد يحتاج سطرين صالحين على الأقل" },
  locked: { en: "Accounting period is closed for this date", ar: "الفترة المحاسبية مغلقة لهذا التاريخ" },
  exists: { en: "An entry with this reference was already imported", ar: "قيد بهذا المرجع مستورد سابقًا" },
  too_many: { en: `More than ${MAX_IMPORT_ENTRIES} entries in one file — split the file`, ar: `أكثر من ${MAX_IMPORT_ENTRIES} قيد في ملف واحد — قسّم الملف` },
};

/** عملة الاستيراد: الأكثر استعمالًا في آخر القيود (الأحدث أولًا يكسر التعادل)، وإلا الاحتياطي (عملة المنظمة). */
export function pickCurrency(recent: ReadonlyArray<string | null | undefined>, fallback: string): string {
  const count = new Map<string, number>(); const order: string[] = [];
  for (const raw of recent) { const c = String(raw ?? "").trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(c)) continue; if (!count.has(c)) order.push(c); count.set(c, (count.get(c) ?? 0) + 1); }
  let best = ""; let n = 0; for (const c of order) { const k = count.get(c) ?? 0; if (k > n) { best = c; n = k; } }
  return best || fallback;
}
