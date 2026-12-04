// =============================================================
// src/pages/reports/centerMap.ts
// «الفئة / المركز» لكل عميل: العميل الفرعي ⇒ اسم مركزه، والمركز نفسه (له عملاء فرعيون) ⇒ اسمه، وغير ذلك ⇒ «بدون مركز».
// =============================================================
export type PartyLite = { id: number; name: string; parent_id: number | null };
export const NO_CENTER = { en: "No center", ar: "بدون مركز" };

export function buildCenterMap(parties: PartyLite[], lang: "ar" | "en"): (partyId: number | null | undefined) => string {
  const byId = new Map(parties.map((p) => [p.id, p]));
  const hasKids = new Set(parties.filter((p) => p.parent_id != null).map((p) => p.parent_id as number));
  const none = lang === "ar" ? NO_CENTER.ar : NO_CENTER.en;
  return (id) => {
    if (id == null) return none;
    const p = byId.get(id); if (!p) return none;
    if (p.parent_id != null) return byId.get(p.parent_id)?.name ?? none;
    return hasKids.has(p.id) ? p.name : none;
  };
}
