// =============================================================
// partyImportLogic.ts — تحليل وفحص ملف استيراد العملاء/الموردين قبل الحفظ. دوال نقية.
// يضيف أطرافًا جديدة فقط: الاسم المكرر (داخل الملف أو الموجود) يُتخطى ولا يُعدَّل شيء قائم.
// =============================================================
export type PartyKind = "customer" | "supplier";
export type PartyRow = { line: number; name: string; phone: string; address: string; taxNumber: string; creditDays: number; notes: string };
export type PartyIssueKind = "no_name" | "dup_in_file" | "exists" | "bad_credit" | "tax_format";
export type PartyIssue = { line: number; name: string; kind: PartyIssueKind; skipped: boolean };

const COLS: Record<string, string[]> = {
  name: ["name", "الاسم", "اسم العميل", "اسم المورد", "اسم"],
  phone: ["phone", "mobile", "الجوال", "الهاتف", "رقم الجوال", "جوال"],
  address: ["address", "العنوان"],
  taxNumber: ["tax_number", "tax number", "vat", "الرقم الضريبي", "رقم ضريبي"],
  creditDays: ["credit_days", "credit days", "مدة السداد", "أيام السداد"],
  notes: ["notes", "ملاحظات"],
};
export const PARTY_TEMPLATE_HEADERS = ["name", "phone", "address", "tax_number", "credit_days", "notes"] as const;

/** توحيد الاسم للمقارنة: حروف صغيرة، مسافات، همزات الألف، الياء/الألف المقصورة، التاء المربوطة، حذف التشكيل. */
export function normName(s: string): string {
  return s.normalize("NFKC").replace(/[ً-ٟـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ").trim().toLowerCase();
}

export function parsePartyRows(all: string[][]): { rows: PartyRow[]; headerOk: boolean; issues: PartyIssue[] } {
  const issues: PartyIssue[] = [];
  const head = (all[0] ?? []).map((h) => h.trim().toLowerCase());
  const idx = (k: string): number => head.findIndex((h) => COLS[k].includes(h));
  const c = { name: idx("name"), phone: idx("phone"), address: idx("address"), tax: idx("taxNumber"), cd: idx("creditDays"), notes: idx("notes") };
  if (c.name < 0) return { rows: [], headerOk: false, issues };
  const at = (r: string[], i: number): string => (i >= 0 ? (r[i] ?? "").trim() : "");
  const rows: PartyRow[] = [];
  all.slice(1).forEach((r, k) => {
    const line = k + 2; const name = at(r, c.name);
    if (!r.some((x) => (x ?? "").trim())) return;   // سطر فارغ
    if (!name) { issues.push({ line, name: "", kind: "no_name", skipped: true }); return; }
    const cdRaw = at(r, c.cd); const cd = cdRaw === "" ? 0 : Number(cdRaw);
    if (!Number.isFinite(cd) || cd < 0 || !Number.isInteger(cd)) { issues.push({ line, name, kind: "bad_credit", skipped: true }); return; }
    rows.push({ line, name, phone: at(r, c.phone), address: at(r, c.address), taxNumber: at(r, c.tax), creditDays: cd, notes: at(r, c.notes) });
  });
  return { rows, headerOk: true, issues };
}

export function checkParties(rows: PartyRow[], existingNames: string[]): { valid: PartyRow[]; issues: PartyIssue[] } {
  const exist = new Set(existingNames.map(normName)); const seen = new Set<string>();
  const valid: PartyRow[] = []; const issues: PartyIssue[] = [];
  for (const r of rows) {
    const k = normName(r.name);
    if (exist.has(k)) { issues.push({ line: r.line, name: r.name, kind: "exists", skipped: true }); continue; }
    if (seen.has(k)) { issues.push({ line: r.line, name: r.name, kind: "dup_in_file", skipped: true }); continue; }
    seen.add(k);
    if (r.taxNumber && !/^\d{9,15}$/.test(r.taxNumber.replace(/\s/g, ""))) issues.push({ line: r.line, name: r.name, kind: "tax_format", skipped: false });
    valid.push(r);
  }
  return { valid, issues };
}
export const PARTY_ISSUE_TXT: Record<PartyIssueKind, { en: string; ar: string }> = {
  no_name: { en: "Missing name — skipped", ar: "بلا اسم — تم التخطي" },
  dup_in_file: { en: "Duplicate in the file — skipped", ar: "مكرر داخل الملف — تم التخطي" },
  exists: { en: "Already exists — skipped", ar: "موجود مسبقًا — تم التخطي" },
  bad_credit: { en: "Invalid credit days — skipped", ar: "مدة السداد غير صحيحة — تم التخطي" },
  tax_format: { en: "Tax number format looks unusual (imported)", ar: "صيغة الرقم الضريبي غير معتادة (تم الاستيراد)" },
};

type Acc = { id: number; code: string | number; name: string; type: string; is_active?: boolean | null };
/** حساب الأب (ذمم العملاء 1103 / الموردين 2101) كما في محرر الطرف السريع. */
export function findParentAccount<A extends Acc>(accounts: A[], kind: PartyKind): A | undefined {
  const customer = kind === "customer"; const expected = customer ? "asset" : "liability"; const code = customer ? "1103" : "2101";
  return accounts.find((a) => String(a.code).trim() === code && a.type === expected && a.is_active !== false)
    || accounts.find((a) => a.type === expected && a.is_active !== false && (customer ? /العملاء|مدينون/.test(a.name) : /الموردون|دائنون/.test(a.name)));
}
