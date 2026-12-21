// =============================================================
// exportRun.ts — تجميع مصنف Excel كاملًا (قراءة فقط). يُستدعى من الصفحة؛ لا يكتب في قاعدة البيانات.
// =============================================================
import * as XLSX from "xlsx";
import { fetchAllRows, fetchLinesForEntries, fetchProductsForShops } from "./exportApi";
import { branchBalances, buildNames, buildReadme, colWidths, docItems, enrichBranch, enrichLines, labelHeader, partyBalances, trialBalance, type DocSource } from "./exportBook";
import { flattenRow, sheetName, toAoa, type Cell, type DatasetKey } from "./exportLogic";

type Row = Record<string, unknown>;
export type RunParams = { orgId: number; orgName: string; from: string; to: string; allDates: boolean; ar: boolean; sel: Record<DatasetKey, boolean> };
export type RunResult = { wb: XLSX.WorkBook; notes: string[]; sheets: number };

const SAFE_UNIT_COLS = "id,organization_id,branch_id,environment,status,egs_serial,icv_last,pih_last,activated_at,created_at,updated_at";
const inRange = (r: Row, from: string | null, to: string): boolean => { const d = typeof r.date === "string" ? r.date.slice(0, 10) : null; return d == null || ((!from || d >= from) && d <= to); };
const riyadhStamp = (): string => new Date(Date.now() + 3 * 3600000).toISOString().replace("T", " ").slice(0, 16);

