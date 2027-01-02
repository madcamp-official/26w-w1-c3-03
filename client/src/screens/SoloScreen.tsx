import { GamepadIcon } from "./GamepadIcon";
import { useState } from "react";
import { go } from "../motion";
import { useScreenBack } from "../useScreenBack";
import { DailyWord } from "./DailyWord";
import { names } from "./GamePanel";
import { GameSticker } from "./GameSticker";
import { RankingScreen, type RankedGame } from "./RankingScreen";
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
import "./soloPlay.css";
import "./soloPC.css";
import { Best, SoloDesktop, useSoloScale } from "./SoloPC";

const desktopGoals: Record<SoloKind, string> = {
  tic: "세 칸을 먼저 이어요", gomoku: "돌 다섯 개를 이어요",
  baseball: "숫자 3개를 빨리 맞혀요", word: "자음과 모음으로 맞혀요",
  darts: "9발을 던져 점수를 모아요", yacht: "12개 족보로 점수를 모아요",
};

// 홈에서 혼자 하는 게임. 고르는 화면과 게임 화면을 오간다.
export function SoloScreen({ home }: { home: () => void }) {
  const [kind, setKind] = useState<SoloKind | "daily" | null>(null);
  // 열린 랭킹 화면. 게임이 끝나고 열면 이번 점수가 있다.
  const [ranking, setRanking] = useState<{ game: RankedGame; scores?: number[]; total?: number } | null>(null);
  const [registered, setRegistered] = useState<number[]>();
  const rank = (game: RankedGame) => ({ registered,
    onRank: (scores: number[], total: number) => showRanking({ game, total, scores: total && scores !== registered ? scores : undefined }) });
  const showRanking = (next: typeof ranking) => go(next ? "forward" : "back", () => setRanking(next));
  const [round, setRound] = useState(0);
  const again = () => go("back", () => { setRound(round + 1); setRanking(null); });
  const close = () => go("back", () => { setRanking(null); setKind(null); });
  const open = (next: SoloKind | "daily") => go("forward", () => setKind(next));
  useScreenBack(ranking ? () => showRanking(null) : kind ? close : home);

  const desktopScale = useSoloScale();
  const scale = kind === "yacht" ? 0 : desktopScale;
  // 하던 판을 이어서 할 수 있게 랭킹을 보는 동안 게임 화면은 숨기기만 한다.
  if (kind) return <><main hidden={!!ranking} style={scale ? { zoom: scale } : undefined} className={scale ? "solo-pc" : "waiting-game solo solo-play"} data-kind={kind}>
    <SoloDesktop.Provider value={!!scale}>
      <header>
        <h1><GameSticker kind={kind} /><span>{kind === "daily" ? "오늘의 단어" : names[kind]}</span></h1>
        {!!scale && (kind === "daily" ? <span className="pc-best"><GameSticker kind="daily" />하루 한 번 도전</span> : <Best kind={kind} />)}
        <span className="play-goal">{kind === "daily" ? "하루 한 번, 모두 같은 단어에 도전해요" : desktopGoals[kind]}</span>
        {kind !== "daily" && kind !== "tic" && kind !== "gomoku" && <button className="rank-open" onClick={() => showRanking({ game: kind })}>랭킹</button>}
        <button onClick={close}><span aria-hidden="true">‹</span> 그만하기</button>
      </header>
      {kind === "daily" ? <DailyWord /> : kind === "tic" || kind === "gomoku" ? <SoloBoard kind={kind} />
        : kind === "darts" ? <SoloDarts key={round} {...rank("darts")} /> : kind === "yacht" ? <SoloYacht key={round} {...rank("yacht")} /> : <SoloGuess key={round} kind={kind} rank={rank(kind)} />}
    </SoloDesktop.Provider>
  </main>
    {ranking && <RankingScreen key={String(ranking.total)} {...ranking} again={again} close={() => showRanking(null)}
      onRegistered={() => setRegistered(ranking.scores)} />}
  </>;

  return <main className="waiting-game solo solo-menu">
    <header className="solo-heading">
      <h1>
        <GamepadIcon />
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
      <small>최고 기록은 이 브라우저에 저장되고, 랭킹에는 따로 올라가요.</small>
    </section>
  </main>;
}
