import { useState } from "react";
import { go } from "../motion";
import { useScreenBack } from "../useScreenBack";
import { DailyWord } from "./DailyWord";
import { names } from "./GamePanel";
import { GameSticker } from "./GameSticker";
import { SoloBoard } from "./SoloBoard";
import { SoloDarts } from "./SoloDarts";
import { SoloGuess } from "./SoloGuess";
import { SoloYacht } from "./SoloYacht";
import { bestRecord, formatRecord, goals, soloKinds, type SoloKind } from "./soloRecords";
import "./game.css";
import "./newGames.css";
import "./waitingGame.css";
import "./solo.css";
import "./soloDesktop.css";

const desktopGoals: Record<SoloKind, string> = {
  tic: "세 칸을 먼저 이어요", gomoku: "돌 다섯 개를 이어요",
  baseball: "숫자 3개를 빨리 맞혀요", word: "자음과 모음으로 맞혀요",
  darts: "9발을 던져 점수를 모아요", yacht: "12개 족보로 점수를 모아요",
};

// 홈에서 혼자 하는 게임. 고르는 화면과 게임 화면을 오간다.
export function SoloScreen({ home }: { home: () => void }) {
  const [kind, setKind] = useState<SoloKind | "daily" | null>(null);
  const close = () => go("back", () => setKind(null));
  const open = (next: SoloKind | "daily") => go("forward", () => setKind(next));
  useScreenBack(kind ? close : home);

  if (kind) return <main className="waiting-game solo">
    <header><p>{kind === "daily" ? "오늘의 단어" : names[kind]}</p><button onClick={close}>그만하기</button></header>
    {kind === "daily" ? <DailyWord /> : kind === "tic" || kind === "gomoku" ? <SoloBoard kind={kind} />
      : kind === "darts" ? <SoloDarts /> : kind === "yacht" ? <SoloYacht /> : <SoloGuess kind={kind} timed />}
  </main>;

  return <main className="waiting-game solo solo-menu">
    <header className="solo-heading">
      <h1>
        <svg viewBox="0 0 60 54" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinejoin="round" strokeLinecap="round">
          <path fill="#ffb49b" d="M12 20 14 5Q14 2 17 4l10 9h7L45 5q3-2 3 2l1 14Z"/>
          <path fill="#ffcf77" d="M10 23Q12 14 21 14h18q9 0 11 9l5 18c2 10-8 13-14 5l-5-6H24l-5 6C12 54 3 51 5 41Z"/>
          <path stroke="#fff3ca" d="M15 21q2-3 6-3h17"/>
          <path d="M14 29h10m-5-5v10" strokeWidth="4"/>
          <circle cx="40" cy="31" r="3.3" fill="#fffef5"/>
          <circle cx="46" cy="24" r="3.3" fill="#ff8878"/>
          <path d="M28 34q2 3 4 0" strokeWidth="2"/>
        </svg>
        <span>혼자 하는 미니게임</span>
      </h1>
      <button type="button" onClick={home}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="#ffcf77" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M3 10 12 3l9 7v9q0 2-2 2h-5v-7h-4v7H5q-2 0-2-2Z"/>
        </svg>
        홈으로
      </button>
    </header>
    <section className="solo-lobby">
      <button className="daily-open" onClick={() => open("daily")}>
        <span className="daily-tag"><GameSticker kind="daily" /><span className="pc-only">하루 한 번</span></span>
        <span><b>오늘의 단어</b><span className="compact-only">하루에 한 번, </span>모두 같은 단어로 랭킹에 도전해요</span>
        <span className="pc-only daily-cat" aria-hidden="true"><i>ㄴ</i><i>ㅑ</i><i>ㅇ</i></span>
        <span className="pc-only daily-action">도전하기</span>
      </button>
      <div className="game-choices solo-choices">
        {soloKinds.map(kind => {
          const best = bestRecord(kind);
          return <button key={kind} data-game={kind} onClick={() => open(kind)}>
            <GameSticker kind={kind} />
            <span className="solo-info">
              <b>{names[kind]}</b>
              <span className="compact-only">{goals[kind]}</span>
              <span className="pc-only">{desktopGoals[kind]}</span>
              <small>{best === undefined ? <>
                <span className="compact-only">아직 기록이 없어요</span>
                <span className="pc-only">첫 기록 도전</span>
              </> : "최고 " + formatRecord(kind, best)}</small>
            </span>
          </button>;
        })}
      </div>
      <small>최고 기록은 이 브라우저에만 저장돼요.</small>
    </section>
  </main>;
}
