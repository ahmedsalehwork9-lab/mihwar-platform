// =============================================================
// exportBook.ts — منطق صرف لملف التصدير: أسماء بدل المعرّفات، ميزان المراجعة والأرصدة، بنود المستندات، ورقة التعريف.
// قراءة فقط: لا يكتب ولا يغيّر أي بيانات. القيود المرحّلة وحدها تدخل الأرصدة.
// =============================================================
import type { Cell } from "./exportLogic";

type Row = Record<string, unknown>;
const r2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number => Number(v) || 0;
const str = (v: unknown): string => (v == null ? "" : String(v));

// ───────── ترويسات عربية للأعمدة الشائعة (غير المعروف يبقى باسمه الأصلي) ─────────
const AR: Record<string, string> = {
  id: "المعرّف", organization_id: "المنشأة", code: "الكود", name: "الاسم", name_en: "الاسم (إنجليزي)", parent_id: "الأب", type: "النوع", is_group: "رئيسي", is_active: "نشط",
  created_at: "أُنشئ في", updated_at: "حُدِّث في", issued_at: "وقت الإصدار", reported_at: "وقت الإبلاغ", branch_id: "رقم الفرع", branch_name: "الفرع", shop_id: "رقم الفرع", shop_name: "الفرع",
  account_id: "رقم الحساب", account_code: "كود الحساب", account_name: "اسم الحساب", account_type: "نوع الحساب", party_id: "رقم الطرف", party_name: "اسم الطرف", entry_id: "رقم القيد",
  entry_no: "رقم القيد", entry_year: "سنة القيد", entry_type: "نوع القيد", date: "التاريخ", due_date: "الاستحقاق", description: "البيان", note: "ملاحظة", notes: "ملاحظات", status: "الحالة",
  debit: "مدين", credit: "دائن", level: "المستوى", balance: "الرصيد", balance_side: "طبيعة الرصيد", debit_total: "إجمالي المدين", credit_total: "إجمالي الدائن",
  opening_debit: "رصيد أول مدين", opening_credit: "رصيد أول دائن", period_debit: "حركة مدين", period_credit: "حركة دائن", closing_debit: "رصيد آخر مدين", closing_credit: "رصيد آخر دائن",
  tax_number: "الرقم الضريبي", phone: "الهاتف", address: "العنوان", street_name: "الشارع", building_number: "رقم المبنى", district: "الحي", city: "المدينة", postal_code: "الرمز البريدي",
  credit_days: "أيام الائتمان", credit_limit: "حد الائتمان", customer_name: "العميل", supplier_name: "المورد", invoice_no: "رقم الفاتورة", invoice_year: "سنة الفاتورة",
  return_no: "رقم المرتجع", return_year: "سنة المرتجع", debit_no: "رقم الإشعار", debit_year: "سنة الإشعار", payment_no: "رقم السند", payment_year: "سنة السند",
  original_invoice_no: "رقم الفاتورة الأصلية", original_invoice_year: "سنة الفاتورة الأصلية", original_invoice_id: "معرّف الفاتورة الأصلية",
  subtotal: "الإجمالي قبل الضريبة", tax_rate: "نسبة الضريبة", tax_amount: "الضريبة", tax_inclusive: "شامل الضريبة", total: "الإجمالي", paid_amount: "المدفوع", amount: "المبلغ",
  payment_type: "طريقة الدفع", payment_method: "وسيلة الدفع", items: "البنود (JSON)", issue_snapshot: "لقطة الإصدار (JSON)", reason: "السبب", mode: "نمط التسوية", refund_mode: "طريقة الرد",
  source: "المصدر", sale_type: "نوع البيع", salesperson: "المندوب", customer_ref: "مرجع العميل", discount_total: "إجمالي الخصم", warehouse_id: "رقم المستودع", end_customer_id: "عميل المركز",
  doc_type: "نوع المستند", doc_no: "رقم المستند", line_no: "رقم البند", product_code: "كود الصنف", qty: "الكمية", unit_price: "سعر الوحدة", discount_amount: "الخصم", line_total: "إجمالي البند",
  product_name: "اسم الصنف", brand: "الماركة", model: "الموديل", quantity: "الكمية", price: "السعر", selling_price: "سعر البيع", barcode: "الباركود", category: "الفئة",
  min_quantity: "الحد الأدنى", reorder_level: "حد إعادة الطلب", max_quantity: "الحد الأقصى", margin_percent: "نسبة الهامش", profit_margin: "الهامش",
  kind: "النوع", bank_name: "البنك", iban: "الآيبان", account_number: "رقم الحساب البنكي", opening_balance: "الرصيد الافتتاحي",
  uuid: "المعرّف الفريد", icv: "العدّاد ICV", pih: "هاش السابق PIH", invoice_hash: "هاش الفاتورة", xml: "XML الموقّع", qr: "رمز QR", response: "رد الهيئة (JSON)", attempts: "المحاولات",
  environment: "البيئة", egs_serial: "الرقم التسلسلي", icv_last: "آخر ICV", pih_last: "آخر PIH", activated_at: "وقت التفعيل", unit_id: "رقم الوحدة", source_table: "جدول المصدر", source_id: "معرّف المصدر",
  move_type: "نوع الحركة", unit_cost: "تكلفة الوحدة", ref_type: "نوع المرجع", ref_id: "مرجع", product_id: "رقم الصنف", cost: "التكلفة", salvage_value: "قيمة الخردة", useful_life_years: "العمر (سنوات)",
  acquire_date: "تاريخ الاقتناء", depr_posted: "الإهلاك المرحَّل", commercial_registration: "السجل التجاري", print_prefs: "إعدادات الطباعة (JSON)", is_default: "افتراضي", vehicle: "السيارة",
  allocations: "التخصيصات (JSON)", approval_state: "حالة الاعتماد", posted_at: "وقت الترحيل", created_by: "أنشأه", posted_by: "رحّله", approved_by: "اعتمده", approved_at: "وقت الاعتماد",
  reversed_of: "عكس القيد", reversed_by: "عُكس بالقيد", reverse_reason: "سبب العكس", currency_code: "العملة", fx_rate: "سعر الصرف", external_ref: "مرجع خارجي", project: "المشروع", cost_center: "مركز التكلفة",
};
export const headerLabel = (key: string, ar: boolean): string => (ar ? AR[key] ?? key : key);
/** يستبدل صف الترويسة بعناوين عربية (الصفوف الأخرى كما هي). */
export function labelHeader(aoa: Cell[][], ar: boolean): Cell[][] {
  if (!ar || !aoa.length) return aoa;
  return [aoa[0].map((k) => (typeof k === "string" ? headerLabel(k, true) : k)), ...aoa.slice(1)];
}
/** عرض الأعمدة بالأحرف: أطول قيمة في أول 200 صف، بين 8 و45. */
export function colWidths(aoa: Cell[][]): number[] {
  const n = aoa.reduce((m, r) => Math.max(m, r.length), 0); const out: number[] = [];
  for (let c = 0; c < n; c++) {
    let w = 8;
    for (let r = 0; r < Math.min(aoa.length, 200); r++) {
      const v = aoa[r][c]; const len = v == null ? 0 : typeof v === "object" ? 16 : String(v).length;
      if (len > w) w = len;
    }
    out.push(Math.min(45, w + 2));
  }
  return out;
}

