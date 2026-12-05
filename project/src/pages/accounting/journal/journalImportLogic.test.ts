import { describe, expect, it } from "vitest";
import { checkJournalRows, parseDate, parseJournalRows, pickCurrency, type ImpAccount, type ParsedRow } from "./journalImportLogic";

const ACCS: ImpAccount[] = [
  { id: 1, code: "1101", name: "الصندوق", isGroup: false, active: true },
  { id: 2, code: "5101", name: "تكلفة المشتريات", isGroup: false, active: true },
  { id: 3, code: "1", name: "الأصول", isGroup: true, active: true },
  { id: 4, code: "9999", name: "موقوف", isGroup: false, active: false },
];
const row = (o: Partial<ParsedRow>): ParsedRow => ({ line: 2, ref: "A", date: "2026-12-01", description: "إيجار", accountCode: "5101", debit: "100", credit: "", note: "", ...o });

describe("parseDate", () => {
  it("accepts ISO, day-first, Arabic digits and Excel serials", () => {
    expect(parseDate("2026-12-01")).toBe("2026-12-01");
    expect(parseDate("01/12/2026")).toBe("2026-12-01");
    expect(parseDate("٠١/١٢/٢٠٢٦")).toBe("2026-12-01");
    expect(parseDate("46357")).toBe("2026-12-01");
    expect(parseDate("46382")).toBe("2026-12-26");
  });
  it("rejects impossible dates", () => {
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("2026-13-01")).toBeNull();
    expect(parseDate("abc")).toBeNull();
    expect(parseDate("")).toBeNull();
  });
});

describe("parseJournalRows", () => {
  it("maps Arabic headers and skips blank rows", () => {
    const r = parseJournalRows([["رقم القيد", "التاريخ", "البيان", "كود الحساب", "مدين", "دائن"], ["1", "2026-12-01", "x", "5101", "10", ""], ["", "", "", "", "", ""]]);
    expect(r.headerOk).toBe(true); expect(r.rows).toHaveLength(1); expect(r.rows[0].accountCode).toBe("5101");
  });
  it("flags a missing required header", () => {
    expect(parseJournalRows([["date", "debit"], ["2026-12-01", "5"]]).headerOk).toBe(false);
  });
});

describe("checkJournalRows", () => {
  it("accepts a balanced entry and groups blank refs under the previous entry", () => {
    const r = checkJournalRows([row({ line: 2 }), row({ line: 3, ref: "", accountCode: "1101", debit: "", credit: "100" })], ACCS);
    expect(r.issues).toEqual([]); expect(r.entries).toHaveLength(1); expect(r.entries[0].lines).toHaveLength(2);
  });
  it("rejects the whole entry when unbalanced", () => {
    const r = checkJournalRows([row({}), row({ line: 3, accountCode: "1101", debit: "", credit: "99.99" })], ACCS);
    expect(r.entries).toHaveLength(0); expect(r.issues.map((i) => i.kind)).toContain("unbalanced"); expect(r.skippedRefs).toEqual(["A"]);
  });
  it("catches unknown, parent and inactive accounts", () => {
    const r = checkJournalRows([row({ accountCode: "0000" }), row({ line: 3, accountCode: "1" }), row({ line: 4, accountCode: "9999" })], ACCS);
    expect(r.issues.map((i) => i.kind)).toEqual(["unknown_account", "not_postable", "not_postable"]);
  });
  it("tells a parent account apart from an unknown one when given the full chart", () => {
    const r = checkJournalRows([row({ accountCode: "1" }), row({ line: 3, accountCode: "0000" })], ACCS);
    expect(r.issues.map((i) => i.kind)).toEqual(["not_postable", "unknown_account"]);
  });
  it("catches bad amounts, both sides and empty lines", () => {
    const r = checkJournalRows([row({ debit: "1.234" }), row({ line: 3, debit: "5", credit: "5" }), row({ line: 4, debit: "", credit: "" }), row({ line: 5, debit: "-5" })], ACCS);
    expect(r.issues.map((i) => i.kind)).toEqual(["bad_amount", "both_sides", "no_amount", "bad_amount"]);
  });
  it("respects the period lock, existing refs, missing description and date mismatch", () => {
    const pair = (o: Partial<ParsedRow>): ParsedRow[] => [row(o), row({ ...o, line: 3, accountCode: "1101", debit: "", credit: "100" })];
    expect(checkJournalRows(pair({}), ACCS, { lockThrough: "2026-12-31" }).issues[0].kind).toBe("locked");
    expect(checkJournalRows(pair({}), ACCS, { existingRefs: new Set(["A"]) }).issues[0].kind).toBe("exists");
    expect(checkJournalRows(pair({ description: "" }), ACCS).issues[0].kind).toBe("no_desc");
    const mm = [row({}), row({ line: 3, accountCode: "1101", debit: "", credit: "100", date: "2026-12-02" })];
    expect(checkJournalRows(mm, ACCS).issues[0].kind).toBe("date_mismatch");
  });
  it("needs at least two lines and a reference", () => {
    expect(checkJournalRows([row({})], ACCS).issues[0].kind).toBe("few_lines");
    expect(checkJournalRows([row({ ref: "" })], ACCS).issues[0].kind).toBe("no_ref");
  });
  it("keeps good entries while dropping bad ones in the same file", () => {
    const rs = [row({ ref: "A" }), row({ ref: "A", line: 3, accountCode: "1101", debit: "", credit: "100" }), row({ ref: "B", line: 4, debit: "50" })];
    const r = checkJournalRows(rs, ACCS); expect(r.entries.map((e) => e.ref)).toEqual(["A"]); expect(r.skippedRefs).toEqual(["B"]);
  });
  it("sums in cents without float drift", () => {
    const rs = [row({ debit: "0.10" }), row({ line: 3, debit: "0.20" }), row({ line: 4, accountCode: "1101", debit: "", credit: "0.30" })];
    expect(checkJournalRows(rs, ACCS).entries).toHaveLength(1);
  });
});

describe("pickCurrency", () => {
  it("takes the most used currency among recent entries", () => { expect(pickCurrency(["SAR", "EGP", "SAR", null, "sar"], "EGP")).toBe("SAR"); });
  it("breaks ties by the most recent (first) entry", () => { expect(pickCurrency(["EGP", "SAR"], "USD")).toBe("EGP"); });
  it("ignores invalid values and falls back to the organization currency", () => { expect(pickCurrency([null, "", "ريال", "SA"], "EGP")).toBe("EGP"); expect(pickCurrency([], "SAR")).toBe("SAR"); });
});
