import { describe, it, expect } from "vitest";
import { splitFeeDuplicates, autoMatch, candidatesFor, feeCandidates, groupBalanced, groupByRecon, nearAmount, parseAmount, parseDate, parseStatementRows, rankedCandidates, reconKey, suggestBalances, suggestGroupMatches, summarize, type BankLine, type GlLine } from "./bankReconLogic";

describe("parseAmount/parseDate", () => {
  it("أرقام", () => { expect(parseAmount("1,234.50")).toBe(1234.5); expect(parseAmount("(200.00)")).toBe(-200); expect(parseAmount("٣٠٫٥")).toBe(30.5); expect(parseAmount("")).toBeNull(); expect(parseAmount("abc")).toBeNull(); expect(parseAmount("50 DR")).toBe(-50); });
  it("تواريخ", () => { expect(parseDate("2026-12-04")).toBe("2026-12-04"); expect(parseDate("04/12/2026")).toBe("2026-12-04"); expect(parseDate("٠٤/١٢/٢٠٢٦")).toBe("2026-12-04"); expect(parseDate(46360)).toBe("2026-12-04"); expect(parseDate("31/02/2026")).toBeNull(); expect(parseDate("x")).toBeNull(); });
});
describe("parseStatementRows", () => {
  it("مدين/دائن: مدين البنك سحب (−) ودائنه إيداع (+)", () => {
    const r = parseStatementRows([["كشف حساب"], ["التاريخ", "البيان", "المرجع", "مدين", "دائن", "الرصيد"], ["01/12/2026", "سحب", "R1", "100.00", "", "900"], ["02/12/2026", "إيداع", "R2", "", "250", "1150"], ["", "", "", "", "", ""]]);
    expect(r.error).toBeNull(); expect(r.lines.map((l) => l.amount)).toEqual([-100, 250]); expect(r.lines[0].reference).toBe("R1");
  });
  it("عمود مبلغ واحد + عكس الإشارة", () => {
    const rows = [["Date", "Description", "Amount"], ["2026-12-01", "x", "-40"]];
    expect(parseStatementRows(rows).lines[0].amount).toBe(-40); expect(parseStatementRows(rows, true).lines[0].amount).toBe(40);
  });
  it("بلا عناوين → خطأ، وصفوف سيئة تُتخطى", () => {
    expect(parseStatementRows([["a", "b"], ["1", "2"]]).error).toBe("NO_HEADER");
    const r = parseStatementRows([["date", "amount"], ["bad", "5"], ["2026-12-01", "7"]]); expect(r.lines).toHaveLength(1); expect(r.skipped).toBe(1);
  });
});
const B = (id: number, date: string, amount: number, m: number | null = null): BankLine => ({ id, date, amount, description: "", reference: "", matchedLineId: m });
const G = (id: number, date: string, amount: number): GlLine => ({ id, date, amount, description: "", entryLabel: "" });
describe("autoMatch", () => {
  it("بنفس المبلغ ضمن المهلة، الأقرب تاريخًا، 1:1", () => {
    const p = autoMatch([B(1, "2026-12-01", 100), B(2, "2026-12-03", 100)], [G(10, "2026-12-03", 100), G(11, "2026-12-01", 100)], new Set());
    expect(p).toEqual([{ bankId: 1, glId: 11, dayDiff: 0 }, { bankId: 2, glId: 10, dayDiff: 0 }]);
  });
  it("خارج المهلة أو إشارة مختلفة أو مطابَق سابقًا → لا", () => {
    expect(autoMatch([B(1, "2026-12-01", 100)], [G(10, "2026-12-20", 100)], new Set())).toHaveLength(0);
    expect(autoMatch([B(1, "2026-12-01", 100)], [G(10, "2026-12-01", -100)], new Set())).toHaveLength(0);
    expect(autoMatch([B(1, "2026-12-01", 100)], [G(10, "2026-12-01", 100)], new Set([10]))).toHaveLength(0);
    expect(autoMatch([B(1, "2026-12-01", 100, 5)], [G(10, "2026-12-01", 100)], new Set())).toHaveLength(0);
  });
  it("مبلغ واحد لسطرين بنكيين → واحد فقط يُطابَق", () => {
    expect(autoMatch([B(1, "2026-12-01", 100), B(2, "2026-12-01", 100)], [G(10, "2026-12-01", 100)], new Set())).toHaveLength(1);
  });
});
describe("candidatesFor/summarize", () => {
  it("مرشحون بنفس المبلغ مرتبين بالقرب", () => {
    expect(candidatesFor(B(1, "2026-12-10", 50), [G(1, "2026-11-01", 50), G(2, "2026-12-09", 50), G(3, "2026-12-09", 60)], new Set()).map((g) => g.id)).toEqual([2, 1]);
  });
  it("الملخص: اتساق الكشف والفرق", () => {
    const bank = [B(1, "2026-12-01", 100, 10), B(2, "2026-12-02", -30)];
    const s = summarize(bank, [G(10, "2026-12-01", 100), G(11, "2026-12-03", 15)], new Set([10]), 1000, 1070, 1055);
    expect(s).toMatchObject({ matched: 1, unmatchedBank: 1, unmatchedGl: 1, unmatchedBankTotal: -30, unmatchedGlTotal: 15, statementSum: 70, statementConsistent: true, diff: 15 });
    expect(summarize(bank, [], new Set(), 1000, 999, 0).statementConsistent).toBe(false);
  });
});

