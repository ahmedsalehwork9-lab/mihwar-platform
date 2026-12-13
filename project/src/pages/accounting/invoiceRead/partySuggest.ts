// =============================================================
// partySuggest.ts — اقتراح الطرف (عميل/مورد) من نص مستند مقروء (إيصال تحويل بنكي أو فاتورة) بلا تكلفة.
// يطابق بالكلمات المميِّزة لا بالاسم الكامل حرفيًا (فيتجاوز اختلاف الترتيب أو نقص «مؤسسة/شركة»)، ويفضّل
// الاسم الواقع بعد «من/From» (المرسِل) ولا يخمّن عند الالتباس. النتيجة مقترحة ويعدّلها المستخدم.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";

export type PartyLite = { id: number; name: string };
export type PartySuggestion = { party: PartyLite | null; rawName: string };

// كلمات عامة لا تميّز طرفًا عن آخر
const STOP = new Set(["مؤسسة", "شركة", "محل", "مصنع", "مكتب", "للتجارة", "التجارية", "التجارة", "العامة", "المحدودة", "المساهمة", "co", "est", "ltd", "llc", "company", "establishment", "trading", "for", "the", "and", "of", "و", "ال"].map((w) => normalizeText(w))); // بعد التطبيع (ؤ→و، ة→ه)
const words = (s: string): string[] => normalizeText(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const distinctive = (s: string): string[] => words(s).map((w) => (w.length > 3 && w.startsWith("و") ? w.slice(1) : w)).filter((w) => w.length >= 2 && !STOP.has(w));

const RX_FROM = /^\s*(from|sender|payer|ordering|من|المرسل|الدافع|اسم المرسل|المحول)(?=[\s:：]|$)/i;
const RX_TO = /^\s*(to|beneficiary|receiver|إلى|الى|المستفيد|المستلم)(?=[\s:：]|$)/i;
const RX_NOT_NAME = /(\d{6,}|iban|amount|reference|المبلغ|رقم|تفاصيل|details|date|التاريخ|transfer|تحويل|total|الاجمالي|الإجمالي)/i;

function score(party: PartyLite, textWords: Set<string>): { ratio: number; hit: number } {
  const toks = distinctive(party.name); if (!toks.length) return { ratio: 0, hit: 0 };
  const hit = toks.filter((t) => textWords.has(t) || textWords.has(t.startsWith("ال") ? t.slice(2) : "ال" + t)).length;
  return { ratio: hit / toks.length, hit };
}
function bestIn(text: string, parties: PartyLite[]): { party: PartyLite | null; tie: boolean } {
  const tw = new Set(words(text)); let best: { p: PartyLite; ratio: number; hit: number } | null = null, tie = false;
  for (const p of parties) {
    const s = score(p, tw), toks = distinctive(p.name).length;
    if (s.ratio < 0.75 || !(s.hit >= 2 || (toks === 1 && s.hit === 1 && distinctive(p.name)[0]!.length >= 4))) continue;
    // الأرجح: الأكثر كلمات مطابقة، ثم الأعلى نسبة (فاسم من 3 كلمات يتفوّق على اسم من كلمة واحدة مشتركة)
    if (!best || s.hit > best.hit || (s.hit === best.hit && s.ratio > best.ratio)) { best = { p, ...s }; tie = false; }
    else if (s.hit === best.hit && s.ratio === best.ratio && p.id !== best.p.id) tie = true;
  }
  return { party: best?.p ?? null, tie };
}

/** الأسطر التالية لتسمية «من/From»، حتى 4 أسطر (أو السطر نفسه بعد النقطتين) */
function fromWindow(lines: string[]): string[] {
  const i = lines.findIndex((l) => RX_FROM.test(l)); if (i < 0) return [];
  const same = lines[i]!.replace(RX_FROM, "").replace(/^[\s:：\-–]+/, "").trim();
  const rest: string[] = []; for (const l of lines.slice(i + 1, i + 5)) { if (RX_TO.test(l)) break; rest.push(l); } // تتوقف عند «إلى/To»
  return [...(same ? [same] : []), ...rest];
}

export function suggestParty(text: string, parties: PartyLite[]): PartySuggestion {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), win = fromWindow(lines);
  const raw = win.find((l) => /\p{L}.*\p{L}.*\p{L}/u.test(l) && l.length >= 6 && !RX_NOT_NAME.test(l) && !RX_FROM.test(l)) ?? "";
  if (win.length) { const w = bestIn(win.join("\n"), parties); if (w.party && !w.tie) return { party: w.party, rawName: raw }; }
  const all = bestIn(text, parties);
  return { party: all.party && !all.tie ? all.party : null, rawName: raw };
}
