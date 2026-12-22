// =============================================================
// src/pages/accounting/integrity/integrityLogic.ts
// فحوص سلامة البيانات المحاسبية — منطق نقي (بلا شبكة) قابل للاختبار.
// يقارن الأرصدة من مصادرها المختلفة ويكشف الاختلافات قبل أن تظهر في التقارير.
// =============================================================
import type { GLAccount } from "../../lib/accountingDb";

export type Sev = "error" | "warn" | "info";
export type IEntry = { id: number; entry_no: number; entry_year: number | null; entry_type: string; status: string; date: string; branch_id: number | null; reversed_of: number | null; reversed_by: number | null };
export type ILine = { id: number; entry_id: number; account_id: number; debit: number; credit: number; party_id: number | null; branch_id: number | null };
export type ITreasury = { id: number; name: string; branch_id: number | null; account_id: number | null; opening_balance: number; is_active: boolean };
export type IParty = { id: number; account_id: number | null };
export type IWarehouse = { id: number; name: string; inventory_account_id: number | null; is_active: boolean };
export type IntegrityData = { accounts: GLAccount[]; entries: IEntry[]; lines: ILine[]; treasuries: ITreasury[]; parties: IParty[]; warehouses: IWarehouse[]; branchCount: number; today: string };

export type Issue = { ref: string; date?: string; account?: string; amount?: number; note?: string };
export type Check = { id: string; sev: Sev; titleAr: string; titleEn: string; hintAr: string; hintEn: string; count: number; amount: number; sample: Issue[] };

export const SAMPLE_MAX = 25;
const EPS = 0.005;
export const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
export const jvRef = (year: number | null | undefined, no: number): string => `JV-${year ?? ""}-${String(no).padStart(4, "0")}`;

const num = (v: unknown): number => Number(v) || 0;

/** هل لهذا الحساب جد (أو هو نفسه) بكود من القائمة؟ — لتمييز الحسابات الفرعية للعملاء/الموردين. */
function underCodes(a: GLAccount, by: Map<number, GLAccount>, codes: string[]): boolean {
  let n: GLAccount | undefined = a; const seen = new Set<number>();
  while (n && !seen.has(n.id)) { seen.add(n.id); if (codes.includes(n.code)) return true; n = n.parent_id != null ? by.get(n.parent_id) : undefined; }
  return false;
}

const mk = (c: Omit<Check, "count" | "amount" | "sample"> & { items: Issue[]; amount?: number }): Check => ({
  id: c.id, sev: c.sev, titleAr: c.titleAr, titleEn: c.titleEn, hintAr: c.hintAr, hintEn: c.hintEn,
  count: c.items.length, amount: r2(c.amount ?? c.items.reduce((s, i) => s + Math.abs(i.amount || 0), 0)), sample: c.items.slice(0, SAMPLE_MAX),
});

/**
 * القيود التي صُحّحت بقيد عكسي: القيد الأصلي (reversed_by) والقيد العكسي (reversed_of) كلاهما مرحّل وقرينه موجود.
 * يصافر أحدهما الآخر، فتُستثنى من فحوص الجودة (يبقى فحص «عكس بلا مقابل» وأرقام القيود المكررة وأرصدة الخزن).
 */
export function correctedEntryIds(entries: IEntry[]): Set<number> {
  const ent = new Map(entries.map((e) => [e.id, e])); const out = new Set<number>();
  for (const e of entries) {
    if (e.status !== "posted") continue;
    const other = e.reversed_by != null ? ent.get(e.reversed_by) : e.reversed_of != null ? ent.get(e.reversed_of) : undefined;
    if (other && other.status === "posted") { out.add(e.id); out.add(other.id); }
  }
  return out;
}

