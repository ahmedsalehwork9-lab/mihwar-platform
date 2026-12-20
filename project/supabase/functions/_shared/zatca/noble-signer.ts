// موقِّع ECDSA (secp256k1 + SHA-256، صيغة DER) للتشغيل داخل Deno / Edge Functions بلا Node crypto.
import { secp256k1 } from "npm:@noble/curves@1.9.7/secp256k1";
import { sha256 } from "npm:@noble/hashes@1.8.0/sha2";
import type { EcdsaSigner } from "./sign.ts";

/** privateKey: الـ32 بايت الخام (من parseEcPrivateKey). الرسالة تُجزَّأ بـSHA-256 داخليًا كما يفعل OpenSSL/SDK. */
export function nobleSigner(privateKey: Uint8Array): EcdsaSigner {
  return (message: Uint8Array) => {
    const sig = secp256k1.sign(sha256(message), privateKey);
    return Promise.resolve(sig.toDERRawBytes());
  };
}

/** مفتاح جديد على secp256k1: الخاص (32 بايت) والعام غير المضغوط (65 بايت). */
export function generateKeyPair(): { privateKey: Uint8Array; publicKey: Uint8Array } {
  const privateKey = secp256k1.utils.randomPrivateKey();
  return { privateKey, publicKey: secp256k1.getPublicKey(privateKey, false) };
}