export async function buildWorkbook(p: RunParams): Promise<RunResult> {
  const { ar, sel, orgId } = p; const t = (en: string, a: string): string => (ar ? a : en);
  const noBranch = t("(no branch)", "(بدون فرع)"); const from = p.allDates ? null : p.from; const to = p.to;
  const wb = XLSX.utils.book_new(); const notes: string[] = []; const sheets: { name: string; rows: number; note?: string }[] = []; const checks: { label: string; value: string }[] = []; const rnotes: string[] = [];

  const addAoa = (key: string, aoa: Cell[][], rows: number, note?: string): void => {
    const lab = labelHeader(aoa, ar); const ws = XLSX.utils.aoa_to_sheet(lab as unknown as unknown[][]);
    ws["!cols"] = colWidths(lab).map((wch) => ({ wch })); if (lab[0]?.length) ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(lab.length - 1, 0), c: lab[0].length - 1 } }) };
    (ws as unknown as { "!views"?: unknown[] })["!views"] = [{ rightToLeft: ar }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName(key)); sheets.push({ name: key, rows, note });
  };
  const addRows = (key: string, rows: Row[], skip: string[] = [], note?: string): void => addAoa(key, toAoa(rows.map((r) => flattenRow(r, skip))), rows.length, note);
  const addFlat = (key: string, rows: Record<string, Cell>[], note?: string): void => addAoa(key, toAoa(rows), rows.length, note);
  const get = async (table: string, opts: { select?: string; order?: string } = {}, optional = false): Promise<{ rows: Row[]; ok: boolean }> => {
    const r = await fetchAllRows(table, orgId, opts);
    if (r.error) { if (!optional) notes.push(r.error); return { rows: [], ok: false }; }
    if (r.truncated) { notes.push(`${table}: truncated`); rnotes.push(t(`Sheet source ${table} hit the safety cap and is incomplete.`, `مصدر ${table} بلغ السقف الأمني فالبيانات ناقصة.`)); }
    return { rows: r.rows, ok: true };
  };

  // مراجع الأسماء والحسابات (تُقرأ دائمًا لأنها أساس الأسماء والأرصدة)
  const accounts = (await get("gl_accounts", { order: "code" })).rows; const parties = (await get("gl_parties")).rows; const shops = (await get("shops")).rows;
  const names = buildNames(accounts, parties, shops);

  // كل القيود حتى تاريخ النهاية + أسطرها مرة واحدة (للأرصدة وللأوراق)
  const needBal = sel.trial || sel.branchBal || sel.partyBal; const needEntries = needBal || sel.entries || sel.lines;
  let entries: Row[] = []; let lines: Row[] = [];
  if (needEntries) {
    const e = await get("gl_journal_entries", { order: "id" }); entries = e.rows.filter((x) => typeof x.date !== "string" || x.date.slice(0, 10) <= to);
    if (e.ok && (sel.lines || needBal)) { const l = await fetchLinesForEntries(entries.map((x) => Number(x.id)).filter(Number.isFinite)); if (l.error) notes.push(l.error); else lines = l.rows; }
  }
  const periodEntries = entries.filter((x) => inRange(x, from, to)); const beforeCount = from ? entries.filter((x) => typeof x.date === "string" && x.date.slice(0, 10) < from).length : 0;
  const periodIds = new Set(periodEntries.map((x) => Number(x.id)));

  if (sel.trial) {
    const tb = trialBalance(accounts, entries, lines, from, to, ar);
    const rows = tb.rows.map((r) => r as Record<string, Cell>);
    const sum = (k: string): number => Math.round(rows.filter((r) => !((r.is_group as boolean) === true)).reduce((a, r) => a + Number(r[k] ?? 0), 0) * 100) / 100;
    addFlat("trial_balance", [...rows, { account_code: t("TOTAL (leaf accounts)", "الإجمالي (الحسابات الفرعية)"), opening_debit: sum("opening_debit"), opening_credit: sum("opening_credit"), period_debit: sum("period_debit"), period_credit: sum("period_credit"), closing_debit: sum("closing_debit"), closing_credit: sum("closing_credit") }], t("Posted entries only; group accounts roll up their children.", "القيود المرحّلة فقط؛ الحسابات الرئيسية مجمّعة من أبنائها."));
    checks.push({ label: t("Posted entries used", "القيود المرحّلة المستخدمة"), value: String(tb.totals.entries) }, { label: t("Period debit = credit", "مدين الفترة = دائن الفترة"), value: `${tb.totals.periodDebit} / ${tb.totals.periodCredit}` },
      { label: t("Trial balance balanced", "الميزان متوازن"), value: tb.totals.balanced ? t("Yes", "نعم") : t("NO — review", "لا — راجع") });
    if (!tb.totals.balanced) rnotes.push(t("The trial balance does not balance: check the data before relying on it.", "الميزان غير متوازن: افحص البيانات قبل الاعتماد عليه."));
  }
  if (sel.branchBal) { const r = branchBalances(accounts, entries, lines, to, names, noBranch, ar); addFlat("balances_by_branch", r, t("Cumulative to the end date, per leaf account and branch.", "تراكمي حتى تاريخ النهاية لكل حساب وفرع.")); }
  if (sel.partyBal) { const r = partyBalances(parties, accounts, entries, lines, to, ar); addFlat("party_balances", r, t("From each party's own ledger account; sub-parties without an account roll into their center's account.", "من حساب كل طرف؛ والأطراف الفرعية بلا حساب تُحتسب ضمن حساب مركزها.")); }
  if (sel.accounts) addRows("accounts", accounts);
  if (sel.parties) addRows("parties", parties);
  if (sel.entries) addRows("entries", periodEntries);
  if (sel.lines) addFlat("lines", enrichLines(lines.filter((l) => periodIds.has(Number(l.entry_id))), names, noBranch).map((r) => flattenRow(r)));
  if (from) rnotes.push(t(`${beforeCount} journal entries dated before ${from} are not in the entries/lines sheets (they are inside the opening balances).`, `${beforeCount} قيد قبل ${from} غير ظاهر في ورقتي القيود والأسطر (وهو داخل الرصيد الافتتاحي).`));

  // المستندات
  const docs: DocSource[] = []; const dated = async (key: DatasetKey, table: string, sheet: string, src: Omit<DocSource, "rows">, need = false): Promise<void> => {
    if (!sel[key] && !need) return; const r = await get(table, { order: "id" }, true); const rows = r.rows.filter((x) => inRange(x, from, to));
    if (sel[key]) addFlat(sheet, enrichBranch(rows, names, noBranch).map((x) => flattenRow(x, [])));
    docs.push({ ...src, rows });
  };
  const needItems = sel.items;
  await dated("sales", "gl_sales_invoices", "sales", { label: t("Sales invoice", "فاتورة مبيعات"), noKey: "invoice_no", yearKey: "invoice_year", partyKey: "customer_name" }, needItems);
  await dated("purchases", "gl_purchase_invoices", "purchases", { label: t("Purchase invoice", "فاتورة مشتريات"), noKey: "invoice_no", yearKey: "invoice_year", partyKey: "supplier_name" }, needItems);
  await dated("salesReturns", "gl_sales_returns", "sales_returns", { label: t("Sales return", "مرتجع مبيعات"), noKey: "return_no", yearKey: "return_year", partyKey: "customer_name" }, needItems);
  await dated("debitNotes", "gl_sales_debit_notes", "debit_notes", { label: t("Debit note", "إشعار مدين"), noKey: "debit_no", yearKey: "debit_year", partyKey: "customer_name" }, needItems);
  await dated("purchaseReturns", "gl_purchase_returns", "purchase_returns", { label: t("Purchase return", "مرتجع مشتريات"), noKey: "return_no", yearKey: "return_year", partyKey: "supplier_name" }, needItems);
  if (sel.items) { const r = docItems(docs, names, noBranch); addFlat("document_items", r.map((x) => flattenRow(x))); }

  if (sel.payments) {
    const a = await get("gl_sales_payments", {}, true); const b = await get("gl_supplier_payments", {}, true);
    if (a.ok) addFlat("customer_payments", a.rows.map((x) => flattenRow(x))); if (b.ok) addFlat("supplier_payments", b.rows.map((x) => flattenRow(x)));
  }
  if (sel.zatca) {
    const d = await get("zatca_documents", { order: "id" }, true); if (d.ok) addFlat("zatca_documents", enrichBranch(d.rows, names, noBranch).map((x) => flattenRow(x)));
    const u = await get("zatca_units", { select: SAFE_UNIT_COLS }, true); if (u.ok) addFlat("zatca_units", enrichBranch(u.rows, names, noBranch).map((x) => flattenRow(x)), t("Secrets and certificates are never exported.", "الأسرار والشهادات لا تُصدَّر أبدًا."));
  }
  if (sel.treasuries) { const r = await get("gl_treasuries", {}, true); if (r.ok) addFlat("treasuries", enrichBranch(r.rows, names, noBranch).map((x) => flattenRow(x))); }
  if (sel.branches) addRows("branches", shops.map((s) => { const { print_prefs: _p, ...rest } = s as Row; void _p; return rest; }), []);
  if (sel.warehouses) { const r = await get("warehouses", {}, true); if (r.ok) addFlat("warehouses", enrichBranch(r.rows, names, noBranch).map((x) => flattenRow(x))); }
  if (sel.assets) { const r = await get("gl_assets", {}, true); if (r.ok) addFlat("assets", enrichBranch(r.rows, names, noBranch).map((x) => flattenRow(x))); }
  if (sel.stockMoves) { const r = await get("gl_stock_moves", { order: "id" }, true); if (r.ok) addFlat("stock_moves", enrichBranch(r.rows.filter((x) => inRange(x, from, to)), names, noBranch).map((x) => flattenRow(x))); }
  if (sel.endCustomers) { const r = await get("gl_end_customers", {}, true); if (r.ok) addRows("end_customers", r.rows); }
  if (sel.products) {
    const orgShops = shops.map((s) => Number(s.id)).filter(Number.isFinite); const r = await fetchProductsForShops(orgShops);
    if (r.error) notes.push(r.error); else { addFlat("products", enrichBranch(r.rows, names, noBranch).map((x) => flattenRow(x)), t("Products of branches belonging to this organization.", "أصناف الفروع التابعة لهذه المنشأة.")); if (r.truncated) notes.push("products: truncated"); }
  }

  // ورقة التعريف أولًا
  const readme = XLSX.utils.aoa_to_sheet(buildReadme({ ar, orgName: p.orgName, generatedAt: riyadhStamp(), from, to, sheets, checks, notes: [...rnotes, ...notes.map((n) => t(`Warning: ${n}`, `تنبيه: ${n}`))] }) as unknown as unknown[][]);
  readme["!cols"] = [{ wch: 38 }, { wch: 40 }, { wch: 60 }]; (readme as unknown as { "!views"?: unknown[] })["!views"] = [{ rightToLeft: ar }];
  XLSX.utils.book_append_sheet(wb, readme, t("README", "تعريف")); wb.SheetNames.unshift(wb.SheetNames.pop() as string);
  return { wb, notes, sheets: sheets.length };
}
