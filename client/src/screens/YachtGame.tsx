import { useEffect, useState } from "react";
import { CatArt } from "../Cats";
import { categories, DICE, ROLLS, totals, UPPER_BONUS, UPPER_GOAL } from "../../../server/games/yachtRules.mjs";
import type { GameAction, YachtGame as YachtGameState, YachtScores } from "../types";

const ROLLING = 450; // newGames.css의 yacht-roll과 같다.
const RETRY = 1500;
export const COUNT = categories.length;
const filled = (scores: YachtScores) => scores.filter(score => score !== null).length;

// 눈마다 점을 찍는 자리. 왼쪽 위부터 0~8이다.
const pips = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
export function Die({ value }: { value: number }) {
  return <svg className="die" viewBox="0 0 48 48" aria-hidden="true">
    <rect x="2" y="2" width="44" height="44" rx="11" />
    {pips[value].map(at => <circle key={at} cx={12 + at % 3 * 12} cy={12 + Math.floor(at / 3) * 12} r="4.4" />)}
  </svg>;
}

// 굴리거나 기록한 직후인지. 그동안 버튼을 막아 두 번 눌러도 한 번만 굴린다.
function useSettling(move: number, hidden?: boolean) {
  const [settled, settle] = useState(move);
  useEffect(() => {
    const timer = setTimeout(() => settle(move), hidden ? 0 : ROLLING);
    return () => clearTimeout(timer);
  }, [move, hidden]);
  return !hidden && settled !== move;
}

// 주사위와 점수표. 둘이 하는 게임과 1인용 게임이 함께 쓴다. 다음 행동을 정하면 onRoll과 onScore로 알린다.
export function YachtTable({ dice, kept, rolls, scores, partner, last, ready, hidden, onRoll, onScore }: {
  dice: number[]; kept: boolean[]; rolls: number; scores: YachtScores; partner?: YachtScores;
  last?: YachtGameState["last"]; ready: boolean; hidden?: boolean;
  onRoll: (keep: boolean[]) => void; onScore: (category: number) => void;
}) {
  const move = (filled(scores) + (partner ? filled(partner) : 0)) * (ROLLS + 1) + rolls;
  const settling = useSettling(move, hidden);
  const active = ready && !settling;
  // 남길 주사위와 고른 족보는 다시 굴리거나 차례가 바뀌면 처음으로 돌아간다.
  const [choice, choose] = useState<{ move: number; held: boolean[]; category?: number }>({ move, held: kept });
  const { held, category } = choice.move === move ? choice : { held: kept, category: undefined };
  const rolled = rolls > 0;
  const canRoll = active && rolls < ROLLS && !(rolled && held.every(Boolean));
  const canPick = active && rolled;
  const mine = totals(scores), other = partner && totals(partner);

  return <>
    <div className="yacht-dice" role="group" aria-label="주사위">
      {Array.from({ length: DICE }, (_, i) => {
        // 차례가 바뀐 직후에는 방금 기록한 주사위를 흐리게 보여 준다.
        const value = dice[i] ?? last?.dice[i] ?? 0;
        const keep = rolled && !!held[i];
        return <button key={i} disabled={!canPick || rolls === ROLLS} aria-pressed={keep}
          aria-label={value ? "주사위 " + value : "굴리기 전 주사위"} data-old={!rolled || undefined}
          data-rolling={(settling && rolled && !kept[i]) || undefined}
          onClick={() => choose({ move, category, held: Array.from({ length: DICE }, (_, n) => n === i ? !held[n] : !!held[n]) })}>
          <Die value={value} /></button>;
      })}
    </div>
    <div className="yacht-card" role="group" aria-label="점수표">
      {categories.map(({ name, hint, points }, i) => {
        const score = scores[i];
        const open = canPick && score === null;
        const newest = last?.category === i && !rolled ? last.player : undefined;
        return <button key={name} disabled={!open} aria-pressed={category === i && open}
          data-filled={score !== null || undefined}
          onClick={() => choose({ move, held: [...held], category: category === i ? undefined : i })}>
          <span>{name}<small>{hint}</small></span>
          <b data-new={newest === 1 || undefined} aria-label={"내 점수 " + (score ?? (open ? "예상 " + points(dice) : "없음"))}>
            {score ?? (open ? points(dice) : "·")}</b>
          {partner && <i data-new={newest === 2 || undefined} aria-label={"상대 점수 " + (partner[i] ?? "없음")}>{partner[i] ?? "·"}</i>}
        </button>;
      })}
    </div>
    {canPick && category !== undefined ? <p className="yacht-bonus">{categories[category].name}: {categories[category].hint}</p>
      : <p className="yacht-bonus">에이스~식스 {UPPER_GOAL}점이면 +{UPPER_BONUS}
      <b>{partner && "나 "}{mine.upper}{mine.bonus ? " ✓" : ""}</b>
      {other && <b>상대 {other.upper}{other.bonus ? " ✓" : ""}</b>}</p>}
    <div className="game-actions">
      <button disabled={!canRoll} onClick={() => onRoll(Array.from({ length: DICE }, (_, i) => !!held[i]))}>
        {!rolled ? "주사위 굴리기" : rolls === ROLLS ? "다 굴렸어요" : "다시 굴리기 · " + (ROLLS - rolls) + "번"}</button>
      <button disabled={!canPick || category === undefined} onClick={() => category !== undefined && onScore(category)}>
        {canPick && category !== undefined ? categories[category].points(dice) + "점 기록" : "기록하기"}</button>
    </div>
  </>;
}

