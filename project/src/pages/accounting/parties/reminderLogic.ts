// =============================================================
// reminderLogic.ts — رسالة تذكير بالرصيد المستحق عبر واتساب (دوال نقية).
// تُفتح الرسالة جاهزة في واتساب ويرسلها المستخدم بنفسه؛ لا إرسال تلقائي ولا خدمة مدفوعة.
// =============================================================
import { whatsappLink } from "../../lib/whatsappLink";

export type ReminderInput = { name: string; balance: number; overdue: number; asOf: string; orgName: string; lang: "ar" | "en"; phone: string | null | undefined; dial?: string };

const money = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** هل يصلح الطرف للتذكير؟ رصيد مستحق موجب ورقم صالح */
export function canRemind(balance: number, phone: string | null | undefined, dial = "966"): boolean {
  return balance > 0.004 && whatsappLink(phone, dial) != null;
}

export function reminderText(i: ReminderInput): string {
  const od = i.overdue > 0.004;
  if (i.lang === "en") {
    return [`Hello ${i.name},`, `A friendly reminder from ${i.orgName}: your outstanding balance as of ${i.asOf} is SAR ${money(i.balance)}${od ? `, of which SAR ${money(i.overdue)} is overdue` : ""}.`, "Kindly arrange payment at your earliest convenience. If you have already paid, please ignore this message and send us the transfer details. Thank you."].join("\n");
  }
  return [`السلام عليكم ${i.name}،`, `تذكير ودّي من ${i.orgName}: رصيدكم المستحق حتى ${i.asOf} هو ${money(i.balance)} ر.س${od ? `، منه ${money(i.overdue)} ر.س متأخر السداد` : ""}.`, "نأمل التكرم بسداد المبلغ في أقرب وقت. وإن كنتم قد سددتم فنرجو تجاهل الرسالة وإرسال بيانات التحويل. شاكرين تعاونكم."].join("\n");
}

/** رابط واتساب بالنص الجاهز، أو null إن لم يصلح الطرف */
export function reminderLink(i: ReminderInput): string | null {
  if (!canRemind(i.balance, i.phone, i.dial ?? "966")) return null;
  const base = whatsappLink(i.phone, i.dial ?? "966");
  return base ? `${base}?text=${encodeURIComponent(reminderText(i))}` : null;
}
