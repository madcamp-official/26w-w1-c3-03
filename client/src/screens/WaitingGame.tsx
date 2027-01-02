import { memo, useEffect, useRef, useState, type PointerEvent } from "react";
import rules from "../../../server/games/rules.json";
import { CatArt } from "../Cats";
import type { Guess } from "../types";
import { Records, useKeypad } from "./GuessGame";
import { clampCat, drawDigits, field, judgeDigits, startFish, stepFish, type Falling } from "./waitingGames";
import "./waitingGame.css";

export const soloGames = { fish: "생선 받기", baseball: "숫자야구" };
export type SoloGame = keyof typeof soloGames;

// 매칭되면 App이 대기 화면을 통째로 바꾸므로 게임은 그 자리에서 끝난다.
export function WaitingGame({ kind, clock, onClose }: { kind: SoloGame; clock: string; onClose: () => void }) {
  return <main className="waiting-game">
    <header>
      <p>상대를 찾고 있어요<span className="inline-dots" aria-hidden="true"><i /><i /><i /></span><b>{clock}</b></p>
      <button onClick={onClose}>그만하기</button>
    </header>
    {kind === "fish" ? <FishGame /> : <SoloBaseball />}
  </main>;
}

export function ItemArt({ kind }: { kind: Falling["kind"] }) {
  if (kind === "cucumber") return <g className="cucumber">
    <rect x="13" y="1" width="14" height="38" rx="7" transform="rotate(24 20 20)" />
    <path d="M19 9l-2 5M24 16l-2 5M17 22l-2 5M21 28l-2 5" />
  </g>;
  return <g className={kind}>
    <path d="M2 20 Q13 4 28 17 L37 11 36 29 28 23 Q13 36 2 20Z" />
    <path d="M10 19h1 M17 14Q22 20 17 26" />
  </g>;
}

const moods = { happy: 3, scared: 6 };
// 매 프레임 다시 그리지 않도록 표정이 바뀔 때만 갱신한다.
const PlayerCat = memo(function PlayerCat({ expression }: { expression?: number }) {
  return <span className="cat-crop"><CatArt expression={expression} /></span>;
});

function FishGame() {
  const [game, setGame] = useState(startFish);
  const [started, start] = useState(false);
  const current = useRef(game);
  const control = useRef({ target: game.cat, direction: 0 });
  const over = !game.lives;
  const playing = started && !over;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      // 다른 앱에 다녀온 시간은 흐르지 않은 것으로 본다.
      const seconds = Math.min(.05, Math.max(0, now - last) / 1000);
      last = now;
      const { direction } = control.current;
      if (direction) control.current.target = clampCat(control.current.target + direction * 110 * seconds);
      current.current = stepFish(current.current, seconds, control.current.target);
      setGame(current.current);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    const held = new Set<string>();
    function steer() {
      control.current.direction = Number(held.has("ArrowRight")) - Number(held.has("ArrowLeft"));
    }
    function down(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      held.add(event.key);
      steer();
      start(true);
    }
    function up(event: KeyboardEvent) {
      held.delete(event.key);
      steer();
    }
    function release() {
      held.clear();
      steer();
    }
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, []);

  function follow(event: PointerEvent<HTMLElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    control.current.target = clampCat((event.clientX - left) / width * field.width);
  }
  function restart() {
    current.current = startFish();
    control.current.target = current.current.cat;
    setGame(current.current);
    start(true);
  }

  return <section className="fish-game">
    <div className="fish-score">
      <strong>{game.score}점</strong>
      <span role="img" aria-label={"남은 기회 " + game.lives + "번"}>
        {[1, 2, 3].map(n => <i key={n} className={n <= game.lives ? undefined : "lost"}>♥</i>)}</span>
    </div>
    <div className="fish-area">
      <div className="fish-field" data-mood={game.mood}
        onPointerDown={event => {
          if (over) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          follow(event);
          start(true);
        }}
        onPointerMove={event => { if (playing) follow(event); }}>
        <svg viewBox={`0 0 ${field.width} ${field.height}`} aria-hidden="true">
          {game.items.map(({ id, kind, x, y }) =>
            <g key={id} transform={`translate(${x - field.item / 2} ${y - field.item / 2}) scale(${field.item / 40})`}>
              <ItemArt kind={kind} /></g>)}
        </svg>
        <div className="fish-cat" style={{ width: field.cat + "%", left: game.cat - field.cat / 2 + "%" }}>
          <PlayerCat expression={over ? 5 : game.mood && moods[game.mood]} />
        </div>
        {!started && <div className="fish-note">
          <h2>생선을 받아라냥!</h2>
          <p>손가락으로 고양이를 좌우로 움직여요.</p>
          <ul>
            {([["fish", "1점"], ["gold", "5점"], ["cucumber", "피하기"]] as const).map(([kind, label]) => <li key={kind}>
              <svg viewBox="0 0 40 40" aria-hidden="true"><ItemArt kind={kind} /></svg>{label}</li>)}
          </ul>
          <b>눌러서 시작</b>
        </div>}
        {over && <div className="fish-note">
          <h2 role="status">{game.score}점이다냥!</h2>
          <p>오이에 세 번 놀랐어요.</p>
          <button onClick={restart}>한 판 더</button>
        </div>}
      </div>
    </div>
  </section>;
}

