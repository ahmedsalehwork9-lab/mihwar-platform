// =============================================================
// journalSuggest.ts — اقتراح الفرع ونوع القيد من الحسابات المختارة (منطق نقي). الواجهة تطبّق النوع تلقائيًا ما دام المستخدم لم يختره بنفسه.
// • الفرع: كلمة مميِّزة لفرع واحد فقط (لا تتكرر في أسماء بقية الفروع) تظهر في اسم الحساب (مثل «دلة»).
// • النوع: من نوع الحساب واسمه والجهة (مدين/دائن)؛ عند التعارض أو الشك لا اقتراح.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";

export type SugAccount = { id: number; type: string; name: string; name_en?: string | null; branch_id?: number | null; parent_id?: number | null };
export type SugLine = { account_id: number | ""; debit: string; credit: string };
export type SugBranch = { id: number; name: string };

const num = (s: string): number => Number(String(s).replace(/,/g, "")) || 0;
const words = (s: string): string[] => normalizeText(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** كلمات مميِّزة لكل فرع: تظهر في اسم فرع واحد فقط (وطولها 3 أحرف فأكثر). */
export function distinctiveTokens(branches: SugBranch[]): Map<number, Set<string>> {
  const df = new Map<string, number>();
  for (const b of branches) for (const w of new Set(words(b.name))) df.set(w, (df.get(w) ?? 0) + 1);
  const out = new Map<number, Set<string>>();
  for (const b of branches) out.set(b.id, new Set(words(b.name).filter((w) => w.length >= 3 && df.get(w) === 1)));
  return out;
}

/** فرع مقترح إن دلّت عليه حسابات القيد كلها على فرع واحد بالضبط؛ وإلا null. الربط الصريح (branch_id) أولى من كلمات الاسم. */
export function suggestBranch(lines: SugLine[], accById: Map<number, SugAccount>, branches: SugBranch[]): SugBranch | null {
  if (branches.length < 2) return null;
  const tok = distinctiveTokens(branches); const hit = new Set<number>();
  for (const l of lines) {
    if (l.account_id === "") continue; const a = accById.get(Number(l.account_id)); if (!a) continue;
    // الربط الصريح بفرع يتقدّم على تخمين الاسم
    if (a.branch_id != null && branches.some((b) => b.id === a.branch_id)) { hit.add(a.branch_id); continue; }
    const w = new Set([...words(a.name), ...words(a.name_en ?? "")]);
    for (const b of branches) { const t = tok.get(b.id); if (t && [...t].some((x) => w.has(x))) hit.add(b.id); }
  }
  return hit.size === 1 ? branches.find((b) => b.id === [...hit][0]) ?? null : null;
}

type Role = "inventory" | "cash" | "supplier" | "customer" | "sales" | "sales_ret" | "purchases" | "vat" | "other";
const has = (n: string, ...k: string[]): boolean => k.some((x) => n.includes(normalizeText(x)));
/** الدور من اسم الحساب ونوعه فقط. */
function nameRole(a: SugAccount): Role {
  const n = normalizeText(`${a.name} ${a.name_en ?? ""}`);
  if (has(n, "ضريبه القيمه", "ضريبة القيمة", "vat")) return "vat";
  if (a.type === "revenue" || has(n, "مبيعات", "sales")) return has(n, "مرتجع", "return") ? "sales_ret" : has(n, "مبيعات", "sales") ? "sales" : "other";
  if (has(n, "مخزون", "inventory", "stock")) return "inventory";
  if (has(n, "مشتريات", "purchases")) return "purchases";
  if (a.type === "liability" && has(n, "مورد", "موردين", "دائنون", "payable", "supplier")) return "supplier";
  if (a.type === "asset" && has(n, "عميل", "عملاء", "مدينون", "receivable", "customer")) return "customer";
  if (a.type === "asset" && has(n, "بنك", "مصرف", "bank", "خزنه", "خزينه", "صندوق", "نقد", "cash")) return "cash";
  return "other";
}

/** أدوار تُورَّث من الحساب الأب: حساب باسم شركة (مثل «شركة شجان…») تحت «العملاء (مدينون)» هو عميل وإن لم يحمل اسمه كلمة «عميل». */
const INHERITED: Role[] = ["customer", "supplier", "cash", "inventory", "purchases"];
/** دور الحساب: بالاسم أولًا، فإن لم يتضح (other) يُؤخذ من أقرب أب واضح الدور (حتى 6 مستويات) عند توفّر byId. */
export function roleOf(a: SugAccount, byId?: Map<number, SugAccount>): Role {
  const r = nameRole(a); if (r !== "other" || !byId) return r;
  let cur: SugAccount | undefined = a;
  for (let i = 0; i < 6 && cur?.parent_id != null; i++) {
    cur = byId.get(cur.parent_id); if (!cur) break;
    const pr = nameRole(cur); if (INHERITED.includes(pr)) return pr;
  }
  return "other";
}

/** نوع القيد المقترح من الأدوار على الجهتين (أدوار الضريبة تُتجاهل)؛ null إن لم يتضح. */
export function suggestEntryType(lines: SugLine[], accById: Map<number, SugAccount>): string | null {
  const d = new Set<Role>(), c = new Set<Role>();
  for (const l of lines) {
    if (l.account_id === "") continue; const a = accById.get(Number(l.account_id)); if (!a) continue;
    const r = roleOf(a, accById); if (r === "vat") continue;
    if (num(l.debit) > 0) d.add(r); if (num(l.credit) > 0) c.add(r);
  }
  if (!d.size || !c.size) return null;
  const money = (s: Set<Role>): boolean => [...s].every((r) => r === "cash" || r === "customer" || r === "supplier");
  if (c.has("sales") && !d.has("sales") && ![...d].includes("inventory") && money(d) && !d.has("supplier")) return "sales";
  if (d.has("sales_ret") && [...c].every((r) => r === "cash" || r === "customer")) return "sales_return";
  if ((d.has("inventory") || d.has("purchases")) && c.size > 0 && [...c].every((r) => r === "cash" || r === "supplier")) return "purchases";
  if ((c.has("inventory") || c.has("purchases")) && [...d].every((r) => r === "cash" || r === "supplier")) return "purchase_return";
  if ([...d].every((r) => r === "supplier") && [...c].every((r) => r === "cash")) return "payment";
  if ([...d].every((r) => r === "cash") && [...c].every((r) => r === "customer")) return "receipt";
  return null;
}

const BANK_RX = /(بنك|مصرف|شبكه|bank)/;
export const isBankAccount = (a: SugAccount): boolean => BANK_RX.test(normalizeText(`${a.name} ${a.name_en ?? ""}`));

const NOTE: Record<string, Partial<Record<Role | "bank", [string, string]>>> = {
  sales: { cash: ["مبيعات نقدًا", "Cash sales"], bank: ["مبيعات بنك", "Bank sales"], customer: ["مبيعات آجل", "Credit sales"], sales: ["صافي مبيعات", "Net sales"] },
  sales_return: { cash: ["مرتجع مبيعات نقدًا", "Cash sales return"], bank: ["مرتجع مبيعات بنك", "Bank sales return"], customer: ["مرتجع مبيعات آجل", "Credit sales return"], sales_ret: ["صافي مرتجعات مبيعات", "Net sales returns"] },
  purchases: { cash: ["مشتريات نقدًا", "Cash purchases"], bank: ["مشتريات بنك", "Bank purchases"], supplier: ["مشتريات آجل", "Credit purchases"], inventory: ["صافي مشتريات", "Net purchases"], purchases: ["صافي مشتريات", "Net purchases"] },
  purchase_return: { cash: ["مرتجع مشتريات نقدًا", "Cash purchase return"], bank: ["مرتجع مشتريات بنك", "Bank purchase return"], supplier: ["مرتجع مشتريات آجل", "Credit purchase return"], inventory: ["صافي مرتجعات مشتريات", "Net purchase returns"], purchases: ["صافي مرتجعات مشتريات", "Net purchase returns"] },
  receipt: { cash: ["قبض نقدي", "Cash receipt"], bank: ["قبض بنك", "Bank receipt"], customer: ["سداد عميل", "Customer payment"] },
  payment: { cash: ["صرف نقدي", "Cash payment"], bank: ["صرف بنك", "Bank payment"], supplier: ["سداد مورد", "Supplier payment"] },
};

/** بيان تفصيلي مقترح للسطر من نوع القيد ودور الحساب (نقدًا/بنك/آجل/صافي)؛ فارغ إن لم يتضح. */
export function lineNoteFor(entryType: string, a: SugAccount | undefined, lang: "ar" | "en", byId?: Map<number, SugAccount>): string {
  if (!a) return "";
  const role = roleOf(a, byId); const key: Role | "bank" = role === "cash" && isBankAccount(a) ? "bank" : role;
  const v = NOTE[entryType]?.[key]; return v ? v[lang === "en" ? 1 : 0] : "";
}

export type DupCand = { id: number; entry_no: number; entry_year: number; date: string; reversed_by: number | null; reversed_of: number | null; gl_journal_lines: { account_id: number; party_id: number | null }[] };
/** قيود سابقة بنفس المرجع: لنفس المورد (طرف أو حساب ذمة) إن وُجد مورد، وإلا (نقدي/بنك) أي قيد بنفس المرجع؛ باستثناء القيد الجاري والمعكوسة وعكسياتها. */
export function dupMatches(cands: DupCand[], partyIds: number[], supplierAccIds: number[], excludeId: number | null): DupCand[] {
  const anyRef = !partyIds.length && !supplierAccIds.length; // نقدي/بنك بلا مورد: أي استخدام سابق للمرجع ينبّه
  return cands.filter((e) => e.id !== excludeId && e.reversed_by == null && e.reversed_of == null
    && (anyRef || e.gl_journal_lines.some((l) => (l.party_id != null && partyIds.includes(l.party_id)) || supplierAccIds.includes(l.account_id))));
}