const ACC_TYPE_AR: Record<string, string> = { asset: "أصول", liability: "خصوم", equity: "حقوق ملكية", revenue: "إيرادات", expense: "مصروفات" };
export const accTypeLabel = (t: string, ar: boolean): string => (ar ? ACC_TYPE_AR[t] ?? t : t);

// ───────── أسماء بدل المعرّفات ─────────
export type Names = { acc: Map<number, { code: string; name: string; type: string }>; party: Map<number, string>; shop: Map<number, string> };
export function buildNames(accounts: Row[], parties: Row[], shops: Row[]): Names {
  return {
    acc: new Map(accounts.map((a) => [num(a.id), { code: str(a.code), name: str(a.name), type: str(a.type) }])),
    party: new Map(parties.map((p) => [num(p.id), str(p.name)])),
    shop: new Map(shops.map((s) => [num(s.id), str(s.shop_name)])),
  };
}
const place = (r: Row, extra: Row): Row => { const { id, ...rest } = r; return { id, ...extra, ...rest }; };
/** أسطر القيود + كود/اسم الحساب واسم الطرف والفرع بعد المعرّف مباشرة. */
export function enrichLines(lines: Row[], n: Names, noBranch: string): Row[] {
  return lines.map((l) => {
    const a = n.acc.get(num(l.account_id)); const bid = l.branch_id == null ? null : num(l.branch_id);
    return place(l, { account_code: a?.code ?? "", account_name: a?.name ?? "", party_name: l.party_id == null ? "" : n.party.get(num(l.party_id)) ?? "", branch_name: bid == null ? noBranch : n.shop.get(bid) ?? `#${bid}` });
  });
}
/** يضيف اسم الفرع بعد المعرّف لأي جدول فيه branch_id. */
export function enrichBranch(rows: Row[], n: Names, noBranch: string): Row[] {
  return rows.map((r) => { const bid = r.branch_id == null ? null : num(r.branch_id); return place(r, { branch_name: bid == null ? noBranch : n.shop.get(bid) ?? `#${bid}` }); });
}

