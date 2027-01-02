import { useId, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Paw } from "./DicePaw";
import { DICE } from "../../../server/games/yachtRules.mjs";
import { FLIGHT, lift, normals, restYaw, resting, rollPose, turn, type Pose } from "./diceMotion";

const PRELUDE = 350; // 통을 직접 흔들지 않았을 때 대신 흔들어 주는 시간
const SHOOK = 250; // 이보다 짧게 잡았다 놓으면 흔들지 않은 것으로 본다.
const TILT = Math.PI / 6; // yacht.css의 dice-scene 기울기와 같다.

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const rollTime = (shaken: boolean) => calm() ? 0 : FLIGHT + (shaken ? 0 : PRELUDE);

// 눈마다 점을 찍는 자리. 왼쪽 위부터 0~8이다.
const pips = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const dots = (value: number) => pips[value].map(at =>
  <circle key={at} cx={12 + at % 3 * 12} cy={12 + Math.floor(at / 3) * 12} r="4.4" />);

// 게임 고르는 화면과 점수판에 쓰는 평평한 주사위
export function Die({ value }: { value: number }) {
  return <svg className="die" viewBox="0 0 48 48" aria-hidden="true"><rect x="2" y="2" width="44" height="44" rx="14" />{dots(value)}</svg>;
}

function Cube() {
  const id = useId();
  const body = `url(#${id}-body)`;
  return <svg className="cube" viewBox="-24 -24 48 48" aria-hidden="true">
    <defs>
      <linearGradient id={id + "-body"} gradientUnits="userSpaceOnUse" x1="-6" y1="-26" x2="2" y2="30">
        <stop stopColor="#fffefa" />
        <stop offset=".48" stopColor="var(--ivory)" />
        <stop offset=".7" stopColor="var(--rim)" />
        <stop offset="1" stopColor="#bc8756" />
      </linearGradient>
      <radialGradient id={id + "-shine"}>
        <stop stopColor="#fff" stopOpacity=".55" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
    </defs>
    <path className="die-body" fill={body} stroke={body} strokeWidth={2 * radius} strokeLinejoin="round" />
    {normals.map((_, i) => <g key={i} data-face={i + 1}>
      <circle r="24" fill={"url(#" + id + "-shine)"} />
      <g transform="scale(.84) translate(-24 -24)">{i === 0 ? <Paw /> : dots(i + 1)}</g>
    </g>)}
  </svg>;
}

// 한 변이 48인 주사위. 안쪽 정육면체의 투영 외곽을 반지름만큼 둥글게 확장한다.
const radius = 10;
const inner = 24 - radius;
const cos = Math.cos(TILT), sin = Math.sin(TILT);
// 각 면에서 오른쪽, 아래쪽을 가리키는 축 (normals의 인덱스)
const axes = [[2, 1], [2, 5], [5, 1], [0, 1], [2, 0], [3, 1]];

function draw(slot: HTMLElement, pose: Pose | null) {
  slot.toggleAttribute("data-away", !pose);
  if (!pose) return;
  const { x, y, z, high, matrix } = pose;
  const cube = slot.querySelector<SVGSVGElement>(".cube")!;
  // 위치와 원근감은 판을 따르고, 판의 기울기는 아래 투영에서 한 번만 적용한다.
  cube.style.transform = `translate3d(${x}px,${y}px,${z}px) rotateX(${-TILT}rad)`;
  const directions = normals.map(normal => {
    const [a, b, c] = turn(matrix, normal);
    return [a, b * cos - c * sin, b * sin + c * cos];
  });
  let path = "";
  cube.querySelectorAll<SVGGElement>("[data-face]").forEach((face, i) => {
    const [nx, ny, depth] = directions[i];
    face.style.display = depth > 0 ? "" : "none";
    if (depth <= 0) return;
    const [u, v] = axes[i];
    const [a, b] = directions[u], [c, d] = directions[v];
    // 보이는 면을 같은 방향의 한 경로로 채워 회전 중에도 내부가 비지 않는다.
    const corner = (u: number, v: number) =>
      `${inner * (nx + u * a + v * c)} ${inner * (ny + u * b + v * d)}`;
    path += `M${corner(-1, -1)}L${corner(1, -1)} ${corner(1, 1)} ${corner(-1, 1)}Z`;
    face.setAttribute("transform", `matrix(${a} ${b} ${c} ${d} ${nx * 23} ${ny * 23})`);
  });
  cube.querySelector(".die-body")!.setAttribute("d", path);
  const shadow = slot.querySelector<HTMLElement>(".die-shadow")!;
  shadow.style.transform = `translate3d(${x + high * 5}px, ${y + high * 6}px, 1px) scale(${1 + high * .12})`;
  shadow.style.opacity = String(.34 / (1 + high * .7));
}

