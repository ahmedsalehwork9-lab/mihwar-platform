// منطق نقي لاختيار ما يُطبع من مستند زكاة: رمز المبسّطة هو رمز البائع الموقّع، أما الفاتورة الضريبية (B2B) فلا يُطبع لها
// شيء قبل الاعتماد، وبعده يُطبع الرمز الذي أضافته الهيئة (داخل clearedInvoice في الرد المحفوظ).
export type DocLite = { qr: string; status: string; xml?: string | null; response?: unknown };

/** فاتورة/إشعار ضريبي (B2B): النوع الظاهر في الـXML name="01…". */
export const isStandardDoc = (xml: string | null | undefined): boolean => /<cbc:InvoiceTypeCode name="01/.test(xml ?? "");

function fromBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** رمز QR الذي وضعته الهيئة في الفاتورة المعتمدة، أو null. */
export function clearedQrOf(response: unknown): string | null {
  const ci = (response as { clearedInvoice?: unknown } | null)?.clearedInvoice;
  if (typeof ci !== "string" || !ci) return null;
  try {
    const m = /<cbc:ID>QR<\/cbc:ID>\s*<cac:Attachment>\s*<cbc:EmbeddedDocumentBinaryObject[^>]*>\s*([^<\s]+)\s*</.exec(fromBase64Utf8(ci));
    return m ? m[1] : null;
  } catch { return null; }
}

export type QrPick = { kind: "ok"; qr: string; status: string } | { kind: "pending"; reason: "not_cleared" | "rejected" };

/** ما يُطبع لمستند محفوظ. الضريبي غير المعتمد لا يُطبع له رمز (الرمز الموقّع محليًا ليس رمز الهيئة). */
export function pickQr(doc: DocLite): QrPick {
  if (!isStandardDoc(doc.xml)) return { kind: "ok", qr: doc.qr, status: doc.status };
  if (doc.status === "cleared") {
    const q = clearedQrOf(doc.response);
    return q ? { kind: "ok", qr: q, status: doc.status } : { kind: "pending", reason: "not_cleared" };
  }
  return { kind: "pending", reason: doc.status === "rejected" ? "rejected" : "not_cleared" };
}

export const PENDING_TEXT: Record<"not_cleared" | "rejected", { en: string; ar: string }> = {
  not_cleared: { en: "Tax invoice (B2B) is awaiting ZATCA clearance — it cannot be printed until cleared. Try again shortly.", ar: "الفاتورة الضريبية (B2B) بانتظار اعتماد هيئة الزكاة ولا تُطبع قبل الاعتماد. حاول بعد قليل." },
  rejected: { en: "ZATCA rejected this tax invoice (B2B). Check Settings ▸ ZATCA.", ar: "رفضت الهيئة هذه الفاتورة الضريبية (B2B). راجع الإعدادات ← الفوترة الإلكترونية." },
};
