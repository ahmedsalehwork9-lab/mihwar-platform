// =============================================================
// src/pages/orders/utils/generateVerificationQR.ts
// =============================================================
import { qrDataUrl } from "../../print/zatca";
 
export function generateVerificationQR(
  verifyUrl: string
): string {
  // توليد محلي (SVG) بدل خدمة خارجية: يعمل بلا إنترنت ولا تُرسل روابط التحقق لطرف ثالث.
  return qrDataUrl(verifyUrl, 300);
}
 
export function buildVerifyUrl(orderId: number): string {
  // ترتيب الأولوية:
  // 1) متغيّر البيئة VITE_APP_URL لو موجود (يُضبط في .env وعلى Vercel)
  // 2) نفس دومين الموقع الحالي تلقائيًا (يعمل على اللايف والمحلي)
  // 3) دومين الموقع الصحيح كحل أخير
  const baseUrl =
    import.meta.env.VITE_APP_URL ||
    (typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://mihwar-b2b.vercel.app");
 
  return `${baseUrl}/verify/${orderId}`;
}