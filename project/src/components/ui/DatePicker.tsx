// =============================================================
// src/components/ui/DatePicker.tsx
// منتقي تاريخ مشترك (بديل <input type="date">) — عربي/إنجليزي، فاتح/داكن، RTL/LTR.
// - القيمة دائمًا نص ISO "YYYY-MM-DD" (أو "" عند الفراغ) — نفس عقد الحقل الأصلي.
// - onChange يستقبل {target:{value}} فيبقى كل `e.target.value` في الصفحات يعمل كما هو.
// - اختيار سريع، قوائم الشهر والسنة، تطبيق/إلغاء، كتابة يدوية (dd/mm/yyyy)، لوحة مفاتيح.
// Shared date picker — drop-in replacement for <input type="date">.
// =============================================================

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Calendar, CalendarCheck, ChevronLeft, ChevronRight, Check, X, Zap } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import "../styles/datepicker.css";

// ───────────── ISO date helpers (no timezone math: pure calendar arithmetic) ─────────────
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${pad(m + 1)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

type Ymd = { y: number; m: number; d: number };

function parseIso(s: string | undefined | null): Ymd | null {
  if (!s) return null;
  const mt = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!mt) return null;
  const y = +mt[1], m = +mt[2] - 1, d = +mt[3];
  if (m < 0 || m > 11 || d < 1 || d > daysIn(y, m)) return null;
  return { y, m, d };
}

function addDays(iso: string, n: number): string {
  const p = parseIso(iso);
  if (!p) return iso;
  const dt = new Date(Date.UTC(p.y, p.m, p.d + n));
  return toIso(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

function addMonths(iso: string, n: number): string {
  const p = parseIso(iso);
  if (!p) return iso;
  const total = p.y * 12 + p.m + n;
  const y = Math.floor(total / 12), m = ((total % 12) + 12) % 12;
  return toIso(y, m, Math.min(p.d, daysIn(y, m)));
}

function todayIso(): string {
  const n = new Date();
  return toIso(n.getFullYear(), n.getMonth(), n.getDate());
}

/** Accepts dd/mm/yyyy, d-m-yy, ddmmyyyy, yyyy-mm-dd; Arabic-Indic digits too. Returns ISO or null. */
function parseTyped(raw: string): string | null {
  const s = raw
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .trim();
  if (!s) return "";
  let y: number, m: number, d: number;
  let mt = /^(\d{4})\D(\d{1,2})\D(\d{1,2})$/.exec(s);
  if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = /^(\d{1,2})\D+(\d{1,2})\D+(\d{2}|\d{4})$/.exec(s))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; }
  else if ((mt = /^(\d{2})(\d{2})(\d{4})$/.exec(s))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; }
  else if ((mt = /^(\d{2})(\d{2})(\d{2})$/.exec(s))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; }
  else return null;
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || y < 1900 || y > 2200 || d < 1 || d > daysIn(y, m - 1)) return null;
  return toIso(y, m - 1, d);
}

const fmtShort = (iso: string): string => {
  const p = parseIso(iso);
  return p ? `${pad(p.d)} / ${pad(p.m + 1)} / ${String(p.y).padStart(4, "0")}` : "";
};

const inRange = (iso: string, min?: string, max?: string): boolean =>
  (!min || iso >= min) && (!max || iso <= max);

// ───────────── Layout classes that must live on the wrapper, not on the inner <input> ─────────────
const WRAPPER_CLS = /^(w|min-w|max-w|flex|grow|shrink|basis|col-span|row-span|self|justify-self|order|m[trblxyse]?|-m[trblxyse]?)(-|$)/;
function splitClassName(cls: string): { wrapper: string; input: string } {
  const w: string[] = [], i: string[] = [];
  for (const c of cls.split(/\s+/).filter(Boolean)) {
    const bare = c.includes(":") ? "" : c; // keep variants (md:w-40 …) on the wrapper too
    if (c.includes(":") ? /^(sm|md|lg|xl|2xl):(w|min-w|max-w|flex|col-span)-/.test(c) : WRAPPER_CLS.test(bare)) w.push(c);
    else i.push(c);
  }
  return { wrapper: w.join(" "), input: i.join(" ") };
}

export type DateChangeEvent = { target: { value: string } };

export interface DatePickerProps {
  value: string;
  onChange: (e: DateChangeEvent) => void;
  className?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  title?: string;
  /** show a "clear" action (default true unless required) */
  clearable?: boolean;
  "aria-label"?: string;
  "data-testid"?: string;
}

type Quick = { key: string; en: string; ar: string; iso: string };

