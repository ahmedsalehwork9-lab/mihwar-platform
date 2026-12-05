import { describe, expect, it } from "vitest";
import { inferAccount, infTokens, type InfAccount } from "./accountInference";
import { checkJournalRows, type ParsedRow } from "./journalImportLogic";

// مقتطف من دليل حسابات حقيقي (أسماء مكررة وحسابات أب كما في الواقع)
const A = (id: number, code: string, name: string, isGroup = false): InfAccount => ({ id, code, name, isGroup, active: true });
const CHART: InfAccount[] = [
  A(1, "1101", "الصندوق (النقدية)"), A(2, "1102", "البنك"), A(3, "4101", "المبيعات / إيراد النشاط"),
  A(4, "5201", "الرواتب والأجور", true), A(5, "5202", "الإيجار", true),
  A(6, "520110", "مصروفات ايجارات"), A(7, "520137", "مصروفات رواتب تشغيلية"),
  A(8, "520203", "مصروفات ايجارات"), A(9, "520204", "مصروف ايجار المحل"), A(10, "520206", "مصروف ايجار المحل"),
  A(11, "5204", "الاتصالات والإنترنت"), A(12, "5209", "مصروفات بنكية ورسوم"), A(13, "2112", "الرواتب المستحقة"),
];
const postable = CHART.filter((a) => !a.isGroup);
const row = (o: Partial<ParsedRow>): ParsedRow => ({ line: 2, ref: "A", date: "2026-12-01", description: "قيد تجريبي", accountCode: "", accountName: "", debit: "", credit: "", note: "", ...o });

describe("infTokens", () => {
  it("drops generic words, ال and وال prefixes, and normalizes Arabic letters", () => {
    expect(infTokens("مصروفات رواتب تشغيلية")).toEqual(["رواتب", "تشغيليه"]);
    expect(infTokens("الاتصالات والإنترنت")).toEqual(["اتصالات", "انترنت"]);
    expect(infTokens("مصروفات بنكية ورسوم")).toEqual(["بنكيه", "رسوم"]);
  });
});

describe("inferAccount", () => {
  it("matches inflected Arabic words (ايجار ↔ ايجارات) and prefers the fuller match", () => {
    const r = inferAccount("إيجار ديسمبر", postable.filter((a) => a.code.startsWith("5202")));
    expect(r.kind).toBe("ok"); if (r.kind === "ok") expect(r.acc.code).toBe("520203");
  });
  it("finds a unique account from words in any order", () => {
    const r = inferAccount("رواتب تشغيلية شهر 12", postable); expect(r.kind === "ok" && r.acc.code).toBe("520137");
    const b = inferAccount("الانترنت والاتصالات", postable); expect(b.kind === "ok" && b.acc.code).toBe("5204");
  });
  it("does not confuse «رسوم بنكية» (bank fees expense) with the bank account", () => {
    const r = inferAccount("رسوم بنكية", postable); expect(r.kind === "ok" && r.acc.code).toBe("5209");
    expect(inferAccount("البنك", postable).kind === "ok").toBe(true);
  });
  it("reports ambiguity instead of guessing when accounts tie", () => {
    const r = inferAccount("إيجار", postable); expect(r.kind).toBe("ambiguous");
    if (r.kind === "ambiguous") expect(r.options.map((o) => o.code)).toEqual(["520110", "520203"]);
    expect(inferAccount("ايجار المحل", postable.filter((a) => a.code.startsWith("5202"))).kind).toBe("ambiguous");
  });
  it("returns none when the text is weak or unrelated", () => {
    expect(inferAccount("xyz", postable).kind).toBe("none");
    expect(inferAccount("", postable).kind).toBe("none");
  });
});

