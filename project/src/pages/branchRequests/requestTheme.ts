// =============================================================
// src/pages/branchRequests/requestTheme.ts
// ألوان صفحات الطلبات: نص واضح (≥ AA) في الوضعين الداكن والفاتح.
// =============================================================
import { useTheme } from "../../context/ThemeContext";
import type { BranchReqStatus } from "./branchRequestLogic";

export type Palette = {
  dark: boolean;
  root: string; muted: string; soft: string; card: string; dlg: string; line: string; line2: string; field: string; hover: string;
  red: string; green: string; amber: string; redBox: string; greenBox: string; blueBox: string; sel: string; selOff: string; bar: string;
};

export function palette(dark: boolean): Palette {
  return dark
    ? { dark, root: "text-slate-100", muted: "text-slate-300", soft: "text-slate-200", card: "bg-slate-900/60", dlg: "bg-slate-900", line: "border-slate-700", line2: "border-slate-600", field: "bg-slate-950 text-white placeholder:text-slate-500", hover: "hover:bg-slate-800",
        red: "text-red-300", green: "text-emerald-300", amber: "text-amber-300", redBox: "border-red-500/40 bg-red-500/10", greenBox: "border-emerald-500/40 bg-emerald-500/10", blueBox: "border-blue-500/40 bg-blue-500/10", sel: "border-blue-500 bg-blue-500/10", selOff: "border-slate-700 bg-slate-900/60 hover:bg-slate-800/60", bar: "bg-slate-700/60" }
    : { dark, root: "text-slate-900", muted: "text-slate-600", soft: "text-slate-700", card: "bg-white", dlg: "bg-white", line: "border-slate-300", line2: "border-slate-400", field: "bg-slate-50 text-slate-900 placeholder:text-slate-500", hover: "hover:bg-slate-100",
        red: "text-red-700", green: "text-emerald-700", amber: "text-amber-700", redBox: "border-red-300 bg-red-50", greenBox: "border-emerald-300 bg-emerald-50", blueBox: "border-blue-300 bg-blue-50", sel: "border-blue-600 bg-blue-50", selOff: "border-slate-300 bg-white hover:bg-slate-50", bar: "bg-slate-200" };
}

export function usePalette(): Palette {
  const { theme } = useTheme();
  return palette(theme !== "light");
}

const LIGHT_CHIP: Record<BranchReqStatus | "cancelled", string> = {
  pending: "bg-amber-100 text-amber-900 border-amber-400",
  approved: "bg-emerald-100 text-emerald-900 border-emerald-400",
  rejected: "bg-red-100 text-red-900 border-red-400",
  cancelled: "bg-slate-100 text-slate-800 border-slate-400",
  failed: "bg-red-100 text-red-900 border-red-400",
};
export const chipClass = (status: BranchReqStatus, darkCls: string, dark: boolean): string => (dark ? darkCls : LIGHT_CHIP[status]);