export function runChecks(d: IntegrityData): Check[] {
  const by = new Map(d.accounts.map((a) => [a.id, a]));
  const ent = new Map(d.entries.map((e) => [e.id, e]));
  const corrected = correctedEntryIds(d.entries);
  const postedAll = d.entries.filter((e) => e.status === "posted");
  const postedAllIds = new Set(postedAll.map((e) => e.id));
  const allLines = d.lines.filter((l) => postedAllIds.has(l.entry_id)); // الأرصدة (الخزن/الأستاذ) تشمل كل شيء
  const posted = postedAll.filter((e) => !corrected.has(e.id));       // فحوص الجودة تستثني المصحَّح بعكس
  const postedIds = new Set(posted.map((e) => e.id));
  const lines = d.lines.filter((l) => postedIds.has(l.entry_id));
  const byEntry = new Map<number, ILine[]>();
  for (const l of lines) { const a = byEntry.get(l.entry_id) || []; a.push(l); byEntry.set(l.entry_id, a); }
  const ref = (e: IEntry | undefined, id?: number) => (e ? jvRef(e.entry_year, e.entry_no) : `#${id ?? ""}`);
  const acc = (id: number) => { const a = by.get(id); return a ? `${a.code} · ${a.name}` : `#${id}`; };
  const out: Check[] = [];

  // 1) قيود غير متوازنة
  const unbalanced: Issue[] = [];
  for (const e of posted) {
    const ls = byEntry.get(e.id) || []; const dd = ls.reduce((s, l) => s + num(l.debit), 0); const cc = ls.reduce((s, l) => s + num(l.credit), 0);
    if (Math.abs(dd - cc) > EPS) unbalanced.push({ ref: ref(e), date: e.date, amount: r2(dd - cc), note: `${r2(dd)} / ${r2(cc)}` });
  }
  out.push(mk({ id: "unbalanced", sev: "error", titleAr: "قيود مرحّلة غير متوازنة", titleEn: "Posted entries that do not balance", hintAr: "مجموع المدين يجب أن يساوي الدائن في كل قيد.", hintEn: "Debit must equal credit in every posted entry.", items: unbalanced }));

  // 2) أرصدة مباشرة على حسابات رئيسية
  const grp = new Map<number, { n: number; net: number }>();
  for (const l of lines) { const a = by.get(l.account_id); if (a?.is_group) { const g = grp.get(a.id) || { n: 0, net: 0 }; g.n++; g.net += num(l.debit) - num(l.credit); grp.set(a.id, g); } }
  out.push(mk({ id: "group_direct", sev: "error", titleAr: "قيود مرحّلة مباشرة على حساب رئيسي", titleEn: "Postings made directly on a group account", hintAr: "الحساب الرئيسي يجمع أبناءه فقط؛ انقل الرصيد إلى حساب فرعي.", hintEn: "A group account only rolls up its children; move the balance to a leaf account.",
    items: [...grp.entries()].map(([id, g]) => ({ ref: acc(id), amount: r2(g.net), note: `${g.n}` })), amount: [...grp.values()].reduce((s, g) => s + Math.abs(g.net), 0) }));

  // 3) حسابات معطّلة عليها حركة
  const inact = new Map<number, { n: number; net: number }>();
  for (const l of lines) { const a = by.get(l.account_id); if (a && !a.is_group && !a.is_active) { const g = inact.get(a.id) || { n: 0, net: 0 }; g.n++; g.net += num(l.debit) - num(l.credit); inact.set(a.id, g); } }
  out.push(mk({ id: "inactive_acct", sev: "warn", titleAr: "حسابات معطّلة عليها حركة", titleEn: "Inactive accounts with postings", hintAr: "راجع إن كان يجب إعادة تفعيل الحساب أو نقل الرصيد.", hintEn: "Reactivate the account or move its balance.",
    items: [...inact.entries()].map(([id, g]) => ({ ref: acc(id), amount: r2(g.net), note: `${g.n}` })), amount: [...inact.values()].reduce((s, g) => s + Math.abs(g.net), 0) }));

  // 4) الخزن والبنوك: رصيد الخزينة مقابل الأستاذ
  const net = new Map<number, number>(); const netBy = new Map<string, number>();
  for (const l of allLines) { const v = num(l.debit) - num(l.credit); net.set(l.account_id, (net.get(l.account_id) || 0) + v); const k = `${l.account_id}|${l.branch_id ?? ""}`; netBy.set(k, (netBy.get(k) || 0) + v); }
  const tDiff: Issue[] = []; const tInactive: Issue[] = [];
  for (const t of d.treasuries) {
    if (!t.account_id) continue;
    const ledger = r2(net.get(t.account_id) || 0);
    const sole = d.treasuries.filter((x) => x.account_id === t.account_id).length === 1;
    let view = 0;
    if (sole || t.branch_id == null) view = ledger;
    else { view = netBy.get(`${t.account_id}|${t.branch_id}`) || 0; const owner = d.treasuries.filter((x) => x.account_id === t.account_id); const first = owner.find((x) => x.branch_id == null) || owner[0]; if (first?.id === t.id) view += netBy.get(`${t.account_id}|`) || 0; }
    view = r2(view + num(t.opening_balance));
    if (Math.abs(view - ledger) > EPS) tDiff.push({ ref: t.name, account: acc(t.account_id), amount: r2(view - ledger), note: `${view} ≠ ${ledger}` });
    if (!t.is_active && Math.abs(ledger) > EPS) tInactive.push({ ref: t.name, account: acc(t.account_id), amount: ledger });
  }
  out.push(mk({ id: "treasury_vs_ledger", sev: "error", titleAr: "رصيد خزينة/بنك يخالف الأستاذ", titleEn: "Treasury balance differs from the ledger", hintAr: "يحدث عند اشتراك أكثر من خزينة في حساب واحد أو وجود رصيد افتتاحي مكرر على الخزينة.", hintEn: "Happens when several treasuries share one account or a treasury opening balance is duplicated.", items: tDiff }));
  out.push(mk({ id: "treasury_inactive", sev: "warn", titleAr: "خزينة/بنك غير فعّال وعليه رصيد", titleEn: "Inactive treasury still holding a balance", hintAr: "الرصيد لا يدخل في إجماليات صفحة الخزن والبنوك.", hintEn: "Its balance is excluded from the Treasury page totals.", items: tInactive }));

  // 5) عملاء/موردون: أسطر بلا طرف + طرف على حساب آخر
  const partyById = new Map(d.parties.map((p) => [p.id, p]));
  const noParty: Issue[] = []; const wrongParty: Issue[] = [];
  for (const l of lines) {
    const e = ent.get(l.entry_id); const a = by.get(l.account_id); if (!e || !a) continue;
    if (l.party_id == null) {
      if (!a.is_group && e.entry_type !== "opening" && underCodes(a, by, ["1103", "2101"]) && a.code !== "1103" && a.code !== "2101") noParty.push({ ref: ref(e), date: e.date, account: acc(a.id), amount: r2(num(l.debit) - num(l.credit)) });
    } else {
      const p = partyById.get(l.party_id);
      if (p?.account_id != null && p.account_id !== l.account_id) wrongParty.push({ ref: ref(e), date: e.date, account: acc(a.id), amount: r2(num(l.debit) - num(l.credit)) });
    }
  }
  out.push(mk({ id: "party_missing", sev: "info", titleAr: "أسطر عملاء/موردين بلا طرف", titleEn: "Customer/supplier lines without a party", hintAr: "كشوف الأطراف تقرأ من الحساب فلا أثر عليها، لكن تقارير تعتمد على الطرف ستفوّتها.", hintEn: "Party statements read the account so they are unaffected; party-based reports would miss these.", items: noParty }));
  out.push(mk({ id: "party_wrong_account", sev: "warn", titleAr: "طرف مربوط بحساب غير حسابه", titleEn: "Party attached to a line on another account", hintAr: "مثل طرف عميل على سطر بنك.", hintEn: "E.g. a customer attached to a bank line.", items: wrongParty }));

  // 6) الفروع
  const hdr: Issue[] = []; const nobranch: Issue[] = [];
  for (const e of posted) {
    const ls = byEntry.get(e.id) || [];
    if (e.branch_id != null && ls.some((l) => l.branch_id != null && l.branch_id !== e.branch_id)) hdr.push({ ref: ref(e), date: e.date, note: `${e.branch_id} ≠ ${[...new Set(ls.map((l) => l.branch_id).filter((x) => x != null))].join("/")}` });
    if (d.branchCount > 1 && e.entry_type !== "opening" && !e.reversed_of && !e.reversed_by && e.branch_id == null && ls.some((l) => l.branch_id == null)) nobranch.push({ ref: ref(e), date: e.date, amount: r2(ls.filter((l) => l.branch_id == null).reduce((s, l) => s + num(l.debit), 0)) });
  }
  out.push(mk({ id: "branch_mismatch", sev: "info", titleAr: "فرع رأس القيد يخالف فرع أسطره", titleEn: "Entry branch differs from its lines' branch", hintAr: "تقارير الفروع تقرأ فرع السطر، وقائمة القيود تقرأ فرع الرأس.", hintEn: "Branch reports read the line branch, the journal list reads the header.", items: hdr }));
  out.push(mk({ id: "no_branch", sev: "warn", titleAr: "قيود بلا فرع (مؤسسة متعددة الفروع)", titleEn: "Entries without a branch", hintAr: "تظهر كـ«غير موزّع» في تقارير الفروع.", hintEn: "They show as unallocated in branch reports.", items: nobranch }));

  // 7) أرقام القيود والعكس والتواريخ
  const seenNo = new Map<string, IEntry[]>();
  for (const e of d.entries) { const k = `${e.entry_year ?? ""}|${e.entry_no}`; const a = seenNo.get(k) || []; a.push(e); seenNo.set(k, a); }
  out.push(mk({ id: "dup_numbers", sev: "error", titleAr: "أرقام قيود مكررة", titleEn: "Duplicate entry numbers", hintAr: "يجب أن يكون رقم القيد فريدًا في السنة.", hintEn: "Entry numbers must be unique per year.", items: [...seenNo.values()].filter((v) => v.length > 1).map((v) => ({ ref: ref(v[0]), date: v[0].date, note: `${v.length}` })) }));
  const orphans: Issue[] = [];
  for (const e of d.entries) { if ((e.reversed_by != null && !ent.has(e.reversed_by)) || (e.reversed_of != null && !ent.has(e.reversed_of))) orphans.push({ ref: ref(e), date: e.date }); }
  out.push(mk({ id: "reversal_orphan", sev: "error", titleAr: "عكس قيد بلا قيد مقابل", titleEn: "Reversal pointing to a missing entry", hintAr: "القيد العكسي أو المعكوس غير موجود.", hintEn: "The reversing/reversed entry does not exist.", items: orphans }));
  out.push(mk({ id: "future_dated", sev: "warn", titleAr: "قيود مرحّلة بتاريخ مستقبلي", titleEn: "Posted entries dated in the future", hintAr: "تتأخر عن التقارير حتى حلول تاريخها.", hintEn: "They stay out of reports until their date.", items: posted.filter((e) => e.date > d.today).map((e) => ({ ref: ref(e), date: e.date })) }));

  // 8) المستودعات
  const wh: Issue[] = [];
  for (const w of d.warehouses) {
    if (!w.is_active) continue;
    const a = w.inventory_account_id != null ? by.get(w.inventory_account_id) : undefined;
    if (!a) wh.push({ ref: w.name, note: "—" }); else if (a.is_group) wh.push({ ref: w.name, account: acc(a.id), note: "group" }); else if (!a.is_active) wh.push({ ref: w.name, account: acc(a.id), note: "inactive" });
  }
  out.push(mk({ id: "warehouse_account", sev: "error", titleAr: "مستودع بلا حساب مخزون فرعي صالح", titleEn: "Warehouse without a valid leaf inventory account", hintAr: "المبيعات تُرحَّل إلى هذا الحساب؛ الرئيسي أو الفارغ يسبب فروقًا.", hintEn: "Sales post COGS to this account; a group or empty one causes gaps.", items: wh }));

  return out;
}

export const sevOrder: Record<Sev, number> = { error: 0, warn: 1, info: 2 };
export function summarize(cs: Check[]): { errors: number; warns: number; infos: number; ok: number } {
  let errors = 0, warns = 0, infos = 0, ok = 0;
  for (const c of cs) { if (c.count === 0) ok++; else if (c.sev === "error") errors++; else if (c.sev === "warn") warns++; else infos++; }
  return { errors, warns, infos, ok };
}
/** فحوص بها مشاكل أولًا ثم الأخطر؛ السليمة في الآخر. */
export const orderChecks = (cs: Check[]): Check[] => [...cs].sort((a, b) => (a.count === 0 ? 1 : 0) - (b.count === 0 ? 1 : 0) || sevOrder[a.sev] - sevOrder[b.sev]);
