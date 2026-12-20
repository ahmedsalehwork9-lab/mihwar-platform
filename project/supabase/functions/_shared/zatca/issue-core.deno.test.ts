// deno test --allow-read --allow-env --allow-net  (من نسخة نظيفة خارج مجلد فيه node_modules)
import { ok, strictEqual, rejects } from "node:assert";
import { b64ToBytes } from "./der.ts";
import { nobleSigner } from "./noble-signer.ts";
import { issue, type DocRow, type IssueDeps, type UnitRow } from "./issue-core.ts";

const fx = (n: string) => Deno.readTextFileSync(new URL(`./fixtures/${n}`, import.meta.url)).trim();
const PIH0 = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==";

function fake(opts: { http?: number; conflictsFirst?: number; reportThrows?: boolean } = {}) {
  const unit: UnitRow = { id: 1, organization_id: 1, branch_id: 73, environment: "sandbox", status: "active", cert_b64: fx("sandbox-cert.b64.txt"), key_secret_id: "k", api_secret_id: "a", icv_last: 0, pih_last: PIH0 };
  const docs: (DocRow & { source: string; marks: string[] })[] = [];
  let conflicts = opts.conflictsFirst ?? 0; let reports = 0; let lastAuth = "";
  const deps: IssueDeps = {
    getUnit: async () => ({ ...unit }),
    findDocBySource: async (t, i) => docs.find((d) => d.source === `${t}:${i}`) ?? null,
    getSecret: async (id) => (id === "k" ? fx("sandbox-key-sec1.b64.txt") : "SECRET"),
    makeSigner: nobleSigner,
    commit: async (_u, expected, doc) => {
      if (conflicts-- > 0) { unit.icv_last += 1; throw new Error("ZATCA_ICV_CONFLICT"); }
      if (expected !== unit.icv_last || doc.pih !== unit.pih_last) throw new Error("ZATCA_ICV_CONFLICT");
      const id = docs.length + 1;
      docs.push({ id, icv: expected + 1, uuid: String(doc.uuid), invoice_hash: String(doc.invoice_hash), qr: String(doc.qr), xml: String(doc.xml), status: "signed", source: `${doc.source_table}:${doc.source_id}`, marks: [] });
      unit.icv_last = expected + 1; unit.pih_last = String(doc.invoice_hash);
      return id;
    },
    markResult: async (id, s) => { docs[id - 1].status = s; docs[id - 1].marks.push(s); },
    report: async (_e, auth) => { reports++; lastAuth = auth; if (opts.reportThrows) throw new Error("network down"); return { http: opts.http ?? 200, body: { validationResults: { status: "PASS" } } }; },
    now: () => new Date("2026-12-20T14:30:00Z"),
  };
  return { deps, docs, unit, get reports() { return reports; }, get auth() { return lastAuth; } };
}
const req = (id: number) => ({
  unitId: 1, docType: "invoice" as const, sourceTable: "gl_sales_invoices", sourceId: id,
  input: { number: "INV-" + id, kind: "simplified" as const, seller: { name: "شركة السرعة القصوى", vat: "399999999900003", crn: "1010010000", street: "Prince Sultan", building: "2322", district: "Al-Murabba", city: "Riyadh", postal: "23333" }, lines: [{ name: "كتاب", qty: 2, unitPrice: 2 }], paymentMeansCode: "10" },
});

Deno.test("issue: signs, commits ICV 1, reports, chains PIH to second invoice", async () => {
  const f = fake();
  const a = await issue(f.deps, req(1));
  strictEqual(a.icv, 1); strictEqual(a.status, "reported"); strictEqual(a.reused, false);
  const b = await issue(f.deps, req(2));
  strictEqual(b.icv, 2);
  ok(f.docs[1].xml.includes(a.invoiceHash), "second invoice PIH must be the first invoice hash");
  strictEqual(f.reports, 2);
  ok(atob(f.auth).endsWith(":SECRET"));
  ok(a.qr.length > 100);
});
Deno.test("issue: same source twice returns the same document (idempotent)", async () => {
  const f = fake();
  const a = await issue(f.deps, req(7)); const b = await issue(f.deps, req(7));
  strictEqual(b.reused, true); strictEqual(b.docId, a.docId); strictEqual(f.docs.length, 1); strictEqual(f.reports, 1);
});
Deno.test("issue: ICV conflict is retried with fresh counter", async () => {
  const f = fake({ conflictsFirst: 2 });
  const a = await issue(f.deps, req(3));
  strictEqual(a.icv, 3); strictEqual(f.docs.length, 1);
});
Deno.test("issue: ZATCA 400 -> rejected, 503 -> error with retry, throw -> error; document is still kept", async () => {
  const r = await issue(fake({ http: 400 }).deps, req(4)); strictEqual(r.status, "rejected");
  const e = await issue(fake({ http: 503 }).deps, req(5)); strictEqual(e.status, "error");
  const t = fake({ reportThrows: true }); const x = await issue(t.deps, req(6)); strictEqual(x.status, "error"); strictEqual(t.docs.length, 1);
});
Deno.test("issue: standard invoice is refused (clearance not built); inactive unit refused", async () => {
  const f = fake();
  await rejects(() => issue(f.deps, { ...req(8), input: { ...req(8).input, kind: "standard" } }), /ZATCA_UNSUPPORTED/);
  f.unit.status = "draft";
  await rejects(() => issue(f.deps, req(9)), /ZATCA_UNIT_NOT_ACTIVE/);
  strictEqual(f.docs.length, 0);
});
