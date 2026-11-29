import { describe, expect, it } from "vitest";
import { buildStructure, orgMatches, sliceUsers, structureSearchText, userBranchMap, usersPerBranch } from "./deviceHierarchy";

const groups = [{ id: 1, organization_id: 1, name: "مجموعة الشرقية" }];
const shops = [
  { id: 10, organization_id: 1, shop_name: "سماء السابعة دلة", group_id: 1, owner_id: null },
  { id: 11, organization_id: 1, shop_name: "المخزن المركزي", group_id: null, owner_id: "u-owner" },
  { id: 12, organization_id: 1, shop_name: "فرع بمجموعة محذوفة", group_id: 99, owner_id: null },
  { id: 20, organization_id: 2, shop_name: "لوكو المنسك", group_id: null, owner_id: null },
  { id: 30, organization_id: null, shop_name: "يتيم", group_id: null, owner_id: null },
];

describe("deviceHierarchy", () => {
  const st = buildStructure(groups, shops);
  it("يبني حسابًا ← مجموعات ← فروع ويتجاهل الفروع بلا حساب", () => {
    expect(st.get(1)?.groups.map((g) => g.name)).toEqual(["مجموعة الشرقية"]);
    expect(st.get(1)?.branches).toHaveLength(3);
    expect(st.get(2)?.branches).toHaveLength(1);
    expect([...st.keys()].sort()).toEqual([1, 2]);
  });
  it("فرع يشير لمجموعة غير موجودة يصبح بلا مجموعة", () => {
    expect(st.get(1)?.branches.find((b) => b.id === 12)?.groupId).toBeNull();
    expect(st.get(1)?.branches.find((b) => b.id === 10)?.groupId).toBe(1);
  });
  it("userBranchMap: store_id يتفوق على ملكية الفرع", () => {
    const m = userBranchMap([{ id: "u-owner", store_id: 10 }, { id: "u2", store_id: 20 }, { id: "u3", store_id: null }], shops);
    expect(m.get("u-owner")).toBe(10);
    expect(m.get("u2")).toBe(20);
    expect(m.has("u3")).toBe(false);
    expect(userBranchMap([], shops).get("u-owner")).toBe(11);
  });
  const users = [{ user_id: "a" }, { user_id: "b" }, { user_id: "c" }, { user_id: "d" }];
  const branchOf = new Map([["a", 10], ["b", 11], ["c", 10]]);
  it("sliceUsers: يفصل المجموعة الفرعية ثم الفرع ويضع بلا فرع أخيرًا", () => {
    const s = sliceUsers(users, st.get(1), branchOf);
    expect(s.map((x) => x.branchName)).toEqual(["سماء السابعة دلة", "المخزن المركزي", null]);
    expect(s[0].groupName).toBe("مجموعة الشرقية");
    expect(s[0].users.map((u) => u.user_id)).toEqual(["a", "c"]);
    expect(s[2].users.map((u) => u.user_id)).toEqual(["d"]);
  });
  it("sliceUsers: الفلاتر", () => {
    expect(sliceUsers(users, st.get(1), branchOf, { group: 1 }).map((x) => x.branchId)).toEqual([10]);
    expect(sliceUsers(users, st.get(1), branchOf, { group: "none" }).map((x) => x.branchId)).toEqual([11]);
    expect(sliceUsers(users, st.get(1), branchOf, { branch: 11 }).map((x) => x.branchId)).toEqual([11]);
    expect(sliceUsers(users, st.get(1), branchOf, { branch: "none" }).map((x) => x.users[0].user_id)).toEqual(["d"]);
  });
  it("sliceUsers بدون هيكل: كلهم بدون فرع", () => {
    const s = sliceUsers(users, undefined, branchOf);
    expect(s).toHaveLength(1); expect(s[0].branchId).toBeNull(); expect(s[0].users).toHaveLength(4);
  });
  it("البحث الذكي يطابق اسم الفرع والمجموعة الفرعية (همزة/تاء مربوطة)", () => {
    expect(structureSearchText(st.get(1))).toContain("دلة");
    expect(orgMatches("الشرقيه", "مجموعة سماء السابعة", st.get(1))).toBe(true);
    expect(orgMatches("دله", "مجموعة سماء السابعة", st.get(1))).toBe(true);
    expect(orgMatches("لوكو", "مجموعة سماء السابعة", st.get(1))).toBe(false);
    expect(orgMatches("", "x", undefined)).toBe(true);
  });
  it("usersPerBranch يعدّ المستخدمين لكل فرع", () => {
    const c = usersPerBranch(branchOf, branchOf.keys());
    expect(c.get(10)).toBe(2); expect(c.get(11)).toBe(1); expect(c.get(99)).toBeUndefined();
  });
});
