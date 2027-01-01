import { useState, type PointerEvent } from "react";
import { CatPair, CatArt } from "../Cats";
import type { BalanceGame, Game, GameKind } from "../types";
import type { useChat } from "../useChat";
import "./game.css";

export const names = { tic: "틱택토", gomoku: "오목", balance: "텔레파시 게임" };
const choices: { kind: GameKind; rule: string }[] = [
  { kind: "tic", rule: "같은 표시 세 개를 이으면 승리!" },
  { kind: "gomoku", rule: "바둑돌 다섯 개를 이으면 승리!" },
  { kind: "balance", rule: "짜장 vs 짬뽕, 같은 걸 고르면 성공!" },
];
const rules = {
  tic: "가로, 세로, 대각선으로 세 칸을 이어요.",
  gomoku: "가로, 세로, 대각선으로 돌 다섯 개를 이어요.",
  balance: "다섯 문제에서 서로 같은 걸 골라 봐요.",
};
const marks = ["", "X", "O"];
const stones = ["", "흑돌", "백돌"];

export function gameLabel(game: Game) {
  if (game.phase === "idle") return "게임";
  const name = names[game.kind];
  if (game.phase === "invite") return name + (game.mine === 1 ? " · 응답 대기" : " 초대 도착");
  if (game.phase === "over") return name + " · 결과";
  if (game.kind === "balance") return name + (game.myPick === null ? " · 골라 주세요"
    : game.partnerPicked ? " · 결과 공개" : " · 상대 기다리는 중");
  return name + (game.turn === game.mine ? " · 내 차례" : " · 상대 차례");
}

function Preview({ kind }: { kind: GameKind }) {
  if (kind === "balance") return <span aria-hidden="true" className="game-preview balance">VS</span>;
  return <span aria-hidden="true" className={"game-preview " + kind}>
    {(kind === "tic" ? [1,2,2,1] : [1,2,0,0,1,0,2,0,1]).map((v,i) =>
      <span key={i} className={"piece p" + v}>{kind === "tic" && marks[v]}</span>)}
  </span>;
}

export function score(game: BalanceGame) {
  return game.answered ? Math.round(100 * game.matches / game.answered) + "%" : "기록 없음";
}

function BalanceResult({ game }: { game: BalanceGame }) {
  const phrases = ["우리 정말 다르다냥…", "하나라도 통해서 다행이야", "조금씩 알아가는 중!",
    "우리 제법 통하는데?", "혹시 내 마음 읽었어?", "우리 운명인가 봐!"];
  return <div className="balance-result">
    <h2>{game.answered === game.rounds ? phrases[game.matches] : "여기까지 함께 골랐어요"}</h2>
    <div>텔레파시 일치율 <strong>{score(game)}</strong> · {game.answered}문제 중 {game.matches}개 일치</div>
    <progress value={game.matches} max={game.answered || 1} aria-label="일치한 답변" />
    <ol>{game.review?.map(({ options, myPick, partnerPick }, i) =>
      <li key={i}><b aria-label={myPick === partnerPick ? "일치" : "다름"}>{myPick === partnerPick ? "✓" : "✕"}</b>
        <div>{i+1}. {options.join(" vs ")}<br/>
          <small>나 · {options[myPick]}　상대 · {options[partnerPick]}</small></div>
      </li>)}</ol>
  </div>;
}

function Balance({ game, chat, showMenu }: {
  game: BalanceGame; chat: Props["chat"]; showMenu: () => void;
}) {
  const { options, round, rounds, matches, myPick, partnerPicked, partnerPick } = game;
  const { play, partnerNickname } = chat;
  const over = game.phase === "over";
  const open = myPick !== null && partnerPick !== null;
  const title = open ? myPick === partnerPick ? "통했다냥!" : "안 통했다냥!"
    : myPick === null ? "마음을 읽어라냥!" : "두근두근하다냥!";
  const hint = over ? "아직 함께 고른 문제가 없어요."
    : open ? "지금까지 " + matches + "개 통했어요."
    : myPick !== null ? partnerNickname + "의 선택을 기다려요."
    : partnerPicked ? partnerNickname + "님은 벌써 골랐어요." : partnerNickname + "님은 뭘 고를까요?";
  return <section className="game-panel match-board">
    {over ? <BalanceResult game={game} /> : <div className="game-title"><p className="pen">{names.balance}　/　{round + " / " + rounds}</p><h2 role="status">{title}</h2></div>}
    {!over && <div className="balance-options" role="group" aria-label="선택지">
      {options.map((option, i) => <button key={option} disabled={myPick !== null} aria-pressed={myPick === i}
        onClick={() => play({ action: "pick", at: i })}>
        {option}
        {open && <small>{[myPick === i && "나", partnerPick === i && partnerNickname].filter(Boolean).join(" · ")}</small>}
      </button>)}
    </div>}
    {(!over || !game.answered) && <p role="status">{hint}</p>}
    <div className="game-actions">
      {over ? <>
        <button onClick={showMenu}>게임 선택</button>
        <button onClick={() => play({ action: "invite", kind: "balance" })}>한 판 더</button>
      </> : <>
        <button onClick={() => play({ action: "resign" })}>그만하기</button>
        <button disabled={!open} onClick={() => play({ action: "next" })}>{round === rounds ? "결과 보기" : "다음 문제"}</button>
      </>}
    </div>
  </section>;
}

