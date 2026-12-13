import { describe, expect, it } from "vitest";
import type { LedgerLine } from "../../lib/accountingDb";
import { buildStatement, reversedPairIds } from "./ledgerLogic";

const L = (o: Partial<LedgerLine> & { entry_id: number; entry_no: number; debit: number; credit: number; date?: string }): LedgerLine => ({ date: "2026-12-10", description: null, branch_id: null, account_id: 1, party_id: null, note: null, entry_year: 2026, status: "posted", entry_notes: null, ...o });
const orig = (id: number, no: number, d: number, c: number, date = "2026-12-10", by = id + 1): LedgerLine => L({ entry_id: id, entry_no: no, debit: d, credit: c, date, entry_notes: `[REVERSED] عُكس بالقيد #${by}` });
const rev = (id: number, forNo: number, d: number, c: number, date = "2026-12-12"): LedgerLine => L({ entry_id: id, entry_no: id, debit: d, credit: c, date, entry_notes: `[REVERSAL] قيد عكسي للقيد ${forNo}/2026` });
const plain = (id: number, d: number, c: number, date = "2026-12-11"): LedgerLine => L({ entry_id: id, entry_no: id, debit: d, credit: c, date });

// قيود عُكست بدالة الخادم: الأعمدة reversed_by/reversed_of بلا علامات في الملاحظات
const srvOrig = (id: number, d: number, c: number, by: number, date = "2026-12-02"): LedgerLine => L({ entry_id: id, entry_no: id, debit: d, credit: c, date, reversed_by: by });
const srvRev = (id: number, of: number, d: number, c: number, date = "2026-12-02"): LedgerLine => L({ entry_id: id, entry_no: id, debit: d, credit: c, date, reversed_of: of, description: `عكس قيد JV-2026-${String(of).padStart(4, "0")}` });

describe("عكس بدوال الخادم (reversed_by / reversed_of)", () => {
  it("يرصد الزوج بالأعمدة حتى بلا ملاحظات", () => {
    expect([...reversedPairIds([srvOrig(10, 0, 750, 11), srvRev(11, 10, 750, 0), plain(12, 5, 0)])].sort()).toEqual([10, 11]);
  });
  it("يكفي أحد الطرفين يحمل المؤشر (الأصل فقط أو العكس فقط)", () => {
    expect([...reversedPairIds([srvOrig(10, 0, 750, 11), L({ entry_id: 11, entry_no: 11, debit: 750, credit: 0 })])].sort()).toEqual([10, 11]);
    expect([...reversedPairIds([L({ entry_id: 10, entry_no: 10, debit: 0, credit: 750 }), srvRev(11, 10, 750, 0)])].sort()).toEqual([10, 11]);
  });
  it("الإخفاء يزيل الزوج ويبقي الرصيد (مثل لقطة الكشف)", () => {
    const rows = [srvOrig(10, 0, 750, 11), srvRev(11, 10, 750, 0), plain(12, 100, 0, "2026-12-05")];
    const all = buildStatement([], rows, false, true), hid = buildStatement([], rows, false, false);
    expect(hid.rows.map((r) => r.entry_id)).toEqual([12]); expect(hid.closing).toBe(all.closing);
  });
  it("العكس خارج الفترة: يبقى الأصل", () => { expect(buildStatement([], [srvOrig(10, 0, 750, 11)], false, false).rows).toHaveLength(1); });
  it("لا يخفي قيدًا يشير إلى قيد غير موجود في البيانات", () => { expect(buildStatement([], [srvRev(11, 99, 750, 0)], false, false).rows).toHaveLength(1); });
});

