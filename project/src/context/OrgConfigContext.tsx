// =============================================================
// src/context/OrgConfigContext.tsx
// يحمّل إعداد الشركة النشطة (حسب الفرع الحالي) ويضبط حامل العملة العالمي،
// فتتبع كل التنسيقات (العملة/الأرقام/التواريخ) إعدادات الشركة تلقائيًا.
// =============================================================
import { createContext, useContext, useEffect, useState, useCallback, Fragment, ReactNode } from "react";
import { useAuth } from "./AuthContext";
import { getOrgForBranch } from "../pages/lib/accountingDb";
import { OrgConfig, DEFAULT_CONFIG, fetchOrgConfig, setActiveFromConfig } from "../pages/lib/orgConfig";

type Ctx = { cfg: OrgConfig; loading: boolean; reload: () => void };
const OrgConfigContext = createContext<Ctx | null>(null);

export function OrgConfigProvider({ children }: { children: ReactNode }) {
  const { ownedShopId } = (useAuth() as any) ?? {};
  const [cfg, setCfg] = useState<OrgConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const ck = `mihwar_orgcfg_v1:${ownedShopId ?? "none"}`;
    const fromCache = (): OrgConfig | null => { try { const r = localStorage.getItem(ck); return r ? ({ ...DEFAULT_CONFIG, ...(JSON.parse(r) as Partial<OrgConfig>) }) : null; } catch { return null; } };
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    try {
      // بلا إنترنت: آخر إعداد محفوظ (العملة/الضريبة…) بدل الافتراضي
      const cached = offline ? fromCache() : null;
      if (cached) { setActiveFromConfig(cached); setCfg(cached); return; }
      const org = await getOrgForBranch(ownedShopId ?? null);
      if (org) {
        const c = await fetchOrgConfig(org.id); setActiveFromConfig(c); setCfg(c);
        try { localStorage.setItem(ck, JSON.stringify(c)); } catch { /* ممتلئ */ }
      } else {
        const c2 = fromCache();   // تعذّر الاتصال أثناء القراءة
        const useC = c2 ?? DEFAULT_CONFIG; setActiveFromConfig(useC); setCfg(useC);
      }
    } catch { const c3 = fromCache(); setCfg(c3 ?? DEFAULT_CONFIG); if (c3) setActiveFromConfig(c3); } finally { setLoading(false); }
  }, [ownedShopId]);

  useEffect(() => { load(); }, [load]);

  return <OrgConfigContext.Provider value={{ cfg, loading, reload: load }}>
    {/* عند تغيّر العملة (تحميل الشركة أو تغيير الدولة) تُعاد رسم الواجهة كي تلتقط كل الشاشات الاختصار الجديد */}
    <Fragment key={`${cfg.currency}|${cfg.currency_symbol}`}>{children}</Fragment>
  </OrgConfigContext.Provider>;
}

export function useOrgConfig(): Ctx {
  const c = useContext(OrgConfigContext);
  return c ?? { cfg: DEFAULT_CONFIG, loading: false, reload: () => { /* noop */ } };
}
