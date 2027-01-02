import { Countdown, TurnPicker, turnLimit, useCountdown } from "./Countdown";
import { useSecondsLeft } from "./useSecondsLeft";
import catalog from "../../../server/catalog.json";
import { SoloDesktop } from "./SoloPC";
import { memo, useContext, useEffect, useState, useRef } from "react";
import { CatPair, CatArt } from "../Cats";
import { newGames, type BalanceGame, type Game, type GameKind } from "../types";
import type { useChat } from "../useChat";
import { SharedWheel } from "./SharedWheel";
import { GuessGame } from "./GuessGame";
import { ProfileGame } from "./ProfileGame";
import { DartsGame } from "./DartsGame";
import { Die } from "./YachtDice";
import { YachtGame } from "./YachtGame";
import { GameSticker } from "./GameSticker";
import "./game.css";
import "./newGames.css";
import "./gamePicker.css";

export const names = { tic: "틱택토", gomoku: "오목", balance: "텔레파시 게임", wheel: "룰렛", baseball: "숫자야구", word: "단어 맞추기", profile: "상대 맞추기", darts: "다트", yacht: "요트 다이스" };
const choices: GameKind[] = ["tic", "gomoku", "balance", "wheel", ...newGames];
const pickerHints: Record<GameKind, string> = {
  tic: `한 수에 ${catalog.turnSeconds.tic}초 · 세 칸 잇기`,
  gomoku: `한 수에 ${catalog.gomokuSeconds.join("·")}초 · 다섯 돌 잇기`,
  balance: `${catalog.turnSeconds.balance}초 안에 취향 고르기`,
  wheel: "3개씩 골라 같이 돌리기", baseball: "숫자 3개 먼저 맞히기",
  word: "자음과 모음으로 단어 찾기", profile: "대화로 상대 알아내기",
  darts: "위로 쓸어 3발씩 던지기", yacht: "주사위로 족보 채우기",
};
const isNew = (kind: GameKind) => (newGames as readonly GameKind[]).includes(kind);
export const taglines = {
  tic: `한 수에 ${catalog.turnSeconds.tic}초 · 시간 초과 시 패배`,
  gomoku: `한 수에 ${catalog.gomokuSeconds.join("·")}초 · 시간 초과 시 패배`,
  wheel: "음식과 놀거리 중 3개씩 골라요",
  baseball: "숫자 3개를 먼저 맞히면 승리",
  word: "자음·모음으로 단어 찾기",
  profile: "대화로 상대를 알아내요",
  darts: "위로 쓸어 3발씩 던지기",
  yacht: "주사위로 족보 채우기",
  balance: `한 문제에 ${catalog.turnSeconds.balance}초 · 내 취향 고르기`,
};
const marks = ["", "X", "O"];
const stones = ["", "흑돌", "백돌"];

export function gameLabel(game: Game) {
  if (game.phase === "idle") return "게임";
  const name = names[game.kind];
  if (game.phase === "invite") return name + (game.mine === 1 ? " · 응답 대기" : " 초대 도착");
  if (game.phase === "over") return name + " · 결과";
  if (game.kind === "wheel") return name + (game.index !== undefined ? " · 회전 중" : game.items.length ? " · 준비 완료" : game.mineReady ? " · 상대 대기" : " · 후보 선택");
  if (game.kind === "profile") return name + (game.stage === "setup" ? (game.ready ? " · 상대 대기" : " · 정답 입력")
    : game.turn === game.mine ? " · 내 차례" : " · 상대 차례");
  if ("guesses" in game) return name + " · " + (game.guesses.length ? game.guesses.length + "번 도전" : "진행 중");
  if (game.kind === "balance") return name + (game.myPick === null ? " · 골라 주세요"
    : game.partnerPicked ? " · 결과 공개" : " · 상대 기다리는 중");
  return name + (game.turn === game.mine ? " · 내 차례" : " · 상대 차례");
}

