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
    expect(inferAccount("نقدي", postable).kind).toBe("none");
  });
});

describe("checkJournalRows with infer", () => {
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
