import { useEffect, useState } from "react";
import { CatArt } from "../Cats";
import type { GameAction, Guess, GuessGame as GuessGameState } from "../types";

const DIGITS = 3;
// 서버는 0.7초 안에 다시 보낸 추측을 무시한다.
const COOLDOWN = 1000;

function markLabel([strikes, balls]: number[]) {
  if (strikes === DIGITS) return "정답!";
  return [strikes && strikes + "S", balls && balls + "B"].filter(Boolean).join(" ") || "아웃";
}

function Records({ guesses, title }: { guesses: Guess[]; title: string }) {
  return <div className="guess-records">
    <b>{title}</b>
    {guesses.length ? <ol aria-label={title + " 기록"}>
      {/* 방금 한 추측이 바로 보이도록 최신 기록을 위에 둔다. */}
      {guesses.map(({ text, marks }, i) => <li key={i}>
        <small>{i + 1}</small><strong>{text}</strong><span data-strikes={marks[0]}>{markLabel(marks)}</span>
      </li>).reverse()}
    </ol> : <small>아직 기록이 없어요.</small>}
  </div>;
}

export function GuessGame({ game, play, partnerNickname, archived, menu }: {
  game: GuessGameState & { mine: 1 | 2 }; play: (action: GameAction) => void;
  partnerNickname: string; archived?: boolean; menu: () => void;
}) {
  const [entry, setEntry] = useState("");
  const [cooling, setCooling] = useState(false);
  const [resigning, resign] = useState(false);
  const { guesses, partnerCount } = game;
  const last = guesses.at(-1)?.text;

  // 서버가 받은 추측만 지운다. 전송이 늦어 거부되면 입력이 남아 다시 보낼 수 있다.
  useEffect(() => {
    setEntry(current => current === last ? "" : current);
  }, [guesses.length, last]);
  useEffect(() => {
    if (!cooling) return;
    const timer = window.setTimeout(() => setCooling(false), COOLDOWN);
    return () => window.clearTimeout(timer);
  }, [cooling]);

  if (game.phase === "over") {
    const won = game.winner === game.mine;
    return <section className="game-panel guess-game">
      <div className="game-title">
        <span className="result-face"><CatArt expression={won ? 3 : game.winner ? 5 : 2} /></span>
        <p className="pen">숫자야구　/　결과</p>
        <h2 role="status">{!game.winner ? "비겼다냥!" : won ? "내가 이겼다냥!" : "아쉽게 졌다냥!"}</h2>
      </div>
      <p>{game.reason === "timeout" ? "시간 안에 아무도 못 맞혔어요."
        : game.reason === "resign" ? (won ? "상대가 기권했어요." : "기권으로 끝났어요.")
        : (won ? "내가" : "상대가") + " 먼저 맞혔어요!"}</p>
      <div className="guess-entry" role="img" aria-label={"정답 " + game.answer}>
        {[...game.answer ?? ""].map((digit, i) => <span key={i} className="filled">{digit}</span>)}
      </div>
      <div className="guess-both">
        <Records guesses={guesses} title="나" />
        <Records guesses={game.partnerGuesses ?? []} title={partnerNickname} />
      </div>
      {!archived && <div className="game-actions">
        <button onClick={menu}>게임 선택</button>
        <button onClick={() => play({ action: "invite", kind: game.kind })}>한 판 더</button>
      </div>}
    </section>;
  }

  const full = entry.length === DIGITS;
  const repeated = full && guesses.some(({ text }) => text === entry);
  const hint = resigning ? "기권하면 이번 판은 패배로 끝나요."
    : repeated ? "이미 던진 숫자예요."
    : partnerCount ? partnerNickname + "님은 " + partnerCount + "번 던졌어요."
    : "자리까지 맞으면 S, 숫자만 맞으면 B예요.";
  function submit() {
    if (!full || repeated || cooling) return;
    setCooling(true);
    play({ action: "guess", text: entry });
  }

  return <section className="game-panel guess-game">
    <div className="game-title"><p className="pen">숫자야구</p><h2>먼저 맞혀라냥!</h2></div>
    <p role="status">{hint}</p>
    <Records guesses={guesses} title="내 기록" />
    <div className="guess-entry" role="img" aria-label={"입력한 숫자 " + (entry || "없음")}>
      {Array.from({ length: DIGITS }, (_, i) => <span key={i} className={entry[i] ? "filled" : ""}>{entry[i]}</span>)}
    </div>
    <div className="guess-keys" role="group" aria-label="숫자 자판">
      {[..."123456789"].map(digit => <button key={digit} disabled={full || entry.includes(digit)}
        onClick={() => setEntry(current => current.length < DIGITS && !current.includes(digit) ? current + digit : current)}>{digit}</button>)}
      <button aria-label="지우기" disabled={!entry} onClick={() => setEntry(current => current.slice(0, -1))}>⌫</button>
    </div>
    <button className="guess-resume" onPointerDown={event => event.preventDefault()}
      onClick={event => event.currentTarget.closest("main")?.querySelector("textarea")?.blur()}>게임 계속하기</button>
    <div className="game-actions">
      {resigning ? <>
        <button onClick={() => resign(false)}>계속하기</button>
        <button onClick={() => play({ action: "resign" })}>기권하기</button>
      </> : <>
        <button onClick={() => resign(true)}>기권</button>
        <button disabled={!full || repeated || cooling} onClick={submit}>{full || !cooling ? "던지기" : "잠시만요"}</button>
      </>}
    </div>
  </section>;
}