describe("كشف بنكي حقيقي: عناوين بعد ترويسة طويلة، مدين سالب، عمود رصيد", () => {
  const meta = Array.from({ length: 27 }, (_, i) => [i % 2 ? "إجمالي المبلغ المدين" : "الكل", null, null]);
  const rows: unknown[][] = [...meta,
    ["[SA]Processing Date", "التفاصيل", "الوصف", "المرجع", "مدين", "دائن", "الرصيد"],
    [new Date(2026, 11, 7), "تحويل وارد", "شراء", "R1", "", "120.00", "5,538.10"],
    [new Date(2026, 11, 5), "حوالة صادرة", "بضاعة", "R2", "-4,000.00", "", "5,418.10"],
    [new Date(2026, 11, 1), "إيداع", "نقاط بيع", "R3", "", "675.00", "9,418.10"],
  ];
  it("يجد صف العناوين بعد الصف 15 ويقرأ التاريخ المحلي بلا انحراف", () => { const r = parseStatementRows(rows); expect(r.error).toBeNull(); expect(r.lines.map((l) => l.date)).toEqual(["2026-12-07", "2026-12-05", "2026-12-01"]); });
  it("المدين السالب يبقى سحبًا (−) والدائن إيداعًا (+)", () => { expect(parseStatementRows(rows).lines.map((l) => l.amount)).toEqual([120, -4000, 675]); });
  it("يدمج التفاصيل والوصف في بيان واحد", () => { expect(parseStatementRows(rows).lines[1].description).toBe("حوالة صادرة — بضاعة"); });
  it("تاريخ UTC منتصف الليل يُقرأ نفس اليوم", () => { expect(parseDate(new Date(Date.UTC(2026, 11, 7)))).toBe("2026-12-07"); });
});
describe("suggestBalances", () => {
  const L = (a: number): { date: string; description: string; reference: string; amount: number } => ({ date: "2026-12-01", description: "", reference: "", amount: a });
  it("كشف تنازلي متسق", () => { expect(suggestBalances([L(120), L(-100), L(50)], [570, 450, 550])).toEqual({ opening: 500, closing: 570 }); });
  it("كشف تصاعدي متسق", () => { expect(suggestBalances([L(50), L(-100), L(120)], [550, 450, 570])).toEqual({ opening: 500, closing: 570 }); });
  it("أرصدة غير متسقة أو ناقصة → لا تخمين", () => { expect(suggestBalances([L(10), L(10)], [100, 500])).toBeUndefined(); expect(suggestBalances([L(10)], [null])).toBeUndefined(); });
});

