// =============================================================
// orgDocParse.ts — قراءة مستندات المنشأة الرسمية (شهادة ضريبة القيمة المضافة، السجل التجاري، إثبات العنوان الوطني)
// من نصٍّ مستخرج (PDF رقمي أو OCR). دوال نقيّة بلا شبكة. القيم المستخرجة تُعرض للمراجعة ولا تُحفظ تلقائيًا؛
// ما يأتي من OCR (السجل والعنوان) يُعلَّم «مراجعة» لأن الأرقام في الخانات المربّعة قد تُقرأ خطأً.
// =============================================================
export type OrgDocKind = "vat" | "cr" | "address" | "unknown";
export interface OrgDocFacts {
  kind: OrgDocKind;
  legalName?: string; vatNumber?: string; vatEffective?: string;
  crNumber?: string; crIssued?: string; crStatus?: string;
  building?: string; street?: string; secondary?: string; district?: string; postal?: string; city?: string; shortAddress?: string;
  /** عنوان نصي كما ورد في شهادة الضريبة */
  taxAddress?: string;
  /** حقول يُنصح بمراجعتها لأنها من OCR أو غير مؤكدة */
  review: string[];
}

const norm = (s: string): string => s.normalize("NFKC").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[ \t]+/g, " ");
const clean = (s: string): string => s.replace(/[|_«»]+/g, " ").replace(/\s+/g, " ").trim();
const AR = /[\u0600-\u06FF]/;

export function detectKind(raw: string, fileName = ""): OrgDocKind {
  const t = norm(raw); const nm = norm(fileName).replace(/[_.\-]+/g, " ");
  if (/VAT Registration Certificate|شهادة تسجيل في ضريبة|رقم التسجيل الضريبي/.test(t)) return "vat";
  if (/شهادة السجل التجاري|الرقم الوطني الموحد|Commercial Registration/i.test(t)) return "cr";
  if (/Address Proof|إثبات عنوان|العنوان الوطني|National Address|Short Address/i.test(t)) return "address";
  // OCR قد يشوّه العناوين: نقبل علامات أضعف (وزارة التجارة/نوع الكيان/حالة السجل/رقم موحد من 10 أرقام يبدأ بـ7) ثم اسم الملف كتلميح أخير
  if (/السجل التجاري|حالة السجل|نوع الكيان|Ministry of Commerce|mc\.gov\.sa|الموحد/i.test(t) && /(?<!\d)7\d{9}(?!\d)/.test(t)) return "cr";
  if (/Customer Acc|Building No|Postal Code|Secondary No|Short Address/i.test(t)) return "address";
  if (/ضريبة القيمة المضافة|Taxpayer/i.test(t) && /(?<!\d)3\d{13}3(?!\d)/.test(t)) return "vat";
  if (/السجل التجاري|Commercial Registration/i.test(nm)) return "cr";
  if (/العنوان الوطني|National Address|إثبات عنوان/i.test(nm)) return "address";
  if (/ضريبة|VAT/i.test(nm)) return "vat";
  return "unknown";
}

const LABELS = /(اسم المكلف|Taxpayer Name|Name Taxpayer|الاسم|Name)/g;

function parseVat(t: string, f: OrgDocFacts): void {
  const m = t.match(/(?<!\d)3\d{13}3(?!\d)/); if (m) f.vatNumber = m[0];
  const lines = t.split("\n").map(clean).filter(Boolean);
  const nl = lines.find((l) => /اسم المكلف/.test(l) && AR.test(l.replace(/اسم المكلف/g, "")));
  if (nl) { const n = clean(nl.replace(LABELS, " ").replace(/[A-Za-z]/g, " ")); if (n) f.legalName = n; }
  const eff = t.match(/(?:تاريخ نفاذ التسجيل|Effective Registration Date|Registration Effective Date)\D{0,40}?(\d{4}\/\d{2}\/\d{2})|(\d{4}\/\d{2}\/\d{2})\D{0,20}تاريخ نفاذ/);
  if (eff) f.vatEffective = eff[1] || eff[2];
  const al = lines.find((l) => /عنوان المكلف|Taxpayer Address/.test(l));
  if (al) { const a = clean(al.replace(/عنوان المكلف|Taxpayer Address|Address Taxpayer/g, " ").replace(/[A-Za-z]/g, " ")); if (a) f.taxAddress = a; }
  const cr = t.match(/(?:CR \/ License|رقم السجل التجاري)[\s\S]{0,120}?(?<!\d)(\d{10})(?!\d)/); if (cr) f.crNumber = cr[1];
  if (!f.vatNumber) f.review.push("vatNumber");
}

function parseCr(t: string, f: OrgDocFacts): void {
  const m = t.match(/(?:الرقم الوطني الموحد|Unified National Number)\D{0,12}(7\d{9})(?!\d)/) || t.match(/(?<!\d)(7\d{9})(?!\d)/);
  if (m) f.crNumber = m[1];
  const lines = t.split("\n").map(clean).filter(Boolean);
  const nl = lines.find((l) => /^(مؤسسة|شركة|مصنع|مكتب|محلات|مجموعة)\s/.test(l.replace(/^[^\u0600-\u06FF]+/, "")));
  if (nl) f.legalName = clean(nl.replace(/[A-Za-z0-9]/g, " ").replace(/^[^\u0600-\u06FF]+/, ""));
  const d = t.match(/(?:تاريخ الإصدار|Issue Date)\D{0,12}(\d{2}\/\d{2}\/\d{4})/) || t.match(/(\d{2}\/\d{2}\/\d{4})\D{0,12}تاريخ الإصدار/); if (d) f.crIssued = d[1];
  if (/حالة السجل\D{0,8}نشط|Status\W+Active/i.test(t)) f.crStatus = "active"; else if (/حالة السجل/.test(t)) f.crStatus = "other";
  f.review.push("crNumber", "legalName");
}

