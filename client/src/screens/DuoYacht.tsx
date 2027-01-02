import { useSyncExternalStore, type ReactNode } from "react";
import catalog from "../../../server/catalog.json";
import { categories, ROLLS } from "../../../server/games/yachtRules.mjs";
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

// 고른 족보와 직전 기록을 보여 주는 줄. 보여 줄 것이 없으면 children을 안내로 쓴다.
export function TurnDetail({ dice, selected, last, by, children }: {
  dice: number[]; selected?: number; last?: YachtGame["last"]; by?: string; children: ReactNode;
}) {
  return <div className="duo-detail" role="status">
    {selected !== undefined ? <>
      <span>선택</span><b>{categories[selected].name}</b>
      <small>{equation(selected, dice)}</small><strong>{categories[selected].points(dice)}점</strong>
    </> : last ? <>
      <span>직전 턴</span><b>{categories[last.category].name}</b>
      <small>{by} 기록한 점수</small><strong>+{last.points}점</strong>
    </> : children}
  </div>;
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
    {resigning ? <div className="duo-detail" role="status">기권하면 이번 판은 패배로 끝나요.</div>
      : <TurnDetail dice={dice} selected={selected} last={last} by={last?.player === mine ? "내가" : "상대가"}>
        {myTurn ? "족보를 선택하면 점수가 여기에 보여요." : "먼저 굴린 주사위를 함께 볼 수 있어요."}
      </TurnDetail>}
    {resigning && <div className="duo-prompt">
      <button onClick={() => resign(false)}>계속하기</button><button onClick={confirm}>기권하기</button>
    </div>}
  </>;
}
