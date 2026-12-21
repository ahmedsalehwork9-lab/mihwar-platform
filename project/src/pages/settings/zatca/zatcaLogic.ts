// منطق نقي لشاشة تفعيل الفوترة الإلكترونية (هيئة الزكاة): جاهزية العنوان، صلاحية OTP، تلخيص الحالات.
export type Env = "sandbox" | "simulation" | "production";
export type ShopAddr = { street_name?: string | null; building_number?: string | null; district?: string | null; postal_code?: string | null; city?: string | null; commercial_registration?: string | null };
export type UnitView = { id: number; branch_id: number; environment: Env; status: "draft" | "compliance" | "active" | "revoked"; icv_last: number; activated_at: string | null };
export type DocView = { branch_id: number; status: "signed" | "reported" | "cleared" | "rejected" | "error" };

export const otpValid = (v: string): boolean => /^\d{6}$/.test(v.trim());

/** الحقول الناقصة من العنوان الوطني/السجل (يلزم لغير التجربة). تُرجع مفاتيح إنجليزية يترجمها العرض. */
export function addressGaps(s: ShopAddr | null | undefined): string[] {
  const g: string[] = [];
  if (!s) return ["street", "building", "district", "postal", "city", "crn"];
  if (!(s.street_name ?? "").trim()) g.push("street");
  if (!/^\d{4}$/.test((s.building_number ?? "").trim())) g.push("building");
  if (!(s.district ?? "").trim()) g.push("district");
  if (!/^\d{5}$/.test((s.postal_code ?? "").trim())) g.push("postal");
  if (!(s.city ?? "").trim()) g.push("city");
  if (!(s.commercial_registration ?? "").trim()) g.push("crn");
  return g;
}
export const GAP_LABEL: Record<string, { en: string; ar: string }> = {
  street: { en: "Street name", ar: "اسم الشارع" }, building: { en: "Building number (4 digits)", ar: "رقم المبنى (4 أرقام)" },
  district: { en: "District", ar: "الحي" }, postal: { en: "Postal code (5 digits)", ar: "الرمز البريدي (5 أرقام)" },
  city: { en: "City", ar: "المدينة" }, crn: { en: "Commercial registration", ar: "السجل التجاري" },
};

export type BranchState = "none" | "in_progress" | "sandbox" | "active";
/** حالة الفرع: «active» = إنتاج/محاكاة فعّال، «sandbox» = تجريبي فقط (لا يُطبع رمزه). */
export function branchState(units: UnitView[]): { state: BranchState; unit: UnitView | null } {
  const live = units.filter((u) => u.status !== "revoked");
  const prod = live.find((u) => u.status === "active" && u.environment !== "sandbox");
  if (prod) return { state: "active", unit: prod };
  const sb = live.find((u) => u.status === "active");
  if (sb) return { state: "sandbox", unit: sb };
  const prog = live[0];
  return prog ? { state: "in_progress", unit: prog } : { state: "none", unit: null };
}

export function docSummary(docs: DocView[]): { total: number; reported: number; pending: number; rejected: number } {
  let reported = 0, pending = 0, rejected = 0;
  for (const d of docs) { if (d.status === "reported" || d.status === "cleared") reported++; else if (d.status === "rejected") rejected++; else pending++; }
  return { total: docs.length, reported, pending, rejected };
}

export type SweepView = {
  retried: { reported: number; rejected: number; error: number };
  issued: { status: string }[]; skipped: { reason: string }[]; failed: { reason: string }[]; remaining: number;
};
/** سطر ملخّص نتيجة «إرسال المعلّق الآن». */
export function sweepSummary(r: SweepView, ar: boolean): { kind: "ok" | "warn" | "err"; text: string } {
  const sent = r.retried.reported + r.issued.filter((d) => d.status === "reported" || d.status === "cleared").length;
  const parts: string[] = [];
  if (sent) parts.push(ar ? `أُبلغ ${sent}` : `${sent} reported`);
  const rej = r.retried.rejected + r.issued.filter((d) => d.status === "rejected").length;
  if (rej) parts.push(ar ? `رُفض ${rej} (يحتاج مراجعة)` : `${rej} rejected (needs review)`);
  const err = r.retried.error + r.issued.filter((d) => d.status === "error" || d.status === "signed").length;
  if (err) parts.push(ar ? `تعذّر ${err} (ستُعاد المحاولة)` : `${err} failed (will retry)`);
  if (r.skipped.length) parts.push(ar ? `${r.skipped.length} غير مدعوم حاليًا (مثل ضريبة غير 15% أو عميل برقم ضريبي)` : `${r.skipped.length} unsupported for now (e.g. non-15% VAT or buyer with VAT number)`);
  if (r.failed.length) parts.push(ar ? `${r.failed.length} فشل إصداره` : `${r.failed.length} could not be issued`);
  if (r.remaining) parts.push(ar ? `بقي ${r.remaining} — اضغط مرة أخرى` : `${r.remaining} left — press again`);
  if (!parts.length) return { kind: "ok", text: ar ? "لا يوجد معلّق. كل شيء مُبلَّغ." : "Nothing pending. Everything is reported." };
  const bad = rej > 0 || r.failed.length > 0;
  return { kind: bad ? "err" : err || r.skipped.length || r.remaining ? "warn" : "ok", text: parts.join(" · ") };
}

/** رسالة خطأ مفهومة من رد الدالة الخادمية. */
export function friendlyError(msg: string, ar: boolean): string {
  const m = msg || "";
  if (/Invalid-OTP|OTP/i.test(m) && /COMPLIANCE_FAILED|OTP must/.test(m)) return ar ? "رمز OTP غير صحيح أو منتهٍ. أنشئ رمزًا جديدًا من بوابة فاتورة وأعد المحاولة." : "The OTP is wrong or expired. Generate a new one in the Fatoora portal and retry.";
  if (/forbidden/i.test(m)) return ar ? "التفعيل لمالك المنشأة فقط." : "Only the organization owner can activate.";
  if (/UNIT_EXISTS/.test(m)) return ar ? "لهذا الفرع وحدة فعّالة في هذه البيئة." : "This branch already has an active unit in this environment.";
  if (/INVALID_INPUT/.test(m)) return (ar ? "بيانات ناقصة: " : "Missing data: ") + m.replace(/^.*ZATCA_INVALID_INPUT:\s*/, "");
  if (/CHECK_FAILED/.test(m)) return ar ? "فشل فحص الامتثال لدى الهيئة. التفاصيل: " + m : "The ZATCA compliance check failed: " + m;
  return m;
}
