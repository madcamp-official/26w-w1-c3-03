import { useEffect, useRef, useState } from "react";
import { CatArt } from "../Cats";
import { categories, DICE, ROLLS, totals, UPPER_GOAL } from "../../../server/games/yachtRules.mjs";
import type { GameAction, YachtGame as YachtGameState, YachtScores } from "../types";
import { Die, rollTime, YachtDice } from "./YachtDice";
import "./yacht.css";
import { DuoTurn, TurnDetail, useWideYacht, type Duo } from "./DuoYacht";

const SETTLE = 450; // 기록한 직후 잠시 막아 두 번 눌러도 한 번만 처리한다.
const RETRY = 1500;
const UPPER = 6; // 에이스~식스
const CHOICE = 6;
const COUNT = categories.length;
const filled = (scores: YachtScores) => scores.filter(score => score !== null).length;
export const roundOf = (scores: YachtScores[]) => Math.min(COUNT, Math.min(...scores.map(filled)) + 1);

// 굴리거나 기록한 직후인지. 구르는 동안에는 결과를 보여 주지 않고 버튼도 막는다.
function useSettling(move: number, time: () => number, hidden?: boolean) {
  const [settled, settle] = useState(move);
  useEffect(() => {
    const timer = setTimeout(() => settle(move), hidden ? 0 : time());
    return () => clearTimeout(timer);
  }, [move, hidden]);
  return !hidden && settled !== move;
}

// 초이스부터 요트까지의 점 그림. 24칸 안의 가운데 좌표다.
const marks = [
  [[6, 6], [18, 6], [12, 12], [6, 18], [18, 18]],
  [[7, 7], [17, 7], [7, 17], [17, 17]],
  [[8, 7], [16, 7], [4, 17], [12, 17], [20, 17]],
  [[4, 5], [9, 10], [14, 15], [19, 20]],
  [[3, 4], [7.5, 8], [12, 12], [16.5, 16], [21, 20]],
  [[12, 4], [4, 10], [20, 10], [7, 19], [17, 19]],
];
function Mark({ category }: { category: number }) {
  if (category < UPPER) return <Die value={category + 1} />;
  return <svg className="yacht-mark" viewBox="0 0 24 24" aria-hidden="true">
    {marks[category - UPPER].map(([x, y]) => <rect key={x + "," + y} x={x - 2.6} y={y - 2.6} width="5.2" height="5.2" rx="1" />)}
  </svg>;
}

