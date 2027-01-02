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
    <header><p>혼자 하는 미니게임</p><button onClick={home}>홈으로</button></header>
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
