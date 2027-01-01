import { useState } from "react";
import type { BalanceGame, BoardGame, ChatTimer, GameState, GameType } from "../types";
import type { useGame } from "../useGame";
import { RoomHeader } from "./RoomHeader";
import "./game.css";

// 기능 확인용 임시 화면이다. 꾸밀 때는 이 파일과 game.css만 고치면 된다.
const GAMES: { type: GameType; name: string }[] = [
  { type: "balance", name: "밸런스 게임" },
  { type: "tictactoe", name: "틱택토" },
  { type: "omok", name: "오목" },
];

// 채팅 화면에서 게임을 고르는 버튼
export function GameMenu({ onStart }: { onStart: (type: GameType) => void }) {
  const [picking, setPicking] = useState(false);
  return <div className="game-menu">
    <button aria-expanded={picking} onClick={() => setPicking(!picking)}>
      {picking ? "취소" : "게임하기"}
    </button>
    {picking && GAMES.map(({ type, name }) => <button key={type}
      onClick={() => { setPicking(false); onStart(type); }}>{name}</button>)}
  </div>;
}

// 게임이 열려 있는 동안 채팅 화면 대신 보여준다.
export function GameScreen({ state, game, timer, partnerNickname, onLeave }: {
  state: GameState; game: ReturnType<typeof useGame>;
  timer: ChatTimer; partnerNickname: string; onLeave: () => void;
}) {
  const name = GAMES.find(({ type }) => type === state.type)!.name;
  return <main className="game-screen">
    <RoomHeader timer={timer} partnerNickname={partnerNickname} onLeave={onLeave} />
    <section className="game" aria-label={name}>
      <header>
        <h2>{name}</h2>
        <button onClick={game.close}>그만하기</button>
      </header>
      {state.type === "balance"
        ? <Balance game={state} onPick={game.move} />
        : <Board game={state} onPlace={game.move} />}
      {state.finished && <button className="game-next" onClick={game.next}>
        {state.type === "balance" ? "다음 문제" : "한 판 더"}
      </button>}
    </section>
  </main>;
}

function Balance({ game, onPick }: { game: BalanceGame; onPick: (value: number) => void }) {
  const { options, round, matches, myPick, partnerPicked, partnerPick, finished } = game;
  const status = finished
    ? (myPick === partnerPick ? "통했어요! 같은 걸 골랐어요." : "이번에는 서로 달라요.")
    : myPick !== null ? "상대가 고르고 있어요."
    : partnerPicked ? "상대는 골랐어요. 하나를 골라 주세요."
    : "둘 다 고르면 결과가 나와요.";
  return <>
    <p role="status">{status}</p>
    <div className="balance">
      {options.map((option, i) => <button key={option} aria-pressed={myPick === i}
        disabled={myPick !== null} onClick={() => onPick(i)}>
        {option}
        {finished && <small>
          {[myPick === i && "나", partnerPick === i && "상대"].filter(Boolean).join(" · ") || "-"}
        </small>}
      </button>)}
    </div>
    <p className="game-score">{round}번째 문제 · 통한 횟수 {matches}번</p>
  </>;
}

function Board({ game, onPlace }: { game: BoardGame; onPlace: (value: number) => void }) {
  const { type, size, board, first, myTurn, last, line, winner, finished } = game;
  // 틱택토는 ✕, 오목은 흑이 먼저 둔다.
  const marks = type === "omok" ? ["●", "○"] : ["✕", "◯"];
  const mark = (side: "me" | "partner") => marks[side === first ? 0 : 1];
  const status = finished
    ? (winner === "me" ? "내가 이겼어요!" : winner === "partner" ? "상대가 이겼어요." : "비겼어요.")
    : myTurn ? "내 차례예요." : "상대 차례예요.";
  return <>
    <p role="status">{status} <small>나 {mark("me")} · 상대 {mark("partner")}</small></p>
    <div className={"board " + type} style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}>
      {board.map((side, i) => <button key={i}
        className={[side ?? "", i === last && "last", line.includes(i) && "win"].filter(Boolean).join(" ")}
        aria-label={`${Math.floor(i / size) + 1}행 ${i % size + 1}열 ${side ? (side === "me" ? "나" : "상대") : "빈칸"}`}
        disabled={!myTurn || side !== null} onClick={() => onPlace(i)}>
        {side && mark(side)}
      </button>)}
    </div>
  </>;
}
