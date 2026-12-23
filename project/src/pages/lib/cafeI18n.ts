// =============================================================
// src/pages/lib/cafeI18n.ts — طبقة ترجمة مركزية لتقارير «مركز التقارير» (cafeExports).
// القوالب كُتبت بالعربية؛ عند الواجهة الإنجليزية نترجم نصوص العقد (بين الوسوم) المطابقة تمامًا لعبارة معروفة،
// ونقلب الاتجاه. لا نمسّ أي نص لا يطابق القاموس (أسماء الفروع والموردين والملاحظات بيانات لا تُترجم).
// =============================================================

const D: Record<string, string> = {
  // قنوات
  "نقدي": "Cash", "شبكة (مدى)": "Card (Mada)", "كيتا": "Keeta", "هنقرستيشن": "HungerStation", "جاهز": "Jahez", "تحويل بنكي": "Bank transfer", "مرتجع": "Refund", "مرتجع (−)": "Refund (−)",
  // عام
  "الفرع": "Branch", "فرع": "Branch", "التاريخ": "Date", "ملاحظات": "Notes", "ملاحظة": "Note", "الإجمالي": "Total", "المبيعات": "Sales", "الإجمالي العام": "Grand total", "الحالة": "Status", "النوع": "Type", "الصنف": "Item", "البند": "Item",
  "القيمة": "Value", "القيمة الشهرية": "Monthly value", "المؤشر": "Indicator", "الفترة": "Period", "الشهر": "Month", "التقرير": "Report", "المتوسط": "Average", "أعلى يوم": "Highest day", "أقل يوم": "Lowest day",
  "محور": "Mihwar", "منصة محور": "Mihwar platform", "تم إنشاء هذا التقرير آليًا من مركز التقارير": "This report was generated automatically from the Reports Center",
  // تسوية المبيعات
  "تقرير تسوية المبيعات": "Sales reconciliation report", "تقرير تسوية": "Reconciliation report", "عدد الأيام": "Days", "الفعلي": "Actual", "السيستم": "System", "الفرق": "Difference", "قبل الضريبة": "Before VAT", "الضريبة": "VAT",
  "شامل الضريبة": "Incl. VAT", "الخطأ %": "Error %", "نسبة القناة %": "Channel share %", "الإجمالي قبل الضريبة": "Total before VAT", "الإجمالي شامل الضريبة": "Total incl. VAT", "ضريبة القيمة المضافة": "VAT",
  "⚠️ مراجعة": "⚠️ Review",
  "«شامل الضريبة» = التحصيل الفعلي · «قبل الضريبة» = الفعلي ÷": "“Incl. VAT” = actual collection · “Before VAT” = actual ÷",
  // مشتريات
  "تقرير المشتريات": "Purchases report", "المورّد": "Supplier", "رقم الفاتورة": "Invoice no.", "عدد الأصناف": "Items", "طريقة الدفع": "Payment method", "ضريبية": "Taxable", "غير ضريبية": "Non-taxable",
  "عدد الفواتير": "Invoices", "إجمالي الضريبة": "Total VAT", "متوسط الفاتورة": "Average invoice", "التصنيف": "Category", "النسبة %": "Share %", "أخرى": "Other", "نسبة كل تصنيف من إجمالي المشتريات": "Share of each category in total purchases",
  "تسلسل الأسعار": "Price sequence", "أول سعر": "First price", "آخر سعر": "Last price", "أعلى سعر": "Highest price", "الزيادة": "Increase", "% التغيّر": "Change %",
  "يعرض فقط الأصناف التي اشتُريت بأكثر من سعر خلال الفترة (السعر بدون ضريبة = صافي التكلفة).": "Shows only items bought at more than one price in the period (price excl. VAT = net cost).",
  // نقطة التعادل
  "نقطة التعادل والمستهدف": "Break-even and target", "المبيعات الفعلية": "Actual sales", "نقطة التعادل": "Break-even", "نقطة التعادل الشهرية": "Monthly break-even", "نقطة التعادل اليومية": "Daily break-even",
  "المبيعات الشهرية الفعلية": "Actual monthly sales", "المبيعات الشهرية الفعلية (صافي)": "Actual monthly sales (net)", "من بيانات تسوية المبيعات": "From sales reconciliation data", "التكاليف الثابتة الشهرية": "Monthly fixed costs",
  "من صفحة المصروفات الثابتة": "From the fixed expenses page", "التكاليف المتغيرة": "Variable costs", "نسبة التكاليف المتغيرة": "Variable cost ratio", "نسبة التكلفة المتغيرة": "Variable cost ratio", "هامش المساهمة": "Contribution margin",
  "1 − نسبة المتغيرة": "1 − variable ratio", "ثابتة ÷ هامش المساهمة": "fixed ÷ contribution margin", "شهري ÷ 30": "monthly ÷ 30", "الفرق عن التعادل": "Difference from break-even", "مبيعات − متغيرة − ثابتة": "sales − variable − fixed",
  "صافي الربح التقديري": "Estimated net profit", "تحقيق المستهدف": "Target achievement", "مبيعات ÷ المستهدف": "sales ÷ target", "متغيرة ÷ مبيعات": "variable ÷ sales", "سيناريوهات المستهدف فوق نقطة التعادل": "Target scenarios above break-even",
  "السيناريو": "Scenario", "المستهدف": "Target", "المستهدف (Target)": "Target", "حد أدنى": "Minimum", "أساسي": "Base", "حد أعلى": "Maximum", "طلبات واردة للفرع": "Incoming orders to the branch", "طلبات صادرة من الفرع": "Outgoing orders from the branch",
  "مشتريات + تحويل وارد − تحويل صادر": "purchases + transfers in − transfers out", "إجمالي صافي الربح": "Total net profit", "صافي الربح": "Net profit", "تكاليف ثابتة": "Fixed costs", "تكاليف متغيرة": "Variable costs",
  // مالي
  "التقرير المالي": "Financial report", "التقرير المالي الشهري": "Monthly financial report", "قائمة الربح والخسارة": "Profit & loss statement", "أولاً: قائمة الربح والخسارة": "First: Profit & loss statement",
  "ثانياً: نقطة التعادل": "Second: Break-even", "ثالثاً: المصروفات الثابتة الشهرية": "Third: Monthly fixed expenses", "رابعاً: بيانات الموظفين والرواتب": "Fourth: Employees and salaries",
  "إجمالي المبيعات": "Total sales", "صافي المبيعات": "Net sales", "صافي المبيعات بعد خصم الضريبة 15%": "Net sales after 15% VAT", "تكلفة المواد / المشتريات (صافي)": "Cost of materials / purchases (net)",
  "تكلفة الطلبات الواردة (المعمل)": "Cost of incoming orders (factory)", "تحويل صادر (−)": "Transfers out (−)", "إجمالي التكلفة / المشتريات والمعمل": "Total cost / purchases and factory", "عمولات تطبيقات التوصيل": "Delivery app commissions",
  "الرواتب": "Salaries", "إجمالي التكاليف": "Total costs", "صافي الربح / (الخسارة)": "Net profit / (loss)", "هامش الربح": "Profit margin", "هامش %": "Margin %", "مدخلات عمولة التطبيقات": "App commission inputs",
  "إجمالي مبيعات التطبيقات": "Total app sales", "إجمالي العمولة": "Total commission", "إجمالي المصروفات الثابتة": "Total fixed expenses", "الموظف": "Employee", "الراتب الشهري": "Monthly salary", "الوظيفة": "Position",
  "تحويل وارد (مكتمل/جزئي)": "Transfers in (complete/partial)", "تحويل صادر (مكتمل/جزئي)": "Transfers out (complete/partial)", "بلا تغيير": "No change",
  // مجمّع
  "عدد الفروع": "Branches", "إجمالي نقطة التعادل": "Total break-even", "تقرير تسوية المبيعات — عدة فروع": "Sales reconciliation report — multiple branches", "تقرير المشتريات — عدة فروع": "Purchases report — multiple branches",
  "نقطة التعادل — عدة فروع": "Break-even — multiple branches", "التقرير المالي — عدة فروع": "Financial report — multiple branches", "عدة فروع": "multiple branches",
  // أشهر
  "يناير": "January", "فبراير": "February", "مارس": "March", "أبريل": "April", "مايو": "May", "يونيو": "June", "يوليو": "July", "أغسطس": "August", "سبتمبر": "September", "أكتوبر": "October", "نوفمبر": "November", "ديسمبر": "December",
  // رسائل
  "لا توجد تسويات محفوظة ضمن هذه الفترة.": "No saved reconciliations in this period.", "لا توجد فواتير شراء ضمن هذه الفترة.": "No purchase invoices in this period.",
  "لا توجد بيانات كافية لهذا الشهر (مبيعات/مصروفات).": "Not enough data for this month (sales/expenses).", "لا توجد بيانات كافية لهذا الشهر (مبيعات/مشتريات/مصروفات).": "Not enough data for this month (sales/purchases/expenses).",
  "اختر فرعًا واحدًا على الأقل.": "Select at least one branch.", "نوع تقرير غير معروف.": "Unknown report type.", "فضلًا اسمح بالنوافذ المنبثقة (pop-ups) لتصدير الـ PDF.": "Please allow pop-ups to export the PDF.",
  "لا توجد جداول للتصدير في هذا التقرير.": "There are no tables to export in this report.",
};
const KEYS = Object.keys(D).sort((a, b) => b.length - a.length);
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const norm = (s: string): string => s.replace(/\s+/g, " ").trim();

