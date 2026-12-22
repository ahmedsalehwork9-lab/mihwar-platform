// =============================================================
// src/pages/inventory/quality/categorizeLogic.ts — اقتراح تصنيف الصنف من اسمه (قطع غيار الشاحنات/السيارات). دوال نقية.
// الأولوية للقاعدة الأولى المطابقة. الكلمات الغامضة تُترك بلا تصنيف عمدًا ليُصنَّف يدويًا بدل تخمين خاطئ.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";

export type CatRule = { ar: string; en: string; words: string[] };

// الترتيب مهم: الإضاءة قبل الفرامل (لمبة فرامل)، والفرامل قبل الزيوت (زيت فرامل)، والفلاتر قبل التبريد (فلتر مكيف).
export const CAT_RULES: CatRule[] = [
  { ar: "كهرباء وإضاءة", en: "Electrical & lighting", words: ["لمبه", "كشاف", "نور", "فانوس", "دينمو", "سلف", "حساس", "بطاريه", "فيوز", "ريليه", "ريلي", "بوبينه", "طرمبه كهرباء", "ضفيره", "مفتاح كهرباء"] },
  { ar: "فلاتر", en: "Filters", words: ["فلتر", "فلاتر", "filter"] },
  { ar: "فرامل", en: "Brakes", words: ["فرامل", "تيل", "بريك", "brake", "ديسك فرامل", "بمبه فرامل"] },
  { ar: "زيوت وسوائل", en: "Oils & fluids", words: ["زيت", "ماء مقطر", "ماء رديتر", "ماء راديتر", "كولانت", "سائل", "شحم", "جريس", "oil", "coolant"] },
  { ar: "تبريد وتكييف", en: "Cooling & A/C", words: ["لديتر", "رديتر", "راديتر", "مكيف", "كمبرسر", "مبخر", "مكثف", "ثرموستات", "radiator"] },
  { ar: "كلتش وناقل الحركة", en: "Clutch & transmission", words: ["كلتش", "جربكس", "دبرياج", "كردان", "ديفرنس", "ديفرانس", "clutch", "gearbox"] },
  { ar: "محرك", en: "Engine", words: ["مكينه", "ماكينه", "سلندر", "بستم", "كرنك", "تاربو", "جوان", "شمعه", "سير", "engine", "turbo"] },
  { ar: "هيكل وزجاج", en: "Body & glass", words: ["صدام", "باب", "مرايه", "زجاج", "كبوت", "رفرف", "شبك", "درفه", "استكر", "ستكر", "sticker"] },
  { ar: "تعليق وتوجيه", en: "Suspension & steering", words: ["مساعد", "دركسون", "دركسيون", "بيليه", "زنبرك", "نبرك", "shock"] },
  { ar: "إطارات وجنوط", en: "Tires & rims", words: ["اطار", "تاير", "جنط", "جنوط", "tire", "tyre"] },
];

const NORM = CAT_RULES.map((r) => ({ rule: r, words: r.words.map((w) => normalizeText(w)) }));

const tokensOf = (s: string): string[] => normalizeText(s).split(/[\s/\\|,;:()+\-_.]+/).filter(Boolean);

function matches(name: string, words: string[]): boolean {
  const norm = normalizeText(name); const toks = tokensOf(name);
  for (const w of words) {
    if (w.includes(" ")) { if (norm.includes(w)) return true; continue; }
    for (const tk of toks) {
      if (tk === w || tk === "ال" + w) return true;
      if (w.length >= 4 && tk.includes(w)) return true; // الكلمات القصيرة (3 أحرف) تُطابَق كاملة فقط لتجنب الالتباس
    }
  }
  return false;
}

/** اسم التصنيف (عربي) المقترح، أو null */
export function suggestCategory(name: string): string | null {
  for (const n of NORM) if (matches(name, n.words)) return n.rule.ar;
  return null;
}

export type CatItem = { id: number; code: string; name: string; branchId: number; category: string };
export type CatRow = { id: number; code: string; name: string; branchId: number; category: string };
export type CatPlan = { rows: CatRow[]; unmatched: number; alreadyCategorized: number; byCategory: { category: string; n: number }[] };

/** خطة التصنيف: الأصناف بلا تصنيف فقط. لا يُمسّ أي صنف مصنَّف. */
export function planCategories(items: CatItem[]): CatPlan {
  const rows: CatRow[] = []; let unmatched = 0, already = 0; const by = new Map<string, number>();
  for (const i of items) {
    if (i.category.trim() !== "") { already++; continue; }
    const c = suggestCategory(i.name);
    if (!c) { unmatched++; continue; }
    rows.push({ id: i.id, code: i.code, name: i.name, branchId: i.branchId, category: c }); by.set(c, (by.get(c) ?? 0) + 1);
  }
  const order = CAT_RULES.map((r) => r.ar);
  const byCategory = [...by.entries()].map(([category, n]) => ({ category, n })).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  return { rows, unmatched, alreadyCategorized: already, byCategory };
}

export const categoryEn = (ar: string): string => CAT_RULES.find((r) => r.ar === ar)?.en ?? ar;
