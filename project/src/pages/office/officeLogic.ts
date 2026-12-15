// =============================================================
// officeLogic.ts — منطق نقي لمركز المكتب: أنواع العناصر، إخفاء IBAN، نص المشاركة، حالة الانتهاء، البحث.
// =============================================================
export type OfficeKind = "bank" | "contact" | "document" | "note";

export type BankData = { bank?: string; holder?: string; iban?: string; account?: string; swift?: string; note?: string };
export type ContactData = { person?: string; phone?: string; whatsapp?: string; email?: string; role?: string; note?: string };
export type OfficeFile = { name: string; path: string; size: number; mime: string };
export type DocData = { number?: string; issuer?: string; note?: string; files?: OfficeFile[] };
export type NoteData = { body?: string };
export type OfficeData = BankData & ContactData & DocData & NoteData;

export type OfficeItem = {
  id: number;
  organization_id: number;
  kind: OfficeKind;
  title: string;
  data: OfficeData;
  party_id: number | null;
  expires_on: string | null;
  pinned: boolean;
  updated_at?: string;
};

export const KINDS: OfficeKind[] = ["bank", "contact", "document", "note"];

export function cleanIban(s: string): string { return (s || "").replace(/\s+/g, "").toUpperCase(); }

/** IBAN مخفي: يبقي أول 4 وآخر 4 */
export function maskIban(raw: string): string {
  const v = cleanIban(raw);
  if (v.length <= 8) return v ? "•".repeat(v.length) : "";
  return `${v.slice(0, 4)} ${"•".repeat(Math.max(4, v.length - 8))} ${v.slice(-4)}`;
}

/** IBAN مقسّم لمجموعات من 4 لسهولة القراءة */
export function groupIban(raw: string): string { return cleanIban(raw).replace(/(.{4})/g, "$1 ").trim(); }

/** تحقق IBAN (mod 97). الفارغ يُعدّ صالحًا (اختياري). */
export function isValidIbanLoose(raw: string): boolean {
  const v = cleanIban(raw);
  if (!v) return true;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) return false;
  const r = v.slice(4) + v.slice(0, 4);
  let rem = 0;
  for (const ch of r) {
    const code = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of code) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

export function isSaudiIban(raw: string): boolean { const v = cleanIban(raw); return /^SA\d{22}$/.test(v); }

/** نص جاهز للمشاركة (واتساب/رسالة) لبيانات البنك */
export function bankShareText(it: Pick<OfficeItem, "title" | "data">, lang: "ar" | "en"): string {
  const d = it.data; const ar = lang === "ar"; const L: string[] = [];
  L.push(ar ? "بيانات التحويل البنكي" : "Bank transfer details");
  if (d.holder) L.push(`${ar ? "اسم المستفيد" : "Beneficiary"}: ${d.holder}`);
  if (d.bank || it.title) L.push(`${ar ? "البنك" : "Bank"}: ${d.bank || it.title}`);
  if (d.iban) L.push(`IBAN: ${cleanIban(d.iban)}`);
  if (d.account) L.push(`${ar ? "رقم الحساب" : "Account"}: ${d.account}`);
  if (d.swift) L.push(`SWIFT: ${d.swift}`);
  return L.join("\n");
}

export function contactShareText(it: Pick<OfficeItem, "title" | "data">, lang: "ar" | "en"): string {
  const d = it.data; const ar = lang === "ar"; const L: string[] = [it.title];
  if (d.person) L.push(`${ar ? "المسؤول" : "Contact"}: ${d.person}${d.role ? ` (${d.role})` : ""}`);
  if (d.phone) L.push(`${ar ? "جوال" : "Phone"}: ${d.phone}`);
  if (d.email) L.push(`${ar ? "بريد" : "Email"}: ${d.email}`);
  return L.join("\n");
}

/** رقم واتساب دولي (سعودي افتراضيًا) أو "" عند عدم الصلاحية */
export function whatsappNumber(raw: string | undefined): string {
  let v = (raw || "").replace(/[\s\-()+]/g, "").replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  if (!/^\d+$/.test(v)) return "";
  if (v.startsWith("00")) v = v.slice(2);
  else if (v.startsWith("05") && v.length === 10) v = "966" + v.slice(1);
  else if (v.startsWith("5") && v.length === 9) v = "966" + v;
  return v.length >= 10 && v.length <= 15 ? v : "";
}

