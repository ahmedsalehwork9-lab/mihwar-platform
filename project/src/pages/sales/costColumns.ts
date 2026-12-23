// تفضيلات أعمدة التكلفة والهامش في فاتورة المبيعات (لكل مستخدم/متصفح). منطق نقيّ + قراءة/كتابة آمنة.
export type CostCols = { cost: boolean; profit: boolean; margin: boolean };
export const DEFAULT_COLS: CostCols = { cost: true, profit: true, margin: true };
export const COLS_KEY = "mihwar_inv_cols";

export function parseCols(raw: string | null | undefined): CostCols {
  if (!raw) return { ...DEFAULT_COLS };
  try {
    const o = JSON.parse(raw) as Partial<Record<keyof CostCols, unknown>> | null;
    if (!o || typeof o !== "object") return { ...DEFAULT_COLS };
    const pick = (k: keyof CostCols): boolean => (typeof o[k] === "boolean" ? (o[k] as boolean) : DEFAULT_COLS[k]);
    return { cost: pick("cost"), profit: pick("profit"), margin: pick("margin") };
  } catch { return { ...DEFAULT_COLS }; }
}
export function loadCols(): CostCols { try { return parseCols(localStorage.getItem(COLS_KEY)); } catch { return { ...DEFAULT_COLS }; } }
export function saveCols(c: CostCols): void { try { localStorage.setItem(COLS_KEY, JSON.stringify(c)); } catch { /* تخزين غير متاح */ } }
export const visibleColCount = (c: CostCols): number => (c.cost ? 1 : 0) + (c.profit ? 1 : 0) + (c.margin ? 1 : 0);
