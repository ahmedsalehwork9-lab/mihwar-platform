// =============================================================
// src/components/BranchSwitcher.tsx
// مبدّل/فلتر الفرع — يظهر فقط لو المستخدم يصل لأكثر من فرع.
// الافتراضي «كل الفروع»: الصفحات تعرض بيانات المنشأة كاملة، ولا تُفلتر إلا إذا اختار المستخدم فرعًا.
// اختيار فرع يجعله فرع العمل (للإضافة) وفلتر العرض معًا؛ «كل الفروع» يُبقي فرع العمل كما هو ويُلغي الفلترة فقط.
// =============================================================

import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";

export default function BranchSwitcher() {
  const { t } = useLang();
  const { branches, branchFilter, setBranchFilter, setActiveBranchId, branchLocked } = (useAuth() as any) ?? {};
  if (!branches || branches.length < 2) return null;

  return (
    <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5">
      <span className="text-[13px]">🏪</span>
      <select
        value={branchFilter ?? ""}
        onChange={(e) => (e.target.value === "" ? setBranchFilter(null) : setActiveBranchId(Number(e.target.value)))}
        title={t("Filter by branch", "فلترة بالفرع")}
        aria-label={t("Filter by branch", "فلترة بالفرع")}
        data-testid="branch-filter"
        className="bg-transparent text-white text-sm font-bold focus:outline-none cursor-pointer max-w-[160px]"
      >
        {!branchLocked && <option value="" className="bg-slate-900 text-white">{t("All branches", "كل الفروع")}</option>}
        {branches.map((b: any) => (
          <option key={b.id} value={b.id} className="bg-slate-900 text-white">{b.name}</option>
        ))}
      </select>
    </div>
  );
}