// ───────── ميزان المراجعة والأرصدة (القيود المرحّلة فقط) ─────────
export type TbTotals = { openingNet: number; periodDebit: number; periodCredit: number; closingNet: number; balanced: boolean; entries: number; lines: number };
type Acct = { id: number; code: string; name: string; type: string; parent: number | null; isGroup: boolean };
const toAccts = (accounts: Row[]): Acct[] => accounts.map((a) => ({ id: num(a.id), code: str(a.code), name: str(a.name), type: str(a.type), parent: a.parent_id == null ? null : num(a.parent_id), isGroup: a.is_group === true }));
const isPosted = (e: Row): boolean => (e.status == null ? "posted" : str(e.status)) === "posted";
const cmpCode = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });

/** from: بداية الفترة (قبلها = رصيد أول) أو null = من البداية؛ to: نهاية الفترة شاملة. */
export function trialBalance(accounts: Row[], entries: Row[], lines: Row[], from: string | null, to: string, ar: boolean): { rows: Record<string, Cell>[]; totals: TbTotals } {
  const accs = toAccts(accounts); const byId = new Map(accs.map((a) => [a.id, a]));
  const ent = new Map(entries.filter(isPosted).map((e) => [num(e.id), str(e.date)]));
  const own = new Map<number, { o: number; pd: number; pc: number }>();
  let usedLines = 0;
  for (const l of lines) {
    const d = ent.get(num(l.entry_id)); if (d == null || d > to) continue;
    const id = num(l.account_id); const cur = own.get(id) ?? { o: 0, pd: 0, pc: 0 };
    if (from && d < from) cur.o += num(l.debit) - num(l.credit); else { cur.pd += num(l.debit); cur.pc += num(l.credit); }
    own.set(id, cur); usedLines++;
  }
  // تجميع الحسابات الرئيسية من أبنائها
  const tot = new Map<number, { o: number; pd: number; pc: number }>();
  for (const [id, v] of own) {
    let cur: number | null = id; const seen = new Set<number>();
    while (cur != null && !seen.has(cur)) { seen.add(cur); const t = tot.get(cur) ?? { o: 0, pd: 0, pc: 0 }; t.o += v.o; t.pd += v.pd; t.pc += v.pc; tot.set(cur, t); cur = byId.get(cur)?.parent ?? null; }
  }
  const depth = (a: Acct): number => { let d = 0; let p = a.parent; const seen = new Set<number>(); while (p != null && !seen.has(p)) { seen.add(p); d++; p = byId.get(p)?.parent ?? null; } return d; };
  const rows: Record<string, Cell>[] = [];
  for (const a of [...accs].sort((x, y) => cmpCode(x.code, y.code))) {
    const v = tot.get(a.id); if (!v) continue;
    const closing = v.o + v.pd - v.pc;
    if (Math.abs(v.o) + Math.abs(v.pd) + Math.abs(v.pc) + Math.abs(closing) < 0.005) continue;
    const signed = a.type === "asset" || a.type === "expense" ? closing : -closing;
    rows.push({
      account_code: a.code, account_name: a.name, account_type: accTypeLabel(a.type, ar), level: depth(a), is_group: a.isGroup,
      opening_debit: r2(Math.max(v.o, 0)), opening_credit: r2(Math.max(-v.o, 0)), period_debit: r2(v.pd), period_credit: r2(v.pc),
      closing_debit: r2(Math.max(closing, 0)), closing_credit: r2(Math.max(-closing, 0)), balance: r2(signed),
    });
  }
  let o = 0, pd = 0, pc = 0; for (const v of own.values()) { o += v.o; pd += v.pd; pc += v.pc; }
  const totals: TbTotals = { openingNet: r2(o), periodDebit: r2(pd), periodCredit: r2(pc), closingNet: r2(o + pd - pc), balanced: Math.abs(o + pd - pc) < 0.005 && Math.abs(pd - pc + o) < 0.005, entries: ent.size, lines: usedLines };
  return { rows, totals };
}