export function Preview({ kind }: { kind: GameKind }) {
  if (kind === "wheel") return <span className="game-preview food-preview" aria-hidden="true"><img alt="" src="/lunch/bowl.svg" /></span>;
  if (kind === "balance") return <span aria-hidden="true" className="game-preview balance">VS</span>;
  if (kind === "baseball") return <span aria-hidden="true" className="game-preview baseball">1S2B</span>;
  if (kind === "word") return <span aria-hidden="true" className="game-preview word"><i>ㄱ</i><i>ㅏ</i><i>ㄴ</i><i>ㅏ</i></span>;
  if (kind === "profile") return <span aria-hidden="true" className="game-preview profile">?</span>;
  if (kind === "darts") return <span aria-hidden="true" className="game-preview darts" />;
  if (kind === "yacht") return <span aria-hidden="true" className="game-preview yacht"><Die value={5} /></span>;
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
    <h2>{game.answered === game.rounds ? phrases[game.matches] : game.answered ? "여기까지 함께 골랐어요" : "함께 고른 문제가 없어요"}</h2>
    <div>텔레파시 일치율 <strong>{score(game)}</strong> · {game.answered}문제 중 {game.matches}개 일치</div>
    <progress value={game.matches} max={game.answered || 1} aria-label="일치한 답변" />
    <ol>{game.review?.map(({ options, myPick, partnerPick }, i) =>
      <li key={i}>{myPick === null || partnerPick === null ? <b aria-label="시간 초과">–</b> : <b aria-label={myPick === partnerPick ? "일치" : "다름"}>{myPick === partnerPick ? "✓" : "✕"}</b>}
        <div>{i+1}. {options.join(" vs ")}<br/>
          <small>{myPick === null || partnerPick === null ? (myPick === null ? "내 미응답" : "상대 미응답") + " · 일치율에서 제외" :
            "나 · " + options[myPick] + "　상대 · " + options[partnerPick]}</small></div>
      </li>)}</ol>
  </div>;
}

export function InviteTime({ game }: { game: Extract<Game, { phase: "invite" }> }) {
  const seconds = useSecondsLeft(game.resumeAt);
  return <small className="invite-time" data-resumed={!game.invitePaused || undefined}>{game.invitePaused && seconds
    ? "대화 시간 " + seconds + "초 후 재개" : game.invitePaused ? "대화 시간 멈춤" : "대화 시간 다시 차감 중"}</small>;
}

export function RoundSummary({ game }: { game: BalanceGame }) {
  const seconds = useSecondsLeft(game.advanceAt);
  const { myPick, partnerPick, options } = game;
  if (game.timedOut) return <span className="round-summary">시간 초과 · {seconds}초 후 {game.round === game.rounds ? "결과" : "다음 문제"}</span>;
  if (myPick === null || partnerPick === null) return null;
  return <span className="round-summary">
    <b>{myPick === partnerPick ? "일치!" : "달라요"} · {seconds}초 후 {game.round === game.rounds ? "결과" : "다음 문제"}</b>
    <span>나 · {options[myPick]} / 상대 · {options[partnerPick]}</span>
  </span>;
}

function RoundCountdown({ game }: { game: BalanceGame }) {
  const seconds = useSecondsLeft(game.advanceAt);
  const target = game.round === game.rounds ? "최종 결과" : "다음 문제";
  return <span className="round-countdown" role="timer">
    {seconds ? seconds + "초 후 " + target : target + "로 이동 중"}
  </span>;
}

