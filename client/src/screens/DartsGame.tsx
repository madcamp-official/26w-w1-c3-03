import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { CatArt } from "../Cats";
import rules from "../../../server/games/rules.json";
import type { DartsGame as DartsGameState, GameAction } from "../types";

const { throws: perPlayer, minSpeed, edge, rings } = rules.darts;
const FLIGHT = 450; // newGames.css의 darts-fly와 같다.
const SAMPLE = 100; // 놓기 직전 이 시간 동안의 움직임으로 방향과 세기를 정한다.
const RETRY = 1500;
const R = 100; // 그림에서 판의 반지름. 작은 단위로 그리면 글자 간격이 벌어진다.
const view = (edge + .12) * R;
const MAX_TILT = 16; // 중앙은 수직으로 두고, 좌우 가장자리까지 투척 방향으로 조금씩 기울인다.

// (0, 0)이 다트 촉이 꽂힌 자리다.
function Dart({ mine }: { mine: boolean }) {
  return <g className={mine ? "dart mine" : "dart"}>
    <path className="barrel" d="M0 0 L5 24 H-5 Z" />
    <path className="flight" d="M0 20 L11 34 V50 L0 42 L-11 50 V34 Z" />
  </g>;
}

type Point = { x: number; y: number; time: number };

// 다트를 잡고 위로 쓸어 던진다. 던질 수 없을 만큼 약하거나 아래로 쓸면 제자리로 돌아온다.
export function useThrow(active: boolean, onThrow: (vx: number, vy: number) => void, onWeak: () => void, zoom = 1) {
  const grip = useRef<{ id: number; width: number; points: Point[] } | null>(null);
  const [offset, move] = useState<{ x: number; y: number } | null>(null);
  const drop = () => { grip.current = null; move(null); };
  useEffect(() => { if (!active) drop(); }, [active]);
  const track = (event: PointerEvent) => {
    const held = grip.current;
    if (!held || held.id !== event.pointerId) return null;
    held.points.push({ x: event.clientX, y: event.clientY, time: event.timeStamp });
    return held;
  };
  return { offset, handlers: {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!active || grip.current || event.button) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      // 과녁은 화면 높이에 따라 작아지므로, 휴대폰마다 비슷한 영역 너비로 세기를 잰다.
      grip.current = { id: event.pointerId, width: event.currentTarget.clientWidth * zoom, points: [] };
      track(event);
      move({ x: 0, y: 0 });
    },
    onPointerMove(event: PointerEvent) {
      const held = track(event);
      if (held) move({ x: (event.clientX - held.points[0].x) / zoom, y: (event.clientY - held.points[0].y) / zoom });
    },
    onPointerUp(event: PointerEvent) {
      const held = track(event);
      if (!held) return;
      drop();
      const end = held.points.at(-1)!;
      // 멈췄다가 떼면 최근 움직임이 없어 던져지지 않는다.
      const start = held.points.find(point => end.time - point.time <= SAMPLE)!;
      const scale = 1000 / Math.max(1, end.time - start.time) / held.width;
      const vx = (end.x - start.x) * scale, vy = (start.y - end.y) * scale;
      if (vy > 0 && Math.hypot(vx, vy) >= minSpeed) onThrow(vx, vy);
      else onWeak();
    },
    onPointerCancel: drop,
  } };
}

// 마지막 다트가 날아가는 중인지. 게임판을 다시 열었을 때 이미 꽂힌 다트는 날리지 않는다.
export function useFlight(count: number, hidden?: boolean) {
  const [landed, land] = useState(count);
  useEffect(() => {
    // 숨은 화면에서는 애니메이션이 끝났다는 신호가 오지 않으므로 시간으로 끝낸다.
    const still = hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => land(count), still ? 0 : FLIGHT);
    return () => clearTimeout(timer);
  }, [count, hidden]);
  return !hidden && landed < count;
}

export function Dartboard({ desktop, throws, flying, ready, hand, offset, handlers }: {
  desktop?: boolean; throws: { x: number; y: number; mine: boolean }[]; flying: boolean; ready: boolean; hand: boolean;
} & ReturnType<typeof useThrow>) {
  return <div className="darts-area" data-ready={ready || undefined} {...handlers}>
    <svg className="dartboard" viewBox={[-view, -view, view * 2, view * 2].join(" ")} role="img" aria-label="다트 과녁">
      {[...rings].reverse().map(({ radius }, i) => <circle key={radius} r={radius * R} data-ring={rings.length - 1 - i} />)}
      {desktop && <text y={4}>{rings[0].score}</text>}
      {rings.slice(1).map(({ radius, score }, i) => <text key={score} y={(radius + rings[i].radius) / 2 * R + 4}>{score}</text>)}
      {throws.map(({ x, y, mine }, i) => <g key={i} transform={`translate(${x * R} ${-y * R})`}>
        <g className={flying && i === throws.length - 1 ? "flying" : undefined}
          style={{ "--from-x": -x * R + "px", "--from-y": y * R + view + 50 + "px" } as CSSProperties}>
          <g transform={desktop ? `rotate(${x / edge * MAX_TILT})` : undefined}><Dart mine={mine} /></g>
        </g>
      </g>)}
    </svg>
    {hand && <svg className="hand-dart" viewBox="-15 -3 30 56" aria-hidden="true" data-held={offset ? true : undefined}
      style={offset ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}><Dart mine /></svg>}
  </div>;
}

