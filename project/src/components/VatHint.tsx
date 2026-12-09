// تلميح غير مانع تحت حقل الرقم الضريبي: يظهر فقط إن كُتب رقم بصيغة غير صحيحة (15 رقمًا يبدأ وينتهي بـ 3).
import { isSaudiVatNumber } from "../pages/print/zatca";
import { useLang } from "../context/LanguageContext";

export default function VatHint({ value, who }: { value: string | null | undefined; who: "seller" | "buyer" }): JSX.Element | null {
  const { t } = useLang(); const v = (value ?? "").trim();
  if (!v || isSaudiVatNumber(v)) return null;
  const msg = who === "seller"
    ? t("Invalid VAT number format (15 digits, starts and ends with 3). The invoice QR code may be rejected by ZATCA scanners.", "صيغة الرقم الضريبي غير صحيحة (15 رقمًا يبدأ وينتهي بـ 3). قد يُرفض رمز QR للفاتورة عند المسح.")
    : t("Invalid VAT number format (15 digits, starts and ends with 3). Tax invoices need a valid buyer VAT number.", "صيغة الرقم الضريبي غير صحيحة (15 رقمًا يبدأ وينتهي بـ 3). الفاتورة الضريبية تحتاج رقمًا ضريبيًا صحيحًا للمشتري.");
  return <p role="status" data-testid="vat-hint" className="mt-1 text-[11px] text-amber-300" dir="auto">{msg}</p>;
}
