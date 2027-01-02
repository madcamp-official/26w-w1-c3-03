import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CatArt } from "../Cats";
import rules from "../../../server/games/rules.json";
import { Countdown, turnLimit, useCountdown } from "./Countdown";
import type { GameAction, Guess, GuessGame as GuessGameState, GuessKind } from "../types";

// 서버는 0.7초 안에 다시 보낸 추측을 무시한다.
const COOLDOWN = 1000;
const colors = ["회색", "노랑", "초록"];
const keyboardRows = [
  ["qwertyui", "ㅂㅈㄷㄱㅅㅛㅕㅑ"],
  ["asdfghjkl", "ㅁㄴㅇㄹㅎㅗㅓㅏㅣ"],
  ["zxcvbnm", "ㅋㅌㅊㅍㅠㅜㅡ"],
];
const physicalKeys = new Map<string, string>();
for (const [letters, jamo] of keyboardRows) {
  [...letters].forEach((letter, i) => physicalKeys.set("Key" + letter.toUpperCase(), jamo[i]));
}
const doubledKeys = new Set(["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT"]);

// 한글 IME가 key를 Process로 보내도 물리 키 위치는 code로 알 수 있다.
function typedJamo({ code, shiftKey }: KeyboardEvent) {
  const key = physicalKeys.get(code);
  return key && shiftKey && doubledKeys.has(code) ? key + key : key;
}
// 숫자 줄과 숫자 키패드를 모두 받는다. Num Lock이 꺼진 키패드와 Shift+숫자는 key가 숫자가 아니라서 빠진다.
function typedDigit({ key, code }: KeyboardEvent) {
  return (key === "Process" ? code : key).match(/^(?:Digit|Numpad)?([1-9])$/)?.[1];
}

// 화면 자판을 키보드로도 누르게 한다. 돌려준 ref를 자판에 붙인다.
function useKeypad({ kind, active, append, erase, submit }: {
  kind: GuessKind; active: boolean; append: (key: string) => void; erase: () => void; submit: () => void;
}) {
  const keypad = useRef<HTMLDivElement>(null);
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const keys = keypad.current;
    // 채팅을 펼치면 게임판은 화면에서만 숨겨진다.
    if (!keys?.getClientRects().length || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest("textarea, input, select, [contenteditable]")) return;
    if (event.key === "Enter") {
      if (event.target !== document.body && !keys.contains(event.target as Node)) return;
      event.preventDefault();
      if (!event.repeat) submit();
    } else if (event.key === "Backspace") {
      event.preventDefault();
      erase();
    } else {
      const key = kind === "word" ? typedJamo(event) : typedDigit(event);
      if (!key) return;
      event.preventDefault();
      if (!event.repeat) append(key);
    }
  });
  useEffect(() => {
    if (!active) return;
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);
  return keypad;
}

const labels = {
  baseball: {
    keys: "123456789", submit: "던지기", count: "번 던졌어요.", entry: "입력한 숫자 ",
    hint: "1~9 중 서로 다른 숫자 3개를 골라요.", empty: "아직 기록이 없어요.",
    invalid: "", repeated: "이미 던진 숫자예요.",
  },
  word: {
    keys: keyboardRows.map(([, jamo]) => jamo).join(""), submit: "확인", count: "번 도전했어요.", entry: "입력한 자모 ",
    hint: "ㄲ은 ㄱㄱ, ㅔ는 ㅓㅣ로 나눠 입력해요.", empty: "초록은 자리까지, 노랑은 글자만 맞아요.",
    invalid: "글자로 만들 수 없는 조합이에요.", repeated: "이미 낸 답이에요.",
  },
};
const formats = { baseball: new RegExp(rules.baseball.pattern), word: new RegExp(rules.word.pattern) };

function strikeLabel([strikes, balls]: number[]) {
  if (strikes === rules.baseball.length) return "정답!";
  return [strikes && strikes + "S", balls && balls + "B"].filter(Boolean).join(" ") || "아웃";
}