function InkMark({ value }: { value: number }) {
  if (!value) return null;
  return <svg aria-hidden="true" viewBox="0 0 64 64" className="ink-mark">
    <path d={value === 1 ? "M12 10 Q29 32 53 53 M51 12 Q34 26 11 52"
      : "M35 10 C8 6 1 52 30 54 C60 57 62 9 33 10"} />
  </svg>;
}

function WinLine({ line }: { line: number[] }) {
  const a = Math.min(...line), b = Math.max(...line);
  const x = (i: number) => 18.5 + i % 3 * 31.5;
  const y = (i: number) => 18.5 + Math.floor(i / 3) * 31.5;
  return <svg className="win-line" aria-hidden="true" viewBox="0 0 100 100">
    <line x1={x(a)} y1={y(a)} x2={x(b)} y2={y(b)} pathLength="1" />
  </svg>;
}

function Loupe({ at, board }: { at: number; board: number[] }) {
  const row = Math.floor(at / 15), col = at % 15;
  return <span className="loupe" aria-hidden="true"
    style={{ left: (5.2 + col * 6.4) + "%", top: (5.2 + row * 6.4) + "%" }}>
    {Array.from({ length: 9 }, (_, i) => {
      const r = row + Math.floor(i/3) - 1, c = col + i%3 - 1;
      const value = r < 0 || r >= 15 || c < 0 || c >= 15 ? -1 : board[r*15+c];
      return <span key={i} className={value < 0 ? "outside" : "p" + value}>
        {value > 0 && <span className="stone"/>}
      </span>;
    })}
  </span>;
}

type Props = { chat: ReturnType<typeof useChat>; close: () => void; startMenu: boolean };

