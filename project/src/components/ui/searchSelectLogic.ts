// =============================================================
// src/components/ui/searchSelectLogic.ts
// منطق نقي لقائمة الاختيار ذات البحث السريع (SearchSelect): تصفية ذكية عربي/إنجليزي + ترتيب + تنقّل بالأسهم.
// Pure helpers for the searchable select: smart filtering, ranking, arrow-key navigation.
// =============================================================
import { normalizeText, searchTokens, smartMatch } from "../../pages/lib/smartSearch";

export type SelOption<V extends string | number = string | number> = {
  value: V; label: string;
  /** سطر ثانوي (كود/هاتف/رصيد) يظهر بجانب الاسم ويدخل في البحث */
  hint?: string;
  /** كلمات بحث إضافية غير معروضة (اسم إنجليزي، رقم ضريبي…) */
  keywords?: string;
  /** عنوان مجموعة: يُعرض فوق أول عنصر من كل مجموعة */
  group?: string;
  disabled?: boolean;
};

/** ترتيب الصلة: يبدأ بالكلمة أولًا، ثم يحتويها، وحسب الترتيب الأصلي عند التساوي. */
function rank(o: SelOption, tokens: string[]): number {
  const label = normalizeText(o.label);
  const words = label.split(/\s+/);
  // أسوأ كلمة بحث تحدّد الرتبة: 0 بداية الاسم، 1 بداية كلمة، 2 داخل الاسم، 3 في الحقول الأخرى فقط
  return Math.max(...tokens.map((tk) => (label.startsWith(tk) ? 0 : words.some((w) => w.startsWith(tk)) ? 1 : label.includes(tk) ? 2 : 3)));
}

/** يصفّي ويرتّب. بحث فارغ = كل الخيارات بترتيبها الأصلي (ليبقى تجميع المجموعات). */
export function filterOptions<V extends string | number>(options: SelOption<V>[], query: string, limit = 200): SelOption<V>[] {
  const tokens = searchTokens(query);
  if (!tokens.length) return options.slice(0, limit);
  const hit = options.map((o, i) => ({ o, i })).filter(({ o }) => smartMatch(query, o.label, o.hint, o.keywords, o.group));
  hit.sort((a, b) => rank(a.o, tokens) - rank(b.o, tokens) || a.i - b.i);
  return hit.slice(0, limit).map((x) => x.o);
}

/** أقرب عنصر غير معطّل في اتجاه الحركة (يلفّ من الطرفين). -1 إن لم يوجد. */
export function stepIndex<V extends string | number>(list: SelOption<V>[], from: number, dir: 1 | -1): number {
  const n = list.length; if (!n) return -1;
  for (let k = 1; k <= n; k++) { const i = (((from + dir * k) % n) + n) % n; if (!list[i].disabled) return i; }
  return -1;
}
export const firstEnabled = <V extends string | number>(list: SelOption<V>[]): number => list.findIndex((o) => !o.disabled);
