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

  return <main className="waiting-game solo">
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
        <GameSticker kind="daily" />
        <span><b>오늘의 단어</b>하루에 한 번, 모두 같은 단어로 랭킹에 도전해요</span>
      </button>
      <div className="game-choices solo-choices">
        {soloKinds.map(kind => {
          const best = bestRecord(kind);
          return <button key={kind} data-game={kind} onClick={() => open(kind)}>
            <GameSticker kind={kind} />
            <span><b>{names[kind]}</b>{goals[kind]}<small>{best === undefined ? "아직 기록이 없어요" : "최고 " + formatRecord(kind, best)}</small></span>
          </button>;
        })}
      </div>
      <small>최고 기록은 이 브라우저에만 저장돼요.</small>
    </section>
  </main>;
}
