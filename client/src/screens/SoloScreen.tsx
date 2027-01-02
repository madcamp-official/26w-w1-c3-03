import { useState } from "react";
import { go } from "../motion";
import { useScreenBack } from "../useScreenBack";
import { names, Preview } from "./GamePanel";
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
  const [kind, setKind] = useState<SoloKind | null>(null);
  const close = () => go("back", () => setKind(null));
  const open = (next: SoloKind) => go("forward", () => setKind(next));
  useScreenBack(kind ? close : home);

  if (kind) return <main className="waiting-game solo">
    <header><p>{names[kind]}</p><button onClick={close}>그만하기</button></header>
    {kind === "tic" || kind === "gomoku" ? <SoloBoard kind={kind} />
      : kind === "darts" ? <SoloDarts /> : kind === "yacht" ? <SoloYacht /> : <SoloGuess kind={kind} timed />}
  </main>;

  return <main className="waiting-game solo">
    <header><p>혼자 하는 미니게임</p><button onClick={home}>홈으로</button></header>
    <section className="solo-lobby">
      <div className="solo-choices">
        {soloKinds.map(kind => {
          const best = bestRecord(kind);
          return <button key={kind} onClick={() => open(kind)}>
            <Preview kind={kind} />
            <span><b>{names[kind]}</b>{goals[kind]}<small>{best === undefined ? "아직 기록이 없어요" : "최고 " + formatRecord(kind, best)}</small></span>
          </button>;
        })}
      </div>
      <small>최고 기록은 이 브라우저에만 저장돼요.</small>
    </section>
  </main>;
}
