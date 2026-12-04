// =============================================================
// localAssistant.ts — مساعد منشئ التقارير المحلي: يحلل السؤال (عربي/إنجليزي) بكلمات مفتاحية داخل المتصفح
// ويبني إعداد التقرير. بلا شبكة ولا تكلفة ولا إرسال أي بيانات. دوال نقية.
// =============================================================
import { COUNT_KEY, defaultCfg, type Agg, type ChartType, type Cfg, type DateGroup, type Field } from "./builderLogic";
import { ASSISTANT_RANGES, cleanQuestion, sanitizeReply, type AssistantRange, type AssistantReply, type SrcLite } from "./assistantLogic";

/** توحيد النص: أرقام هندية → لاتينية، حروف صغيرة، همزات، ياء، تاء مربوطة، حذف التشكيل. */
export function norm(s: string): string {
  return s.normalize("NFKC").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[ً-ٟـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").toLowerCase();
}
const has = (n: string, words: string[]): boolean => words.some((w) => n.includes(norm(w)));
const firstIdx = (n: string, words: string[]): number => { let m = -1; for (const w of words) { const i = n.indexOf(norm(w)); if (i >= 0 && (m < 0 || i < m)) m = i; } return m; };

// مرادفات الحقول (مفتاح الحقل → كلمات)
const DIM_WORDS: Record<string, string[]> = {
  branch: ["فرع", "فروع", "branch"], customer: ["عميل", "عملاء", "زبون", "customer", "client"], supplier: ["مورد", "موردين", "supplier", "vendor"],
  product: ["صنف", "اصناف", "منتج", "منتجات", "product", "item"], name: ["صنف", "اصناف", "منتج", "منتجات", "product", "item"],
  category: ["تصنيف", "فئه", "فئات", "category"], brand: ["ماركه", "علامه", "brand"], payment: ["نوع الدفع", "طريقه الدفع", "دفع", "payment"],
  account: ["حساب", "حسابات", "account"], type: ["نوع الحساب", "account type"], move_type: ["نوع الحركه", "حركه", "movement"], kind: ["نوع", "kind"],
  salesperson: ["مندوب", "مناديب", "مندوبين", "salesperson", "salesman", "rep"], entry_type: ["مصدر", "source"], party: ["طرف", "اطراف", "party"], center: ["مركز", "center"],
};
const MEAS_WORDS: Record<string, string[]> = {
  total: ["اجمالي", "total"], subtotal: ["صافي", "net"], tax: ["ضريبه", "tax", "vat"], qty: ["كميه", "كميات", "quantity", "qty"], quantity: ["كميه", "كميات", "رصيد", "quantity", "qty"],
  net: ["اجمالي السطر", "line total"], cost: ["تكلفه", "cost"], value: ["قيمه", "value"], amount: ["مبلغ", "amount"], paid: ["مدفوع", "paid"], due: ["متبقي", "مستحق", "due", "remaining"],
  debit: ["مدين", "debit"], credit: ["دائن", "credit"],
};
const SRC_WORDS: [string, string[]][] = [
  ["sales_items", ["اصناف المبيعات", "الاكثر مبيعا", "اكثر الاصناف مبيعا", "اكثر منتج", "items sold", "best sell", "top product", "best-sell"]],
  ["stock_moves", ["حركات المخزون", "حركه المخزون", "حركات", "movements", "stock moves"]],
  ["expenses", ["مصروف", "مصاريف", "expense"]],
  ["journal", ["قيود", "قيد ", "journal"]],
  ["purchases", ["مشتريات", "شراء", "purchase", "supplier invoices"]],
  ["inventory", ["مخزون", "رصيد", "جرد", "inventory", "stock"]],
  ["sales", ["مبيعات", "بيع", "ايراد", "فواتير", "sales", "revenue", "sold"]],
];
const CHART_WORDS: [ChartType, string[]][] = [
  ["donut", ["دونت", "donut", "doughnut"]], ["pie", ["دائري", "دايره", "pie"]], ["scatter", ["مبعثر", "scatter"]], ["area", ["مساحه", "area"]],
  ["line", [" خط ", " line ", "اتجاه", "تطور", "trend", "over time"]], ["column", ["اعمده", "عمودي", "column", "columns"]], ["bar", ["شريطي", "افقي", " bar ", " bars "]],
  ["table", ["جدول", "table", "تفاصيل", "list"]], ["kpi", ["مؤشر", "kpi", "بطاقه"]],
];
const RANGE_WORDS: [AssistantRange, string[]][] = [
  ["prev_month", ["الشهر الماضي", "الشهر السابق", "last month", "previous month"]], ["last_year", ["السنه الماضيه", "العام الماضي", "السنه السابقه", "last year", "previous year"]],
  ["quarter", [" ربع ", "quarter"]], ["year", ["هذه السنه", "هذا العام", "السنه الحاليه", "this year", "ytd", "سنوي"]], ["month", ["هذا الشهر", "الشهر الحالي", "this month", "current month"]],
];
const TIME_WORDS: { g: DateGroup; w: string[] }[] = [
  { g: "day", w: ["يومي", "يوميا", "كل يوم", "daily", "per day", "by day"] }, { g: "year", w: ["سنوي", "سنويا", "كل سنه", "yearly", "per year", "by year", "annual"] },
  { g: "month", w: ["شهري", "شهريا", "كل شهر", "حسب الشهر", "monthly", "per month", "by month", "over time", "trend", "اتجاه", "تطور", "بمرور"] },
];

const fieldHit = (n: string, fields: Field[], map: Record<string, string[]>, measure: boolean): Field | null => {
  let best: { f: Field; i: number } | null = null;
  for (const f of fields) {
    if (!!f.measure !== measure || f.type === "date") continue;
    const words = [...(map[f.key] ?? []), f.en, f.ar];
    const i = firstIdx(n, words); if (i >= 0 && (!best || i < best.i)) best = { f, i };
  }
  return best?.f ?? null;
};

export function parseQuestion(question: string, srcs: SrcLite[], lang: "ar" | "en"): AssistantReply | null {
  const q = cleanQuestion(question); if (!q) return null;
  const n = " " + norm(q) + " ";

  // المصدر
  let srcId: string | null = null;
  for (const [id, ws] of SRC_WORDS) { if (has(n, ws)) { srcId = id; break; } }
  if (srcId === "sales" && has(n, ["صنف", "اصناف", "منتج", "منتجات", "product", "item"])) srcId = "sales_items";
  if (srcId === "journal" && has(n, ["مصروف", "مصاريف", "expense"])) srcId = "expenses";
  const src = srcs.find((s) => s.id === srcId); if (!src) return null;
  const base: Cfg = defaultCfg(src.id, src.fields);
  const cfg: Cfg = { ...base, dim: "" };

  // نوع الرسم
  let chart: ChartType | null = null;
  for (const [c, ws] of CHART_WORDS) { if (has(n, ws)) { chart = c; break; } }
  // الزمن
  const time = TIME_WORDS.find((t) => has(n, t.w)) ?? null;
  const dateField = src.fields.find((f) => f.type === "date") ?? null;

  // البعد
  const dimF = fieldHit(n, src.fields, DIM_WORDS, false);
  const byWord = /(^|\s)(كل|لكل|حسب|per|by|each)\s/.test(n);
  if (dimF && !(time && !byWord && (chart === "line" || chart === "area")) ) cfg.dim = dimF.key;
  else if (time && dateField) { cfg.dim = dateField.key; cfg.dateGroup = time.g; }
  else if (dimF) cfg.dim = dimF.key;
  if (cfg.dim === dateField?.key && time) cfg.dateGroup = time.g;

  // القياس والدالة
  const count = has(n, ["عدد", "كم عدد", "count", "how many", "number of"]);
  const measF = fieldHit(n, src.fields, MEAS_WORDS, true);
  if (count) { cfg.meas = COUNT_KEY; cfg.agg = "COUNT"; }
  else if (measF) cfg.meas = measF.key;
  else if (src.fields.some((f) => f.measure && f.key === "total")) cfg.meas = "total";
  let agg: Agg = "SUM";
  if (has(n, ["متوسط", "معدل", "average", "avg", "mean"])) agg = "AVG"; else if (has(n, ["اقل قيمه", "minimum", " min "])) agg = "MIN"; else if (has(n, ["اعلي قيمه", "اعلى قيمه", "maximum", " max "])) agg = "MAX";
  if (cfg.meas !== COUNT_KEY) cfg.agg = agg;

  // أعلى/أقل N
  const topM = n.match(/(?:اعلي|اعلى|اكثر|افضل|اكبر|top|best|highest|first)\s*(\d{1,3})/); const botM = n.match(/(?:اقل|اصغر|اضعف|bottom|lowest|worst)\s*(\d{1,3})/);
  if (topM) { cfg.topN = Number(topM[1]); cfg.sortDir = "desc"; } else if (botM) { cfg.topN = Number(botM[1]); cfg.sortDir = "asc"; }
  else if (has(n, ["الاقل", "اقل ", "lowest", "bottom"])) cfg.sortDir = "asc";

  // نوع الرسم الافتراضي
  const wantsTotalOnly = !dimF && !time && !byWord && has(n, ["اجمالي", "مجموع", " كم ", "total", "sum of", "how much"]);
  if (chart) cfg.chart = chart;
  else if (cfg.dim === dateField?.key) cfg.chart = "line";
  else if (wantsTotalOnly) cfg.chart = "kpi";
  else cfg.chart = "bar";
  if (cfg.chart === "kpi") cfg.dim = "";
  else if (!cfg.dim) { cfg.dim = base.dim; if (!chart && cfg.dim === dateField?.key) cfg.chart = "line"; }

  // الفترة
  let range: AssistantRange | null = null;
  for (const [r, ws] of RANGE_WORDS) { if (ASSISTANT_RANGES.includes(r) && has(n, ws)) { range = r; break; } }

  const dl = srcs.find((s) => s.id === cfg.srcId)!; const dimName = cfg.dim ? dl.fields.find((f) => f.key === cfg.dim) : null; const mName = cfg.meas === COUNT_KEY ? null : dl.fields.find((f) => f.key === cfg.meas);
  const explanation = lang === "ar"
    ? `المصدر: ${dl.ar}${dimName ? ` — حسب: ${dimName.ar}` : ""} — ${cfg.meas === COUNT_KEY ? "العدد" : `القياس: ${mName?.ar ?? ""}`} — الرسم: ${cfg.chart}${range ? " — فترة محدّدة" : ""}`
    : `Source: ${dl.en}${dimName ? ` — by: ${dimName.en}` : ""} — ${cfg.meas === COUNT_KEY ? "count" : `measure: ${mName?.en ?? ""}`} — chart: ${cfg.chart}${range ? " — period set" : ""}`;
  return sanitizeReply({ cfg, range, explanation }, srcs);
}