const { length } = rules.baseball;

function SoloBaseball() {
  const [answer, setAnswer] = useState(() => drawDigits(length));
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [entry, setEntry] = useState("");
  const solved = guesses.at(-1)?.text === answer;
  const repeated = guesses.some(({ text }) => text === entry);

  function restart() {
    setAnswer(drawDigits(length));
    setGuesses([]);
    setEntry("");
  }
  const ready = entry.length === length && !repeated;
  function submit() {
    if (!ready) return;
    setGuesses([...guesses, { text: entry, marks: judgeDigits(entry, answer) }]);
    setEntry("");
  }
  function blocked(key: string, value = entry) {
    return value.length === length || value.includes(key);
  }
  function append(key: string) {
    setEntry(current => blocked(key, current) ? current : current + key);
  }
  function erase() {
    setEntry(current => current.slice(0, -1));
  }
  const keypad = useKeypad({ kind: "baseball", active: !solved, append, erase, submit });

  return <section className="game-panel guess-game baseball">
    <div className="game-title"><h2 role="status">{solved ? guesses.length + "번 만에 맞혔다냥!" : "숫자 3개를 맞혀라냥!"}</h2></div>
    {!solved && <>
      <p role="status">{repeated ? "이미 던진 숫자예요." : "1~9 중 서로 다른 숫자 3개를 골라요."}</p>
      <div className="baseball-rules">
        <div><b>S (스트라이크)</b> 숫자와 자리가 모두 맞아요.</div>
        <div><b>B (볼)</b> 숫자는 맞고 자리가 달라요.</div>
        <div><b>아웃</b> 맞힌 숫자가 하나도 없어요.</div>
      </div>
    </>}
    <Records kind="baseball" guesses={guesses} title="내 기록" empty="아직 기록이 없어요." />
    {solved ? <div className="game-actions"><button onClick={restart}>한 판 더</button></div> : <>
      <div className="guess-entry" role="img" aria-label={"입력한 숫자 " + (entry || "없음")}>
        {Array.from({ length }, (_, i) => <span key={i} className={entry[i] ? "filled" : ""}>{entry[i]}</span>)}
      </div>
      <div ref={keypad} className="guess-keys" role="group" aria-label="숫자 자판">
        {[..."123456789"].map(key => <button key={key} disabled={blocked(key)}
          onClick={() => append(key)}>{key}</button>)}
        <button aria-label="지우기" disabled={!entry} onClick={erase}>⌫</button>
      </div>
      <div className="game-actions">
        <button disabled={!ready} onClick={submit}>던지기</button>
      </div>
    </>}
  </section>;
}