/** أرصدة تراكمية حتى تاريخ `to` لكل (حساب فرعي × فرع). */
export function branchBalances(accounts: Row[], entries: Row[], lines: Row[], to: string, n: Names, noBranch: string, ar: boolean): Record<string, Cell>[] {
  const accs = new Map(toAccts(accounts).map((a) => [a.id, a]));
  const ent = new Map(entries.filter(isPosted).map((e) => [num(e.id), str(e.date)]));
  const m = new Map<string, { a: number; b: number | null; d: number; c: number }>();
  for (const l of lines) {
    const d = ent.get(num(l.entry_id)); if (d == null || d > to) continue;
    const a = num(l.account_id); const b = l.branch_id == null ? null : num(l.branch_id); const k = `${a}|${b ?? ""}`;
    const cur = m.get(k) ?? { a, b, d: 0, c: 0 }; cur.d += num(l.debit); cur.c += num(l.credit); m.set(k, cur);
  }
  return [...m.values()].filter((x) => accs.has(x.a)).sort((x, y) => cmpCode(accs.get(x.a)!.code, accs.get(y.a)!.code) || (x.b ?? 0) - (y.b ?? 0)).map((x) => {
    const a = accs.get(x.a)!; const net = x.d - x.c;
    return { account_code: a.code, account_name: a.name, account_type: accTypeLabel(a.type, ar), branch_name: x.b == null ? noBranch : n.shop.get(x.b) ?? `#${x.b}`, debit_total: r2(x.d), credit_total: r2(x.c), balance: r2(a.type === "asset" || a.type === "expense" ? net : -net) };
  });
}

