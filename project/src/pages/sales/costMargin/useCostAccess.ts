// صلاحيات التكلفة والهامش (sales-cost): عرض = export · تسعير بالهامش = edit. الأدمن والحسابات القديمة بلا قيود: نعم.
import { useAuth } from "../../../context/AuthContext";
import { useCallback, useState } from "react";
import { loadCols, saveCols, type CostCols } from "../costColumns";

type AuthShape = { can?: (page: string, action: string) => boolean; isAdmin?: boolean; readOnly?: boolean };

export function useCostAccess(): { canCost: boolean; canSetMargin: boolean } {
  const a = (useAuth() as unknown as AuthShape) ?? {};
  const canCost = !!a.isAdmin || (a.can ? a.can("sales-cost", "export") : true);
  const canSetMargin = canCost && !a.readOnly && (!!a.isAdmin || (a.can ? a.can("sales-cost", "edit") : true));
  return { canCost, canSetMargin };
}

/** أعمدة التكلفة/الربح/الهامش المحفوظة لكل مستخدم في المتصفح. */
export function useCostCols(): [CostCols, (c: CostCols) => void] {
  const [cols, set] = useState<CostCols>(loadCols);
  const setCols = useCallback((c: CostCols) => { set(c); saveCols(c); }, []);
  return [cols, setCols];
}
