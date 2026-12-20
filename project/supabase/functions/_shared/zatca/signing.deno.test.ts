// يُشغَّل بـ: deno test --allow-read --allow-env --allow-net=registry.npmjs.org  (من مجلد _shared/zatca)
import { createPublicKey, createVerify } from "node:crypto";
import { strictEqual as assertEquals, ok as assert } from "node:assert";
import { b64ToBytes, parseCert, parseEcPrivateKey } from "./der.ts";
import { nobleSigner } from "./noble-signer.ts";
import { signInvoice, invoiceHashFromXml } from "./sign.ts";
import type { ZatcaInvoiceInput } from "./build.ts";

const fx = (n: string) => Deno.readTextFileSync(new URL(`./fixtures/${n}`, import.meta.url)).trim();

Deno.test("Deno: noble signature verifies with node:crypto against the sample cert public key", async () => {
  const certB64 = fx("sandbox-cert.b64.txt");
  const key = parseEcPrivateKey(b64ToBytes(fx("sandbox-key-sec1.b64.txt")));
  const sign = nobleSigner(key);
  const msg = new TextEncoder().encode("hello zatca");
  const sig = await sign(msg);
  const spki = parseCert(b64ToBytes(certB64)).spki;
  const pub = createPublicKey({ key: Buffer.from(spki), format: "der", type: "spki" });
  const v = createVerify("sha256"); v.update(msg);
  assert(v.verify(pub, Buffer.from(sig)));
});

Deno.test("Deno: full invoice signs and the embedded signature verifies", async () => {
  const input: ZatcaInvoiceInput = {
    number: "SME00010", uuid: "8e6000cf-1a98-4174-b3e7-b5d5954bc10d", issueDate: "2022-08-17", issueTime: "17:41:08",
    kind: "simplified", icv: 10, pih: "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==",
    seller: { name: "شركة السرعة القصوى", vat: "399999999900003", crn: "1010010000", street: "Prince Sultan", building: "2322", district: "Al-Murabba", city: "Riyadh", postal: "23333" },
    lines: [{ name: "كتاب", qty: 2, unitPrice: 2 }],
    paymentMeansCode: "10",
  };
  const certB64 = fx("sandbox-cert.b64.txt");
  const key = parseEcPrivateKey(b64ToBytes(fx("sandbox-key-sec1.b64.txt")));
  const s = await signInvoice(input, { certBase64: certB64, sign: nobleSigner(key) }, "2022-08-17T17:41:08");
  assert(s.xml.includes("<ds:SignatureValue>"));
  assertEquals(await invoiceHashFromXml(s.xml), s.invoiceHash);
  const sigB64 = /<ds:SignatureValue>([^<]+)<\/ds:SignatureValue>/.exec(s.xml)![1];
  const spki = parseCert(b64ToBytes(certB64)).spki;
  const pub = createPublicKey({ key: Buffer.from(spki), format: "der", type: "spki" });
  const v = createVerify("sha256"); v.update(Buffer.from(s.invoiceHash, "base64"));
  assert(v.verify(pub, Buffer.from(sigB64, "base64")));
});