export function yachtHint(rolls: number) {
  return !rolls ? "주사위를 굴려 주세요." : rolls === ROLLS ? "족보를 골라 기록해 주세요."
    : "남길 주사위나 기록할 족보를 눌러요.";
}

export function YachtGame({ name, game, play, partnerNickname, archived, hidden, menu }: {
  name: string; game: YachtGameState & { mine: 1 | 2 }; play: (action: GameAction) => void;
  partnerNickname: string; archived?: boolean; hidden?: boolean; menu: () => void;
}) {
  const { mine, rolls, scores, last } = game;
  const own = scores[mine - 1], partner = scores[2 - mine];
  const [sent, send] = useState(false);
  const [resigning, resign] = useState(false);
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

  return <section className={"game-panel yacht-game" + (over ? " over" : "")}>
    <div className="game-title">{over && <span className="result-face"><CatArt expression={won ? 3 : game.winner ? 5 : 2} /></span>}
      <p className="pen">{name}　/　{over ? "결과" : Math.min(COUNT, filled(own) + 1) + " / " + COUNT}</p><h2 role="status">{title}</h2></div>
    <div className="players">
      {[own, partner].map((list, i) => <div key={i} className={(over ? game.winner : game.turn) === (i ? 3 - mine : mine) ? "active" : ""}>
        <span>{i ? partnerNickname : "나"}</span><b>{totals(list).total}점</b>
      </div>)}
    </div>
    {/* 점수표는 나를 1, 상대를 2로 센다. */}
    <YachtTable dice={game.dice} kept={game.kept} rolls={rolls} scores={own} partner={partner}
      last={last && { ...last, player: last.player === mine ? 1 : 2 }}
      ready={myTurn && !sent && !resigning && !hidden} hidden={hidden}
      onRoll={keep => act({ action: "roll", keep })} onScore={category => act({ action: "score", category })} />
    {over || resigning ? <p className="yacht-hint" role="status">{hint}</p> : <div className="move-controls">
      <span role="status">{hint}</span>
      <button onClick={() => resign(true)}>기권</button>
    </div>}
    {!over && <button className="guess-resume" onPointerDown={event => event.preventDefault()}
      onClick={event => event.currentTarget.closest("main")?.querySelector("textarea")?.blur()}>
      {myTurn ? "주사위 굴리기" : "게임 계속하기"}</button>}
    {!archived && (over ? <div className="game-actions">
      <button onClick={menu}>게임 선택</button>
      <button onClick={() => play({ action: "invite", kind: "yacht" })}>한 판 더</button>
    </div> : resigning && <div className="game-actions">
      <button onClick={() => resign(false)}>계속하기</button>
      <button onClick={() => play({ action: "resign" })}>기권하기</button>
    </div>)}
  </section>;
}
