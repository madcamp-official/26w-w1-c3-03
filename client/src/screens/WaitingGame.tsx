import { memo, useEffect, useRef, useState } from "react";
import { CatArt } from "../Cats";
import { SoloGuess } from "./SoloGuess";
import { clampCat, field, startFish, stepFish, type Falling } from "./waitingGames";
import { GameSticker } from "./GameSticker";
import "./waitingGame.css";
import "./soloPlay.css";

export const soloGames = { fish: "생선 받기", baseball: "숫자야구" };
export type SoloGame = keyof typeof soloGames;

export function WaitingSticker({ kind }: { kind: SoloGame }) {
  return kind === "baseball" ? <GameSticker kind="baseball" /> :
    <svg className="game-sticker" viewBox="0 0 40 40" aria-hidden="true">
      <ItemArt kind="fish" />
      <path d="m27 1 1.6 4.4L33 7l-4.4 1.6L27 13l-1.6-4.4L21 7l4.4-1.6Z" fill="#ffda60" stroke="currentColor" strokeWidth="1.5" />
    </svg>;
}

// 매칭되면 App이 대기 화면을 통째로 바꾸므로 게임은 그 자리에서 끝난다.
export function WaitingGame({ kind, clock, onClose }: { kind: SoloGame; clock: string; onClose: () => void }) {
  return <main className="waiting-game solo-play matching-play" data-kind={kind}>
    <header>
      <h1><WaitingSticker kind={kind} />{soloGames[kind]}</h1>
      <p>매칭 중<span className="inline-dots" aria-hidden="true"><i /><i /><i /></span><b>{clock}</b></p>
      <button onClick={onClose}><span aria-hidden="true">‹</span> 그만하기</button>
    </header>
    {kind === "fish" ? <FishGame /> : <SoloGuess kind="baseball" />}
  </main>;
}

function ItemArt({ kind }: { kind: Falling["kind"] }) {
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
const keySpeed = 180; // 방향키를 누르는 동안 1초에 움직이는 길이
// 매 프레임 다시 그리지 않도록 표정이 바뀔 때만 갱신한다.
const PlayerCat = memo(function PlayerCat({ expression }: { expression?: number }) {
  return <span className="cat-crop"><CatArt expression={expression} /></span>;
});

function FishGame() {
  const [game, setGame] = useState(startFish);
  const [started, start] = useState(false);
  const current = useRef(game);
  const control = useRef({ target: game.cat, direction: 0 });
  const board = useRef<HTMLDivElement>(null);
  const [mouse] = useState(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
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
      if (direction) control.current.target = clampCat(control.current.target + direction * keySpeed * seconds);
      current.current = stepFish(current.current, seconds, control.current.target);
      setGame(current.current);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  // 마우스가 게임 칸을 벗어나도 고양이가 따라오도록 창 전체에서 받는다.
  useEffect(() => {
    if (!playing) return;
    const move = (event: PointerEvent) => follow(event.clientX);
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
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

  function follow(x: number) {
    const { left, width } = board.current!.getBoundingClientRect();
    control.current.target = clampCat((x - left) / width * field.width);
  }
  function restart() {
    current.current = startFish();
    control.current.target = current.current.cat;
    setGame(current.current);
    start(true);
  }

  return <section className="fish-game" data-phase={over ? "over" : playing ? "playing" : "ready"}
    onPointerDown={event => {
      if (over || (event.target as Element).closest("button")) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      follow(event.clientX);
      start(true);
    }}>
    <div className="fish-score">
      <strong>{game.score}점</strong>
      <span role="img" aria-label={"남은 기회 " + game.lives + "번"}>
        {[1, 2, 3].map(n => <i key={n} className={n <= game.lives ? undefined : "lost"}>♥</i>)}</span>
    </div>
    <div className="fish-field" ref={board} data-mood={game.mood}>
      <svg viewBox={`0 0 ${field.width} ${field.height}`} aria-hidden="true">
        {game.items.map(({ id, kind, x, y }) =>
          <g key={id} transform={`translate(${x - field.item / 2} ${y - field.item / 2}) scale(${field.item / 40})`}>
            <ItemArt kind={kind} /></g>)}
      </svg>
      <div className="fish-cat" style={{ width: field.cat + "%", left: game.cat - field.cat / 2 + "%" }}>
        <PlayerCat expression={over ? 5 : game.mood && moods[game.mood]} />
      </div>
    </div>
    {/* 좁은 화면에서는 게임 칸 위에 겹치고, PC에서는 옆에 두어 게임 중에도 보인다. */}
    <div className="fish-note">
      <h2 role="status">{over ? game.score + "점이다냥!" : "생선을 받아라냥!"}</h2>
      {over ? <p>오이에 세 번 놀랐어요.</p> : <>
        <p>{mouse ? "마우스나 방향키로" : "손가락으로"} 고양이를 좌우로 움직여요.</p>
        <ul>
          {([["fish", "1점"], ["gold", "5점"], ["cucumber", "피하기"]] as const).map(([kind, label]) => <li key={kind}>
            <svg viewBox="0 0 40 40" aria-hidden="true"><ItemArt kind={kind} /></svg>{label}</li>)}
        </ul>
      </>}
      {over ? <button onClick={restart}>한 판 더</button> : !started && <button onClick={() => start(true)}>눌러서 시작</button>}
    </div>
  </section>;
}
