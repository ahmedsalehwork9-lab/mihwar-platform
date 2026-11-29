// =============================================================
// deviceHierarchy.ts — فصل «المجموعة/الحساب» عن «الشركة/الفرع» في صفحة تتبع الأجهزة.
// الهيكل: الحساب (organizations) ← مجموعة فرعية اختيارية (organization_groups) ← فرع/شركة (shops).
// دوال نقية بلا React ولا قاعدة بيانات ليسهل اختبارها. العرض فقط — لا يغيّر أي حد أو قاعدة بيانات.
// Pure helpers: Account (group) → sub-group → branch (company) tree for the device-tracking page.
// =============================================================
import { smartMatch } from "./smartSearch";

export type OrgGroup = { id: number; organization_id: number; name: string };
export type OrgShop = { id: number; organization_id: number | null; shop_name: string; group_id: number | null; owner_id: string | null };
export type ProfileStore = { id: string; store_id: number | null };

export type BranchNode = { id: number; name: string; groupId: number | null };
export type OrgStructure = { groups: { id: number; name: string }[]; branches: BranchNode[] };
export type Structure = Map<number, OrgStructure>;

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, "ar");

/** يبني هيكل كل حساب: مجموعاته الفرعية وفروعه. فرع يشير لمجموعة غير موجودة يُعامل كأنه بلا مجموعة. */
export function buildStructure(groups: OrgGroup[], shops: OrgShop[]): Structure {
  const m: Structure = new Map();
  const get = (org: number): OrgStructure => { let s = m.get(org); if (!s) { s = { groups: [], branches: [] }; m.set(org, s); } return s; };
  for (const g of groups) get(g.organization_id).groups.push({ id: g.id, name: g.name });
  for (const s of shops) {
    if (s.organization_id == null) continue;
    const st = get(s.organization_id);
    const gid = s.group_id != null && st.groups.some((g) => g.id === s.group_id) ? s.group_id : null;
    st.branches.push({ id: s.id, name: s.shop_name, groupId: gid });
  }
  for (const st of m.values()) { st.groups.sort(byName); st.branches.sort(byName); }
  return m;
}

/** فرع كل مستخدم: profiles.store_id أولًا، ثم الفرع الذي يملكه (نفس أولوية الخادم device_user_org). */
export function userBranchMap(profiles: ProfileStore[], shops: OrgShop[]): Map<string, number> {
  const m = new Map<string, number>();
  const ownerShop = new Map<string, number>();
  for (const s of [...shops].sort((a, b) => a.id - b.id)) if (s.owner_id && !ownerShop.has(s.owner_id)) ownerShop.set(s.owner_id, s.id);
  for (const [u, sid] of ownerShop) m.set(u, sid);
  for (const p of profiles) if (p.store_id != null) m.set(p.id, p.store_id);
  return m;
}

/** نص إضافي للبحث الذكي: أسماء المجموعات الفرعية والفروع داخل الحساب. */
export function structureSearchText(st: OrgStructure | undefined): string {
  if (!st) return "";
  return [...st.groups.map((g) => g.name), ...st.branches.map((b) => b.name)].join(" ");
}

export type UserSlice<T> = { key: string; groupId: number | null; groupName: string | null; branchId: number | null; branchName: string | null; users: T[] };

/** يوزّع المستخدمين على: مجموعة فرعية ← فرع. الفروع بلا مستخدمين لا تُعرض.
 *  groupFilter/branchFilter: "all" أو معرّف. المستخدم بلا فرع معروف يذهب إلى «بدون فرع». */
export function sliceUsers<T extends { user_id: string }>(
  users: T[], st: OrgStructure | undefined, branchOf: Map<string, number>,
  opt: { group?: "all" | number | "none"; branch?: "all" | number | "none" } = {},
): UserSlice<T>[] {
  const branches = new Map<number, BranchNode>((st?.branches ?? []).map((b) => [b.id, b]));
  const groups = new Map<number, string>((st?.groups ?? []).map((g) => [g.id, g.name]));
  const buckets = new Map<string, UserSlice<T>>();
  for (const u of users) {
    const bid = branchOf.get(u.user_id);
    const b = bid != null ? branches.get(bid) : undefined;
    const gid = b ? b.groupId : null;
    const key = b ? `b${b.id}` : "none";
    let s = buckets.get(key);
    if (!s) { s = { key, groupId: gid, groupName: gid != null ? groups.get(gid) ?? null : null, branchId: b ? b.id : null, branchName: b ? b.name : null, users: [] }; buckets.set(key, s); }
    s.users.push(u);
  }
  const gf = opt.group ?? "all"; const bf = opt.branch ?? "all";
  const out = [...buckets.values()].filter((s) =>
    (gf === "all" || (gf === "none" ? s.groupId == null && s.branchId != null : s.groupId === gf))
    && (bf === "all" || (bf === "none" ? s.branchId == null : s.branchId === bf)));
  // الترتيب: المجموعات الفرعية بالاسم، ثم الفروع بلا مجموعة، ثم «بدون فرع» أخيرًا
  const rank = (s: UserSlice<T>): number => (s.branchId == null ? 2 : s.groupId == null ? 1 : 0);
  return out.sort((a, b) => rank(a) - rank(b) || (a.groupName ?? "").localeCompare(b.groupName ?? "", "ar") || (a.branchName ?? "").localeCompare(b.branchName ?? "", "ar"));
}

/** هل يطابق الحساب نص البحث بأي من: اسمه، أسماء مجموعاته الفرعية، أسماء فروعه؟ */
export const orgMatches = (q: string, orgName: string, st: OrgStructure | undefined): boolean => smartMatch(q.trim(), orgName, structureSearchText(st));

/** عدّاد المستخدمين لكل فرع (للعرض في الصف الموسّع). */
export function usersPerBranch(branchOf: Map<string, number>, userIds: Iterable<string>): Map<number, number> {
  const c = new Map<number, number>();
  for (const u of userIds) { const b = branchOf.get(u); if (b != null) c.set(b, (c.get(b) ?? 0) + 1); }
  return c;
}
