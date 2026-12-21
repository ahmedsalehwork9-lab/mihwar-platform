// AddPartyButton.tsx — زر موحّد «مورد جديد / عميل جديد»: نفس الشكل والموضع في فاتورة المشتريات الآجلة وفاتورة المبيعات.
// زمردي مُصمَت بأيقونة UserPlus ونص ثنائي اللغة؛ مقروء في الوضعين الداكن والفاتح (قواعد bg-emerald-600 text-white في الوضع الفاتح).
import { UserPlus } from "lucide-react";
import { useLang } from "../../context/LanguageContext";

type Props = { kind: "supplier" | "customer"; onClick: () => void; testId?: string; active?: boolean; disabled?: boolean };

export const ADD_PARTY_LABEL = {
  supplier: { en: "New supplier", ar: "مورد جديد" },
  customer: { en: "New customer", ar: "عميل جديد" },
} as const;

export default function AddPartyButton({ kind, onClick, testId, active, disabled }: Props): JSX.Element {
  const { t } = useLang();
  const l = ADD_PARTY_LABEL[kind];
  const text = t(l.en, l.ar);
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={text} aria-label={text} aria-pressed={active ?? undefined} data-testid={testId} data-add-party={kind}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white shadow-sm transition-colors hover:bg-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50 ${active ? "ring-2 ring-emerald-300" : ""}`}>
      <UserPlus size={14} aria-hidden />
      <span>{text}</span>
    </button>
  );
}