export default function DatePicker(props: DatePickerProps) {
  const { value, onChange, className = "", min, max, disabled, required, id, title } = props;
  const clearable = props.clearable ?? !required;
  const { t, lang, isRTL } = useLang();

  const wrapRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string>("");
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    const p = parseIso(value) ?? parseIso(todayIso())!;
    return { y: p.y, m: p.m };
  });
  const [text, setText] = useState<string>(fmtShort(value));
  const [editing, setEditing] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const [sheet, setSheet] = useState(false);

  const today = todayIso();
  const loc = lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US";

  // keep the visible text in sync with the controlled value (unless the user is typing)
  useEffect(() => { if (!editing) setText(fmtShort(value)); }, [value, editing]);

  const monthNames = useMemo(() => {
    const f = new Intl.DateTimeFormat(loc, { month: "long", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, m) => f.format(new Date(Date.UTC(2024, m, 15))));
  }, [loc]);

  // week starts Saturday in Arabic (as designed), Sunday in English; Fri/Sat are the weekend.
  const weekStart = lang === "ar" ? 6 : 0;
  const weekdays = useMemo(() => {
    const f = new Intl.DateTimeFormat(loc, { weekday: lang === "ar" ? "long" : "short", timeZone: "UTC" });
    return Array.from({ length: 7 }, (_, i) => {
      const dow = (weekStart + i) % 7;               // 0 = Sunday
      return { label: f.format(new Date(Date.UTC(2024, 0, 7 + dow))), we: dow === 5 || dow === 6 };
    });
  }, [loc, lang, weekStart]);

  const longLabel = useCallback((iso: string) => {
    const p = parseIso(iso);
    return p ? `${p.d} ${monthNames[p.m]} ${p.y}` : "";
  }, [monthNames]);

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
    const lead = (first - weekStart + 7) % 7;
    const start = addDays(toIso(view.y, view.m, 1), -lead);
    return Array.from({ length: 42 }, (_, i) => {
      const iso = addDays(start, i);
      const p = parseIso(iso)!;
      const dow = new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay();
      return { iso, d: p.d, out: p.m !== view.m, we: dow === 5 || dow === 6 };
    });
  }, [view, weekStart]);

  const yearOptions = useMemo(() => {
    const cur = new Date().getFullYear();
    const lo = Math.min(min ? parseIso(min)?.y ?? cur - 30 : cur - 30, view.y);
    const hi = Math.max(max ? parseIso(max)?.y ?? cur + 15 : cur + 15, view.y);
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  }, [min, max, view.y]);

  const eom = addDays(addMonths(toIso(parseIso(today)!.y, parseIso(today)!.m, 1), 1), -1);
  const quicks: Quick[] = [
    { key: "yest", en: "Yesterday", ar: "أمس", iso: addDays(today, -1) },
    { key: "today", en: "Today", ar: "اليوم", iso: today },
    { key: "tom", en: "Tomorrow", ar: "غدًا", iso: addDays(today, 1) },
    { key: "w", en: "In 7 days", ar: "بعد 7 أيام", iso: addDays(today, 7) },
    { key: "d15", en: "In 15 days", ar: "بعد 15 يومًا", iso: addDays(today, 15) },
    { key: "d30", en: "In 30 days", ar: "بعد 30 يومًا", iso: addDays(today, 30) },
    { key: "som", en: "Start of month", ar: "بداية الشهر", iso: toIso(parseIso(today)!.y, parseIso(today)!.m, 1) },
    { key: "eom", en: "End of month", ar: "نهاية الشهر", iso: eom },
  ];

  // ───────────── open / close / position ─────────────
  const place = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    if (vw < 640) { setSheet(true); setPos({ position: "fixed", left: 8, right: 8, bottom: 8, zIndex: 10001 }); return; }
    setSheet(false);
    const r = el.getBoundingClientRect();
    const w = Math.min(580, vw - 16);
    const h = popRef.current?.offsetHeight ?? 440;
    let left = isRTL ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, vw - w - 8));
    const below = vh - r.bottom, above = r.top;
    let top = below >= h + 8 || below >= above ? r.bottom + 6 : r.top - h - 6;
    top = Math.max(8, Math.min(top, vh - Math.min(h, vh - 16) - 8));
    setPos({ position: "fixed", left, top, width: w, zIndex: 10001 });
  }, [isRTL]);

  const openPicker = useCallback(() => {
    if (disabled) return;
    const p = parseIso(value);
    const base = p ?? parseIso(todayIso())!;
    setDraft(p ? value : "");
    setView({ y: base.y, m: base.m });
    setOpen(true);
  }, [disabled, value]);

  const close = useCallback((refocus = false) => {
    setOpen(false);
    setEditing(false);
    if (refocus) inputRef.current?.focus();
  }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, place, view]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => place();
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (popRef.current?.contains(n) || wrapRef.current?.contains(n)) return;
      commitTypedRef.current();
      close();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, place, close]);

  const commit = useCallback((iso: string) => {
    onChange({ target: { value: iso } });
    setEditing(false);
    setOpen(false);
  }, [onChange]);

  const apply = () => {
    if (!draft || !inRange(draft, min, max)) return;
    commit(draft);
    inputRef.current?.focus();
  };

  const pick = (iso: string) => {
    if (!inRange(iso, min, max)) return;
    setDraft(iso);
    const p = parseIso(iso)!;
    setView({ y: p.y, m: p.m });
  };

  const moveDraft = (iso: string) => {
    const base = inRange(iso, min, max) ? iso : (min && iso < min ? min : max && iso > max ? max : iso);
    pick(base);
  };

  const shiftMonth = (n: number) => {
    const total = view.y * 12 + view.m + n;
    setView({ y: Math.floor(total / 12), m: ((total % 12) + 12) % 12 });
  };

  // ───────────── typing ─────────────
  const commitTyped = () => {
    if (!editing) return;
    const parsed = parseTyped(text);
    if (parsed === null || (parsed !== "" && !inRange(parsed, min, max)) || (parsed === "" && !clearable)) {
      setText(fmtShort(value));            // invalid → revert
    } else if (parsed !== value) {
      onChange({ target: { value: parsed } });
      setText(fmtShort(parsed));
    }
    setEditing(false);
  };

  const commitTypedRef = useRef(commitTyped);
  commitTypedRef.current = commitTyped;

  const onKey = (e: ReactKeyboardEvent, fromInput: boolean) => {
    const k = e.key;
    if (k === "Escape") { if (open) { e.preventDefault(); e.stopPropagation(); close(true); } else if (editing) { setEditing(false); setText(fmtShort(value)); } return; }
    if (!open) {
      if (fromInput && k === "Enter" && editing) { e.preventDefault(); commitTyped(); return; }
      if (fromInput && (k === "ArrowDown" || (k === " " && !editing))) { e.preventDefault(); openPicker(); }
      return;
    }
    const cur = draft || (inRange(today, min, max) ? today : (min ?? max ?? today));
    const step = isRTL ? -1 : 1;
    if (k === "Enter") {
      e.preventDefault();
      if (fromInput && editing && text !== fmtShort(value)) {
        const parsed = parseTyped(text);
        if (parsed && inRange(parsed, min, max)) { commit(parsed); setText(fmtShort(parsed)); return; }
      }
      apply(); return;
    }
    if (k === "ArrowDown") { e.preventDefault(); moveDraft(addDays(cur, 7)); return; }
    if (k === "ArrowUp") { e.preventDefault(); moveDraft(addDays(cur, -7)); return; }
    if (k === "PageDown") { e.preventDefault(); moveDraft(addMonths(cur, e.shiftKey ? 12 : 1)); return; }
    if (k === "PageUp") { e.preventDefault(); moveDraft(addMonths(cur, e.shiftKey ? -12 : -1)); return; }
    if (!fromInput && k === "ArrowRight") { e.preventDefault(); moveDraft(addDays(cur, step)); return; }
    if (!fromInput && k === "ArrowLeft") { e.preventDefault(); moveDraft(addDays(cur, -step)); return; }
  };

  // focus the popover (for keyboard use) when opened by the icon button
  const focusPop = () => { requestAnimationFrame(() => popRef.current?.focus()); };

  const { wrapper: wrapCls, input: inputCls } = splitClassName(className);
  const PrevIcon = isRTL ? ChevronRight : ChevronLeft;
  const NextIcon = isRTL ? ChevronLeft : ChevronRight;
  const dayLabel = (iso: string) => String(parseIso(iso)!.d);

  const popover = open && pos ? createPortal(
    <>
      {sheet && <div className="mwdp-backdrop" style={{ zIndex: 10000 }} onMouseDown={() => close()} />}
      <div
        ref={popRef}
        className="mwdp"
        role="dialog"
        aria-label={t("Choose a date", "اختيار تاريخ")}
        dir={isRTL ? "rtl" : "ltr"}
        tabIndex={-1}
        style={pos}
        onKeyDown={(e) => onKey(e, false)}
      >
        <div className="mwdp-body">
          <div className="mwdp-quick">
            <div className="mwdp-quick-h"><Zap size={15} />{t("Quick pick", "اختيار سريع")}</div>
            {quicks.map((q) => (
              <button
                key={q.key}
                type="button"
                className="mwdp-qi"
                data-on={draft === q.iso ? 1 : 0}
                disabled={!inRange(q.iso, min, max)}
                onClick={() => pick(q.iso)}
              >
                <span>{t(q.en, q.ar)}</span>
                <CalendarCheck size={15} aria-hidden />
              </button>
            ))}
          </div>

          <div className="mwdp-cal">
            <div className="mwdp-head">
              <button type="button" className="mwdp-nav" onClick={() => shiftMonth(-1)} aria-label={t("Previous month", "الشهر السابق")}><PrevIcon size={18} /></button>
              <div style={{ display: "flex", gap: 8 }}>
                <select className="mwdp-sel" value={view.m} aria-label={t("Month", "الشهر")} onChange={(e) => setView({ ...view, m: +e.target.value })}>
                  {monthNames.map((n, i) => <option key={i} value={i}>{n}</option>)}
                </select>
                <select className="mwdp-sel" value={view.y} aria-label={t("Year", "السنة")} onChange={(e) => setView({ ...view, y: +e.target.value })}>
                  {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              <button type="button" className="mwdp-nav" onClick={() => shiftMonth(1)} aria-label={t("Next month", "الشهر التالي")}><NextIcon size={18} /></button>
            </div>

            <div className="mwdp-grid" role="grid">
              {weekdays.map((w, i) => <div key={i} className="mwdp-wd" data-we={w.we ? 1 : 0}>{w.label}</div>)}
              {cells.map((c) => (
                <button
                  key={c.iso}
                  type="button"
                  className="mwdp-day"
                  data-we={c.we ? 1 : 0}
                  data-out={c.out ? 1 : 0}
                  data-today={c.iso === today ? 1 : 0}
                  data-sel={c.iso === draft ? 1 : 0}
                  disabled={!inRange(c.iso, min, max)}
                  aria-label={longLabel(c.iso)}
                  aria-pressed={c.iso === draft}
                  onClick={() => pick(c.iso)}
                  onDoubleClick={() => { pick(c.iso); if (inRange(c.iso, min, max)) commit(c.iso); }}
                >
                  {dayLabel(c.iso)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mwdp-foot">
          <div className="mwdp-chip">
            <Calendar size={15} aria-hidden />
            {draft
              ? <span>{t("Selected: ", "التاريخ المحدد: ")}{longLabel(draft)}</span>
              : <span style={{ opacity: .7 }}>{t("No date selected", "لم يتم اختيار تاريخ")}</span>}
          </div>
          <div className="mwdp-btns">
            {clearable && value && (
              <button type="button" className="mwdp-btn" onClick={() => commit("")}><X size={15} />{t("Clear", "مسح")}</button>
            )}
            <button type="button" className="mwdp-btn" onClick={() => close(true)}>{t("Cancel", "إلغاء")}</button>
            <button type="button" className="mwdp-btn" data-p={1} disabled={!draft || !inRange(draft, min, max)} onClick={apply}>
              <Check size={16} />{t("Apply", "تطبيق")}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  ) : null;

  return (
    <div ref={wrapRef} className={`relative ${wrapCls || "w-full"}`}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        spellCheck={false}
        className={`${inputCls} w-full ${isRTL ? "pl-9 text-right" : "pr-9 text-left"}`}
        placeholder="dd / mm / yyyy"
        value={editing ? text : fmtShort(value)}
        disabled={disabled}
        required={required}
        title={title}
        aria-label={props["aria-label"]}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={props["data-testid"]}
        onChange={(e) => { setEditing(true); setText(e.target.value); const p = parseTyped(e.target.value); if (p) { const pp = parseIso(p); if (pp && inRange(p, min, max)) { setDraft(p); setView({ y: pp.y, m: pp.m }); } } }}
        onBlur={() => { if (!open) commitTyped(); }}
        onClick={() => { if (!open) openPicker(); }}
        onKeyDown={(e) => onKey(e, true)}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label={t("Open calendar", "فتح التقويم")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => { if (open) close(); else { openPicker(); focusPop(); } }}
        style={{ position: "absolute", insetBlock: 0, insetInlineEnd: 6, display: "grid", placeItems: "center", width: 28, background: "transparent", border: 0, cursor: disabled ? "not-allowed" : "pointer", color: "inherit", opacity: disabled ? 0.4 : 0.75 }}
      >
        <Calendar size={16} />
      </button>
      {popover}
    </div>
  );
}
