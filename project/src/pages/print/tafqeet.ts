// =============================================================
// src/pages/print/tafqeet.ts
// المبلغ كتابةً (تفقيط) بالعربية والإنجليزية — دوال نقية قابلة للاختبار.
// يعمل بالهللات (أعداد صحيحة) لتجنّب أخطاء الفاصلة العشرية. الحد الأقصى: أقل من تريليون.
// =============================================================

type Unit = { f?: number; one: string; two: string; few: string; many: string; sub: { one: string; two: string; few: string; many: string }; en: [string, string]; enSub: [string, string] };

const CURRENCIES: Record<string, Unit> = {
  SAR: { one: "ريال سعودي واحد", two: "ريالان سعوديان", few: "ريالات سعودية", many: "ريالاً سعودياً", sub: { one: "هللة واحدة", two: "هللتان", few: "هللات", many: "هللة" }, en: ["Saudi Riyal", "Saudi Riyals"], enSub: ["Halala", "Halalas"] },
  EGP: { one: "جنيه مصري واحد", two: "جنيهان مصريان", few: "جنيهات مصرية", many: "جنيهاً مصرياً", sub: { one: "قرش واحد", two: "قرشان", few: "قروش", many: "قرشاً" }, en: ["Egyptian Pound", "Egyptian Pounds"], enSub: ["Piastre", "Piastres"] },
  AED: { one: "درهم إماراتي واحد", two: "درهمان إماراتيان", few: "دراهم إماراتية", many: "درهماً إماراتياً", sub: { one: "فلس واحد", two: "فلسان", few: "فلوس", many: "فلساً" }, en: ["UAE Dirham", "UAE Dirhams"], enSub: ["Fils", "Fils"] },
  USD: { one: "دولار أمريكي واحد", two: "دولاران أمريكيان", few: "دولارات أمريكية", many: "دولاراً أمريكياً", sub: { one: "سنت واحد", two: "سنتان", few: "سنتات", many: "سنتاً" }, en: ["US Dollar", "US Dollars"], enSub: ["Cent", "Cents"] },
  QAR: { one: "ريال قطري واحد", two: "ريالان قطريان", few: "ريالات قطرية", many: "ريالاً قطرياً", sub: { one: "درهم واحد", two: "درهمان", few: "دراهم", many: "درهماً" }, en: ["Qatari Riyal", "Qatari Riyals"], enSub: ["Dirham", "Dirhams"] },
  KWD: { f: 1000, one: "دينار كويتي واحد", two: "ديناران كويتيان", few: "دنانير كويتية", many: "ديناراً كويتياً", sub: { one: "فلس واحد", two: "فلسان", few: "فلوس", many: "فلساً" }, en: ["Kuwaiti Dinar", "Kuwaiti Dinars"], enSub: ["Fils", "Fils"] },
  BHD: { f: 1000, one: "دينار بحريني واحد", two: "ديناران بحرينيان", few: "دنانير بحرينية", many: "ديناراً بحرينياً", sub: { one: "فلس واحد", two: "فلسان", few: "فلوس", many: "فلساً" }, en: ["Bahraini Dinar", "Bahraini Dinars"], enSub: ["Fils", "Fils"] },
  OMR: { f: 1000, one: "ريال عماني واحد", two: "ريالان عمانيان", few: "ريالات عمانية", many: "ريالاً عمانياً", sub: { one: "بيسة واحدة", two: "بيستان", few: "بيسات", many: "بيسة" }, en: ["Omani Rial", "Omani Rials"], enSub: ["Baisa", "Baisa"] },
  JOD: { f: 1000, one: "دينار أردني واحد", two: "ديناران أردنيان", few: "دنانير أردنية", many: "ديناراً أردنياً", sub: { one: "فلس واحد", two: "فلسان", few: "فلوس", many: "فلساً" }, en: ["Jordanian Dinar", "Jordanian Dinars"], enSub: ["Fils", "Fils"] },
};

/** رموز/أسماء شائعة → رمز العملة (ISO). يعالج الرمز المعروض كـ «ر.س» الذي تمرّره الواجهات. */
const CODE_ALIASES: Record<string, string> = { "ر.س": "SAR", "﷼": "SAR", "SR": "SAR", "ج.م": "EGP", "جنيه": "EGP", "LE": "EGP", "E£": "EGP", "د.إ": "AED", "ر.ق": "QAR", "د.ك": "KWD", "د.ب": "BHD", "ر.ع": "OMR", "د.أ": "JOD", "درهم": "AED", "$": "USD", "دولار": "USD" };
export function normalizeCurrency(c: string | null | undefined): string {
  const raw = (c ?? "").trim();
  return CODE_ALIASES[raw] ?? CODE_ALIASES[raw.toUpperCase()] ?? raw.toUpperCase(); // فارغ → فارغ (لا نفترض الريال السعودي)
}
/** رمز ISO إن كانت القيمة (رمزًا معروضًا أو رمز ISO) لعملة معروفة، وإلا null. */
export function knownCurrency(c: string | null | undefined): string | null {
  const code = normalizeCurrency(c);
  return code && CURRENCIES[code] ? code : null;
}
/** عملة المبلغ كتابةً: ما يراه المستخدم على المستند (الرمز المعروض) أولًا، ثم رمز الإعدادات؛ لا افتراض سعودي. */
export function wordsCurrency(displayed: string | null | undefined, configCode?: string | null): string {
  return knownCurrency(displayed) ?? knownCurrency(configCode) ?? "";
}