function parseAddress(t: string, f: OrgDocFacts): void {
  const sa = t.match(/(?<![A-Za-z])([A-Z]{4})\s?(\d{4})(?!\d)/); if (sa) f.shortAddress = `${sa[1]}${sa[2]}`;
  const lines = t.split("\n").map(clean).filter(Boolean);
  const b = lines.map((l) => l.match(/Building\s*N\S{0,2}\.?\s*((?:\d\s*){4})(?!\d)/i)?.[1]?.replace(/\s/g, "")).find(Boolean); if (b) f.building = b;
  // الرمز البريدي: فقط الأرقام الملاصقة لعبارة Postal Code (تجنّب أرقام التذييل كـ19992)
  const pc = t.match(/Postal\s*Code[\s\S]{0,25}?((?:\d\s*){5})(?!\d)/i); if (pc) { const v = pc[1].replace(/\s/g, ""); if (v !== "19992") f.postal = v; }
  const st = t.match(/([A-Za-z][A-Za-z' .-]{3,50}\bSt\b\.?)/); if (st) f.street = clean(st[1]);
  const di = t.match(/([A-Za-z][A-Za-z' .-]{2,30}\bDist\b\.?)/); if (di) f.district = clean(di[1]);
  const city = t.match(/\b(DAMMAM|RIYADH|JEDDAH|MAKKAH|MADINAH|KHOBAR|AL KHOBAR|DHAHRAN|JUBAIL|TABUK|ABHA|BURAIDAH|HOFUF)\b/i); if (city) f.city = city[1].toUpperCase();
  // سطر عربي للشارع يُقبل فقط إن كان نظيفًا (حروف عربية ومسافات، 2–8 كلمات) — OCR العربي للجداول كثيرًا ما يُنتج رموزًا
  const ar = lines.find((l) => /شارع/.test(l) && /^[\u0600-\u06FF\s]+$/.test(l) && l.split(/\s+/).length >= 2 && l.split(/\s+/).length <= 8);
  if (ar && !f.street) f.street = clean(ar);
  const nm = t.match(/(?:Customer Acc|رقم الحساب)\D{0,10}((?:\d\s*){10,12})/); void nm;
  f.review.push("building", "secondary", "postal", "shortAddress");
}

export function parseOrgDoc(raw: string, fileName = ""): OrgDocFacts {
  const t = norm(raw); const f: OrgDocFacts = { kind: detectKind(t, fileName), review: [] };
  if (f.kind === "vat") parseVat(t, f); else if (f.kind === "cr") parseCr(t, f); else if (f.kind === "address") parseAddress(t, f);
  if (f.kind === "cr" && !f.crNumber) { const n = norm(fileName).match(/(?<!\d)(7\d{9})(?!\d)/); if (n) f.crNumber = n[1]; }
  if (f.kind === "cr" && !f.legalName) { const n = norm(fileName).replace(/[_.]+/g, " ").match(/(مؤسسة|شركة)\s+[\u0600-\u06FF\s]{3,40}/); if (n) f.legalName = clean(n[0].replace(/\s(عربي|pdf)\b.*$/i, "")); }
  return f;
}

/** دمج نتائج عدة مستندات: شهادة الضريبة هي المرجع للاسم القانوني والرقم الضريبي. */
export interface OrgDocMerged { legalName?: string; vatNumber?: string; crNumber?: string; address?: string; city?: string; kinds: OrgDocKind[]; notes: string[] }
export function mergeOrgDocs(list: OrgDocFacts[]): OrgDocMerged {
  const g = (k: OrgDocKind) => list.find((x) => x.kind === k);
  const vat = g("vat"), cr = g("cr"), ad = g("address"); const notes: string[] = [];
  const legalName = vat?.legalName ?? cr?.legalName;
  if (!cr?.crNumber && vat?.crNumber) notes.push("cr_from_vat");
  else if (cr?.crNumber && vat?.crNumber && cr.crNumber !== vat.crNumber) notes.push("cr_differs");
  if (vat?.legalName && cr?.legalName && vat.legalName.replace(/\s/g, "") !== cr.legalName.replace(/\s/g, "")) notes.push("name_mismatch");
  const parts: string[] = []; if (ad) { if (ad.building) parts.push(ad.building); if (ad.street) parts.push(ad.street); if (ad.district) parts.push(ad.district); if (ad.postal) parts.push(ad.postal); }
  const address = parts.length ? parts.join(" ") : vat?.taxAddress;
  const arCity = vat?.taxAddress?.split(/[،,]/)[0]?.replace(/[0-9]+/g, "").trim();
  return { legalName, vatNumber: vat?.vatNumber, crNumber: cr?.crNumber ?? vat?.crNumber, address, city: arCity && AR.test(arCity) ? arCity : ad?.city, kinds: list.map((x) => x.kind), notes };
}