// 자모마다 지금까지 알아낸 가장 좋은 결과
function knownMarks(guesses: Guess[]) {
  const known = new Map<string, number>();
  for (const { text, marks } of guesses) {
    [...text].forEach((jamo, i) => known.set(jamo, Math.max(marks[i], known.get(jamo) ?? 0)));
  }
  return known;
}

function Tiles({ text, marks }: Guess) {
  return <span className="jamo-row" role="img" aria-label={[...text].map((jamo, i) => jamo + " " + colors[marks[i]]).join(", ")}>
    {[...text].map((jamo, i) => <i key={i} data-mark={marks[i]}>{jamo}</i>)}
  </span>;
}

export function Records({ guesses, title, kind, empty }: { guesses: Guess[]; title: string; kind: GuessKind; empty: string }) {
  return <div className="guess-records">
    <b>{title}</b>
    {guesses.length ? <ol aria-label={title + " 기록"}>
      {/* 방금 한 추측이 바로 보이도록 최신 기록을 위에 둔다. */}
      {guesses.map(({ text, marks }, i) => <li key={i}>
        <small>{i + 1}</small>{kind === "word" ? <Tiles text={text} marks={marks} />
          : <><strong>{text}</strong><span data-strikes={marks[0]}>{strikeLabel(marks)}</span></>}
      </li>).reverse()}
    </ol> : <small>{empty}</small>}
  </div>;
}

// 추측을 입력하는 칸과 자판. 상대가 있는 게임, 1인용 게임, 오늘의 단어가 함께 쓴다.
// locked면 시작하기 전이라 자판도 누를 수 없다.
export function useGuess({ kind, guesses, active, locked, cooling, onSubmit }: {
  kind: GuessKind; guesses: Guess[]; active: boolean; locked?: boolean; cooling?: boolean; onSubmit: (text: string) => void;
}) {
  const [entry, setEntry] = useState("");
  const word = kind === "word";
  const { length } = rules[kind];
  const copy = labels[kind];
  const last = guesses.at(-1)?.text;

  // 받아들여진 추측만 지운다. 전송이 늦어 거부되면 입력이 남아 다시 보낼 수 있다.
  useEffect(() => {
    setEntry(current => current === last ? "" : current);
  }, [guesses.length, last]);

  const full = entry.length === length;
  const invalid = full && !formats[kind].test(entry);
  const repeated = full && guesses.some(({ text }) => text === entry);
  const ready = active && !locked && full && !invalid && !repeated && !cooling;
  function submit() {
    if (ready) onSubmit(entry);
  }
  function blocked(key: string, value = entry) {
    return value.length + key.length > length || (!word && value.includes(key));
  }
  function append(key: string) {
    setEntry(current => blocked(key, current) ? current : current + key);
  }
  function erase() {
    setEntry(current => current.slice(0, -1));
  }
  const keypad = useKeypad({ kind, active: active && !locked, append, erase, submit });
  const known = word ? knownMarks(guesses) : undefined;

  return {
    full, ready, submit, copy,
    warning: invalid ? copy.invalid : repeated ? copy.repeated : undefined,
    pad: <>
      <div className="guess-entry" role="img" aria-label={copy.entry + (entry || "없음")}>
        {Array.from({ length }, (_, i) => <span key={i} className={entry[i] ? "filled" : ""}>{entry[i]}</span>)}
      </div>
      <div ref={keypad} className="guess-keys" role="group" aria-label={word ? "자모 자판" : "숫자 자판"}>
        {[...copy.keys].map(key => {
          const mark = known?.get(key);
          return <button key={key} disabled={locked || blocked(key)} data-picked={(!word && entry.includes(key)) || undefined} data-mark={mark}
            aria-label={mark === undefined ? undefined : key + " " + colors[mark]}
            onClick={() => append(key)}>{key}</button>;
        })}
        <button aria-label="지우기" disabled={locked || !entry} onClick={erase}>⌫</button>
      </div>
    </>,
  };
}

