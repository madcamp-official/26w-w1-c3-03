import { createContext, useRef, useLayoutEffect, useSyncExternalStore, type ReactNode } from "react";
import type { Guess, GuessKind } from "../types";
import { Countdown } from "./Countdown";
import type { useGuess } from "./GuessGame";
import { bestRecord, formatRecord, subscribeRecords, type SoloKind } from "./soloRecords";

export const SoloDesktop = createContext(false);
const desktop = window.matchMedia("(min-width: 960px) and (any-pointer: fine)");
function subscribe(update: () => void) {
  desktop.addEventListener("change", update);
  window.addEventListener("resize", update);
  return () => {
    desktop.removeEventListener("change", update);
    window.removeEventListener("resize", update);
  };
}
export function useSoloScale() {
  return useSyncExternalStore(subscribe, () => desktop.matches
    ? Math.max(.75, Math.min(innerWidth / 1280, innerHeight / 720, 1.25)) : 0);
}

export function Best({ kind }: { kind: SoloKind }) {
  const value = useSyncExternalStore(subscribeRecords, () => bestRecord(kind));
  return <span className="pc-best">최고 기록　{value === undefined ? "–" : formatRecord(kind, value)}</span>;
}

const legends = {
  word: [["초록", "글자와 자리가 모두 맞아요"], ["노랑", "글자는 맞지만 자리가 달라요"], ["회색", "이 자모는 더 쓰이지 않아요"]],
  baseball: [["S", "숫자와 자리가 모두 맞아요"], ["B", "숫자만 맞아요"], ["아웃", "맞는 숫자가 없어요"]],
};

export function DesktopGuess({ kind, guesses, guess, clock, notice, reveal, busy, countdown = 0, children }: {
  kind: GuessKind; guesses: Guess[]; guess: ReturnType<typeof useGuess>; clock?: ReactNode;
  notice?: string; reveal?: () => void; busy?: boolean; countdown?: number; children?: ReactNode;
}) {
  const word = kind === "word";
  const history = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [guesses.length]);
  return <section className={"pc-guess " + kind}>
    <div className="pc-pad">
      {clock && <span className="pc-clock" role="timer">{clock}</span>}
      <h2 role="status">{countdown ? "곧 시작해요!" : word ? "단어를 맞혀라냥!" : "숫자 3개를 맞혀라냥!"}</h2>
      <Countdown seconds={countdown}>시작하면 <b>시간을</b> 재요</Countdown>
      {children || <>
        <p role="status">{guess.warning || notice || (word ? "자음과 모음을 나눠 다섯 칸에 입력해요." : "1부터 9까지 서로 다른 숫자를 골라요.")}</p>
        {guess.pad}
        <div className="game-actions">
          {reveal && <button disabled={busy} onClick={reveal}>정답 보기</button>}
          <button disabled={!guess.ready} onClick={guess.submit}>{busy ? "잠시만요" : guess.copy.submit}</button>
        </div>
      </>}
    </div>
    <aside className="pc-history">
      <h3>내 기록 <span>{guesses.length}번 시도</span></h3>
      <ol aria-live="polite" ref={history}>
        {!guesses.length && <li>{guess.copy.empty}</li>}
        {guesses.map(({text, marks}, i) => <li key={i}>
          <small>{String(i + 1).padStart(2, "0")}</small>
          {[...text].map((c,j) => <span key={j} data-mark={word ? marks[j] : undefined}>{c}</span>)}
          {!word && (marks[0] || marks[1] ? <><b data-mark="2">{marks[0]}S</b><b data-mark="1">{marks[1]}B</b></> : <b data-mark="0">아웃</b>)}
        </li>)}
      </ol>
      <footer>{legends[kind].map(([tag, label], i) => <p key={tag}><b data-mark={2-i}>{tag}</b>{label}</p>)}</footer>
    </aside>
  </section>;
}
