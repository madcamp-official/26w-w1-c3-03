import { useSyncExternalStore, type ReactNode } from "react";
import catalog from "../../../server/catalog.json";
import { categories, ROLLS, totals, UPPER_BONUS, UPPER_GOAL } from "../../../server/games/yachtRules.mjs";
import type { YachtGame } from "../types";
import { GameSticker } from "./GameSticker";
import { useSecondsLeft } from "./useSecondsLeft";
import "./duoYacht.css";

const wide = matchMedia("(min-width: 960px) and (min-height: 580px) and (any-pointer: fine)");
function subscribe(update: () => void) {
  wide.addEventListener("change", update);
  return () => wide.removeEventListener("change", update);
}
export const useWideYacht = () => useSyncExternalStore(subscribe, () => wide.matches);

export type Duo = {
  game: YachtGame & { mine: 1 | 2 };
  partner: string;
  resigning: boolean;
  resign: (next: boolean) => void;
  confirm: () => void;
};

function TurnClock({ game }: { game: YachtGame }) {
  const seconds = useSecondsLeft(game.turnEndsAt, game.turnRemainingMs);
  const limit = catalog.turnSeconds.yacht;
  return <div className="duo-clock" data-urgent={seconds <= 3}>
    <span role="timer">{seconds}초</span>
    <div><i style={{ width: Math.min(1, seconds / limit) * 100 + "%" }} /></div>
  </div>;
}

function equation(index: number, dice: number[]) {
  const groups = [...new Set(dice)].sort((a, b) => b - a)
    .map(value => [value, dice.filter(n => n === value).length]);
  return categories[index].name === "풀하우스" ? groups.map(([v, count]) => v + " × " + count).join(" + ") : categories[index].hint;
}

export function DuoTurn({ duo, selected, round }: { duo: Duo; selected?: number; round: number }) {
  const { game, partner, resigning, resign, confirm } = duo;
  const { mine, turn, last, rolls, dice } = game;
  const myTurn = mine === turn;
  const hint = !myTurn ? (rolls ? partner + "의 " + rolls + "번째 굴림이에요." : "상대가 굴릴 차례예요.")
    : !rolls ? "통을 흔들거나 아래 버튼으로 굴려요." : rolls === ROLLS ? "족보를 골라 기록해 주세요." : "남길 주사위를 누르거나 족보를 골라요.";
  return <>
    <div className="duo-heading">
      <GameSticker kind="yacht" /><strong>요트 다이스</strong>
      <span>{round} / {categories.length}턴</span>
      <button onClick={() => resign(true)} disabled={resigning}>기권</button>
    </div>
    <div className="duo-turn">
      <h2 role="status">{myTurn ? "내 차례다냥!" : partner + " 차례다냥!"}</h2>
      <TurnClock game={game} />
    </div>
    <p className="duo-hint">{hint}</p>
    <div className="duo-detail" role="status">
      {resigning ? "기권하면 이번 판은 패배로 끝나요." : selected !== undefined ? <>
        <span>선택</span><b>{categories[selected].name}</b>
        <small>{equation(selected, dice)}</small><strong>{categories[selected].points(dice)}점</strong>
      </> : last ? <>
        <span>직전 턴</span><b>{categories[last.category].name}</b>
        <small>{last.player === mine ? "내가" : "상대가"} 기록한 점수</small><strong>+{last.points}점</strong>
      </> : myTurn ? "족보를 선택하면 예상 점수가 여기에 보여요." : "먼저 굴린 주사위를 함께 볼 수 있어요."}
    </div>
    {resigning ? <div className="duo-prompt">
      <button onClick={() => resign(false)}>계속하기</button><button onClick={confirm}>기권하기</button>
    </div> : !myTurn && <p className="duo-wait">{partner}의 차례를 기다려요</p>}
  </>;
}

export function DuoScores({ duo, row }: { duo: Duo; row: (i: number) => ReactNode }) {
  const { game, partner } = duo;
  const mine = game.mine - 1;
  const seats = [mine, 1 - mine];
  const sums = game.scores.map(totals);
  return <div className="duo-scores" role="group" aria-label="두 사람의 족보">
    <div className="duo-names"><h3>족보</h3>
      {seats.map(i => <div key={i} data-active={game.turn === i + 1}>
        <span>{i === mine ? "나" : partner}</span>{sums[i].total}점
      </div>)}
    </div>
    {categories.slice(0, 6).map((_, i) => row(i))}
    <div className="duo-sum"><span>숫자 소계</span>
      {seats.map(i => <b key={i}>{sums[i].upper} / {UPPER_GOAL}</b>)}
    </div>
    {categories.slice(6).map((_, i) => row(i + 6))}
    <p>숫자 소계가 {UPPER_GOAL}점 이상이면 보너스 {UPPER_BONUS}점!</p>
  </div>;
}
