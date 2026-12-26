// src/components/ui/actionMenuLogic.ts
// منطق قائمة الإجراءات (⋮): تصفية العناصر المخفية والمجموعات الفارغة، وتسطيح العناصر للتنقل بلوحة المفاتيح.
export type ActionItem = { id: string; label: string; icon?: unknown; onSelect: () => void; hidden?: boolean; disabled?: boolean; tone?: "amber" | "danger" };
export type ActionGroup = { id: string; title: string; items: ActionItem[] };

/** يحذف العناصر المخفية ثم المجموعات التي فرغت. */
export function visibleGroups(groups: readonly ActionGroup[]): ActionGroup[] {
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.hidden) })).filter((g) => g.items.length > 0);
}
export const flatItems = (groups: readonly ActionGroup[]): ActionItem[] => groups.flatMap((g) => g.items);
/** الفهرس التالي/السابق بالدوران. n = 0 ⇒ 0. */
export function stepIndex(i: number, n: number, dir: 1 | -1): number { return n <= 0 ? 0 : (((i + dir) % n) + n) % n; }
/** كالسابق لكنه يتخطى العناصر المعطّلة؛ إن كانت كلها معطّلة يبقى الفهرس كما هو. */
export function stepEnabled(items: readonly ActionItem[], i: number, dir: 1 | -1): number {
  const n = items.length; let k = i;
  for (let c = 0; c < n; c++) { k = stepIndex(k, n, dir); if (!items[k]?.disabled) return k; }
  return i;
}
/** الموضع الرأسي: أسفل الزر، وينقلب للأعلى إن لم يتسع. */
export function menuTop(btnTop: number, btnBottom: number, height: number, viewH: number): number {
  const below = btnBottom + 4;
  return below + height > viewH - 8 ? Math.max(8, btnTop - 4 - height) : below;
}
