import { useLayoutEffect, useState } from "react";

export function useSecondsLeft(end: number | undefined, pausedMs = 0) {
  const [seconds, setSeconds] = useState(0);
  useLayoutEffect(() => {
    if (end === undefined) {
      setSeconds(Math.ceil(pausedMs / 1000));
      return;
    }
    const deadline = end;
    let timeout: number;
    // 탭이 숨겨져 타이머가 늦게 실행돼도 실제 경과 시간으로 보정한다.
    function update() {
      window.clearTimeout(timeout);
      const remaining = Math.max(0, deadline - Date.now());
      const next = Math.ceil(remaining / 1000);
      setSeconds(next);
      if (next > 0) {
        timeout = window.setTimeout(update, remaining - (next - 1) * 1000);
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", update);
    };
  }, [end, pausedMs]);

  return seconds;
}