function Balance({ game, chat, showMenu, archived }: {
  game: BalanceGame; chat: Props["chat"]; showMenu: () => void; archived?: boolean;
}) {
  const { options, round, rounds, myPick, partnerPick } = game;
  const { play, partnerNickname } = chat;
  const over = game.phase === "over";
  const open = game.timedOut || (myPick !== null && partnerPick !== null);
  const seconds = useSecondsLeft(game.turnEndsAt);
  const timeout = myPick !== null ? "상대가 시간 안에 고르지 못했어요."
    : game.partnerPicked ? "내가 시간 안에 고르지 못했어요." : "둘 다 시간 안에 고르지 못했어요.";
  const title = game.timedOut ? "시간 초과" : open ? myPick === partnerPick ? "통했다냥!" : "안 통했다냥!"
    : myPick === null ? "하나만 고른다면?" : "두근두근하다냥!";
  const hint = myPick !== null ? partnerNickname + "의 선택을 기다려요."
    : "둘 중 뭐가 더 내 취향인가요?";
  return <section className="game-panel match-board">
    {over ? <BalanceResult game={game} /> : <div className="game-title"><p className="pen">{names.balance}　/　{round + " / " + rounds}</p><h2 role="status">{title}</h2></div>}
    {!over && <div className="choice-track" aria-hidden="true">
      <div style={{ transform: "scaleX(" + (open ? 0 : seconds / catalog.turnSeconds.balance) + ")" }} />
    </div>}
    {!over && <div className="balance-options" role="group" aria-label="선택지">
      {options.map((option, i) => <button key={option} disabled={open || myPick !== null || (game.turnEndsAt !== undefined && !seconds)} aria-pressed={myPick === i}
        onClick={() => play({ action: "pick", at: i })}>
        {option}
        {game.timedOut ? null : open && <small>{[myPick === i && "나", partnerPick === i && partnerNickname].filter(Boolean).join(" · ")}</small>}
      </button>)}
    </div>}
    {!over && (game.timedOut || !open) && <p role="status">{game.timedOut ? timeout : hint}</p>}
    {!archived && <div className="game-actions">
      {over ? <>
        <button onClick={showMenu}>게임 선택</button>
        <button onClick={() => play({ action: "invite", kind: "balance" })}>한 판 더</button>
      </> : <>
        <button onClick={() => play({ action: "resign" })}>그만하기</button>
        {open && <RoundCountdown game={game} />}
      </>}
    </div>}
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

type Props = { chat: Pick<ReturnType<typeof useChat>, "game" | "play" | "myNickname" | "partnerNickname" | "games">; close: () => void; startMenu: boolean; archived?: boolean; hidden?: boolean; notice?: string };

export const GamePanel = memo(function GamePanel({ chat, close, startMenu, archived, hidden, notice }: Props) {
  const desktopSolo = useContext(SoloDesktop);
  const { game, play, myNickname, partnerNickname } = chat;
  const countdown = useCountdown(game.phase === "play" && "board" in game ? game : undefined);
  const [at, select] = useState<number>();
  const lastTap = useRef(0);
  const [resigning, resign] = useState(false);
  useEffect(() => {
    if (hidden) {
      resign(false);
      lastTap.current = -Infinity;
    }
  }, [hidden]);
  const [menu, showMenu] = useState(startMenu && game.phase === "over");
  const [timing, setTiming] = useState(false);
  function invite(kind: GameKind, turnSeconds?: number) {
    setTiming(false);
    showMenu(false);
    play({ action: "invite", kind, turnSeconds });
  }

  if (timing && (game.phase === "idle" || menu)) return <TurnPicker pick={seconds => invite("gomoku", seconds)}>
    <small role="status">{notice ?? `시간을 고르면 ${partnerNickname}님에게 초대를 보내요.`}</small>
    <button className="turn-back" onClick={() => setTiming(false)}>다른 게임 고르기</button>
  </TurnPicker>;

  if (game.phase === "idle" || menu) return <section className="game-panel lobby game-picker">
    <div className="picker-title"><p className="pen">{partnerNickname}님과 함께</p><h2>뭐 하고 놀까냥?</h2></div>
    <button type="button" className="picker-close" onClick={close}>게임 접기</button>
    <CatPair />
    <div className="game-choices">
      {choices.filter(kind => !isNew(kind) || (chat.games as GameKind[] | undefined)?.includes(kind)).map(kind =>
        <button key={kind} data-game={kind} onClick={() => kind === "gomoku" ? setTiming(true) : invite(kind)}>
          <GameSticker kind={kind} />
          <span><b>{names[kind]}</b><span className="picker-original">{taglines[kind]}</span>
            <span className="picker-hint">{pickerHints[kind]}</span></span>
        </button>)}
    </div>
    <small role="status">{notice ?? <>게임을 고르면 {partnerNickname}<span className="picker-hint">님</span>에게 초대를 보내요.</>}</small>
  </section>;

  const name = names[game.kind];
  if (game.phase === "invite") {
    const sent = game.mine === 1;
    return <section className="game-panel lobby">
      <div><p className="pen">{sent ? partnerNickname + "에게 보낸 초대" : partnerNickname + "의 초대"}</p>
        <h2>{sent ? "답을 기다리고 있어요" : name + " 한 판 할래?"}</h2></div>
      <CatPair />
      <div className="game-ticket" data-game={game.kind}><GameSticker kind={game.kind} /><Preview kind={game.kind} /><b>{name}</b>
        {game.turnSeconds && <span>한 수에 {game.turnSeconds}초</span>}
        <InviteTime game={game} /></div>
      <div className="game-actions">
        <button onClick={() => { play({ action: "cancel" }); close(); }}>{sent ? "초대 취소" : "다음에 할래"}</button>
        <button onClick={() => sent ? close() : play({ action: "accept" })}>{sent ? "채팅으로" : "같이 하기"}</button>
      </div>
    </section>;
  }

  if (game.kind === "wheel") return <SharedWheel game={game} play={play} archived={archived} menu={() => showMenu(true)} />;
  if (game.kind === "profile") return <ProfileGame name={name} game={game} play={play} partnerNickname={partnerNickname} archived={archived} menu={() => showMenu(true)} />;
  if (game.kind === "darts") return <DartsGame name={name} game={game} play={play} partnerNickname={partnerNickname} archived={archived} hidden={hidden} menu={() => showMenu(true)} />;
  if (game.kind === "yacht") return <YachtGame name={name} game={game} play={play} partnerNickname={partnerNickname} archived={archived} hidden={hidden} menu={() => showMenu(true)} />;
  if ("guesses" in game) return <GuessGame name={name} game={game} play={play} partnerNickname={partnerNickname} archived={archived} menu={() => showMenu(true)} />;
  if (game.kind === "balance") return <Balance archived={archived} game={game} chat={chat} showMenu={() => showMenu(true)} />;

  const tic = game.kind === "tic";
  const over = game.phase === "over";
  const mine = game.mine;
  const turn = !countdown && !over && game.turn === mine;
  function confirmMove() {
    if (!turn || resigning || at === undefined) return;
    select(undefined);
    play({ action: "move", at });
  }
  const opening = !tic && !over && game.last === undefined;
  const hasForbidden = !over && !!game.forbidden && Object.keys(game.forbidden).length > 0;
  const size = tic ? 3 : 15;
  const mark = (tic ? marks : stones)[mine];
  const title = countdown ? "곧 시작해요!" : over ? !game.winner ? "비겼다냥!" : game.winner === mine ? "내가 이겼다냥!" : "아쉽게 졌다냥!"
    : turn ? tic ? "내 차례다냥!" : "어디에 둘까냥?" : "상대 차례다냥!";
  const hint = countdown ? tic ? "X부터 빈칸을 두 번 눌러요." : "흑돌이 중앙에서 먼저 시작해요." : over && game.reason === "timeout"
    ? (game.winner === mine ? "상대의 시간이 다 됐어요." : "제한 시간이 다 됐어요.")
    : over ? game.reason === "resign" ? "기권으로 끝났어요." : game.winner ? (game.winner === mine ? "내가" : "상대가") + (tic ? " 먼저 세 칸을 이었어요!" : " 다섯 돌을 이었어요!") : "빈자리가 없어요."
    : opening && turn && at === undefined ? "첫 흑돌은 중앙에 놓아요."
    : hasForbidden && at === undefined ? "빨간 X는 흑의 금수예요."
    : !turn ? partnerNickname + "의 수를 기다려요." : !tic ? (at === undefined ? "같은 자리를 두 번 눌러요." : "두 번 톡 눌러요.")
    : desktopSolo && at !== undefined ? "선택한 칸을 두 번 누르거나 아래 버튼을 눌러요."
    : at === undefined ? "같은 빈칸을 두 번 눌러요." : "점선 칸을 두 번 톡 눌러요.";
  const compact = !over && !resigning;
  function choose(i: number, keyboard: boolean) {
    const now = performance.now();
    if (at === i && (keyboard || now - lastTap.current <= 450)) confirmMove();
    else {
      select(i);
      lastTap.current = now;
    }
  }
  return <section className="game-panel match-board">
    <div className="game-title">{over && <span className="result-face"><CatArt expression={game.winner === mine ? 3 : game.winner ? 5 : 2} /></span>}<p className="pen">{name}　/　{over ? "결과" : size + " x " + size}</p><h2 role="status">{title}</h2></div>
    <div className="players">
      {[mine, 3 - mine].map((v,i) => <div key={v} className={(over ? game.winner : game.turn) === v ? "active" : ""}>
        {tic ? <b className={"p" + v}>{marks[v]}</b> : <span className={"stone p" + v} aria-label={stones[v]} />}
        <span>{i ? partnerNickname : "나 · " + myNickname}</span>
      </div>)}
    </div>
    <div className="board-space">
    <div className={"board " + game.kind} role="group" aria-label={name + " 게임판"}>
      <Countdown seconds={countdown}>한 수에 <b>{turnLimit(game)}초</b></Countdown>
      {game.board.map((v,i) => {
        const selected = at === i && !v;
        const win = game.line?.includes(i);
        const reason = game.forbidden?.[i];
        const star = !reason && [48,56,112,168,176].includes(i);
        return <button key={i} disabled={!turn || !!reason || (opening && i !== 112) || !!v || resigning} aria-pressed={selected}
          aria-label={Math.floor(i / size) + 1 + "행 " + (i % size + 1) + "열 " + (reason ? reason + " 금수" : (tic ? marks : stones)[v] || "빈칸")}
          className={"p" + (v || (selected ? mine : 0)) + (win ? " won" : "") + (selected ? " selected" : "") +
            (opening && i === 112 ? " opening" : star ? " star" : "") + (game.last === i ? " last" : "")}
          onClick={event => choose(i, event.detail === 0)}>
          {reason ? <svg className="forbidden-mark" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5 5L15 15M15 5L5 15" />
          </svg> : tic ? <InkMark value={v || (selected ? mine : 0)} /> : (v || selected) ? <span className="stone" /> : null}
        </button>;
      })}
      {tic && !!game.line?.length && <WinLine line={game.line} />}
    </div>
    {!tic && !over && !countdown && <button className="board-resume" onPointerDown={event => event.preventDefault()}
      onClick={event => {
        event.currentTarget.closest("main")?.querySelector("textarea")?.blur();
        lastTap.current = -Infinity;
      }}>게임판 크게 보기</button>}
    </div>
    {compact ? <div className="move-controls">
      <span role="status">{hint}</span>
      {(desktopSolo || at !== undefined) && <button disabled={at === undefined} className="confirm-move" onClick={confirmMove}>{tic ? mark + " 놓기" : "여기에 두기"}</button>}
      <button onClick={() => { select(undefined); resign(true); }}>기권</button>
    </div> : <>
    <p role="status">{resigning ? "기권하면 이번 판은 패배로 끝나요." : hint}</p>
    {!archived && <div className="game-actions">
      {over ? <>
        <button onClick={() => showMenu(true)}>게임 선택</button>
        <button onClick={() => play({ action: "invite", kind: game.kind, turnSeconds: game.turnSeconds })}>한 판 더</button>
      </> : <>
        <button onClick={() => resign(false)}>계속하기</button>
        <button onClick={() => play({ action: "resign" })}>기권하기</button>
      </>}
    </div>}
    </>}
  </section>;
});