describe("احتياطي البيان «عكس قيد JV-…»", () => {
  const o = (no: number, d: number, c: number): LedgerLine => L({ entry_id: no, entry_no: no, debit: d, credit: c });
  const r = (id: number, of: number, d: number, c: number, desc = `عكس قيد JV-2026-${String(of).padStart(4, "0")} — مبيعات`): LedgerLine => L({ entry_id: id, entry_no: id, debit: d, credit: c, description: desc });
  it("بلا أعمدة ولا ملاحظات: يقرن بالبيان إذا كان العكس مرآة الأصل", () => { expect([...reversedPairIds([o(10, 0, 750), r(11, 10, 750, 0)])].sort()).toEqual([10, 11]); });
  it("لا يقرن إذا اختلف المبلغ (ليس مرآة)", () => { expect(reversedPairIds([o(10, 0, 750), r(11, 10, 700, 0)]).size).toBe(0); });
  it("لا يقرن بيانًا يشير لقيد غير موجود", () => { expect(reversedPairIds([r(11, 99, 750, 0)]).size).toBe(0); });
});

describe("القيود المعكوسة في كشف الحساب", () => {
  it("يرصد الزوج الكامل (الأصل + عكسه) فقط", () => {
    const rows = [orig(10, 10, 100, 0, "2026-12-10", 11), rev(11, 10, 0, 100), plain(12, 5, 0)];
    expect([...reversedPairIds(rows)].sort()).toEqual([10, 11]);
  });
  it("الافتراضي (تضمين) لا يغيّر شيئًا", () => {
    const rows = [orig(10, 10, 100, 0, "2026-12-10", 11), rev(11, 10, 0, 100), plain(12, 5, 0)];
    const s = buildStatement([], rows, false); expect(s.rows).toHaveLength(3); expect(s.closing).toBe(5);
  });
  it("الإخفاء يزيل الزوج من الحركات والإجماليات دون أن يتغيّر الرصيد الختامي", () => {
    const rows = [orig(10, 10, 100, 0, "2026-12-10", 11), rev(11, 10, 0, 100), plain(12, 5, 0)];
    const all = buildStatement([], rows, false, true), hid = buildStatement([], rows, false, false);
    expect(hid.rows.map((r) => r.entry_id)).toEqual([12]); expect(hid.closing).toBe(all.closing); expect(hid.totalDebit).toBe(5); expect(hid.totalCredit).toBe(0);
  });
  it("الأصل قبل الفترة والعكس داخلها: يُخفيان ويبقى الافتتاحي صحيحًا", () => {
    const before = [orig(10, 10, 100, 0, "2026-11-20", 11), plain(9, 40, 0, "2026-11-01")], period = [rev(11, 10, 0, 100, "2026-12-02")];
    const all = buildStatement(before, period, false, true), hid = buildStatement(before, period, false, false);
    expect(all.opening).toBe(140); expect(hid.opening).toBe(40); expect(hid.rows).toHaveLength(0); expect(hid.closing).toBe(40); expect(all.closing).toBe(40);
  });
  it("العكس خارج الفترة (غير محمَّل): يبقى الأصل ظاهرًا حفاظًا على الرصيد", () => {
    const rows = [orig(10, 10, 100, 0, "2026-12-10", 11)]; expect(buildStatement([], rows, false, false).rows).toHaveLength(1);
  });
  it("قيد معكوس مرتين: يُخفى زوج واحد ويبقى العكس الزائد (الرصيد لا يتغير)", () => {
    const rows = [orig(10, 10, 100, 0, "2026-12-10", 11), rev(11, 10, 0, 100), rev(12, 10, 0, 100, "2026-12-13")];
    const all = buildStatement([], rows, false, true), hid = buildStatement([], rows, false, false);
    expect(hid.rows.map((r) => r.entry_id)).toEqual([12]); expect(hid.closing).toBe(all.closing); expect(all.closing).toBe(-100);
  });
  it("بلا entry_notes (استعلام احتياطي): لا إخفاء", () => {
    const rows = [L({ entry_id: 1, entry_no: 1, debit: 5, credit: 0 }), L({ entry_id: 2, entry_no: 2, debit: 0, credit: 5 })]; expect(buildStatement([], rows, false, false).rows).toHaveLength(2);
  });
  it("المسودة تبقى خاضعة لخيارها المستقل", () => {
    const rows = [L({ entry_id: 1, entry_no: 1, debit: 7, credit: 0, status: "draft" })];
    expect(buildStatement([], rows, false, false).rows).toHaveLength(0); expect(buildStatement([], rows, true, false).rows).toHaveLength(1);
  });
});
