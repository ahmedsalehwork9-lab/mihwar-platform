import { Activity, Building2, Calculator, Link2, Tag } from "lucide-react";
import type { MenuOption } from "./LineMenu";
import { TAB_LABEL, type InsightTab } from "./insightsLogic";

/** خيارات قائمة ⋮ للسطر حسب التبويبات المتاحة (مشتركة بين فاتورة المبيعات وعرض السعر). */
export function buildMenuOptions(tabs: InsightTab[], t: (en: string, ar: string) => string): MenuOption[] {
  return tabs.map((x) => ({
    tab: x, label: t(TAB_LABEL[x].en, TAB_LABEL[x].ar),
    icon: x === "movement" ? <Activity size={14} /> : x === "prices" ? <Tag size={14} /> : x === "branches" ? <Building2 size={14} /> : x === "alternatives" ? <Link2 size={14} /> : <Calculator size={14} />,
  }));
}