describe("تطوير المطابقة", () => {
  const BL = (id: number, date: string, amount: number, description = "", reference = "", m: number | null = null): BankLine => ({ id, date, amount, description, reference, matchedLineId: m });
  it("الترتيب بالثقة: الأقرب تاريخًا + مرجع مطابق أولًا", () => {
    const b = BL(1, "2026-12-04", 100, "نقاط بيع", "R-777");
    const r = rankedCandidates(b, [{ id: 10, date: "2026-12-01", amount: 100, description: "x", entryLabel: "JV-1" }, { id: 11, date: "2026-12-04", amount: 100, description: "x", entryLabel: "JV-2" }, { id: 12, date: "2026-12-03", amount: 100, description: "مرجع R-777", entryLabel: "JV-3" }, { id: 13, date: "2026-12-04", amount: 99, description: "", entryLabel: "" }], new Set());
    expect(r.map((x) => x.id)).toEqual([12, 11, 10]);
  });
  it("nearAmount: قريب المبلغ بنفس الإشارة فقط", () => {
    const n = nearAmount(BL(1, "2026-12-04", 405), [{ id: 1, date: "2026-12-04", amount: 408.27, description: "", entryLabel: "" }, { id: 2, date: "2026-12-04", amount: -408.27, description: "", entryLabel: "" }, { id: 3, date: "2026-12-04", amount: 500, description: "", entryLabel: "" }], new Set(), 5);
    expect(n.map((x) => x.id)).toEqual([1]); expect(n[0].diff).toBe(3.27);
  });
  it("reconKey وتجميع نقاط البيع بنفس رقم التسوية", () => {
    expect(reconKey("إيداع — RECON NO: 000743 REFERENCE : 64088555 SM261130")).toBe("000743"); expect(reconKey("حوالة")).toBeNull();
    const g = groupByRecon([BL(1, "2026-12-01", 675, "إيداع — RECON NO: 000743 SM"), BL(2, "2026-12-01", -0.71, "نقاط — RECON NO: 000743 000000 VS"), BL(3, "2026-12-01", -4.73, "نقاط — RECON NO: 000743 000000 FS"), BL(4, "2026-12-02", 550, "إيداع — RECON NO: 000746 SM"), BL(5, "2026-12-05", -1, "رسوم")]);
    expect(g).toHaveLength(1); expect(g[0].key).toBe("000743"); expect(g[0].total).toBe(669.56); expect(g[0].lines).toHaveLength(3);
  });
  it("اقتراح مجموعة مقابل سطر دفتر واحد أو سطرين، ولا يكرر سطر دفتر", () => {
    const grp = { key: "1", lines: [], total: 401.73, from: "2026-12-01", to: "2026-12-01" };
    const gl = [{ id: 1, date: "2026-12-02", amount: 401.73, description: "", entryLabel: "" }, { id: 2, date: "2026-12-01", amount: 300, description: "", entryLabel: "" }, { id: 3, date: "2026-12-01", amount: 101.73, description: "", entryLabel: "" }];
    expect(suggestGroupMatches([grp], gl, new Set())[0].glIds).toEqual([1]);
    expect(suggestGroupMatches([grp], gl.slice(1), new Set())[0].glIds).toEqual([2, 3]);
    expect(suggestGroupMatches([grp, { ...grp, key: "2" }], gl.slice(0, 1), new Set())).toHaveLength(1);
    expect(suggestGroupMatches([grp], gl, new Set([1, 2]))).toHaveLength(0);
  });
  it("groupBalanced يتطلب تساوي المجموعين وجهتين غير فارغتين", () => {
    expect(groupBalanced([405, -0.43, -2.84], [401.73])).toBe(true); expect(groupBalanced([405], [404.99])).toBe(false); expect(groupBalanced([], [1])).toBe(false);
  });
  it("feeCandidates: الرسوم والضريبة وخصم نقاط البيع فقط، لا الحوالات الكبيرة ولا الإيداعات", () => {
    const f = feeCandidates([BL(1, "d", -0.15, "ضريبة القيمة المضافة — CITY"), BL(2, "d", -1, "رسوم تحويل — CITY"), BL(3, "d", -4.73, "نقاط بيع ودفع إلكتروني — RECON"), BL(4, "d", -4000, "حوالة فورية محلية صادرة — Charges: 1.00"), BL(5, "d", 405, "إيداع مبالغ نقاط البيع للبائع — RECON"), BL(6, "d", -2, "رسوم", "", 9)]);
    expect(f.map((x) => x.id)).toEqual([1, 2, 3]);
  });
  it("feeCandidates: شراء عبر نقاط بيع (عملية شراء بالبطاقة) ليس رسومًا", () => {
    const f = feeCandidates([BL(1, "d", -500, "شراء عبر نقاط بيع - مدى أثير — MERCHANT"), BL(2, "d", -380, "شراء عبر نقاط بيع — MERCHANT"), BL(3, "d", -4.73, "نقاط بيع ودفع إلكتروني — RECON"), BL(4, "d", -200, "سحب نقدي صراف — ATM")]);
    expect(f.map((x) => x.id)).toEqual([3]);
  });
});

describe("splitFeeDuplicates — منع تكرار قيد الرسوم", () => {
  const F = (id: number, date: string, amount: number): BankLine => ({ id, date, amount, description: "", reference: "", matchedLineId: null });
  const E = (id: number, date: string, amount: number, draft = true): { id: number; date: string; amount: number; label: string; draft: boolean } => ({ id, date, amount, label: `JV-${id}`, draft });
  it("المبلغ والتاريخ المتطابقان في قيد موجود (مسودة أو مُرحَّل) = مكرر", () => {
    const r = splitFeeDuplicates([F(1, "2026-12-01", -0.71), F(2, "2026-12-02", -3.85)], [E(10, "2026-12-01", -0.71), E(11, "2026-12-02", -3.85, false)]);
    expect(r.fresh).toHaveLength(0); expect(r.dups.map((d) => d.with.id)).toEqual([10, 11]);
  });
  it("تاريخ أو مبلغ مختلف = جديد", () => {
    const r = splitFeeDuplicates([F(1, "2026-12-01", -0.71), F(2, "2026-12-02", -3.85)], [E(10, "2026-12-02", -0.71), E(11, "2026-12-02", -3.80)]);
    expect(r.fresh.map((x) => x.id)).toEqual([1, 2]);
  });
  it("القيد الموجود يُستهلك مرة واحدة: سطران بنفس المبلغ والتاريخ وقيد واحد = واحد مكرر وواحد جديد", () => {
    const r = splitFeeDuplicates([F(1, "2026-12-03", -1), F(2, "2026-12-03", -1)], [E(10, "2026-12-03", -1)]);
    expect(r.dups).toHaveLength(1); expect(r.fresh.map((x) => x.id)).toEqual([2]);
  });
  it("الإيداع (موجب) لا يطابق قيد سحب", () => { expect(splitFeeDuplicates([F(1, "2026-12-03", -1)], [E(10, "2026-12-03", 1)]).fresh).toHaveLength(1); });
});