export function GamePanel({ chat, close, startMenu }: Props) {
  const { game, play, myNickname, partnerNickname } = chat;
  const [at, select] = useState<number>();
  const [hover, aim] = useState<number>();
  const [resigning, resign] = useState(false);
  const [menu, showMenu] = useState(startMenu && game.phase === "over");

  if (game.phase === "idle" || menu) return <section className="game-panel lobby">
    <div><p className="pen">{partnerNickname}님과 함께</p><h2>뭐 하고 놀까냥?</h2></div>
    <CatPair />
    <div className="game-choices">
      {choices.map(({ kind, rule }) =>
        <button key={kind} onClick={() => { showMenu(false); play({ action: "invite", kind }); }}>
          <Preview kind={kind} />
          <span><b>{names[kind]}</b>{rule}</span>
        </button>)}
    </div>
    <small role="status">{game.phase === "idle" && game.reason
      ? game.reason === "cancel" ? "초대가 취소됐어요." : "이번에는 같이 하기 어려워요."
      : "게임을 고르면 " + partnerNickname + "에게 초대를 보내요."}</small>
  </section>;

  const name = names[game.kind];
  if (game.phase === "invite") {
    const sent = game.mine === 1;
    return <section className="game-panel lobby">
      <div><p className="pen">{sent ? partnerNickname + "에게 보낸 초대" : partnerNickname + "의 초대"}</p>
        <h2>{sent ? "답을 기다리고 있어요" : name + " 한 판 할래?"}</h2></div>
      <CatPair />
      <div className="game-ticket"><Preview kind={game.kind} /><b>{name}</b>
        {rules[game.kind]}</div>
      <div className="game-actions">
        <button onClick={() => { play({ action: "cancel" }); close(); }}>{sent ? "초대 취소" : "다음에 할래"}</button>
        <button onClick={() => sent ? close() : play({ action: "accept" })}>{sent ? "채팅으로" : "같이 하기"}</button>
      </div>
    </section>;
  }

  if (game.kind === "balance") return <Balance game={game} chat={chat} showMenu={() => showMenu(true)} />;

  const tic = game.kind === "tic";
  const over = game.phase === "over";
  const mine = game.mine;
  const turn = !over && game.turn === mine;
  function track(e: PointerEvent<HTMLDivElement>) {
    if (tic || !turn || !e.isPrimary) return;
    const el = e.currentTarget;
    if (e.type === "pointerdown" && e.button === 0) el.setPointerCapture(e.pointerId);
    if (!el.hasPointerCapture(e.pointerId)) return;
    const rect = el.getBoundingClientRect();
    const cell = (offset: number) => Math.max(0, Math.min(14, Math.floor((offset / rect.width - .02) * 15 / .96)));
    const index = cell(e.clientY - rect.top) * 15 + cell(e.clientX - rect.left);
    if (e.type === "pointerup") {
      select(!tic && "board" in game && !game.board[index] ? index : undefined);
      aim(undefined);
    } else aim(index);
  }
  const target = hover ?? at;
  const size = tic ? 3 : 15;
  const mark = (tic ? marks : stones)[mine];
  const title = over ? !game.winner ? "비겼다냥!" : game.winner === mine ? "내가 이겼다냥!" : "아쉽게 졌다냥!"
    : turn ? tic ? "내 차례다냥!" : "어디에 둘까냥?" : "상대 차례다냥!";
  const hint = over ? game.reason === "resign" ? "기권으로 끝났어요." : game.winner ? (game.winner === mine ? "내가" : "상대가") + (tic ? " 먼저 세 칸을 이었어요!" : " 다섯 돌을 이었어요!") : "빈자리가 없어요."
    : !turn ? partnerNickname + "의 수를 기다려요." : target === undefined ? (tic ? "빈칸을 골라 주세요." : "드래그해서 자리를 골라 보세요.")
    : tic ? "점선 칸에 " + mark + "를 놓을까요?" : (Math.floor(target / 15)+1) + "행 " + (target%15+1) + "열 · " + (game.board[target] ? "이미 돌이 있어요" : mark + "을 둘까요?");
  return <section className="game-panel match-board">
    <div className="game-title">{over && <span className="result-face"><CatArt expression={game.winner === mine ? 3 : game.winner ? 5 : 2} /></span>}<p className="pen">{name}　/　{over ? "결과" : size + " x " + size}</p><h2 role="status">{title}</h2></div>
    <div className="players">
      {[mine, 3 - mine].map((v,i) => <div key={v} className={(over ? game.winner : game.turn) === v ? "active" : ""}>
        {tic ? <b className={"p" + v}>{marks[v]}</b> : <span className={"stone p" + v} aria-label={stones[v]} />}
        <span>{i ? partnerNickname : "나 · " + myNickname}</span>
      </div>)}
    </div>
    <div className="board-space">
    <div onPointerDown={track} onPointerMove={track} onPointerUp={track} onLostPointerCapture={() => aim(undefined)}
      className={"board " + game.kind} role="group" aria-label={name + " 게임판"}>
      {game.board.map((v,i) => {
        const selected = target === i && !v;
        const guide = !tic && target !== undefined && (i%15 === target%15 || Math.floor(i/15) === Math.floor(target/15));
        const win = game.line?.includes(i);
        const star = [48,56,112,168,176].includes(i);
        return <button key={i} disabled={!turn || (tic && !!v)} aria-disabled={!turn || !!v} aria-pressed={selected}
          aria-label={Math.floor(i / size) + 1 + "행 " + (i % size + 1) + "열 " + ((tic ? marks : stones)[v] || "빈칸")}
          className={"p" + (v || (selected ? mine : 0)) + (win ? " won" : "") + (selected ? " selected" : "") +
            (guide ? " guide" : "") + (star ? " star" : "") + (game.last === i ? " last" : "")}
          onClick={e => { if (!v && (tic || !e.detail)) select(i); }}>
          {tic ? <InkMark value={v || (selected ? mine : 0)} /> : (v || selected) ? <span className="stone" /> : null}
        </button>;
      })}
      {tic && !!game.line?.length && <WinLine line={game.line} />}
      {!tic && hover !== undefined && <Loupe at={hover} board={game.board} />}
    </div>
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
