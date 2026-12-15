// =============================================================
// accessLogLogic.ts — عرض سجل الاطلاع على بيانات البنوك (دوال نقية).
// =============================================================
export type AccessRow = { id: number; item_id: number | null; action: "reveal" | "copy" | "share"; user_id: string | null; created_at: string };
export type AccessView = { id: number; when: string; action: AccessRow["action"]; userKey: string; item: string };

/** صفوف معروضة: الأحدث أولًا، مع اسم العنصر والمستخدم إن عُرفا */
export function buildAccessView(rows: AccessRow[], itemTitle: Map<number, string>, userName: Map<string, string>): AccessView[] {
  return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).map((r) => ({
    id: r.id, when: r.created_at, action: r.action,
    userKey: r.user_id ? userName.get(r.user_id) || `${r.user_id.slice(0, 8)}…` : "—",
    item: r.item_id != null ? itemTitle.get(r.item_id) || `#${r.item_id}` : "—",
  }));
}

/** ملخص: عدد مرات الاطلاع لكل مستخدم */
export function countByUser(v: AccessView[]): { user: string; n: number }[] {
  const m = new Map<string, number>(); for (const x of v) m.set(x.userKey, (m.get(x.userKey) ?? 0) + 1);
  return [...m].map(([user, n]) => ({ user, n })).sort((a, b) => b.n - a.n || a.user.localeCompare(b.user));
}

export function filterAccess(v: AccessView[], q: string, action: "all" | AccessRow["action"]): AccessView[] {
  const s = q.trim().toLowerCase();
  return v.filter((x) => (action === "all" || x.action === action) && (!s || `${x.userKey} ${x.item}`.toLowerCase().includes(s)));
}