const MASC = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة"];
const FEM = ["", "واحدة", "اثنتان", "ثلاث", "أربع", "خمس", "ست", "سبع", "ثمان", "تسع", "عشر"];
const TEENS_M = ["", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
const TEENS_F = ["", "إحدى عشرة", "اثنتا عشرة", "ثلاث عشرة", "أربع عشرة", "خمس عشرة", "ست عشرة", "سبع عشرة", "ثماني عشرة", "تسع عشرة"];
const TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const HUND = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

/** 1..999 بالعربية. */
function arGroup(n: number, fem = false): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100); const r = n % 100;
  if (h) parts.push(HUND[h]);
  if (r) {
    if (r <= 10) parts.push((fem ? FEM : MASC)[r]);
    else if (r < 20) parts.push((fem ? TEENS_F : TEENS_M)[r - 10]);
    else {
      const t = Math.floor(r / 10); const o = r % 10;
      if (o) parts.push((fem ? FEM : MASC)[o]);
      parts.push(TENS[t]);
    }
  }
  return parts.join(" و");
}

const SCALES_AR: Array<{ one: string; two: string; few: string; many: string }> = [
  { one: "ألف", two: "ألفان", few: "آلاف", many: "ألفاً" },
  { one: "مليون", two: "مليونان", few: "ملايين", many: "مليوناً" },
  { one: "مليار", two: "ملياران", few: "مليارات", many: "ملياراً" },
];

/** عدد صحيح موجب (< 10^12) بالعربية (مذكّر). */
export function integerToArabic(n: number, fem = false): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e12) throw new RangeError("tafqeet: out of range");
  if (n === 0) return "صفر";
  const groups: number[] = [];
  let x = n; while (x > 0) { groups.push(x % 1000); x = Math.floor(x / 1000); }
  const out: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]; if (!g) continue;
    if (i === 0) { out.push(arGroup(g, fem)); continue; }
    const sc = SCALES_AR[i - 1];
    if (g === 1) out.push(sc.one);
    else if (g === 2) out.push(sc.two);
    else if (g <= 10) out.push(`${arGroup(g)} ${sc.few}`);
    else if (g < 100) out.push(`${arGroup(g)} ${sc.many}`);
    else out.push(`${arGroup(g)} ${sc.one}`);
  }
  return out.join(" و");
}

const EN_ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function enGroup(n: number): string {
  const p: string[] = [];
  const h = Math.floor(n / 100); const r = n % 100;
  if (h) p.push(`${EN_ONES[h]} hundred`);
  if (r) { if (r < 20) p.push(EN_ONES[r]); else p.push(EN_TENS[Math.floor(r / 10)] + (r % 10 ? `-${EN_ONES[r % 10]}` : "")); }
  return p.join(" ");
}
export function integerToEnglish(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e12) throw new RangeError("tafqeet: out of range");
  if (n === 0) return "zero";
  const names = ["", "thousand", "million", "billion"];
  const out: string[] = []; let i = 0; let x = n;
  while (x > 0) { const g = x % 1000; if (g) out.unshift(`${enGroup(g)}${names[i] ? ` ${names[i]}` : ""}`); x = Math.floor(x / 1000); i++; }
  return out.join(" ");
}

const pick = (n: number, u: { one: string; two: string; few: string; many: string }, num: (n: number) => string): string =>
  n === 1 ? u.one : n === 2 ? u.two : n <= 10 ? `${num(n)} ${u.few}` : `${num(n)} ${u.many}`;

/** يحوّل مبلغًا إلى هللات صحيحة بتقريب سليم (يتجنّب 1.005 → 1.00). */
export function toMinor(amount: number, factor = 100): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((Math.abs(amount) + Number.EPSILON) * factor);
}

/** المبلغ كتابةً. مثال: «فقط ألف ومائتان وأربعة وثلاثون ريالاً سعودياً وخمسون هللة لا غير». */
export function amountInWords(amount: number, currency: string, lang: "ar" | "en"): string {
  const code = normalizeCurrency(currency);
  const cur = CURRENCIES[code];
  if (!cur) return ""; // عملة غير معروفة: لا نكتب مبلغًا بتجزئة قد تكون خاطئة
  const f = cur.f ?? 100;
  const minor = toMinor(amount, f);
  const major = Math.floor(minor / f); const sub = minor % f;
  if (lang === "en") {
    const cap = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1);
    const parts: string[] = [];
    if (major || !sub) parts.push(`${integerToEnglish(major)} ${major === 1 ? cur.en[0] : cur.en[1]}`);
    if (sub) parts.push(`${integerToEnglish(sub)} ${sub === 1 ? cur.enSub[0] : cur.enSub[1]}`);
    return `${cap(parts.join(" and "))} only`;
  }
  const p: string[] = [];
  if (major || !sub) p.push(major === 0 ? `صفر ${cur.many.replace(/ا$/, "")}`.trim() : pick(major, cur, (n) => integerToArabic(n)));
  if (sub) p.push(pick(sub, cur.sub, (n) => integerToArabic(n, true)));
  return `فقط ${p.join(" و")} لا غير`;
}
