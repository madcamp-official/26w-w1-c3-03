import { useState } from "react";
import { CatPair } from "../Cats";
import type { Game, GameKind } from "../types";
import type { useChat } from "../useChat";
import "./game.css";

const names = { tic: "틱택토", gomoku: "오목" };
const marks = ["", "X", "O"];
const stones = ["", "흑돌", "백돌"];

export function gameLabel(game: Game) {
  if (game.phase === "idle") return "게임";
  const name = names[game.kind];
  if (game.phase === "invite") return name + (game.mine === 1 ? " · 응답 대기" : " 초대 도착");
  if (game.phase === "over") return name + " · 결과";
  return name + (game.turn === game.mine ? " · 내 차례" : " · 상대 차례");
}

function Preview({ kind }: { kind: GameKind }) {
  return <span aria-hidden="true" className={"game-preview " + kind}>
    {(kind === "tic" ? [1,2,2,1] : [1,2,0,0,1,0,2,0,1]).map((v,i) =>
      <span key={i} className={"piece p" + v}>{kind === "tic" && marks[v]}</span>)}
  </span>;
}

type Props = { chat: ReturnType<typeof useChat>; close: () => void };

export function GamePanel({ chat, close }: Props) {
  const { game, play, myNickname, partnerNickname } = chat;
  const [at, select] = useState<number>();
  const [resigning, resign] = useState(false);
  const [menu, showMenu] = useState(false);

  if (game.phase === "idle" || menu) return <section className="game-panel lobby">
    <div><p className="pen">{partnerNickname}님과 함께</p><h2>뭐 하고 놀까냥?</h2></div>
    <CatPair />
    <div className="game-choices">
      {(["tic", "gomoku"] as const).map(kind =>
        <button key={kind} onClick={() => play({ action: "invite", kind })}>
          <Preview kind={kind} />
          <span><b>{names[kind]}</b>{kind === "tic" ? "같은 표시 세 개를 이으면 승리!" : "바둑돌 다섯 개를 이으면 승리!"}</span>
        </button>)}
    </div>
    <small role="status">{game.phase === "idle" && game.reason
      ? game.reason === "cancel" ? "초대가 취소됐어요." : "이번에는 같이 하기 어려워요."
      : "게임을 고르면 " + partnerNickname + "에게 초대를 보내요."}</small>
  </section>;

  const tic = game.kind === "tic";
  const name = names[game.kind];
  if (game.phase === "invite") {
    const sent = game.mine === 1;
    return <section className="game-panel lobby">
      <div><p className="pen">{sent ? partnerNickname + "에게 보낸 초대" : partnerNickname + "의 초대"}</p>
        <h2>{sent ? "답을 기다리고 있어요" : name + " 한 판 할래?"}</h2></div>
      <CatPair />
      <div className="game-ticket"><Preview kind={game.kind} /><b>{name}</b>
        가로, 세로, 대각선으로 {tic ? "세 칸" : "돌 다섯 개"}을 이어요.</div>
      <div className="game-actions">
        <button onClick={() => { play({ action: "cancel" }); close(); }}>{sent ? "초대 취소" : "다음에 할래"}</button>
        <button onClick={() => sent ? close() : play({ action: "accept" })}>{sent ? "채팅으로" : "같이 하기"}</button>
      </div>
    </section>;
  }

  const over = game.phase === "over";
  const mine = game.mine;
  const turn = !over && game.turn === mine;
  const size = tic ? 3 : 15;
  const mark = (tic ? marks : stones)[mine];
  const title = over ? !game.winner ? "비겼다냥!" : game.winner === mine ? "내가 이겼다냥!" : "아쉽게 졌다냥!"
    : turn ? tic ? "내 차례다냥!" : "어디에 둘까냥?" : "상대 차례다냥!";
  const hint = over ? game.reason === "resign" ? "기권으로 끝났어요." : game.winner ? (tic ? "세 칸" : "다섯 돌") + "을 이었어요!" : "빈자리가 없어요."
    : !turn ? partnerNickname + "의 수를 기다려요." : at === undefined ? (tic ? "빈칸" : "교차점") + "을 골라 주세요."
    : tic ? "점선 칸에 " + mark + "를 놓을까요?" : "연두색 자리에 " + mark + "을 둘까요?";
  return <section className="game-panel match-board">
    <div className="game-title"><p className="pen">{name}　/　{over ? "결과" : size + " x " + size}</p><h2 role="status">{title}</h2></div>
    <div className="players">
      {[mine, 3 - mine].map((v,i) => <div key={v} className={(over ? game.winner : game.turn) === v ? "active" : ""}>
        {tic ? <b className={"p" + v}>{marks[v]}</b> : <span className={"stone p" + v} aria-label={stones[v]} />}
        <span>{i ? partnerNickname : "나 · " + myNickname}</span>
      </div>)}
    </div>
    <div className={"board " + game.kind} role="group" aria-label={name + " 게임판"}>
      {game.board.map((v,i) => {
        const selected = at === i;
        const win = game.line?.includes(i);
        const star = [48,56,112,168,176].includes(i);
        return <button key={i} disabled={!turn || !!v} aria-pressed={selected}
          aria-label={Math.floor(i / size) + 1 + "행 " + (i % size + 1) + "열 " + ((tic ? marks : stones)[v] || "빈칸")}
          className={"p" + (v || (selected ? mine : 0)) + (win ? " won" : "") + (selected ? " selected" : "") +
            (star ? " star" : "") + (game.last === i ? " last" : "")}
          onClick={() => select(i)}>
          {tic ? marks[v || (selected ? mine : 0)] : (v || selected) ? <span className="stone" /> : null}
        </button>;
      })}
    </div>
    <p role="status">{resigning ? "기권하면 이번 판은 패배로 끝나요." : hint}</p>
    <div className="game-actions">
      {over ? <>
        <button onClick={() => showMenu(true)}>게임 선택</button>
        <button onClick={() => play({ action: "invite", kind: game.kind })}>한 판 더</button>
      </> : resigning ? <>
        <button onClick={() => resign(false)}>계속하기</button>
        <button onClick={() => play({ action: "resign" })}>기권하기</button>
      </> : <>
        <button onClick={() => at === undefined ? resign(true) : select(undefined)}>{at === undefined ? "기권" : "다시 선택"}</button>
        <button disabled={!turn || at === undefined} onClick={() => at !== undefined && play({ action: "move", at })}>
          {!turn ? "기다리는 중" : tic ? mark + " 놓기" : "여기에 두기"}
        </button>
      </>}
    </div>
  </section>;
}
