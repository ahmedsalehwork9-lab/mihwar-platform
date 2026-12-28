import { describe, expect, it } from "vitest";
import { accountRenameFor } from "./partyAccountSync";
import type { GLAccount, GLParty } from "../../lib/accountingDb";

const acc = (o: Partial<GLAccount> = {}) => ({ id: 488, code: "210104", name: "افتراضي", is_group: false, ...o }) as GLAccount;
const party = (id: number, account_id: number | null) => ({ id, name: "x", account_id }) as GLParty;

describe("accountRenameFor", () => {
  it("يعيد الاسم الجديد عند تغيّر اسم الطرف", () => {
    expect(accountRenameFor("اسطورة الحاضر", "مورد جديد", acc(), [party(8, 488)], 8)).toBe("مورد جديد");
  });
  it("يقصّ المسافات", () => {
    expect(accountRenameFor("أ", "  ب  ", acc(), [party(8, 488)], 8)).toBe("ب");
  });
  it("لا تغيير إذا لم يتغير اسم الطرف", () => {
    expect(accountRenameFor("أ", "أ", acc(), [party(8, 488)], 8)).toBeNull();
  });
  it("لا تغيير إذا كان اسم الحساب مطابقًا", () => {
    expect(accountRenameFor("أ", "افتراضي", acc(), [party(8, 488)], 8)).toBeNull();
  });
  it("لا تغيير لحساب تجميعي أو غير موجود أو اسم فارغ", () => {
    expect(accountRenameFor("أ", "ب", acc({ is_group: true }), [], 8)).toBeNull();
    expect(accountRenameFor("أ", "ب", undefined, [], 8)).toBeNull();
    expect(accountRenameFor("أ", "  ", acc(), [], 8)).toBeNull();
  });
  it("لا تغيير إذا شارك الحساب طرف آخر", () => {
    expect(accountRenameFor("أ", "ب", acc(), [party(8, 488), party(9, 488)], 8)).toBeNull();
  });
});