describe("synonyms and name variants (text only, no codes)", () => {
  it("maps plain words to the cash and bank accounts", () => {
    for (const w of ["نقدا", "نقدي", "كاش", "cash", "خزنة"]) { const r = inferAccount(w, postable); expect(r.kind === "ok" && r.acc.code, w).toBe("1101"); }
    for (const w of ["تحويل", "تحويل بنكي", "شبكة", "bank transfer"]) { const r = inferAccount(w, postable); expect(r.kind === "ok" && r.acc.code, w).toBe("1102"); }
  });
  it("keeps «رسوم بنكية» on the fees expense even though «بنكي» sounds like the bank", () => {
    const r = inferAccount("رسوم بنكية", postable); expect(r.kind === "ok" && r.acc.code).toBe("5209");
  });
  it("matches either side of «المبيعات / إيراد النشاط» and English words", () => {
    const r = inferAccount("مبيعات", postable); expect(r.kind === "ok" && r.acc.code).toBe("4101");
    const e = inferAccount("sales", postable); expect(e.kind === "ok" && e.acc.code).toBe("4101");
    const rent = inferAccount("rent", postable.filter((a) => a.code.startsWith("5202"))); expect(rent.kind === "ok" && rent.acc.code).toBe("520203");
  });
});

describe("conjunction names and partial matches", () => {
  it("finds «الاتصالات والإنترنت» from either word", () => {
    for (const w of ["internet", "الانترنت", "اتصالات"]) { const r = inferAccount(w, postable); expect(r.kind === "ok" && r.acc.code, w).toBe("5204"); }
  });
  it("offers every partial candidate instead of giving up when a single word matches half of several names", () => {
    const pool = [A(40, "520101", "مصروفات كهرباء المحل"), A(41, "520102", "مصروفات كهرباء العمارة"), A(42, "5209", "مصروفات بنكية ورسوم")];
    const r = inferAccount("كهرباء", pool); expect(r.kind).toBe("ambiguous"); if (r.kind === "ambiguous") expect(r.options.map((o) => o.code)).toEqual(["520101", "520102"]);
  });
  it("a full-name match still beats a conjunction part: «تحويل بنكي» is the bank, not the bank-fees expense", () => {
    const r = inferAccount("تحويل بنكي", postable); expect(r.kind === "ok" && r.acc.code).toBe("1102");
  });
});

describe("tie-break: leaf accounts win over accounts that have children", () => {
  it("prefers 410101 «المبيعات» over its parent-like 4101, but never between two leaves", () => {
    const pool = [A(20, "4101", "المبيعات / إيراد النشاط"), A(21, "410101", "المبيعات"), A(22, "410104", "مبيعات المعمل")];
    const r = inferAccount("مبيعات", pool); expect(r.kind === "ok" && r.acc.code).toBe("410101");
    const two = [A(30, "520137", "مصروفات رواتب تشغيلية"), A(31, "520301", "مصروفات رواتب تشغيلية")];
    expect(inferAccount("رواتب تشغيلية", two).kind).toBe("ambiguous");
  });
});