// 주사위와 점수판. 둘이 하는 게임과 1인용 게임이 함께 쓴다. 다음 행동을 정하면 onRoll과 onScore로 알린다.
// scores는 1P, 2P 순서이고 혼자 하면 하나뿐이다. mine과 turn은 그 안에서의 자리다.
export function YachtTable({ duo, pc, dice, kept, rolls, scores, mine, turn, names, last, ready, over, hidden, onRoll, onScore }: {
  dice: number[]; kept: boolean[]; rolls: number; scores: YachtScores[]; mine: number; turn?: number; names: string[];
  duo?: Duo; pc?: boolean; // pc는 혼자 하는 게임의 PC 화면이다. 족보를 접지 않고 늘 옆에 둔다.
  last?: YachtGameState["last"]; ready: boolean; over: boolean; hidden?: boolean;
  onRoll: (keep: boolean[]) => void; onScore: (category: number) => void;
}) {
  const own = scores[mine];
  const counts = scores.map(filled);
  const move = counts.reduce((sum, count) => sum + count, 0) * (ROLLS + 1) + rolls;
  const shaken = useRef(false);
  const settling = useSettling(move, () => rolls ? rollTime(shaken.current) : SETTLE, hidden);
  const active = ready && !settling;
  // 남길 주사위와 고른 족보는 다시 굴리거나 차례가 바뀌면 처음으로 돌아간다.
  const [choice, choose] = useState<{ move: number; held: boolean[]; category?: number }>({ move, held: kept });
  const { held: chosen, category } = choice.move === move ? choice : { held: kept, category: undefined };
  // 첫 굴림 뒤에는 남긴 주사위가 빈 배열일 수 있다. 다섯 칸으로 맞춰야 "모두 남김"으로 잘못 보지 않는다.
  const held = Array.from({ length: DICE }, (_, i) => !!chosen[i]);
  const [pending, wait] = useState<number>();
  useEffect(() => { if (active) wait(undefined); }, [active]);
  useEffect(() => { if (!settling) shaken.current = false; }, [settling]);
  const rolled = rolls > 0;
  const canRoll = active && rolls < ROLLS && !(rolled && held.every(Boolean));
  const canPick = active && rolled;
  // 족보는 굴림이나 차례가 바뀌어도 사용자가 선택한 상태를 유지한다.
  const wide = useWideYacht();
  const [expanded, setExpanded] = useState(wide || scores.length === 1);
  const sums = scores.map(totals);
  const columns = scores.map((_, seat) => seat);
  const now = over ? undefined : turn;

  function roll(shook: boolean) {
    if (!canRoll) return;
    shaken.current = shook;
    wait(move);
    onRoll(held);
  }

  function row(i: number) {
    const { name, hint, points } = categories[i];
    const open = canPick && own[i] === null;
    const expected = open ? points(dice) : 0;
    // 상대 차례에는 상대가 완성한 족보를 함께 본다. 주사위가 멈춘 뒤에 보여 준다.
    const theirs = now !== undefined && now !== mine && rolled && !settling && scores[now][i] === null;
    const newest = !over && last?.category === i && !rolled ? last.player - 1 : undefined;
    const say = (seat: number) => names[seat] + " " +
      (scores[seat][i] !== null ? scores[seat][i] + "점" : seat === mine && open ? "예상 " + expected + "점" : "빈칸");
    // 조건을 갖춰야 점수가 나는 족보가 지금 주사위로 완성됐으면 빛나게 한다.
    return <button key={name} className="yacht-row" disabled={!open} aria-pressed={category === i && open}
      data-glow={(i > CHOICE && (open || theirs) && points(dice) > 0) || undefined}
      aria-label={[name, hint, ...columns.map(say)].join(", ")}
      onClick={() => choose({ move, held, category: category === i ? undefined : i })}>
      <span><Mark category={i} /><em>{name}</em><small>{hint}</small></span>
      {columns.map(seat => <b key={seat} data-mine={seat === mine || undefined} data-now={seat === now || undefined} data-new={newest === seat || undefined}
        data-expected={(scores[seat][i] === null) || undefined}>
        {scores[seat][i] ?? (seat === mine && open ? expected : "")}</b>)}
    </button>;
  }

  return <div className={"yacht-table" + (over ? " over" : "")}><div className="yacht-layout" data-expanded={over || pc || expanded}>
    {!over && <>
      <YachtDice dice={dice} kept={kept} held={held} move={move} rolled={rolled}
        rolling={settling && rolled} shaken={shaken.current} pending={pending === move && !active}
        canRoll={canRoll} canHold={canPick && rolls < ROLLS}
        onHold={at => choose({ move, category, held: held.map((keep, n) => n === at ? !keep : keep) })}
        onRoll={roll} />
      {!pc && <button className="yacht-toggle" aria-label={expanded ? "족보 접기" : "족보 보기"} aria-expanded={expanded} disabled={settling}
        onClick={() => setExpanded(open => !open)}>
        족보<span> {expanded ? "접기" : "보기"}</span>
        <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d={expanded ? "M4.5 7.5 10 13l5.5-5.5" : "M4.5 12.5 10 7l5.5 5.5"} />
        </svg>
      </button>}
      <div className="game-actions">
        <button disabled={!canRoll} onClick={() => roll(false)}>
          {!rolled ? "주사위 굴리기" : rolls === ROLLS ? "다 굴렸어요" : "다시 굴리기"}</button>
        <button disabled={!canPick || category === undefined} onClick={() => category !== undefined && onScore(category)}>
          {canPick && category !== undefined ? categories[category].points(dice) + "점 기록" : "기록하기"}</button>
      </div>
    </>}
    {duo && <DuoTurn duo={duo} selected={canPick ? category : undefined} />}
    {pc && !over && <TurnDetail dice={dice} selected={canPick ? category : undefined}>{yachtHint(rolls)}</TurnDetail>}
    <div className="yacht-card" role="group" aria-label="점수판" data-seats={scores.length}>
      {/* 둘이 할 때는 양쪽 점수 열 위에 이름을 붙인다. 이름은 족보 버튼에서도 읽어 준다. */}
      {scores.length > 1 && ["left", "right"].map(side => <div key={side} className="yacht-names" data-side={side} aria-hidden="true">
        {names.map((name, seat) => <b key={seat} data-now={seat === now || undefined}>{name}</b>)}
      </div>)}
      <div className="yacht-block">{categories.slice(0, UPPER).map((_, i) => row(i))}</div>
      <div className="yacht-sum">
        <span>소계</span>
        {sums.map(({ upper, bonus }, seat) => <b key={seat} data-done={upper >= UPPER_GOAL || undefined}
          aria-label={names[seat] + " 에이스부터 식스까지 " + upper + "점, 목표 " + UPPER_GOAL + "점"
            + (bonus ? ", 보너스 " + bonus + "점" : "")}>
          {upper}<i>/{UPPER_GOAL}</i>
          {bonus > 0 && <small>+{bonus}</small>}
        </b>)}
      </div>
      <div className="yacht-block">{row(CHOICE)}</div>
      <div className="yacht-block">{categories.slice(CHOICE + 1).map((_, i) => row(CHOICE + 1 + i))}</div>
      <div className="yacht-sum yacht-total">
        <span>총점</span>
        {sums.map(({ total, bonus }, seat) => <b key={seat} data-done={bonus > 0 || undefined}
          aria-label={names[seat] + " 총점 " + total + "점"}>{total}</b>)}
      </div>
    </div>
  </div></div>;
}