/** أرصدة العملاء والموردين من حساب الذمة الخاص بكل طرف حتى `to`. الأطراف الفرعية بلا حساب تُحتسب ضمن حساب مركزها. */
export function partyBalances(parties: Row[], accounts: Row[], entries: Row[], lines: Row[], to: string, ar: boolean): Record<string, Cell>[] {
  const accs = new Map(toAccts(accounts).map((a) => [a.id, a]));
  const ent = new Map(entries.filter(isPosted).map((e) => [num(e.id), str(e.date)]));
  const sums = new Map<number, { d: number; c: number }>();
  for (const l of lines) { const d = ent.get(num(l.entry_id)); if (d == null || d > to) continue; const a = num(l.account_id); const s = sums.get(a) ?? { d: 0, c: 0 }; s.d += num(l.debit); s.c += num(l.credit); sums.set(a, s); }
  const out: Record<string, Cell>[] = [];
  for (const p of parties) {
    if (p.account_id == null) continue; const aid = num(p.account_id); const s = sums.get(aid) ?? { d: 0, c: 0 }; const net = s.d - s.c; const a = accs.get(aid);
    const supplier = str(p.type) === "supplier";
    out.push({
      party_id: num(p.id), party_name: str(p.name), type: ar ? (supplier ? "مورد" : "عميل") : str(p.type), tax_number: str(p.tax_number), account_code: a?.code ?? "", account_name: a?.name ?? "",
      debit_total: r2(s.d), credit_total: r2(s.c), balance: r2(supplier ? -net : net), balance_side: Math.abs(net) < 0.005 ? "—" : net > 0 ? (ar ? "مدين" : "Debit") : ar ? "دائن" : "Credit",
    });
  }
  return out.sort((x, y) => Math.abs(num(y.balance)) - Math.abs(num(x.balance)));
}

// ───────── بنود المستندات (سطر لكل بند) ─────────
export type DocSource = { label: string; rows: Row[]; noKey: string; yearKey: string; partyKey: string };
export function docItems(sources: DocSource[], n: Names, noBranch: string): Record<string, Cell>[] {
  const out: Record<string, Cell>[] = [];
  for (const s of sources) for (const r of s.rows) {
    const items = Array.isArray(r.items) ? (r.items as Row[]) : []; const bid = r.branch_id == null ? null : num(r.branch_id);
    items.forEach((it, i) => out.push({
      doc_type: s.label, doc_no: `${str(r[s.noKey])}/${str(r[s.yearKey])}`, date: str(r.date), branch_name: bid == null ? noBranch : n.shop.get(bid) ?? `#${bid}`, party_name: str(r[s.partyKey]),
      line_no: i + 1, description: str(it.description), product_code: str(it.product_code), qty: num(it.qty), unit_price: num(it.unit_price), discount_amount: num(it.discount_amount), line_total: num(it.line_total),
    }));
  }
  return out;
}

// ───────── ورقة التعريف ─────────
export type ReadmeInfo = {
  ar: boolean; orgName: string; generatedAt: string; from: string | null; to: string;
  sheets: { name: string; rows: number; note?: string }[]; checks: { label: string; value: string }[]; notes: string[];
};
export function buildReadme(i: ReadmeInfo): Cell[][] {
  const t = (en: string, ar: string): string => (i.ar ? ar : en);
  const out: Cell[][] = [[t("Item", "البند"), t("Value", "القيمة"), t("Note", "ملاحظة")]];
  out.push([t("Company", "المنشأة"), i.orgName, null], [t("Exported at (Riyadh)", "وقت التصدير (الرياض)"), i.generatedAt, null],
    [t("Period", "الفترة"), i.from ? `${i.from} → ${i.to}` : t(`All dates → ${i.to}`, `كل التواريخ → ${i.to}`), t("Applies to dated sheets; balances are cumulative to the end date.", "تنطبق على الأوراق المؤرخة؛ والأرصدة تراكمية حتى تاريخ النهاية.")]);
  out.push([null, null, null], [t("Control checks", "فحوص المطابقة"), null, null]);
  for (const c of i.checks) out.push([c.label, c.value, null]);
  out.push([null, null, null], [t("Sheet", "الورقة"), t("Rows", "الصفوف"), t("Note", "ملاحظة")]);
  for (const s of i.sheets) out.push([s.name, s.rows, s.note ?? null]);
  if (i.notes.length) { out.push([null, null, null], [t("Notes", "ملاحظات"), null, null]); for (const x of i.notes) out.push([x, null, null]); }
  return out;
}