export function DartsGame({ name, game, play, partnerNickname, archived, hidden, menu }: {
  name: string; game: DartsGameState & { mine: 1 | 2 }; play: (action: GameAction) => void;
  partnerNickname: string; archived?: boolean; hidden?: boolean; menu: () => void;
}) {
  const { throws, mine } = game;
  const count = throws.length;
  const flying = useFlight(count, hidden);
  const [sent, send] = useState(false);
  const [weak, warn] = useState(false);
  const [resigning, resign] = useState(false);
  useEffect(() => {
    send(false);
    warn(false);
    if (hidden) resign(false);
  }, [count, hidden]);
  // 서버는 거부한 이유를 보내지 않는다. 답이 없으면 다트를 돌려준다.
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => send(false), RETRY);
    return () => clearTimeout(timer);
  }, [sent]);

  const over = game.phase === "over" && !flying;
  const myTurn = game.phase === "play" && game.turn === mine;
  const ready = myTurn && !flying && !sent && !resigning && !hidden;
  const hand = useThrow(ready, (vx, vy) => {
    send(true);
    play({ action: "throw", vx, vy });
  }, () => warn(true));

  const shown = flying ? throws.slice(0, -1) : throws;
  const last = shown.at(-1);
  const won = game.winner === mine;
  const title = over ? !game.winner ? "비겼다냥!" : won ? "내가 이겼다냥!" : "아쉽게 졌다냥!"
    : flying || sent ? "슝~" : myTurn ? "내 차례다냥!" : "상대 차례다냥!";
  const hint = over
    ? game.reason === "timeout" ? (won ? "상대의 시간이 다 됐어요." : "제한 시간이 다 됐어요.")
      : game.reason === "resign" ? (won ? "상대가 기권했어요." : "기권으로 끝났어요.")
      : !game.winner ? "점수가 똑같아요." : (won ? "내" : "상대의") + " 점수가 더 높아요!"
    : resigning ? "기권하면 이번 판은 패배로 끝나요."
    : flying || sent ? "어디에 꽂힐까요?"
    : weak && myTurn ? "위로 더 빠르게 쓸어 주세요."
    : last ? (last.player === mine ? "내 다트 " : "상대 다트 ") + (last.score ? last.score + "점!" : "빗나갔어요!")
    : myTurn ? "다트를 잡고 위로 쓸어 던져요." : partnerNickname + "의 다트를 기다려요.";

  return <section className="game-panel darts-game">
    <div className="game-title">{over && <span className="result-face"><CatArt expression={won ? 3 : game.winner ? 5 : 2} /></span>}
      <p className="pen">{name}　/　{over ? "결과" : Math.min(perPlayer, Math.floor(shown.length / 2) + 1) + " / " + perPlayer}</p><h2 role="status">{title}</h2></div>
    <div className="players darts-scores">
      {[mine, 3 - mine].map(player => {
        const scores = shown.filter(one => one.player === player).map(one => one.score);
        return <div key={player} className={(over ? game.winner : game.turn) === player ? "active" : ""}>
          <span>{player === mine ? "나" : partnerNickname}</span>
          <b>{scores.reduce((sum, score) => sum + score, 0)}점</b>
          <small aria-label={"남은 다트 " + (perPlayer - scores.length) + "개"}>
            {Array.from({ length: perPlayer }, (_, i) => scores[i] ?? "·").join(" ")}</small>
        </div>;
      })}
    </div>
    <Dartboard throws={throws.map(one => ({ ...one, mine: one.player === mine }))} flying={flying} ready={ready} hand={!over} {...hand} />
    {over || resigning ? <p role="status">{hint}</p> : <div className="move-controls">
      <span role="status">{hint}</span>
      <button onClick={() => resign(true)}>기권</button>
    </div>}
    {!over && <button className="guess-resume" onPointerDown={event => event.preventDefault()}
      onClick={event => event.currentTarget.closest("main")?.querySelector("textarea")?.blur()}>
      {myTurn ? "다트 던지기" : "게임 계속하기"}</button>}
    {!archived && (over ? <div className="game-actions">
      <button onClick={menu}>게임 선택</button>
      <button onClick={() => play({ action: "invite", kind: "darts" })}>한 판 더</button>
    </div> : resigning && <div className="game-actions">
      <button onClick={() => resign(false)}>계속하기</button>
      <button onClick={() => play({ action: "resign" })}>기권하기</button>
    </div>)}
  </section>;
}
