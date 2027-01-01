import { useLayoutEffect, useReducer } from "react";

// Keep a single history entry above home. Back never restores a closed chat
// or restarts a roulette. Each active screen chooses its own parent.
export function useScreenBack(back: (() => void) | null | undefined) {
  const [, refresh] = useReducer(n => n + 1, 0);
  useLayoutEffect(() => {
    if (back === undefined) return;
    if (!back) {
      // StrictMode remounts effects in development. Only the active
      // home screen should remove the guard after an in-app navigation.
      if (!history.state?.catLine) return;
      const id = window.setTimeout(() => {
        if (history.state?.catLine) history.back();
      }, 0);
      return () => window.clearTimeout(id);
    }
    if (!history.state?.catLine) history.pushState({ catLine: true }, "");
    function pop() {
      back?.();
      refresh();
    }
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  });
}