type Hand = { id: number; startX: number; startY: number; x: number; y: number; since: number; scale: number; radius: number };
const atHome = (at: Hand, event: PointerEvent) =>
  Math.hypot(event.clientX - at.startX, event.clientY - at.startY) <= at.radius;

function CupHome() {
  return <div className="cup-home" aria-hidden="true">
    <svg viewBox="0 0 100 124" fill="none">
      <path d="M16 24 C16 8 84 8 84 24 L77 83 Q75 94 50 94 T23 83 Z"
        fill="currentColor" fillOpacity=".15" stroke="currentColor" strokeWidth="2.5" />
      <path d="M16 24 C16 40 84 40 84 24" stroke="currentColor" strokeWidth="2.5" />
      <g transform="translate(28 38) scale(.92)" fill="currentColor"><Paw /></g>
      <path fill="currentColor" d="M10 35Q11 44 18 45Q11 46 10 55Q9 46 2 45Q9 44 10 35M90 54Q91 61 97 62Q91 63 90 70Q89 63 83 62Q89 61 90 54" />
    </svg>
    <span>
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 3 2.5 7.5 7 12M3 7.5h9a4.5 4.5 0 0 1 0 9H9" />
      </svg>
      취소
    </span>
  </div>;
}

// 주사위 5개와 통. 통을 잡고 흔들다 놓으면 굴린다. 흔드는 모습은 결과와 상관없고 상대에게 보내지 않는다.
export function YachtDice({ dice, kept, held, move, rolled, rolling, shaken, pending, canRoll, canHold, onHold, onRoll }: {
  dice: number[]; kept: boolean[]; held: boolean[]; move: number; rolled: boolean;
  // rolling은 결과가 정해져 주사위가 구르는 동안, shaken은 그 전에 직접 흔들었는지, pending은 서버의 결과를 기다리는지다.
  rolling: boolean; shaken: boolean; pending: boolean; canRoll: boolean; canHold: boolean;
  onHold: (index: number) => void; onRoll: (shaken: boolean) => void;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const cup = useRef<HTMLDivElement>(null);
  const hand = useRef<Hand | null>(null);
  const pose = useRef({ x: 0, y: 0, angle: 0, energy: 0 });
  const [grabbed, grab] = useState(false);
  const [returning, setReturning] = useState(false);
  const gathered = grabbed || pending;
  const drop = () => { hand.current = null; grab(false); };
  // 잡고 있는 동안 차례가 끝나면 손에서 놓는다.
  useEffect(() => { if (!canRoll) drop(); }, [canRoll]);

  const slots = () => [...scene.current!.querySelectorAll<HTMLElement>(".die-slot")];
  function rest(slot: HTMLElement, i: number) {
    const value = dice[i];
    if (!value) return draw(slot, null);
    const matrix = resting(value, restYaw(i, value));
    draw(slot, { x: 0, y: 0, z: lift(matrix, slot.offsetWidth / 2), high: 0, matrix });
  }
  function holdCup(x: number, y: number, angle: number, energy: number, time: number) {
    pose.current = { x, y, angle, energy };
    cup.current!.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`;
    cup.current!.querySelectorAll<SVGElement>(".cup-die").forEach((die, i) => {
      const beat = time / 42 + i * 2.1;
      die.style.transform = `translate(${Math.sin(beat * .9) * 5 * energy}px, ${-Math.abs(Math.sin(beat)) * 15 * energy}px) rotate(${i * 24 - 20 + Math.sin(beat * .7) * 40 * energy}deg)`;
    });
  }

  // 굴리지 않을 때의 자리. 화면 크기가 바뀌면 주사위 크기도 바뀌므로 다시 그린다.
  useLayoutEffect(() => {
    if (rolling) return;
    const place = () => slots().forEach(rest);
    place();
    const watch = new ResizeObserver(place);
    watch.observe(scene.current!);
    return () => watch.disconnect();
  }, [rolling, move, dice]);

  // 손에 쥔 통. 손가락을 따라가고, 빠르게 움직일수록 안의 주사위가 크게 튄다.
  useEffect(() => {
    if (rolling) return;
    if (pending) return; // 놓은 자리에서 그대로 쏟는다.
    if (!grabbed) { holdCup(0, 0, 0, 0, 0); return; }
    let frame = requestAnimationFrame(function tick(time) {
      const at = hand.current, old = pose.current;
      if (!at) return;
      const tray = scene.current!;
      const limit = Math.max(tray.clientWidth, tray.clientHeight) * .3;
      const reach = Math.hypot(at.x - at.startX, at.y - at.startY) || 1;
      const scale = Math.min(at.scale, limit / reach);
      const x = old.x + ((at.x - at.startX) * scale - old.x) * .5, y = old.y + ((at.y - at.startY) * scale - old.y) * .5;
      const speed = Math.hypot(x - old.x, y - old.y);
      const energy = Math.min(1, old.energy * .9 + speed / 45);
      const lean = Math.max(-28, Math.min(28, (x - old.x) * 2.2));
      if (calm()) holdCup(x, y, 0, 0, time);
      else holdCup(x, y, old.angle + (lean - old.angle) * .35, energy, time);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [grabbed, pending, rolling]);

  // 통을 기울여 쏟는다. 남긴 주사위는 제자리에 둔다.
  useLayoutEffect(() => {
    if (!rolling || calm()) return;
    const all = slots();
    const box = cup.current!;
    const tray = scene.current!;
    const wide = tray.clientWidth > tray.clientHeight;
    const prelude = shaken ? 0 : PRELUDE;
    const begin = { ...pose.current };
    // 통이 쏟으러 가는 자리. 가로면 왼쪽으로, 세로면 위쪽으로 기울인다.
    const pour = wide ? { x: -box.offsetWidth * .45, y: -box.offsetHeight * .12, angle: -112 }
      : { x: box.offsetWidth * .12, y: -box.offsetHeight * .25, angle: -75 };
    const mouth = { x: box.offsetLeft + box.offsetWidth * (wide ? -.2 : .3), y: box.offsetTop + box.offsetHeight * (wide ? .45 : -.1) };
    const from = all.map(slot => ({
      x: mouth.x - slot.offsetLeft - slot.offsetWidth / 2,
      y: (mouth.y - slot.offsetTop - slot.offsetHeight / 2) / Math.cos(TILT),
    }));
    const order = all.map((_, i) => kept[i] ? -1 : i).filter(i => i >= 0);
    let start: number | undefined;
    const smooth = (n: number) => n * n * (3 - 2 * n);
    function show(now: number) {
      start ??= now;
      const time = now - start - prelude;
      all.forEach((slot, i) => {
        if (kept[i]) return rest(slot, i);
        draw(slot, time < 0 ? null : rollPose({
          value: dice[i], seed: move + i * 13, index: i, order: order.indexOf(i), time, half: slot.offsetWidth / 2, from: from[i],
        }));
      });
      if (time < 0) {
        const beat = (now - start) / 28;
        holdCup(Math.sin(beat) * 9, -Math.abs(Math.cos(beat)) * 10, Math.sin(beat) * 11, .8, now);
      } else {
        const out = smooth(Math.min(1, time / 170)), back = smooth(Math.max(0, Math.min(1, (time - 480) / 320)));
        const mix = (a: number, b: number) => (a + (b - a) * out) * (1 - back);
        holdCup(mix(begin.x, pour.x), mix(begin.y, pour.y), mix(begin.angle, pour.angle), 0, now);
      }
      cup.current!.toggleAttribute("data-full", time < 60);
      return time < FLIGHT;
    }
    show(performance.now());
    let frame = requestAnimationFrame(function tick(now) {
      if (show(now)) frame = requestAnimationFrame(tick);
    });
    return () => { cancelAnimationFrame(frame); cup.current?.removeAttribute("data-full"); };
  }, [rolling, move]);

  const followed = (event: PointerEvent) => hand.current?.id === event.pointerId ? hand.current : null;
  return <div className="yacht-tray">
    <span className="keep-label" aria-hidden="true">남길 주사위</span>
    <div className="dice-scene" ref={scene} role="group" aria-label="주사위">
      <span className="keep-lane" aria-hidden="true" />
      {Array.from({ length: DICE }, (_, i) => {
        const value = dice[i] ?? 0;
        const keep = rolled && !!held[i];
        return <button key={i} className="die-slot" disabled={!canHold} aria-pressed={keep}
          data-in-cup={gathered && !keep || undefined}
          aria-label={value && !rolling ? "주사위 " + value : "굴리기 전 주사위"} onClick={() => onHold(i)}>
          <span className="die-shadow" /><Cube />
        </button>;
      })}
    </div>
    {grabbed && <CupHome />}
    {canRoll && !grabbed && <span className="cup-tip" aria-hidden="true">흔들어 굴리기</span>}
    <div className="yacht-cup" ref={cup} aria-hidden="true" data-ready={canRoll || undefined} data-held={grabbed || undefined}
      data-returning={grabbed && returning || undefined}
      data-loaded={gathered || !rolled || undefined}
      onPointerDown={event => {
        if (!canRoll || hand.current || event.button) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const width = event.currentTarget.getBoundingClientRect().width;
        hand.current = {
          id: event.pointerId, startX: event.clientX, startY: event.clientY,
          x: event.clientX, y: event.clientY, since: event.timeStamp,
          scale: event.currentTarget.offsetWidth / width, radius: width * .42,
        };
        setReturning(true);
        grab(true);
      }}
      onPointerMove={event => {
        const at = followed(event);
        if (!at) return;
        at.x = event.clientX;
        at.y = event.clientY;
        setReturning(atHome(at, event));
      }}
      onPointerUp={event => {
        const at = followed(event);
        if (!at) return;
        drop();
        // 컵을 잡은 지점과 무관하게, 마지막 손 위치로 복귀 여부를 판단한다.
        if (atHome(at, event)) return;
        onRoll(event.timeStamp - at.since >= SHOOK);
      }}
      onLostPointerCapture={event => { if (followed(event)) drop(); }}
      onPointerCancel={event => { if (followed(event)) drop(); }}>
      <svg viewBox="0 0 100 124">
        <ellipse className="cup-rim" cx="50" cy="28" rx="45" ry="19" />
        <ellipse className="cup-inside" cx="50" cy="28" rx="40" ry="14" />
        <g className="cup-dice">{[30, 52, 70].map(x => <g key={x} transform={`translate(${x} 28)`}>
          <g className="cup-die"><rect x="-11" y="-11" width="22" height="22" rx="7" />
            <g transform="scale(.46) translate(-24 -24)">{x === 52 ? <Paw /> : dots(x === 30 ? 3 : 4)}</g>
          </g>
        </g>)}</g>
        <path className="cup-body" d="M9 32 Q50 55 91 32 L82 101 Q80 117 50 117 T18 101 Z" />
        <path className="cup-highlight" d="M20 51 L24 87" />
        <path className="cup-rim" d="M5 28 C9 47 91 47 95 28 L94 37 C89 57 11 57 6 37 Z" />
        <g className="cup-badge" transform="translate(26 55)">
          <circle cx="24" cy="24" r="22" />
          <Paw />
        </g>
      </svg>
    </div>
  </div>;
}