// 숫자야구를 처음 하는 사람을 위한 설명
export function BaseballRules() {
  return <div className="baseball-rules">
    <div><b>S (스트라이크)</b> 숫자와 자리가 모두 맞아요.</div>
    <div><b>B (볼)</b> 숫자는 맞고 자리가 달라요.</div>
    <div><b>아웃</b> 맞힌 숫자가 하나도 없어요.</div>
  </div>;
}

export function Answer({ text }: { text: string }) {
  return <div className="guess-entry" role="img" aria-label={"정답 " + text}>
    {[...text].map((letter, i) => <span key={i} className="filled">{letter}</span>)}
  </div>;
}

export function GuessGame({ name, game, play, partnerNickname, archived, menu }: {
  name: string; game: GuessGameState & { mine: 1 | 2 }; play: (action: GameAction) => void;
  partnerNickname: string; archived?: boolean; menu: () => void;
}) {
  const [cooling, setCooling] = useState(false);
  const [resigning, resign] = useState(false);
  const { kind, guesses, partnerCount } = game;
  useEffect(() => {
    if (!cooling) return;
    const timer = window.setTimeout(() => setCooling(false), COOLDOWN);
    return () => window.clearTimeout(timer);
  }, [cooling]);

  const countdown = useCountdown(game.phase === "play" ? game : undefined);
  const guess = useGuess({ kind, guesses, cooling, locked: countdown > 0, active: game.phase === "play" && !resigning, onSubmit(text) {
    setCooling(true);
    play({ action: "guess", text });
  } });

  if (game.phase === "over") {
    const won = game.winner === game.mine;
    return <section className={"game-panel guess-game " + kind}>
      <div className="game-title">
        <span className="result-face"><CatArt expression={won ? 3 : game.winner ? 5 : 2} /></span>
        <p className="pen">{name}　/　결과</p>
        <h2 role="status">{!game.winner ? "비겼다냥!" : won ? "내가 이겼다냥!" : "아쉽게 졌다냥!"}</h2>
      </div>
      <p>{game.reason === "timeout" ? "시간 안에 아무도 못 맞혔어요."
        : game.reason === "resign" ? (won ? "상대가 기권했어요." : "기권으로 끝났어요.")
        : (won ? "내가" : "상대가") + " 먼저 맞혔어요!"}</p>
      <Answer text={game.answer ?? ""} />
      <div className="guess-both">
        <Records kind={kind} guesses={guesses} title="나" empty="아직 기록이 없어요." />
        <Records kind={kind} guesses={game.partnerGuesses ?? []} title={partnerNickname} empty="아직 기록이 없어요." />
      </div>
      {!archived && <div className="game-actions">
        <button onClick={menu}>게임 선택</button>
        <button onClick={() => play({ action: "invite", kind })}>한 판 더</button>
      </div>}
    </section>;
  }

  const hint = resigning ? "기권하면 이번 판은 패배로 끝나요."
    : guess.warning ?? (partnerCount ? partnerNickname + "님은 " + partnerCount + guess.copy.count
    : guess.copy.hint);

  return <section className={"game-panel guess-game " + kind}>
    <div className="game-title"><p className="pen">{name}</p><h2 role="status">{countdown ? "곧 시작해요!" : "먼저 맞혀라냥!"}</h2></div>
    <Countdown seconds={countdown}>제한 시간 <b>{turnLimit(game) / 60}분</b></Countdown>
    <p role="status">{hint}</p>
    {kind === "baseball" && <BaseballRules />}
    <Records kind={kind} guesses={guesses} title="내 기록" empty={guess.copy.empty} />
    {guess.pad}
    <button className="guess-resume" onPointerDown={event => event.preventDefault()}
      onClick={event => event.currentTarget.closest("main")?.querySelector("textarea")?.blur()}>게임 계속하기</button>
    <div className="game-actions">
      {resigning ? <>
        <button onClick={() => resign(false)}>계속하기</button>
        <button onClick={() => play({ action: "resign" })}>기권하기</button>
      </> : <>
        <button onClick={() => resign(true)}>기권</button>
        <button disabled={!guess.ready} onClick={guess.submit}>{guess.full || !cooling ? guess.copy.submit : "잠시만요"}</button>
      </>}
    </div>
  </section>;
}
