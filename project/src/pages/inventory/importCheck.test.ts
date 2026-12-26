import { describe, expect, it } from "vitest";
import { checkImportRows } from "./importCheck";

const C = { visibility: -1, barcode: -1, image: -1 };
const row = (code: string, name: string, qty: string, price: string): string[] => [code, name, "", "", qty, price];

describe("checkImportRows", () => {
  it("keeps valid rows and numbers lines from 2", () => {
    const r = checkImportRows([row("A1", "x", "5", "10")], C);
    expect(r.valid).toHaveLength(1); expect(r.valid[0].line).toBe(2); expect(r.issues).toHaveLength(0);
  });
  it("skips missing code/name, negative qty and bad price with reasons", () => {
    const r = checkImportRows([row("", "x", "1", "1"), row("B", "", "1", "1"), row("C", "c", "-3", "1"), row("D", "d", "1", "abc")], C);
    expect(r.valid).toHaveLength(0);
    expect(r.issues.map((i) => i.kind)).toEqual(["no_code", "no_name", "bad_qty", "bad_price"]);
  });
  it("imports only the first row of a duplicated code and reports the rest (40W15 case)", () => {
    const r = checkImportRows([row("40W15", "5L", "7", "10"), row("40W15", "4L", "3", "9")], C);
    expect(r.valid.map((v) => v.product_name)).toEqual(["5L"]);
    expect(r.issues[0]).toMatchObject({ kind: "dup_code", line: 3, detail: "2", skipped: true });
  });
  it("warns on zero price but still imports", () => {
    const r = checkImportRows([row("Z", "z", "1", "0")], C);
    expect(r.valid).toHaveLength(1); expect(r.issues[0]).toMatchObject({ kind: "zero_price", skipped: false });
  });
});

describe("checkImportRows — shelf column", () => {
  const CS = { visibility: -1, barcode: -1, image: -1, shelf: 6 };
  const withShelf = (shelf: string): string[] => ["S1", "x", "", "", "1", "1", shelf];
  it("reads the shelf column when present and trims it", () => {
    expect(checkImportRows([withShelf("  A-03-2 ")], CS).valid[0].shelf).toBe("A-03-2");
  });
  it("empty cell or missing column gives an empty shelf (never clears an existing one)", () => {
    expect(checkImportRows([withShelf("")], CS).valid[0].shelf).toBe("");
    expect(checkImportRows([withShelf("A-1")], C).valid[0].shelf).toBe("");
  });
  it("shelf longer than 40 chars is dropped with a non-skipping warning", () => {
    const r = checkImportRows([withShelf("X".repeat(41))], CS);
    expect(r.valid).toHaveLength(1); expect(r.valid[0].shelf).toBe("");
    expect(r.issues[0]).toMatchObject({ kind: "long_shelf", skipped: false });
    expect(checkImportRows([withShelf("X".repeat(40))], CS).issues).toHaveLength(0);
  });
});