export function yachtHint(rolls: number) {
  return !rolls ? "컵을 잡고 흔들다 옆에 놓으면 굴러가요." : rolls === ROLLS ? "족보를 골라 기록해 주세요."
    : "주사위를 남기고 컵을 흔들거나 족보를 골라요.";
}

export function YachtGame({ name, game, play, partnerNickname, archived, hidden, menu }: {
  name: string; game: YachtGameState & { mine: 1 | 2 }; play: (action: GameAction) => void;
  partnerNickname: string; archived?: boolean; hidden?: boolean; menu: () => void;
}) {
  const { mine, rolls, scores, last } = game;
  const own = scores[mine - 1], partner = scores[2 - mine];
  const [sent, send] = useState(false);
  const [resigning, resign] = useState(false);
  const names = mine === 1 ? ["나", partnerNickname] : [partnerNickname, "나"];
  const moves = (filled(own) + filled(partner)) * (ROLLS + 1) + rolls;
  useEffect(() => { send(false); }, [moves, game.phase]);
  useEffect(() => { if (hidden) resign(false); }, [hidden]);
  // 서버는 거부한 이유를 보내지 않는다. 답이 없으면 다시 누를 수 있게 한다.
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => send(false), RETRY);
    return () => clearTimeout(timer);
  }, [sent]);

  const over = game.phase === "over";
  const myTurn = !over && game.turn === mine;
  const won = game.winner === mine;
  const title = over ? !game.winner ? "비겼다냥!" : won ? "내가 이겼다냥!" : "아쉽게 졌다냥!"
    : myTurn ? "내 차례다냥!" : "상대 차례다냥!";
  const hint = over
    ? game.reason === "timeout" ? (won ? "상대의 시간이 다 됐어요." : "제한 시간이 다 됐어요.")
      : game.reason === "resign" ? (won ? "상대가 기권했어요." : "기권으로 끝났어요.")
      : !game.winner ? "점수가 똑같아요." : (won ? "내" : "상대의") + " 점수가 더 높아요!"
    : resigning ? "기권하면 이번 판은 패배로 끝나요."
    : !rolls && last && last.player !== mine ? `상대가 ${categories[last.category].name}에 ${last.points}점!`
    : myTurn ? yachtHint(rolls)
    : partnerNickname + (rolls ? "의 " + rolls + "번째 굴림이에요." : "의 차례를 기다려요.");
  const act = (action: GameAction) => { send(true); play(action); };

  const desktop = useWideYacht() && !archived && !over;
  const duo = desktop ? { game, partner: partnerNickname, hint, resigning, resign, confirm: () => act({ action: "resign" }) } : undefined;
  return <section className={"game-panel yacht-game" + (over ? " over" : desktop ? " duo-yacht" : "")}
    data-turn={game.turn} data-confirming={desktop && resigning || undefined}>
    {!desktop && <div className="game-title">{over && <span className="result-face"><CatArt expression={won ? 3 : game.winner ? 5 : 2} /></span>}
      <p className="pen">{name}{over && "　/　결과"}</p><h2 role="status">{title}</h2></div>}
    <YachtTable duo={duo} dice={game.dice} kept={game.kept} rolls={rolls} scores={scores} mine={mine - 1}
      turn={game.turn && game.turn - 1} names={names} last={last} over={over}
      ready={myTurn && !sent && !resigning && !hidden} hidden={hidden}
      onRoll={keep => act({ action: "roll", keep })} onScore={category => act({ action: "score", category })} />
    {desktop ? null : over || resigning ? <p className="yacht-hint" role="status">{hint}</p> : <div className="move-controls">
      <span className="yacht-pill">{roundOf(scores)}/{COUNT}턴</span>
      <span role="status">{hint}</span>
      <span className="yacht-pill">굴림 {rolls} / {ROLLS}</span>
      <button onClick={() => resign(true)}>기권</button>
    </div>}
    {!over && <button className="guess-resume" onPointerDown={event => event.preventDefault()}
      onClick={event => event.currentTarget.closest("main")?.querySelector("textarea")?.blur()}>
      {myTurn ? "주사위 굴리기" : "게임 계속하기"}</button>}
    {!desktop && !archived && (over ? <div className="game-actions">
      <button onClick={menu}>게임 선택</button>
      <button onClick={() => play({ action: "invite", kind: "yacht" })}>한 판 더</button>
    </div> : resigning && <div className="game-actions">
      <button onClick={() => resign(false)}>계속하기</button>
      <button onClick={() => play({ action: "resign" })}>기권하기</button>
    </div>)}
  </section>;
}