describe("checkJournalRows with infer", () => {
  it("resolves a tie by the user's choice, applied to every line with the same text", () => {
    const rs = [row({ accountName: "إيجار", debit: "10" }), row({ line: 3, ref: "", accountName: "نقدا", credit: "10" }), row({ line: 4, ref: "B", accountName: "ايجار", debit: "5" }), row({ line: 5, ref: "B", accountName: "نقدا", credit: "5" })];
    const first = checkJournalRows(rs, CHART, { infer: true });
    expect(first.issues.filter((i) => i.kind === "ambiguous_account")).toHaveLength(2);
    const key = first.issues[0].key!; expect(first.issues[0].optionIds).toEqual([6, 8]);
    const r = checkJournalRows(rs, CHART, { infer: true, overrides: new Map([[key, 8]]) });
    expect(r.issues).toEqual([]); expect(r.entries.map((e) => e.lines.map((l) => l.accountCode))).toEqual([["520203", "1101"], ["520203", "1101"]]);
    expect(r.entries[0].lines[0].inferred?.chosen).toBe(true);
  });
  it("lets the user pick an account for a line the text could not match", () => {
    const rs = [row({ accountName: "شيء غير معروف", debit: "10" }), row({ line: 3, ref: "", accountName: "نقدا", credit: "10" })];
    const first = checkJournalRows(rs, CHART, { infer: true }); expect(first.issues[0]).toMatchObject({ kind: "no_match", text: "شيء غير معروف" });
    const r = checkJournalRows(rs, CHART, { infer: true, overrides: new Map([[first.issues[0].key!, 12]]) });
    expect(r.issues).toEqual([]); expect(r.entries[0].lines[0].accountCode).toBe("5209");
  });
  it("a blank line without any text is keyed by its row, so it can still be chosen", () => {
    const rs = [row({ debit: "10" }), row({ line: 3, ref: "", credit: "10" })];
    const first = checkJournalRows(rs, CHART, { infer: true }); expect(first.issues.map((i) => i.key)).toEqual(["l:A:2", "l:A:3"]);
    const r = checkJournalRows(rs, CHART, { infer: true, overrides: new Map([["l:A:2", 12], ["l:A:3", 1]]) });
    expect(r.issues).toEqual([]); expect(r.entries[0].lines.map((l) => l.accountCode)).toEqual(["5209", "1101"]);
  });
  it("needs no code column at all: header with only account_name is accepted and the template has no code column", async () => {
    const m = await import("./journalImportLogic");
    expect(m.parseJournalRows([["entry_ref", "date", "description", "account_name", "debit", "credit"], ["1", "2026-12-01", "x", "إيجار", "5", ""]]).headerOk).toBe(true);
    expect([...m.JOURNAL_TEMPLATE_HEADERS]).not.toContain("account_code");
    expect(m.JOURNAL_TEMPLATE_HELP.map((h) => h.col)).not.toContain("account_code");
  });

  const cash = row({ line: 3, ref: "", accountCode: "1101", credit: "3500" });
  it("replaces a parent account by its matching child, flagged as inferred", () => {
    const r = checkJournalRows([row({ accountCode: "5202", accountName: "إيجار", debit: "3500" }), cash], CHART, { infer: true });
    expect(r.issues).toEqual([]); expect(r.entries[0].lines[0].accountCode).toBe("520203"); expect(r.entries[0].lines[0].inferred?.score).toBe(1);
  });
  it("keeps the old rejection when inference is off", () => {
    const r = checkJournalRows([row({ accountCode: "5202", accountName: "إيجار", debit: "3500" }), cash], CHART, { infer: false });
    expect(r.issues.map((i) => i.kind)).toEqual(["not_postable"]); expect(r.entries).toHaveLength(0);
  });
  it("infers a line with no code from the entry description when it is the only such line", () => {
    const r = checkJournalRows([row({ description: "رواتب تشغيلية ديسمبر", debit: "100" }), row({ line: 3, ref: "", accountCode: "1101", credit: "100" })], CHART, { infer: true });
    expect(r.issues).toEqual([]); expect(r.entries[0].lines[0].accountCode).toBe("520137");
  });
  it("does not reuse the description for several blank lines (would match all of them)", () => {
    const r = checkJournalRows([row({ description: "رواتب تشغيلية", debit: "100" }), row({ line: 3, ref: "", credit: "100" })], CHART, { infer: true });
    expect(r.issues.map((i) => i.kind)).toEqual(["no_match", "no_match"]);
  });
  it("rejects the entry with the candidate codes when ambiguous", () => {
    const r = checkJournalRows([row({ accountName: "إيجار", debit: "10" }), row({ line: 3, ref: "", accountCode: "1101", credit: "10" })], CHART, { infer: true });
    expect(r.issues[0]).toMatchObject({ kind: "ambiguous_account", detail: "520110 / 520203" }); expect(r.entries).toHaveLength(0);
  });
  it("still honours a valid explicit code without inference", () => {
    const r = checkJournalRows([row({ accountCode: "520110", accountName: "رواتب", debit: "10" }), row({ line: 3, ref: "", accountCode: "1101", credit: "10" })], CHART, { infer: true });
    expect(r.entries[0].lines[0].accountCode).toBe("520110"); expect(r.entries[0].lines[0].inferred).toBeUndefined();
  });
});
