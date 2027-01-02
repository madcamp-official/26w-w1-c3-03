import { SoloDesktop } from "./SoloPC";
import { useContext, useEffect, useState } from "react";
import catalog from "../../../server/catalog.json";
import { createBoard } from "../../../server/games/board.mjs";
import type { BoardKind, Game, GameAction } from "../types";
import { TurnPicker } from "./Countdown";
import { GamePanel } from "./GamePanel";
import { SoloResult } from "./SoloResult";
import { reportPlay, saveRecord } from "./soloRecords";
import { gomokuMove, ticMove } from "./soloAi";
import { useSecondsLeft } from "./useSecondsLeft";

const PREPARE = catalog.prepareSeconds * 1000; // 둘이 할 때처럼 첫 수를 두기 전에 잠시 기다린다.
const THINK = 700;
const ME = 0, COMPUTER = 1;
const engines = { tic: createBoard("tic"), gomoku: createBoard("gomoku") };

// server/games/board.mjs의 상태에 화면이 쓰는 값을 더한 것. host가 먼저 둔다.
type State = {
  kind: BoardKind; turnSeconds: number; host: number; revision: number; phase: "play" | "over"; readyAt: number; turnEndsAt: number;
  turn: number; board: number[]; forbidden?: Record<number, "33" | "44" | "장목">;
  last?: number; winner?: number; line?: number[]; reason?: "resign" | "timeout";
};

function deal(kind: BoardKind, round: number, turnSeconds: number): State {
  const readyAt = Date.now() + PREPARE;
  return { ...engines[kind].start(), kind, turnSeconds, host: round % 2, revision: round * 1000, phase: "play",
    readyAt, turnEndsAt: readyAt + turnSeconds * 1000 };
}

// 오목은 질 때까지 이어지는 도전을 시작할 때마다 한 수의 제한 시간을 고른다.
export function SoloBoard({ kind }: { kind: BoardKind }) {
  const first = kind === "gomoku" ? undefined : catalog.turnSeconds[kind];
  const [run, setRun] = useState(0);
  const [turnSeconds, pick] = useState(first);
  if (!turnSeconds) return <TurnPicker pick={pick} />;
  return <BoardRun key={run} kind={kind} turnSeconds={turnSeconds} again={() => { setRun(run + 1); pick(first); }} />;
}

function BoardRun({ kind, turnSeconds, again }: { kind: BoardKind; turnSeconds: number; again: () => void }) {
  const engine = engines[kind];
  const [round, setRound] = useState(0);
  const [wins, setWins] = useState(0);
  const [fresh, setFresh] = useState(false);
  const [game, setGame] = useState(() => deal(kind, 0, turnSeconds));
  const mine = game.host === ME ? 1 : 2;
  const over = game.phase === "over";
  const won = game.winner === mine;
  const lost = over && !!game.winner && !won;
  useEffect(() => reportPlay(kind), [round]);

  function commit(next: object) {
    const state = { ...game, ...next, revision: game.revision + 1,
      turnEndsAt: Date.now() + turnSeconds * 1000 } as State;
    // 금수는 흑의 차례에만 있다. 지난 차례의 것을 남기지 않는다.
    if (!("forbidden" in next)) delete state.forbidden;
    setGame(state);
    if (state.phase !== "over" || state.winner !== mine) return;
    setWins(wins + 1);
    if (saveRecord(kind, wins + 1)) setFresh(true);
  }
  // 서버 규칙은 받은 판을 직접 고치므로 복사해서 넘긴다.
  function move(player: number, at: number) {
    const result = engine.act({ ...game, board: [...game.board] }, player, { action: "move", at });
    if (result) commit(result.state);
  }
  function play(request: GameAction) {
    if (over) return;
    if (request.action === "resign") commit(engine.resign(game, ME));
    else if (request.action === "move" && Date.now() >= game.readyAt) move(ME, request.at);
  }

  useEffect(() => {
    if (over) return;
    const now = Date.now();
    if (game.turn === mine) {
      const timer = setTimeout(() => commit(engine.timeout(game)), game.turnEndsAt - now);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => move(COMPUTER, kind === "tic"
      ? ticMove(game.board, game.turn, Math.min(.9, wins * .15))
      : gomokuMove(game.board, game.turn, game.forbidden)), Math.max(0, game.readyAt - now) + THINK);
    return () => clearTimeout(timer);
  }, [game]);

  function next() {
    setRound(round + 1);
    setGame(deal(kind, round + 1, turnSeconds));
  }

  return <>
    <div className="solo-status"><span className="play-wins">승리 {wins}판</span>
      {!over && <TurnTime until={game.turnEndsAt} limit={turnSeconds} mine={game.turn === mine} />}</div>
    <GamePanel key={game.revision} startMenu={false} archived={over} close={() => {}}
      chat={{ game: { ...game, mine } as Game, play, myNickname: mine === 1 ? "선공" : "후공", partnerNickname: "컴퓨터 냥이", games: undefined }} />
    {over && (lost ? <SoloResult kind={kind} value={wins} fresh={fresh} again={again} />
      : <div className="solo-result"><div className="game-actions"><button onClick={next}>다음 판</button></div></div>)}
  </>;
}

function TurnTime({ until, limit, mine }: { until: number; limit: number; mine: boolean }) {
  const desktop = useContext(SoloDesktop);
  const seconds = useSecondsLeft(until);
  const left = Math.max(0, Math.min(seconds, limit));
  return <>
    <span className="turn-track" aria-hidden="true" data-urgent={mine && left <= 3}>
      <i style={{ width: left / limit * 100 + "%" }} />
    </span>
    <span role="timer" data-urgent={mine && left <= 3}>{mine ? (desktop ? "" : "내 차례 ") + left + "초" : "컴퓨터 차례"}</span>
  </>;
}
