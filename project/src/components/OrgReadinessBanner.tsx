// =============================================================
// OrgReadinessBanner.tsx — لافتة استكمال بيانات المنشأة السعودية للفوترة الضريبية.
// تقرأ المنشأة والفرع النشطين (قراءة فقط)، وتعرض الناقص مع اقتراح لكل بند وزر يفتح «إعدادات المتجر».
// الإلزامي (يمنع الإصدار) لا يُخفى؛ الموصى به يُخفى للجلسة. عند الاكتمال بعد نقص تظهر «تم ✓» ثوانٍ ثم تختفي.
// =============================================================
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { supabase } from "../pages/lib/supabase";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import { orgReadiness, readinessState, type OrgFacts, type ReadinessItem } from "../pages/print/orgReadiness";

type Props = { page: string; onOpenSettings: () => void };

async function loadFacts(shopId: number): Promise<OrgFacts | null> {
  const { data: sh } = await supabase.from("shops").select("organization_id, address, street_name, building_number, district, city, postal_code, commercial_registration").eq("id", shopId).maybeSingle();
  const s = sh as { organization_id?: number | null; address?: string | null; street_name?: string | null; building_number?: string | null; district?: string | null; city?: string | null; postal_code?: string | null; commercial_registration?: string | null } | null;
  if (!s?.organization_id) return null;
  const { data: og } = await supabase.from("organizations").select("name, legal_name, tax_number, country").eq("id", s.organization_id).maybeSingle();
  const o = og as { name?: string | null; legal_name?: string | null; tax_number?: string | null; country?: string | null } | null;
  if (!o) return null;
  return { country: o.country ?? null, name: o.name ?? null, legalName: o.legal_name ?? null, taxNumber: o.tax_number ?? null, address: s.address ?? null, street: s.street_name ?? null, building: s.building_number ?? null, district: s.district ?? null, city: s.city ?? null, postal: s.postal_code ?? null, commercialRegistration: s.commercial_registration ?? null };
}

export default function OrgReadinessBanner({ page, onOpenSettings }: Props) {
  const auth = useAuth() as unknown as { ownedShopId: number | null; branchFilter?: number | null; branches?: { id: number }[]; readOnly?: boolean };
  // الفرع المرجعي لقراءة المنشأة: المحدَّد في الفلتر، وإلا النشط، وإلا أول فرع (عرض «كل الفروع» يبقى له منشأة واحدة)
  const ownedShopId = auth.branchFilter ?? auth.ownedShopId ?? auth.branches?.[0]?.id ?? null;
  const readOnly = auth.readOnly;
  const { t, isRTL } = useLang();
  const [items, setItems] = useState<ReadinessItem[]>([]);
  const [doneMsg, setDoneMsg] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [tick, setTick] = useState(0);
  const prevPage = useRef(page); const hadGaps = useRef(false);

  // إعادة الفحص عند الخروج من «إعدادات المتجر» (بعد احتمال الحفظ)
  useEffect(() => { const h = (): void => setTick((x) => x + 1); window.addEventListener("mihwar-org-readiness", h); return () => window.removeEventListener("mihwar-org-readiness", h); }, []);
  useEffect(() => { if (prevPage.current === "shop-settings" && page !== "shop-settings") setTick((x) => x + 1); prevPage.current = page; }, [page]);

  useEffect(() => {
    if (!ownedShopId) return; let on = true;
    void (async () => {
      let facts: OrgFacts | null = null;
      try { facts = await loadFacts(ownedShopId); } catch { facts = null; }
      if (!on || !facts) return;
      const next = orgReadiness(facts);
      if (next.length === 0 && hadGaps.current) { setDoneMsg(true); setTimeout(() => setDoneMsg(false), 7000); }
      hadGaps.current = next.length > 0; setItems(next);
      try { setHidden(readinessState(next) === "recommended" && sessionStorage.getItem(`mihwar_readiness_hide_${ownedShopId}`) === "1"); } catch { setHidden(false); }
    })();
    return () => { on = false; };
  }, [ownedShopId, tick]);

  if (readOnly || page === "shop-settings") return null;
  if (doneMsg && items.length === 0) return (
    <div role="status" dir={isRTL ? "rtl" : "ltr"} data-testid="readiness-done" className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
      <CheckCircle2 size={16} aria-hidden="true" />{t("Establishment data is complete — ready for tax invoicing ✓", "بيانات المنشأة مكتملة — جاهزة للفوترة الضريبية ✓")}
    </div>
  );
  if (!items.length || hidden || !ownedShopId) return null;
  const required = readinessState(items) === "required";
  const tone = required ? "border-red-500/40 bg-red-500/10 text-red-100" : "border-sky-500/40 bg-sky-500/10 text-sky-200";
  const Icon = required ? AlertTriangle : Info;
  return (
    <div role="alert" dir={isRTL ? "rtl" : "ltr"} data-testid="readiness-banner" className={`mb-3 rounded-xl border px-4 py-3 text-sm ${tone}`}>
      <div className="flex items-start gap-2">
        <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="font-bold">{required ? t("Complete your establishment data — tax invoices are blocked until then", "استكمل بيانات المنشأة — إصدار الفواتير الضريبية متوقف حتى تكتمل") : t("Recommended: complete your establishment data", "موصى به: استكمل بيانات المنشأة")}</div>
          <ul className="mt-1.5 space-y-1">
            {items.map((i) => (
              <li key={i.code} data-testid={`readiness-${i.code}`}><b>{isRTL ? i.ar : i.en}</b><span className="opacity-80"> — {isRTL ? i.hintAr : i.hintEn}</span></li>
            ))}
          </ul>
          <button type="button" onClick={onOpenSettings} data-testid="readiness-open" className="mt-2 rounded-lg border border-current bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25">{t("Open Company & Branch Settings", "فتح إعدادات الشركة والفروع")}</button>
        </div>
        {!required && <button type="button" aria-label={t("Hide for this session", "إخفاء لهذه الجلسة")} onClick={() => { try { sessionStorage.setItem(`mihwar_readiness_hide_${ownedShopId}`, "1"); } catch { /* ignore */ } setHidden(true); }} className="shrink-0 rounded p-1 hover:bg-white/15"><X size={14} /></button>}
      </div>
    </div>
  );
}
