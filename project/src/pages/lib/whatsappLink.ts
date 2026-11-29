// =============================================================
// whatsappLink.ts — يحوّل رقم جوال إلى رابط واتساب (wa.me). دالة نقية قابلة للاختبار.
// القواعد: الرقم الدولي (+ أو 00) يُستخدم كما هو؛ الرقم المحلي بصفر بادئ يأخذ مفتاح دولة الطلب (dial)؛
// الرقم بلا صفر ولا + يُعامل كدولي إن كان طوله ≥ 11 وإلا يُضاف له المفتاح. يرجع null إن لم يصلح الرقم.
// =============================================================
export function whatsappLink(phone: string | null | undefined, dial?: string | null): string | null {
  const raw = String(phone ?? "").trim();
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  const plus = d.startsWith("+");
  d = d.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (!plus && d.startsWith("0")) { if (!dial) return null; d = dial + d.replace(/^0+/, ""); }
  else if (!plus && dial && d.length < 11 && !d.startsWith(dial)) d = dial + d;
  return d.length >= 8 && d.length <= 15 ? `https://wa.me/${d}` : null;
}
