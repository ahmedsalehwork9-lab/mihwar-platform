// useNavHistory.ts — يربط (page, accSection) بسجل المتصفح: زر رجوع/أمام المتصفح، زر الماوس، Alt+←، وزر الرجوع في الترويسة.
import { useCallback, useEffect, useRef, useState } from "react";
import { depthFromState, entryOf, initStack, moveTo, pushEntry, sameEntry, currentEntry, type NavEntry, type NavStack } from "./navHistory";
import { runBackHandlers, runLeaveGuards } from "./navGuards";

const setState = (kind: "push" | "replace", depth: number): void => {
  try {
    const st = { ...((window.history.state as Record<string, unknown> | null) ?? {}), mw: depth };
    if (kind === "push") window.history.pushState(st, "", window.location.href); else window.history.replaceState(st, "", window.location.href);
  } catch { /* بيئة بلا history */ }
};

export function useNavHistory(page: string, accSection: string | null | undefined, apply: (e: NavEntry) => void): { canBack: boolean; back: () => void } {
  const stack = useRef<NavStack>(initStack(entryOf(page, accSection)));
  const [depth, setDepth] = useState(0);
  const applyRef = useRef(apply); applyRef.current = apply;

  useEffect(() => { setState("replace", 0); }, []);

  useEffect(() => {
    const e = entryOf(page, accSection); const cur = stack.current;
    if (sameEntry(currentEntry(cur), e)) return;
    const next = pushEntry(cur, e); stack.current = next; setDepth(next.depth); setState("push", next.depth);
  }, [page, accSection]);

  useEffect(() => {
    let busy = false;
    const onPop = async (ev: PopStateEvent): Promise<void> => {
      const n = depthFromState(ev.state); const cur = stack.current;
      if (n == null) { setState("push", cur.depth); return; }          // خارج نطاق التطبيق: ابقَ
      if (n === cur.depth || busy) return;
      busy = true;
      try {
        if (runBackHandlers()) { setState("push", cur.depth); return; } // أُغلقت نافذة مفتوحة
        if (!(await runLeaveGuards())) { setState("push", cur.depth); return; }
        const mv = moveTo(stack.current, n);
        if (!mv) { setState("push", stack.current.depth); return; }
        stack.current = mv.stack; setDepth(mv.stack.depth); applyRef.current(mv.entry);
      } finally { busy = false; }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const back = useCallback(() => { if (stack.current.depth > 0) window.history.back(); }, []);
  return { canBack: depth > 0, back };
}
