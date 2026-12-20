// deno test --allow-read --allow-write --allow-run=openssl --allow-env --allow-net  (نسخة نظيفة)
import { ok, strictEqual } from "node:assert";
import { generateKeyPair, nobleSigner } from "./noble-signer.ts";
import { buildCsrPem, csrRequestBody, sec1PrivateKeyB64, templateFor } from "./csr.ts";
import { b64ToBytes, parseEcPrivateKey } from "./der.ts";

const P = { commonName: "TST-MIHWAR-399999999900003", serial: "1-Mihwar|2-MihwarERP|3-5fb0844e-a123-4899-b075-61347ae210df", vat: "399999999900003", branchName: "Dalla Branch", orgName: "Mihwar Sandbox Test", invoiceType: "1100", address: "RRRD2929", category: "Retail", template: "ZATCA-Code-Signing" as const };
async function openssl(args: string[], stdin?: string): Promise<string> {
  const c = new Deno.Command("openssl", { args, stdin: "piped", stdout: "piped", stderr: "piped" }).spawn();
  const w = c.stdin.getWriter(); await w.write(new TextEncoder().encode(stdin ?? "")); await w.close();
  const o = await c.output(); return new TextDecoder().decode(o.stdout) + new TextDecoder().decode(o.stderr);
}
const norm = (t: string) => t.split("\n").filter((l) => /Subject:|ZATCA-Code|DirName|Signature Algorithm|ASN1 OID|Attributes|Requested Extensions|Public Key Algorithm|Version/.test(l)).map((l) => l.trim()).join("\n");

Deno.test("CSR: openssl verifies signature and structure equals the SDK's CSR", async () => {
  const { privateKey, publicKey } = generateKeyPair();
  const pem = await buildCsrPem(P, publicKey, nobleSigner(privateKey));
  const v = await openssl(["req", "-verify", "-noout"], pem);
  ok(/verify OK/.test(v), v);
  const mine = await openssl(["req", "-noout", "-text"], pem);
  const sdkPem = new TextDecoder().decode(b64ToBytes(Deno.readTextFileSync(new URL("./fixtures/sdk-sandbox-csr.b64.txt", import.meta.url)).trim()));
  const theirs = await openssl(["req", "-noout", "-text"], sdkPem);
  strictEqual(norm(mine), norm(theirs));
});
Deno.test("CSR: request body, key export round-trip, templates", async () => {
  const { privateKey, publicKey } = generateKeyPair();
  const pem = await buildCsrPem(P, publicKey, nobleSigner(privateKey));
  strictEqual(atob(JSON.parse(csrRequestBody(pem)).csr), pem);
  const back = parseEcPrivateKey(b64ToBytes(sec1PrivateKeyB64(privateKey, publicKey)));
  strictEqual(Array.from(back).join(","), Array.from(privateKey).join(","));
  strictEqual(templateFor("production"), "ZATCA-Code-Signing"); strictEqual(templateFor("simulation"), "PREZATCA-Code-Signing");
  const pk = Deno.makeTempFileSync(); Deno.writeTextFileSync(pk, "-----BEGIN EC PRIVATE KEY-----\n" + sec1PrivateKeyB64(privateKey, publicKey).replace(/(.{64})/g, "$1\n") + "\n-----END EC PRIVATE KEY-----\n");
  ok(/secp256k1/.test(await openssl(["ec", "-in", pk, "-noout", "-text"])));
});