/** يترجم قطعة نص واحدة (بلا وسوم). ما لا يطابق القاموس يبقى كما هو. */
export function trSeg(seg: string): string {
  const m = /^(\s*(?:[·\-—]\s*)*)([\s\S]*?)(\s*[:：]?\s*)$/.exec(seg); if (!m) return seg;
  const [, pre, mid0, post] = m; const mid = norm(mid0);
  if (!mid || !/[ء-ي]/.test(mid)) return seg;
  if (D[mid]) return pre + D[mid] + post;
  // أنماط ديناميكية
  let r: RegExpExecArray | null;
  if ((r = /^الفترة: (.+?) إلى (.+?)( — .+)?$/.exec(mid))) return `${pre}Period: ${r[1]} to ${r[2]}${r[3] ?? ""}${post}`;
  if ((r = /^الشهر: (.+?)( — .+)?$/.exec(mid))) return `${pre}Month: ${r[1]}${r[2] ?? ""}${post}`;
  if ((r = /^تنبيه تغيّر أسعار الأصناف \((\d+) صنف\)$/.exec(mid))) return `${pre}Item price change alert (${r[1]} items)${post}`;
  if ((r = /^تقرير مجمّع — صف لكل فرع \+ إجمالي عام للفروع المختارة \((\d+) فرع\)\. المبالغ بالريال السعودي\.$/.exec(mid))) return `${pre}Consolidated report — one row per branch + a grand total for the selected branches (${r[1]} branches). Amounts in Saudi riyals.${post}`;
  if ((r = /^(ارتفع|انخفض) (.+?) بنسبة (.+?)%$/.exec(mid))) return `${pre}${r[1] === "ارتفع" ? "Up" : "Down"} ${r[2]} (${r[3]}%)${post}`;
  if ((r = /^(تحسّن|تراجع) (.+?) نقطة$/.exec(mid))) return `${pre}${r[1] === "تحسّن" ? "Improved" : "Declined"} ${r[2]} pts${post}`;
  if ((r = /^نسبة العمولة (.+?)%$/.exec(mid))) return `${pre}Commission rate ${r[1]}%${post}`;
  if ((r = /^(.+?) \((.+)\)$/.exec(mid)) && D[r[1]]) return `${pre}${D[r[1]]} (${trSeg(r[2])})${post}`;
  // أجزاء مفصولة بـ « — » (عنوان — اسم الفرع)
  if (mid.includes(" — ")) { const parts = mid.split(" — "); const t = parts.map((p) => (D[p] ?? p)); if (t.some((x, i) => x !== parts[i])) return pre + t.join(" — ") + post; }
  // أشهر داخل نص مركّب «فبراير 2026 و مارس 2026 — …»
  if (MONTHS.some((mn) => mid.includes(mn))) { let o = mid; for (const mn of MONTHS) o = o.split(mn).join(D[mn]); o = o.replace(/ و /g, " & "); const t2 = o.split(" — ").map((p) => D[p] ?? p).join(" — "); return pre + t2 + post; }
  // «اسم تقرير — سابقة»: عنوان قاموسي يتبعه اسم فرع
  for (const k of KEYS) if (mid.startsWith(k + " — ")) return pre + D[k] + mid.slice(k.length) + post;
  return seg;
}

/** يحوّل HTML التقرير لغةً واتجاهًا. العربية = كما هو. */
export function localizeHtml(html: string, ar: boolean): string {
  if (ar) return html;
  const flipped = html.replace(/dir="rtl"/g, 'dir="ltr"').replace(/text-align:right/g, "text-align:@@").replace(/text-align:left/g, "text-align:right").replace(/text-align:@@/g, "text-align:left");
  return flipped.replace(/>([^<>]+)</g, (_m, seg: string) => `>${trSeg(seg)}<`);
}
/** نص عادي (عنوان/رسالة). */
export function localizeText(s: string, ar: boolean): string { return ar ? s : trSeg(s); }
/** اسم الملف: كلمات الأسماء الإنجليزية عند الواجهة الإنجليزية (الشرطة السفلية تفصل الأجزاء). */
const FILE: Record<string, string> = { "تسوية": "reconciliation", "مشتريات": "purchases", "التعادل": "breakeven", "التقرير": "financial", "المالي": "report", "عدة": "multi", "فروع": "branches", "فرع": "branch" };
export function localizeFile(name: string, ar: boolean): string { return ar ? name : name.split("_").map((x) => FILE[x] ?? x).join("_"); }
