import { describe, expect, it } from "vitest";
import { MAX_BYTES, buildPath, checkFile, fmtSize, kindLabel, kindsFor, parseRow, sanitizeName } from "./attachLogic";

describe("مرفقات المستندات", () => {
  it("التحقق من الملف", () => {
    expect(checkFile({ name: "a.pdf", size: 100, type: "application/pdf" })).toEqual({ ok: true });
    expect(checkFile({ name: "a.jpg", size: 100, type: "image/jpeg" }).ok).toBe(true);
    expect(checkFile({ name: "a.heic", size: 100, type: "" }).ok).toBe(true);
    expect(checkFile({ name: "a.exe", size: 100, type: "application/x-msdownload" })).toEqual({ ok: false, reason: "type" });
    expect(checkFile({ name: "a.exe", size: 100, type: "" })).toEqual({ ok: false, reason: "type" });
    expect(checkFile({ name: "a.svg", size: 100, type: "image/svg+xml" })).toEqual({ ok: false, reason: "type" });
    expect(checkFile({ name: "a.pdf", size: 0, type: "application/pdf" })).toEqual({ ok: false, reason: "empty" });
    expect(checkFile({ name: "a.pdf", size: MAX_BYTES + 1, type: "application/pdf" })).toEqual({ ok: false, reason: "too_large" });
    expect(checkFile({ name: "a.pdf", size: MAX_BYTES, type: "application/pdf" }).ok).toBe(true);
  });
  it("المسار يطابق شرط الخادم ولا يسمح بالتجاوز", () => {
    const p = buildPath(1, "purchase_invoice", 55, "فاتورة ../المورد #1.pdf", 1700000000000);
    expect(p.startsWith("1/doc/purchase_invoice/55/1700000000000-")).toBe(true); expect(p).not.toContain(".."); expect(p).not.toContain(" "); expect(p.split("/")).toHaveLength(5);
    expect(sanitizeName("")).toBe("file"); expect(sanitizeName("a b/c\\d.pdf")).toBe("a_b_c_d.pdf"); expect(sanitizeName("..a...pdf")).toBe("a.pdf");
  });
  it("الأنواع المقترحة والتسميات والحجم", () => {
    expect(kindsFor("purchase_invoice")[0]).toBe("supplier_invoice"); expect(kindsFor("quotation")[0]).toBe("customer_po"); expect(kindsFor("goods_issue")).toEqual(["delivery_proof", "other"]);
    expect(kindLabel("customer_po", "ar")).toBe("أمر شراء العميل"); expect(kindLabel("supplier_invoice", "en")).toBe("Supplier invoice"); expect(kindLabel("zzz", "ar")).toBe("zzz");
    expect(fmtSize(512)).toBe("512 B"); expect(fmtSize(2048)).toBe("2 KB"); expect(fmtSize(5 * 1048576)).toBe("5.0 MB");
  });
  it("تحليل الصف", () => { expect(parseRow({ id: 3, doc_type: "quotation", doc_id: 9, kind: "customer_po", file_name: "po.pdf", file_path: "1/doc/quotation/9/x", mime_type: "application/pdf", size_bytes: "1000", created_at: "2026-12-28T10:00:00Z" })).toMatchObject({ id: 3, size: 1000, kind: "customer_po", uploadedBy: null }); });
});
