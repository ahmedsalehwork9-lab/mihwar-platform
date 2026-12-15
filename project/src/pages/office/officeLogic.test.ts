import { describe, expect, it } from "vitest";
import { bankShareText, cleanIban, contactShareText, daysUntil, expiryAlerts, expiryStatus, groupIban, isSaudiIban, isValidIbanLoose, maskIban, searchText, sortItems, validateItem, whatsappNumber, type OfficeItem } from "./officeLogic";

const T = new Date(2026, 11, 15);
const mk = (o: Partial<OfficeItem>): OfficeItem => ({ id: 1, organization_id: 1, kind: "note", title: "x", data: {}, party_id: null, expires_on: null, pinned: false, ...o });
const IBAN = "SA0380000000608010167519";

describe("iban", () => {
  it("cleans and groups", () => { expect(cleanIban("sa03 8000")).toBe("SA038000"); expect(groupIban(IBAN)).toBe("SA03 8000 0000 6080 1016 7519"); });
  it("masks keeping edges", () => { const m = maskIban(IBAN); expect(m.startsWith("SA03")).toBe(true); expect(m.endsWith("7519")).toBe(true); expect(m).not.toContain("0000"); expect(maskIban("")).toBe(""); expect(maskIban("123")).toBe("•••"); });
  it("validates mod 97", () => { expect(isValidIbanLoose(IBAN)).toBe(true); expect(isValidIbanLoose("SA0380000000608010167518")).toBe(false); expect(isValidIbanLoose("")).toBe(true); expect(isValidIbanLoose("hello")).toBe(false); });
  it("saudi format", () => { expect(isSaudiIban(IBAN)).toBe(true); expect(isSaudiIban("GB82WEST12345698765432")).toBe(false); });
});

describe("share text", () => {
  it("bank ar/en", () => {
    const it = { title: "الراجحي", data: { holder: "مؤسسة س", iban: IBAN, bank: "الراجحي" } };
    expect(bankShareText(it, "ar")).toContain("اسم المستفيد: مؤسسة س");
    expect(bankShareText(it, "en")).toContain(`IBAN: ${IBAN}`);
    expect(bankShareText(it, "en")).not.toContain("SWIFT");
  });
  it("contact", () => { expect(contactShareText({ title: "شركة", data: { person: "أحمد", role: "مبيعات", phone: "0500" } }, "ar")).toBe("شركة\nالمسؤول: أحمد (مبيعات)\nجوال: 0500"); });
});

describe("whatsapp", () => {
  it("normalizes saudi", () => { expect(whatsappNumber("0501234567")).toBe("966501234567"); expect(whatsappNumber("+966 50 123 4567")).toBe("966501234567"); expect(whatsappNumber("501234567")).toBe("966501234567"); expect(whatsappNumber("٠٥٠١٢٣٤٥٦٧")).toBe("966501234567"); expect(whatsappNumber("00971501234567")).toBe("971501234567"); });
  it("rejects bad", () => { expect(whatsappNumber("abc")).toBe(""); expect(whatsappNumber("123")).toBe(""); expect(whatsappNumber(undefined)).toBe(""); });
});

describe("expiry", () => {
  it("days", () => { expect(daysUntil("2026-12-15", T)).toBe(0); expect(daysUntil("2026-12-20", T)).toBe(5); expect(daysUntil("2026-12-10", T)).toBe(-5); expect(daysUntil(null, T)).toBeNull(); expect(daysUntil("bad", T)).toBeNull(); });
  it("status", () => { expect(expiryStatus("2026-12-14", T)).toBe("expired"); expect(expiryStatus("2026-12-15", T)).toBe("soon"); expect(expiryStatus("2027-01-14", T)).toBe("soon"); expect(expiryStatus("2027-01-15", T)).toBe("ok"); expect(expiryStatus(null, T)).toBe("none"); });
  it("alerts", () => { const a = expiryAlerts([mk({ id: 1, expires_on: "2027-06-01" }), mk({ id: 2, expires_on: "2026-12-01" }), mk({ id: 3, expires_on: "2026-12-30" }), mk({ id: 4 })], T); expect(a.map((x) => x.id)).toEqual([2, 3]); });
});

describe("sort & search", () => {
  it("pinned first then nearest expiry", () => {
    const s = sortItems([mk({ id: 1 }), mk({ id: 2, expires_on: "2027-03-01" }), mk({ id: 3, expires_on: "2026-12-20" }), mk({ id: 4, pinned: true })], T);
    expect(s.map((x) => x.id)).toEqual([4, 3, 2, 1]);
  });
  it("search indexes only last4 of iban", () => {
    const t = searchText(mk({ kind: "bank", title: "الراجحي", data: { iban: IBAN } }), "مورد");
    expect(t).toContain("7519"); expect(t).not.toContain(IBAN); expect(t).toContain("مورد");
  });
});

describe("validate", () => {
  it("rules", () => {
    expect(validateItem("note", " ", {}, "")).toBe("title");
    expect(validateItem("bank", "b", { iban: "SA00" }, "")).toBe("iban");
    expect(validateItem("bank", "b", { iban: IBAN }, "")).toBeNull();
    expect(validateItem("document", "d", {}, "15/12/2026")).toBe("date");
    expect(validateItem("contact", "c", { phone: "abc" }, "")).toBe("phone");
    expect(validateItem("contact", "c", { phone: "0501234567" }, "2026-12-15")).toBeNull();
  });
});

import { checkFile, fmtSize, isOfficePath, officeFilePath, safeFileName, MAX_FILE_BYTES, MAX_FILES_PER_ITEM } from "./officeLogic";
describe("office files", () => {
  const f = (name: string, size = 1000, type = "application/pdf") => ({ name, size, type });
  it("accepts pdf/images/office, rejects others", () => {
    expect(checkFile(f("a.pdf"), 0)).toBeNull(); expect(checkFile(f("a.jpg", 5, "image/jpeg"), 0)).toBeNull(); expect(checkFile(f("a.docx", 5, ""), 0)).toBeNull();
    expect(checkFile(f("a.exe", 5, "application/x-msdownload"), 0)).toBe("type"); expect(checkFile(f("a.html", 5, "text/html"), 0)).toBe("type");
  });
  it("size, empty and count limits", () => { expect(checkFile(f("a.pdf", MAX_FILE_BYTES + 1), 0)).toBe("size"); expect(checkFile(f("a.pdf", 0), 0)).toBe("empty"); expect(checkFile(f("a.pdf"), MAX_FILES_PER_ITEM)).toBe("count"); });
  it("safe names keep extension and arabic letters", () => { expect(safeFileName("سجل تجاري 2026.PDF")).toBe("سجل_تجاري_2026.pdf"); expect(safeFileName("../../etc/passwd")).toBe("etc_passwd"); expect(safeFileName("???.png")).toBe("file.png"); });
  it("path is org-prefixed and guarded", () => { const p = officeFilePath(5, 123, "x y.pdf"); expect(p).toBe("5/office/123-x_y.pdf"); expect(isOfficePath(5, p)).toBe(true); expect(isOfficePath(6, p)).toBe(false); expect(isOfficePath(5, "5/office/../7/x")).toBe(false); expect(isOfficePath(5, "5/12/x.pdf")).toBe(false); });
  it("size label", () => { expect(fmtSize(500)).toBe("1 KB"); expect(fmtSize(2 * 1048576)).toBe("2.0 MB"); });
});