export type ExpiryStatus = "none" | "expired" | "soon" | "ok";
export const SOON_DAYS = 30;

export function daysUntil(iso: string | null | undefined, today: Date = new Date()): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a - b) / 86400000);
}

export function expiryStatus(iso: string | null | undefined, today: Date = new Date()): ExpiryStatus {
  const n = daysUntil(iso, today);
  if (n == null) return "none";
  if (n < 0) return "expired";
  return n <= SOON_DAYS ? "soon" : "ok";
}

/** نص البحث الكامل للعنصر (دون الحقول السرية كاملةً: يُفهرس آخر 4 من IBAN فقط) */
export function searchText(it: OfficeItem, partyName?: string): string {
  const d = it.data;
  const iban = cleanIban(d.iban || "");
  return [it.title, partyName, d.bank, d.holder, iban ? iban.slice(-4) : "", d.person, d.phone, d.whatsapp, d.email, d.role, d.number, d.issuer, d.note, d.body]
    .filter(Boolean).join(" ");
}

/** ترتيب: المثبّت، ثم الأقرب انتهاءً، ثم الأحدث */
export function sortItems(items: OfficeItem[], today: Date = new Date()): OfficeItem[] {
  const rank = (x: OfficeItem): number => { const n = daysUntil(x.expires_on, today); return n == null ? 1e9 : n; };
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || rank(a) - rank(b) || (b.updated_at || "").localeCompare(a.updated_at || "") || b.id - a.id);
}

export type FormErr = "title" | "iban" | "date" | "phone";
export function validateItem(kind: OfficeKind, title: string, data: OfficeData, expires: string): FormErr | null {
  if (!title.trim()) return "title";
  if (kind === "bank" && !isValidIbanLoose(data.iban || "")) return "iban";
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return "date";
  if (kind === "contact" && data.phone && !/^[+\d\s\-()٠-٩]{5,20}$/.test(data.phone)) return "phone";
  return null;
}

/** تنبيهات: مستندات منتهية أو قريبة الانتهاء */
export function expiryAlerts(items: OfficeItem[], today: Date = new Date()): OfficeItem[] {
  return sortItems(items.filter((x) => { const s = expiryStatus(x.expires_on, today); return s === "expired" || s === "soon"; }), today);
}

// ───────── مرفقات المستندات (تُحفظ في الـbucket الخاص، ولا روابط عامة) ─────────
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_ITEM = 8;
const OK_MIME = /^(application\/pdf|image\/(png|jpe?g|webp|heic|heif)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/msword|application\/vnd\.ms-excel)$/i;
const OK_EXT = /\.(pdf|png|jpe?g|webp|heic|heif|docx?|xlsx?)$/i;

export type FileErr = "size" | "type" | "count" | "empty";
/** يتحقق من ملف قبل الرفع. null = مقبول. */
export function checkFile(f: { name: string; size: number; type: string }, existing: number): FileErr | null {
  if (existing >= MAX_FILES_PER_ITEM) return "count";
  if (!(f.size > 0)) return "empty";
  if (f.size > MAX_FILE_BYTES) return "size";
  if (!(OK_MIME.test(f.type || "") || OK_EXT.test(f.name || ""))) return "type";
  return null;
}

/** اسم آمن للمسار (بلا مسافات أو رموز تكسر المسار) مع إبقاء الامتداد */
export function safeFileName(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name); const ext = m ? `.${m[1].toLowerCase()}` : "";
  const stem = m ? name.slice(0, m.index) : name;
  const base = stem.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "file";
  return base + ext;
}

/** مسار الملف: المجلد الأول = رقم المنشأة (تعتمد عليه سياسة التخزين) */
export function officeFilePath(orgId: number, stamp: number, name: string): string { return `${orgId}/office/${stamp}-${safeFileName(name)}`; }
/** هل المسار يخص منشأة وقسم المكتب؟ (حماية من حذف مسار غريب) */
export function isOfficePath(orgId: number, path: string): boolean { return path.startsWith(`${orgId}/office/`) && !path.includes(".."); }

export function fmtSize(n: number): string { return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`; }
